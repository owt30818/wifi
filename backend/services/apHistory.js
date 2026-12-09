/**
 * AP metrics history. The official UniFi API only returns the latest value
 * (statistics/latest), so the portal stores a sample per AP every 5 minutes
 * in ap_metrics_history and keeps 30 days.
 *
 * Every cluster worker runs the timer; UNIQUE(ap_id, bucket) + INSERT IGNORE
 * keeps exactly one row per AP per 5-minute bucket.
 * Table: backend/migrate_ap_metrics_history.js (also in schema.sql).
 */
const db = require('../db');
const unifi = require('./unifi');
const { findAcctGaps, findClockSkew, LIMITS } = require('./diagnose');

const BUCKET_MS = 5 * 60 * 1000;
const RETENTION_DAYS = 30;
const PRUNE_EVERY_MS = 60 * 60 * 1000;

// Floor to the 5-minute bucket: 10:07:42 -> 10:05:00
const bucketOf = (ms) => new Date(Math.floor(ms / BUCKET_MS) * BUCKET_MS);

const band5 = (ap) => (ap.metrics?.radios || []).find(r => r.frequencyGHz === 5);

// One row per AP, only from controllers that answered this round (never record stale values).
const rowsFor = (snapshot, bucket) => {
    const fresh = new Set(snapshot.controllers.filter(c => c.ok).map(c => c.key));
    return snapshot.aps
        .filter(ap => fresh.has(ap.controller) && ap.id)
        .map(ap => [
            ap.controller,
            ap.id,
            ap.name,
            bucket,
            ap.state,
            band5(ap)?.txRetriesPct ?? null,
            ap.clientCount ?? null,
            ap.metrics?.cpuPct ?? null,
            ap.metrics?.memPct ?? null,
            ap.metrics?.uptimeSec ?? null,
        ]);
};

let tableMissing = false;
let lastPrune = 0;

const recordOnce = async (now = Date.now()) => {
    if (tableMissing) return 0;
    const snapshot = await unifi.refreshAll();
    const rows = rowsFor(snapshot, bucketOf(now));
    if (!rows.length) return 0;
    try {
        const [res] = await db.query(
            `INSERT IGNORE INTO ap_metrics_history
               (controller, ap_id, ap_name, bucket, state, retries_5g, clients, cpu_pct, mem_pct, uptime_sec)
             VALUES ?`, [rows]);
        if (now - lastPrune > PRUNE_EVERY_MS) {
            lastPrune = now;
            await db.query('DELETE FROM ap_metrics_history WHERE bucket < NOW() - INTERVAL ? DAY LIMIT 50000', [RETENTION_DAYS]);
        }
        return res.affectedRows;
    } catch (err) {
        if (err.code === 'ER_NO_SUCH_TABLE') {
            tableMissing = true;
            console.error('[APHistory] table ap_metrics_history missing; run: node migrate_ap_metrics_history.js');
            return 0;
        }
        throw err;
    }
};

// Start in each worker. First run at the next bucket boundary + 20s, then every 5 minutes.
const start = () => {
    if (!unifi.isConfigured()) return;
    const tick = () => recordOnce().catch(err => console.error('[APHistory]', err.message));
    const delay = BUCKET_MS - (Date.now() % BUCKET_MS) + 20 * 1000;
    setTimeout(() => {
        tick();
        setInterval(tick, BUCKET_MS).unref();
    }, delay).unref();
};

// Range -> aggregation step: 24h raw 5-minute points, 7d hourly, 30d 6-hourly.
const RANGES = {
    '24h': { hours: 24, stepSec: 300 },
    '7d': { hours: 24 * 7, stepSec: 3600 },
    '30d': { hours: 24 * 30, stepSec: 6 * 3600 },
};

const query = async (apId, range) => {
    const r = RANGES[range] || RANGES['24h'];
    const [rows] = await db.query(
        `SELECT FROM_UNIXTIME(FLOOR(UNIX_TIMESTAMP(bucket) / ?) * ?) AS t,
                ROUND(AVG(retries_5g), 1) AS retries_avg, MAX(retries_5g) AS retries_max,
                ROUND(AVG(clients), 1) AS clients_avg, MAX(clients) AS clients_max,
                ROUND(AVG(cpu_pct), 1) AS cpu_avg, ROUND(AVG(mem_pct), 1) AS mem_avg,
                SUM(state <> 'ONLINE') AS not_online
         FROM ap_metrics_history
         WHERE ap_id = ? AND bucket >= NOW() - INTERVAL ? HOUR
         GROUP BY t ORDER BY t`,
        [r.stepSec, r.stepSec, apId, r.hours]);
    return { range: RANGES[range] ? range : '24h', stepSec: r.stepSec, points: rows };
};

