const express = require('express');
const router = express.Router();
const db = require('../db');
const unifi = require('../services/unifi');
const apHistory = require('../services/apHistory');

const RECENT_REBOOT_SEC = 60 * 60; // ponytail: fixed 1h window; make it a setting if operators want another
const { verifyToken, isAdmin } = require('../middleware/auth');

// Simple In-memory Cache for Stats
const statsCache = {
    data: null,
    lastUpdate: 0,
    ttl: 30 * 1000 // 30 seconds
};

router.get('/stats', verifyToken, isAdmin, async (req, res) => {
    try {
        const now = Date.now();
        if (statsCache.data && (now - statsCache.lastUpdate < statsCache.ttl)) {
            return res.json(statsCache.data);
        }

        // Parallel Execution of Count Queries
        const [
            [totalDevs],
            [blockedDevs],
            [onlineUsersRows],
            [activeSessions],
            [aps]
        ] = await Promise.all([
            db.execute('SELECT COUNT(*) as count FROM managed_devices'),
            db.execute("SELECT COUNT(*) as count FROM managed_devices WHERE status='blocked'"),
            db.execute('SELECT COUNT(*) as count FROM radacct WHERE acctstoptime IS NULL'),
            db.execute('SELECT nasipaddress FROM radacct WHERE acctstoptime IS NULL'),
            db.execute('SELECT nas_ip_address, name FROM access_points')
        ]);

        const total = totalDevs[0].count;
        const blocked = blockedDevs[0].count;
        const online = onlineUsersRows.length > 0 ? onlineUsersRows[0].count : 0;

        // AP Distribution aggregation by NAS IP address
        const apMap = new Map();
        aps.forEach(ap => {
            if (ap.nas_ip_address) {
                apMap.set(ap.nas_ip_address, ap.name);
            }
        });

        const { ipIndex } = await unifi.getSnapshot();
        const dist = {};
        activeSessions.forEach(session => {
            const nasIp = session.nasipaddress;
            const name = unifi.displayName(apMap.get(nasIp), ipIndex.get(nasIp)?.name, nasIp);
            dist[name] = (dist[name] || 0) + 1;
        });

        const distribution = Object.entries(dist)
            .map(([name, count]) => ({ name, count }))
            .sort((a, b) => b.count - a.count);

        const responseData = {
            total_devices: total,
            blocked_devices: blocked,
            online_users: online,
            ap_distribution: distribution
        };

        // Update Cache
        statsCache.data = responseData;
        statsCache.lastUpdate = now;

        res.json(responseData);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Stats error' });
    }
});

/**
 * GET /api/dashboard/unifi
 * UniFi controller connection status and APs that are not ONLINE (dashboard warning).
 */
router.get('/unifi', verifyToken, isAdmin, async (req, res) => {
    try {
        const { enabled, controllers, aps, radiusMismatch } = await unifi.getSnapshot();
        const brief = ({ controller, controllerLabel, id, name, model, ip, state, metrics }) =>
            ({ key: `${controller}-${id}`, controller: controllerLabel, name, model, ip, state, uptimeSec: metrics?.uptimeSec ?? null });
        const notOnline = aps.filter(ap => ap.state !== 'ONLINE').map(brief);
        // "끊겨요" often means the AP restarted: flag ONLINE APs up for less than an hour.
        const recentReboots = aps
            .filter(ap => ap.state === 'ONLINE' && ap.metrics?.uptimeSec != null && ap.metrics.uptimeSec < RECENT_REBOOT_SEC)
            .map(brief);
        // RADIUS accounting lost: profile secret mismatch (cause) and APs with clients but no radacct (effect).
        const acctMissing = enabled ? await apHistory.accountingGaps().catch(err => { console.error('[AcctCheck]', err.message); return []; }) : [];
        const clockSkew = enabled ? await apHistory.clockSkew().catch(() => []) : [];
        res.json({ enabled, controllers, ap_total: aps.length, not_online: notOnline, recent_reboots: recentReboots,
            radius_mismatch: radiusMismatch, acct_missing: acctMissing, acct_clock_skew: clockSkew });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'UniFi status error' });
    }
});

