// Self-check for services/apHistory.js rows + accounting-gap check and the routes that show it.
// Run: node test_ap_history.js (needs backend deps; db and UniFi are stubbed, no DB connection)
const assert = require('assert');
const dbPath = require.resolve('./db');
const fakeDb = { query: null, execute: async () => [[]] };
require.cache[dbPath] = { id: dbPath, filename: dbPath, loaded: true, exports: fakeDb };
const unifi = require('./services/unifi');
const apHistory = require('./services/apHistory');
const { rowsFor, bucketOf, accountingGaps } = apHistory;

// 5-minute buckets
assert.strictEqual(bucketOf(Date.parse('2026-12-07T05:07:42Z')).toISOString(), '2026-12-07T05:05:00.000Z');
assert.strictEqual(bucketOf(Date.parse('2026-12-07T05:05:00Z')).toISOString(), '2026-12-07T05:05:00.000Z');

const ap = (over) => ({ controller: 'udm', id: 'a1', name: 'U6-LR_07', state: 'ONLINE', clientCount: 8,
    metrics: { cpuPct: 0.2, memPct: 34.4, uptimeSec: 100, radios: [{ frequencyGHz: 2.4, txRetriesPct: 1 }, { frequencyGHz: 5, txRetriesPct: 12.5 }] }, ...over });
const b = bucketOf(Date.now());
const rows = rowsFor({
    controllers: [{ key: 'udm', ok: true }, { key: 'os-server', ok: false }],
    aps: [ap(), ap({ id: 'a2', controller: 'os-server' }), ap({ id: 'a3', state: 'OFFLINE', clientCount: undefined, metrics: { radios: [] } }), ap({ id: null })],
}, b);

// Only fresh controllers, only APs with an id; 5G retries taken, not 2.4G
assert.deepStrictEqual(rows.map(r => r[1]), ['a1', 'a3']);
assert.deepStrictEqual(rows[0], ['udm', 'a1', 'U6-LR_07', b, 'ONLINE', 12.5, 8, 0.2, 34.4, 100]);
// Offline AP: state kept, metrics null
assert.deepStrictEqual(rows[1].slice(4), ['OFFLINE', null, null, null, null, null]);

// --- accountingGaps + /api/dashboard/unifi + /api/troubleshoot/device/:mac ---
const handler = (router, path) => router.stack.find(l => l.route?.path === path).route.stack.at(-1).handle;
const call = async (router, path, params = {}) => {
    const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; } };
    await handler(router, path)({ params, query: {} }, res);
    return res;
};
const uap = (id, ip, mac) => ({ id, name: `LR-${id}`, controller: 'udm', controllerLabel: 'UDM Pro', ip, mac, state: 'ONLINE', metrics: null });
const A = uap('A', '10.0.0.1', 'D0-21-F9-6A-00-01');
const C = uap('C', '10.0.0.3', 'D0-21-F9-6A-00-21');
const snapshot = {
    enabled: true, aps: [A, C], controllers: [{ key: 'udm', ok: true, clientsOk: true, updatedAt: new Date() }], ipIndex: new Map(),
    radiusMismatch: [{ controller: 'UDM Pro', profile: 'wifiradius' }],
    clientsByMac: new Map([['AA-AA-AA-AA-AA-0C', { ap: C, ssid: 'YS-Auth-WIFI-2025' }], ['AA-AA-AA-AA-AA-0A', { ap: A, ssid: 'YS-Auth-WIFI-2025' }]]),
};
unifi.getSnapshot = async () => snapshot;
let acctSql = [];
const okQuery = async (sql, params) => {
    if (/ap_metrics_history/.test(sql)) return [[{ ap_id: 'A', clients: 2 }, { ap_id: 'C', clients: '4' }]];
    if (/SUBSTRING_INDEX/.test(sql)) return [[{ ssid: 'YS-Auth-WIFI-2025' }]];
    acctSql.push({ sql, params });
    // A: only a days-old open session, device still connected to A (interim off) -> counts.
    // C: only open sessions of a gone device and a device now roamed to A (lost Acct-Stop) -> neither counts.
    return [[{ nasipaddress: '10.0.0.1', bssid: null, mac: 'aa:aa:aa:aa:aa:0a', recent: 0 },
             { nasipaddress: '10.0.0.3', bssid: null, mac: 'BB-BB-BB-BB-BB-01', recent: 0 },
             { nasipaddress: '10.0.0.3', bssid: null, mac: 'AA-AA-AA-AA-AA-0A', recent: 0 }]];
};
const dashboard = require('./routes/dashboard');
const troubleshoot = require('./routes/troubleshoot');
const accountingText = /세션 기록\(accounting\)이 없습니다/;

