/**
 * Per-device troubleshooting ("인터넷이 끊겨요 / 느려요").
 * Combines portal registration, RADIUS auth/accounting and UniFi client/AP state.
 * All queries are bounded and use existing indexes (radacct.callingstationid,
 * radacct.framedipaddress, radacct.acctstarttime via apHistory.accountingGaps, radpostauth.username).
 */
const express = require('express');
const router = express.Router();
const db = require('../db');
const unifi = require('../services/unifi');
const { diagnose } = require('../services/diagnose');
const apHistory = require('../services/apHistory');
const { verifyToken, isAdmin } = require('../middleware/auth');

const AUTH_ROWS = 200; // newest radpostauth rows per MAC to look at (a looping device can have 100k+)

/**
 * GET /api/troubleshoot/search?q=
 * Find devices by MAC (full or partial), alias, current IP, or UniFi client name.
 */
router.get('/search', verifyToken, isAdmin, async (req, res) => {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) return res.json([]);
    try {
        const fullMac = unifi.normalizeMac(q);
        const results = new Map(); // mac -> { mac, label, sources }
        const add = (mac, label, source) => {
            if (!mac) return;
            const r = results.get(mac) || { mac, label: null, sources: [] };
            r.label = r.label || label || null;
            if (!r.sources.includes(source)) r.sources.push(source);
            results.set(mac, r);
        };

        if (fullMac) add(fullMac, null, 'MAC');
        const like = `%${q.replace(/:/g, '-').replace(/[%_]/g, '\\$&')}%`;
        const [devs] = await db.execute(
            'SELECT mac_address, alias FROM managed_devices WHERE mac_address LIKE ? OR alias LIKE ? ORDER BY updated_at DESC LIMIT 20',
            [like.toUpperCase(), like]
        );
        for (const d of devs) add(d.mac_address, d.alias, '포털');
        const [sessions] = await db.execute(
            'SELECT callingstationid FROM radacct WHERE framedipaddress = ? AND acctstoptime IS NULL LIMIT 5',
            [q]
        );
        for (const s of sessions) add(unifi.normalizeMac(s.callingstationid), null, 'RADIUS IP');

        const { clientsByMac } = await unifi.getSnapshot();
        const ql = q.toLowerCase();
        for (const c of clientsByMac.values()) {
            if (c.ip === q || (c.name && c.name.toLowerCase().includes(ql))) add(c.mac, c.name, 'UniFi');
            if (results.size >= 30) break;
        }
        res.json([...results.values()].slice(0, 30));
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Search failed' });
    }
});

/**
 * GET /api/troubleshoot/device/:mac
 * Everything known about one device plus a rule-based diagnosis.
 */
router.get('/device/:mac', verifyToken, isAdmin, async (req, res) => {
    const mac = unifi.normalizeMac(req.params.mac);
    if (!mac) return res.status(400).json({ error: 'Invalid MAC address' });
    try {
        const [[[device]], [checks], [active], [history], [auths], [apRows]] = await Promise.all([
            db.execute('SELECT id, mac_address, alias, group_name, allowed_ssids, status, created_at FROM managed_devices WHERE mac_address = ?', [mac]),
            db.execute('SELECT attribute, op, value FROM radcheck WHERE username = ?', [mac]),
            db.execute(`SELECT nasipaddress, framedipaddress AS ip_address, acctstarttime AS start_time,
                               SUBSTRING_INDEX(calledstationid, ':', -1) AS ssid
                        FROM radacct WHERE callingstationid = ? AND acctstoptime IS NULL
                        ORDER BY radacctid DESC LIMIT 1`, [mac]),
            db.execute(`SELECT nasipaddress, framedipaddress AS ip_address, acctstarttime AS start_time, acctstoptime AS stop_time,
                               acctterminatecause AS terminate_cause, SUBSTRING_INDEX(calledstationid, ':', -1) AS ssid
                        FROM radacct WHERE callingstationid = ? ORDER BY radacctid DESC LIMIT 5`, [mac]),
            db.execute(`SELECT reply, authdate FROM radpostauth WHERE username = ? ORDER BY id DESC LIMIT ${AUTH_ROWS}`, [mac]),
            db.execute('SELECT nas_ip_address, name FROM access_points'),
        ]);

        const { aps, ipIndex, clientsByMac, controllers } = await unifi.getSnapshot();
        const apName = (ip) => unifi.displayName(apRows.find(a => a.nas_ip_address === ip)?.name, ipIndex.get(ip)?.name, ip);
        const session = active[0] ? { ...active[0], ap_name: apName(active[0].nasipaddress) } : null;
        const sessions = history.map(h => ({ ...h, ap_name: apName(h.nasipaddress) }));
        const unifiClient = clientsByMac.get(mac) || null;
        const sessionAp = session ? ipIndex.get(session.nasipaddress) || null : null;

        const ap = unifiClient?.ap || sessionAp;
        const gaps = ap ? await apHistory.accountingGaps().catch(() => []) : [];
        const blocked = device?.status === 'blocked' || checks.some(c => c.attribute === 'Auth-Type' && /reject/i.test(c.value));
        const diagnosis = diagnose({
            device,
            blocked,
            hasRadcheck: checks.length > 0,
            session,
            lastSession: sessions.find(s => s.stop_time) || null,
            auths,
            unifiClient,
            unifiEnabled: controllers.some(c => c.updatedAt),
            sessionAp,
            acctMissing: gaps.some(g => g.id === ap.id),
        });

        res.json({
            mac,
            diagnosis,
            portal: device || null,
            // Never return Cleartext-Password values; the attribute list is enough to see policy.
            radcheck: checks.map(c => ({ attribute: c.attribute, op: c.op, value: /password/i.test(c.attribute) ? '(숨김)' : c.value })),
            session,
            sessions,
            auths: auths.slice(0, 10),
            auth_summary: { looked_at: auths.length, rejects: auths.filter(a => a.reply === 'Access-Reject').length },
            unifi: unifiClient ? { name: unifiClient.name, ip: unifiClient.ip, connectedAt: unifiClient.connectedAt } : null,
            ap: ap ? { id: ap.id, name: ap.name, controller: ap.controllerLabel, state: ap.state, ip: ap.ip, model: ap.model, metrics: ap.metrics, clientCount: ap.clientCount } : null,
            unifi_enabled: aps.length > 0,
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Lookup failed' });
    }
});

module.exports = router;