// Service Status Check
router.get('/status', verifyToken, isAdmin, async (req, res) => {
    const { exec } = require('child_process');

    exec('systemctl is-active freeradius', (error, stdout) => {
        const freeradiusStatus = stdout.trim() || 'unknown';
        res.json({
            freeradius: freeradiusStatus,
            timestamp: new Date().toISOString()
        });
    });
});

/**
 * GET /api/dashboard/online-users
 * Fetch detailed active session information
 */
router.get('/online-users', verifyToken, isAdmin, async (req, res) => {
    try {
        const page = parseInt(req.query.page) || 1;
        const limit = parseInt(req.query.limit) || 30;
        const offset = (page - 1) * limit;
        const search = req.query.search || '';
        const searchType = req.query.searchType || 'all';
        const sortKey = req.query.sortKey || 'start_time';
        const sortDir = req.query.sortDir || 'DESC';

        // Whitelist sort keys to prevent SQL injection
        const allowedSortKeys = ['username', 'mac_address', 'ip_address', 'ap_name', 'start_time', 'alias', 'group_name', 'status'];
        const finalSortKey = allowedSortKeys.includes(sortKey) ? sortKey : 'start_time';
        const finalSortDir = sortDir.toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

        let whereClause = 'WHERE r.acctstoptime IS NULL';
        let params = [];

        if (search) {
            const term = `%${search}%`;
            if (searchType === 'mac') {
                whereClause += ' AND r.callingstationid LIKE ?';
                params = [term];
            } else if (searchType === 'alias') {
                whereClause += ' AND d.alias LIKE ?';
                params = [term];
            } else if (searchType === 'ip') {
                whereClause += ' AND r.framedipaddress LIKE ?';
                params = [term];
            } else if (searchType === 'group') {
                whereClause += ' AND d.group_name LIKE ?';
                params = [term];
            } else {
                whereClause += ' AND (r.callingstationid LIKE ? OR d.alias LIKE ? OR r.framedipaddress LIKE ? OR d.group_name LIKE ? OR r.username LIKE ?)';
                params = [term, term, term, term, term];
            }
        }

        // 1. Get Total Count
        const countQuery = `
            SELECT COUNT(*) as total 
            FROM radacct r
            LEFT JOIN managed_devices d ON r.callingstationid COLLATE utf8mb4_unicode_ci = d.mac_address
            ${whereClause}
        `;
        const [[{ total }]] = await db.execute(countQuery, params);

        // 2. Get Paginated & Sorted Data
        const dataQuery = `
            SELECT
                r.username,
                r.callingstationid as mac_address,
                r.calledstationid as ap_ssid,
                r.nasipaddress,
                r.framedipaddress as ip_address,
                r.acctstarttime as start_time,
                ap.name as ap_name,
                SUBSTRING_INDEX(r.calledstationid, ':', -1) as ssid,
                d.alias,
                d.group_name,
                d.status
            FROM radacct r
            LEFT JOIN access_points ap ON r.nasipaddress = ap.nas_ip_address
            LEFT JOIN managed_devices d ON r.callingstationid COLLATE utf8mb4_unicode_ci = d.mac_address
            ${whereClause}
            ORDER BY ${finalSortKey} ${finalSortDir}
            LIMIT ? OFFSET ?
        `;

        const [rows] = await db.execute(dataQuery, [...params, limit, offset]);
        // ponytail: names are resolved after the DB sort, so sorting by AP can be off for "Unknown AP" rows
        const { ipIndex } = await unifi.getSnapshot();
        for (const r of rows) r.ap_name = unifi.displayName(r.ap_name, ipIndex.get(r.nasipaddress)?.name, r.nasipaddress);
        res.json({
            data: rows,
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch online users' });
    }
});

module.exports = router;
