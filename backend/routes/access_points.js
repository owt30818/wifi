const express = require('express');
const router = express.Router();
const db = require('../db');
const unifi = require('../services/unifi');
const apHistory = require('../services/apHistory');

// Middleware
const { verifyToken, isAdmin } = require('../middleware/auth');

/**
 * GET /api/access-points
 * List all APs with active client counts from radacct
 * Auto-registers unknown APs based on NAS IP address (Site Name approach)
 */
router.get('/', verifyToken, isAdmin, async (req, res) => {
    try {
        // 1. Get all known APs
        const [registeredAps] = await db.execute('SELECT * FROM access_points ORDER BY name');

        // 2. Get active sessions count per NAS IP address
        const [activeSessions] = await db.execute(`
            SELECT nasipaddress,
                   COUNT(*) as active_count
            FROM radacct
            WHERE acctstoptime IS NULL
            GROUP BY nasipaddress
        `);

        // 3. Create a map of NAS IP -> active client count
        const statsMap = {};
        activeSessions.forEach(row => {
            const nasIp = row.nasipaddress;
            if (nasIp) {
                statsMap[nasIp] = { active_clients: row.active_count || 0 };
            }
        });

        // 4. Match each portal row to UniFi (current IP, then device MAC / BSSID). Portal works unchanged without UniFi.
        const { aps: unifiAps, ipIndex } = await unifi.getSnapshot();
        const matched = new Set();
        const results = registeredAps.map(ap => {
            const u = unifi.matchPortalAp(ap, ipIndex, unifiAps);
            if (u) matched.add(u);
            // An AP whose IP changed is counted at its current (UniFi) IP
            const ip = (u && u.ip) || ap.nas_ip_address;
            return {
                ...ap,
                portal_name: ap.name,
                name: unifi.displayName(ap.name, u && u.name, ap.nas_ip_address),
                active_clients: (ip && statsMap[ip]) ? statsMap[ip].active_clients : 0,
                unifi_clients: u ? u.clientCount ?? null : null,
                unifi: u || null,
            };
        });

        // 5. Auto-register unknown NAS IPs.
        // Skip IPs UniFi links to an existing row, so an AP that changed IP does not get a duplicate "Unknown AP" row.
        const registeredIps = new Set(
            results
                .flatMap(ap => [ap.nas_ip_address, ap.unifi && ap.unifi.ip])
                .filter(Boolean)
        );

        for (const [nasIp, stats] of Object.entries(statsMap)) {
            if (!registeredIps.has(nasIp) && stats.active_clients > 0) {
                try {
                    // Create temporary name based on IP
                    const ipParts = nasIp.split('.');
                    const tempName = `Unknown AP (${ipParts[ipParts.length - 1]})`;

                    // Insert new AP with NAS IP
                    const [insertResult] = await db.execute(
                        'INSERT INTO access_points (nas_ip_address, mac_address, name, location) VALUES (?, ?, ?, ?)',
                        [nasIp, null, tempName, '']
                    );

                    // Add to results
                    const u = ipIndex.get(nasIp);
                    if (u) matched.add(u);
                    results.push({
                        id: insertResult.insertId,
                        nas_ip_address: nasIp,
                        mac_address: null,
                        name: unifi.displayName(tempName, u && u.name, nasIp),
                        portal_name: tempName,
                        location: '',
                        active_clients: stats.active_clients,
                        unifi_clients: u ? u.clientCount ?? null : null,
                        unifi: u || null,
                    });
                } catch (insertErr) {
                    if (insertErr.code !== 'ER_DUP_ENTRY') {
                        console.error('Failed to auto-register AP:', insertErr);
                    }
                }
            }
        }

        // 6. APs UniFi knows but the portal has no row for (e.g. offline APs that never sent accounting)
        for (const u of unifiAps) {
            if (matched.has(u)) continue;
            results.push({ id: null, nas_ip_address: u.ip, mac_address: u.mac, name: u.name, portal_name: null, location: '', active_clients: 0, unifi_clients: u.clientCount ?? null, unifi: u });
        }

        res.json(results);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch APs' });
    }
});

/**
 * GET /api/access-points/history/:unifiId?range=24h|7d|30d
 * 5G retry rate, UniFi clients, CPU/memory over time for one UniFi AP.
 */
router.get('/history/:unifiId', verifyToken, isAdmin, async (req, res) => {
    if (!/^[0-9a-f-]{36}$/i.test(req.params.unifiId)) return res.status(400).json({ error: 'Invalid AP id' });
    try {
        res.json(await apHistory.query(req.params.unifiId, req.query.range));
    } catch (err) {
        if (err.code === 'ER_NO_SUCH_TABLE') return res.json({ range: req.query.range || '24h', points: [], missingTable: true });
        console.error(err);
        res.status(500).json({ error: 'Failed to fetch AP history' });
    }
});

/**
 * POST /api/access-points
 * Register a new AP
 */
router.post('/', verifyToken, isAdmin, async (req, res) => {
    let { nas_ip_address, mac_address, name, location } = req.body;

    if (!name) return res.status(400).json({ error: 'Name is required' });
    if (!nas_ip_address && !mac_address) {
        return res.status(400).json({ error: 'Either NAS IP address or MAC address is required' });
    }

    // Normalize MAC if provided
    let formattedMac = '';
    if (mac_address) {
        const cleanMac = mac_address.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
        if (cleanMac.length !== 12) return res.status(400).json({ error: 'Invalid MAC format' });
        formattedMac = cleanMac.match(/.{1,2}/g).join('-');
    }

    try {
        await db.execute(
            'INSERT INTO access_points (nas_ip_address, mac_address, name, location) VALUES (?, ?, ?, ?)',
            [nas_ip_address || null, formattedMac || null, name, location || '']
        );
        res.status(201).json({ message: 'AP registered' });
    } catch (err) {
        if (err.code === 'ER_DUP_ENTRY') {
            return res.status(409).json({ error: 'AP already exists' });
        }
        console.error(err);
        res.status(500).json({ error: 'Server Error' });
    }
});

/**
 * PUT /api/access-points/:id
 * Update AP details
 */
router.put('/:id', verifyToken, isAdmin, async (req, res) => {
    const { id } = req.params;
    const { nas_ip_address, mac_address, name, location } = req.body;

    // Normalize MAC if provided
    let formattedMac = mac_address || '';
    if (mac_address && mac_address.trim() !== '') {
        const cleanMac = mac_address.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
        if (cleanMac.length !== 12) return res.status(400).json({ error: 'Invalid MAC format' });
        formattedMac = cleanMac.match(/.{1,2}/g).join('-');
    }

    try {
        await db.execute(
            'UPDATE access_points SET nas_ip_address = ?, mac_address = ?, name = ?, location = ? WHERE id = ?',
            [nas_ip_address || null, formattedMac || null, name, location, id]
        );
        res.json({ message: 'AP updated' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server Error' });
    }
});

/**
 * DELETE /api/access-points/:id
 * Delete AP
 */
router.delete('/:id', verifyToken, isAdmin, async (req, res) => {
    const { id } = req.params;
    try {
        await db.execute('DELETE FROM access_points WHERE id = ?', [id]);
        res.json({ message: 'AP deleted' });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Server Error' });
    }
});

module.exports = router;