(async () => {
    const origError = console.error;
    console.error = () => {};
    try {
        // Check failing (DB error) -> dashboard still answers with acct_missing [], troubleshoot shows no accounting note
        fakeDb.query = async () => { throw Object.assign(new Error('boom'), { code: 'ER_LOCK_WAIT_TIMEOUT' }); };
        let r = await call(dashboard, '/unifi');
        assert.strictEqual(r.code, 200);
        assert.deepStrictEqual(r.body.acct_missing, []);
        assert.deepStrictEqual(r.body.radius_mismatch, snapshot.radiusMismatch);
        r = await call(troubleshoot, '/device/:mac', { mac: 'AA-AA-AA-AA-AA-0C' });
        assert.strictEqual(r.code, 200);
        assert.doesNotMatch(r.body.diagnosis.map(d => d.text).join('\n'), accountingText);

        // radacct read = every open session + sessions stopped in the 6h window; recent = started/stopped in it
        fakeDb.query = okQuery;
        r = await call(dashboard, '/unifi');
        assert.deepStrictEqual(r.body.acct_missing.map(g => [g.name, g.clients]), [['LR-C', 4]]);
        const oneLine = acctSql[0].sql.replace(/\s+/g, ' ');
        // radacctid baseline (first id dated in the window) so rows from an AP with a wrong clock still count
        assert.match(oneLine, /\(SELECT MIN\(radacctid\) AS id FROM radacct WHERE acctstarttime >= NOW\(\) - INTERVAL \? HOUR\) b/);
        assert.match(oneLine, /WHERE r.acctstoptime IS NULL OR r.acctstoptime >= NOW\(\) - INTERVAL \? HOUR OR r.radacctid >= b.id$/);
        assert.match(oneLine, /\(r.acctstoptime IS NOT NULL OR r.radacctid >= b.id\) AS recent/);
        assert.match(oneLine, /callingstationid AS mac/);
        assert.deepStrictEqual(r.body.acct_clock_skew, []);
        assert.deepStrictEqual(acctSql[0].params, [6, 6]);
        // Troubleshoot: device on C gets the note, device on A does not
        r = await call(troubleshoot, '/device/:mac', { mac: 'AA-AA-AA-AA-AA-0C' });
        assert.match(r.body.diagnosis.map(d => d.text).join('\n'), accountingText);
        r = await call(troubleshoot, '/device/:mac', { mac: 'AA-AA-AA-AA-AA-0A' });
        assert.doesNotMatch(r.body.diagnosis.map(d => d.text).join('\n'), accountingText);

        // Cached 5 minutes: no new radacct query inside, a new one after
        await accountingGaps(Date.now() + 4 * 60 * 1000);
        assert.strictEqual(acctSql.length, 1);
        await accountingGaps(Date.now() + 6 * 60 * 1000);
        assert.strictEqual(acctSql.length, 2);

        // Per-controller filtering: refresh failed (!ok) or clients unknown (!clientsOk) skips only that controller
        const c1Ap = { ...uap('C1', '10.0.1.1', 'D0-21-F9-6A-01-01'), controller: 'udm', controllerLabel: 'UDM Pro' };
        const c2Ap = { ...uap('C2', '10.0.2.1', 'D0-21-F9-6A-02-01'), controller: 'os-server', controllerLabel: 'UniFi OS Server' };
        const twoCtrl = {
            enabled: true, aps: [c1Ap, c2Ap], ipIndex: new Map(), radiusMismatch: [],
            clientsByMac: new Map([['AA-AA-AA-AA-01-01', { ap: c1Ap, ssid: 'YS-Auth-WIFI-2025' }], ['AA-AA-AA-AA-02-01', { ap: c2Ap, ssid: 'YS-Auth-WIFI-2025' }]]),
            controllers: [
                { key: 'udm', ok: false, clientsOk: true, updatedAt: new Date() },
                { key: 'os-server', ok: true, clientsOk: true, updatedAt: new Date() },
            ],
        };
        unifi.getSnapshot = async () => twoCtrl;
        fakeDb.query = async (sql) => {
            if (/ap_metrics_history/.test(sql)) return [[{ ap_id: 'C1', clients: 3 }, { ap_id: 'C2', clients: 5 }]];
            if (/SUBSTRING_INDEX/.test(sql)) return [[{ ssid: 'YS-Auth-WIFI-2025' }]];
            return [[]];
        };
        // Controller 1 ok: false, clientsOk: true -> skipped; Controller 2 normal -> flagged
        assert.deepStrictEqual((await accountingGaps(Date.now() + 12 * 60 * 1000)).map(g => g.name), ['LR-C2']);
        // Controller 1 ok: true, clientsOk: false -> skipped; Controller 2 normal -> flagged
        twoCtrl.controllers[0] = { key: 'udm', ok: true, clientsOk: false, updatedAt: new Date() };
        assert.deepStrictEqual((await accountingGaps(Date.now() + 18 * 60 * 1000)).map(g => g.name), ['LR-C2']);
        // Both normal -> both flagged
        twoCtrl.controllers[0] = { key: 'udm', ok: true, clientsOk: true, updatedAt: new Date() };
        assert.deepStrictEqual((await accountingGaps(Date.now() + 24 * 60 * 1000)).map(g => g.name), ['LR-C1', 'LR-C2']);
        unifi.getSnapshot = async () => snapshot;
        fakeDb.query = okQuery;

        // radacct missing -> error to the caller, the check (and history recording) stays on
        const noTable = (t) => Object.assign(new Error(`Table 'radius.${t}' doesn't exist`), { code: 'ER_NO_SUCH_TABLE', sqlMessage: `Table 'radius.${t}' doesn't exist` });
        fakeDb.query = async (sql) => { if (/radacct/.test(sql)) throw noTable('radacct'); return [[]]; };
        await assert.rejects(accountingGaps(Date.now() + 30 * 60 * 1000), /radacct/);
        fakeDb.query = okQuery;
        assert.deepStrictEqual((await accountingGaps(Date.now() + 40 * 60 * 1000)).map(g => g.name), ['LR-C']);

        // SSID-based filtering: busy AP with no radacct is checked only when a client is on an accounting SSID (or ssid is null)
        const ssidAp = uap('S1', '10.0.3.1', 'D0-21-F9-6A-03-01');
        const ssidSnap = {
            enabled: true, aps: [ssidAp], ipIndex: new Map(), radiusMismatch: [],
            controllers: [{ key: 'udm', ok: true, clientsOk: true, updatedAt: new Date() }],
            clientsByMac: new Map([['DE-AD-BE-EF-00-01', { ap: ssidAp, ssid: 'jinhak_g' }]]),
        };
        const ssidSql = [];
        unifi.getSnapshot = async () => ssidSnap;
        fakeDb.query = async (sql, params) => {
            if (/ap_metrics_history/.test(sql)) return [[{ ap_id: 'S1', clients: 1 }]];
            if (/SUBSTRING_INDEX/.test(sql)) {
                ssidSql.push({ sql, params });
                return [[{ ssid: 'YS-Auth-WIFI-2025' }]];
            }
            return [[]];
        };
        // Only client is on an SSID not in radacct (e.g. jinhak_g or pop) -> not flagged
        assert.deepStrictEqual(await accountingGaps(Date.now() + 46 * 60 * 1000), []);
        assert.match(ssidSql[0].sql.replace(/\s+/g, ' '), /SELECT DISTINCT SUBSTRING_INDEX\(calledstationid, ':', -1\) AS ssid FROM radacct WHERE acctstarttime >= NOW\(\) - INTERVAL \? DAY/);
        assert.deepStrictEqual(ssidSql[0].params, [30]);
        // Same AP with a client on 'YS-Auth-WIFI-2025' (in radacct) -> flagged
        ssidSnap.clientsByMac = new Map([['AA-AA-AA-AA-03-01', { ap: ssidAp, ssid: 'YS-Auth-WIFI-2025' }]]);
        assert.deepStrictEqual((await accountingGaps(Date.now() + 52 * 60 * 1000)).map(g => g.name), ['LR-S1']);
        // Same AP with a client whose ssid is null (e.g. stat/sta failed) -> flagged
        ssidSnap.clientsByMac = new Map([['AA-AA-AA-AA-03-02', { ap: ssidAp, ssid: null }]]);
        assert.deepStrictEqual((await accountingGaps(Date.now() + 58 * 60 * 1000)).map(g => g.name), ['LR-S1']);
        // Same AP with no connected clients -> drops off right away
        ssidSnap.clientsByMac = new Map();
        assert.deepStrictEqual(await accountingGaps(Date.now() + 64 * 60 * 1000), []);
        unifi.getSnapshot = async () => snapshot;
        fakeDb.query = okQuery;

        // Clock skew: fresh rows from a NAS dated >= 1 day back, shown with the AP name; one fresh correct row clears it
        fakeDb.query = async (sql) => {
            if (/ap_metrics_history/.test(sql)) return [[]];
            if (/SUBSTRING_INDEX/.test(sql)) return [[]];
            return [[{ nasipaddress: '10.0.0.3', recent: 1, age_h: 1920 }, { nasipaddress: '10.0.0.3', recent: 1, age_h: 1050 },
                     { nasipaddress: '10.0.0.1', recent: 0, age_h: 3000 }, { nasipaddress: '10.9.9.9', recent: 1, age_h: 30 }]];
        };
        assert.deepStrictEqual((await apHistory.clockSkew(Date.now() + 76 * 60 * 1000)).map(s => [s.name, s.days]), [['LR-C', 43], ['10.9.9.9', 1]]);
        fakeDb.query = okQuery;


        // History table missing -> [] and the check stops querying
        let queries = 0;
        fakeDb.query = async () => { queries++; throw noTable('ap_metrics_history'); };
        assert.deepStrictEqual(await accountingGaps(Date.now() + 82 * 60 * 1000), []);
        assert.deepStrictEqual(await accountingGaps(Date.now() + 2 * 60 * 60 * 1000), []);
        assert.strictEqual(queries, 3); // all three parallel queries of the first call, none after
    } finally {
        console.error = origError;
    }
    console.log('ok: ap history rows + accounting gaps + dashboard/troubleshoot wiring');
})().catch(e => { console.error(e); process.exit(1); });