// APs with clients but no accounting lately (see diagnose.findAcctGaps). Cached 5 minutes per worker.
// radacct read: rows inserted in the window, sessions stopped in it, plus every open one (stale ones included;
// findAcctGaps keeps an old open session only while UniFi still sees that device on the same AP).
// "Inserted in the window" = radacctid >= the first id whose acctstarttime is in the window: AP timestamps (Event-Timestamp)
// can be months off when the AP has no NTP (2026-12), but radacctid grows in server insert order.
// ponytail: the baseline needs one correctly dated row in the window; with none it falls back to the time-only check.
// Same rows give the AP clock skew check (findClockSkew).
// Controllers whose refresh failed (!ok) or client list is unknown (!clientsOk) are skipped so stale clients aren't misjudged.
// Only APs with a currently connected client on an SSID seen in radacct (or with unknown ssid, so a stat/sta failure
// does not hide real gaps) are checked; non-accounting SSIDs (e.g. PSK, or MAC-auth-only SSIDs like pop) are ignored.
// ponytail: an AP whose accounting-SSID clients have all left drops off right away instead of after 6h.
// ponytail: an SSID that never produced accounting in 30 days is ignored, so a brand-new RADIUS SSID is not checked until its first accounting row.
const ACCT_CACHE_MS = 5 * 60 * 1000;
const ACCT_SSID_DAYS = 30;
let acctCache = { at: 0, data: [], skew: [] };
const accountingGaps = async (now = Date.now()) => {
    if (tableMissing) return [];
    if (now - acctCache.at < ACCT_CACHE_MS) return acctCache.data;
    const hours = LIMITS.acctWindowHours;
    try {
        const [[busy], [acct], [ssidRows], { aps, controllers, clientsByMac }] = await Promise.all([
            db.query(`SELECT ap_id, MAX(clients) AS clients FROM ap_metrics_history
                      WHERE bucket >= NOW() - INTERVAL ? HOUR AND state = 'ONLINE' AND clients > 0 GROUP BY ap_id`, [hours]),
            db.query(`SELECT r.nasipaddress, LEFT(r.calledstationid, 17) AS bssid, r.callingstationid AS mac,
                             (r.acctstoptime IS NOT NULL OR r.radacctid >= b.id) AS recent,
                             TIMESTAMPDIFF(HOUR, COALESCE(r.acctstoptime, r.acctupdatetime, r.acctstarttime), NOW()) AS age_h
                      FROM radacct r, (SELECT MIN(radacctid) AS id FROM radacct WHERE acctstarttime >= NOW() - INTERVAL ? HOUR) b
                      WHERE r.acctstoptime IS NULL OR r.acctstoptime >= NOW() - INTERVAL ? HOUR OR r.radacctid >= b.id`, [hours, hours]),
            db.query(`SELECT DISTINCT SUBSTRING_INDEX(calledstationid, ':', -1) AS ssid
                      FROM radacct WHERE acctstarttime >= NOW() - INTERVAL ? DAY`, [ACCT_SSID_DAYS]),
            unifi.getSnapshot(),
        ]);
        const withClients = new Set(controllers.filter(c => c.ok && c.clientsOk).map(c => c.key));
        const acctSsids = new Set(ssidRows.map(r => r.ssid).filter(Boolean));
        const candidateApIds = new Set();
        for (const c of clientsByMac.values()) {
            if (c.ap && withClients.has(c.ap.controller) && (c.ssid == null || acctSsids.has(c.ssid))) {
                candidateApIds.add(c.ap.id);
            }
        }
        const connected = new Map([...clientsByMac].map(([mac, c]) => [mac, c.ap]));
        const candidateAps = aps.filter(ap => withClients.has(ap.controller) && candidateApIds.has(ap.id));
        acctCache = { at: now, data: findAcctGaps(busy, acct, candidateAps, connected), skew: findClockSkew(acct, aps) };
        return acctCache.data;
    } catch (err) {
        // Only the history table missing turns the check (and recordOnce) off; a radacct problem is the caller's.
        if (err.code !== 'ER_NO_SUCH_TABLE' || !/ap_metrics_history/.test(err.sqlMessage || err.message)) throw err;
        tableMissing = true;
        console.error('[APHistory] table ap_metrics_history missing; run: node migrate_ap_metrics_history.js');
        return [];
    }
};

// NAS writing radacct with a wrong clock (see diagnose.findClockSkew); same query and cache as accountingGaps.
const clockSkew = async (now = Date.now()) => { await accountingGaps(now); return acctCache.skew; };

module.exports = { start, recordOnce, query, rowsFor, bucketOf, RANGES, accountingGaps, clockSkew };
