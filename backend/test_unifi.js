// Self-check for services/unifi.js matching rules. Run: node test_unifi.js (no controller or DB needed)
const assert = require('assert');
const https = require('https');
const { EventEmitter } = require('events');
const { displayName, matchPortalAp, buildIpIndex, normalizeMac, macPlus, collectPages, buildMetrics, refreshAll, getSnapshot } = require('./services/unifi');

assert.strictEqual(normalizeMac('d0:21:f9:6a:d1:51'), 'D0-21-F9-6A-D1-51');
assert.strictEqual(normalizeMac('bad'), null);
assert.strictEqual(macPlus('D0-21-F9-6A-D1-51', 2), 'D0-21-F9-6A-D1-53');
assert.strictEqual(macPlus('0C-EA-14-52-ED-FF', 2), '0C-EA-14-52-EE-01'); // carry

// UniFi name wins over any portal name; portal name only when UniFi has none; fallback unchanged.
assert.strictEqual(displayName('U6-LR_23', 'U6-LR_23-4-1', '192.168.100.43'), 'U6-LR_23-4-1');
assert.strictEqual(displayName('U6-LR_23', undefined, '192.168.100.43'), 'U6-LR_23');
assert.strictEqual(displayName('Unknown AP (32)', 'U6-LR_12', '192.168.100.32'), 'U6-LR_12');
assert.strictEqual(displayName(undefined, 'U6-LR_12', '192.168.100.32'), 'U6-LR_12');
assert.strictEqual(displayName('Unknown AP (36)', undefined, '11.166.193.36'), 'Unknown AP (36)');
assert.strictEqual(displayName(undefined, undefined, '11.166.193.36'), 'Unknown AP (11.166.193.36)');

// Offline APs keep their last IP: an ONLINE AP on the same IP must win, in either order.
console.warn = () => {};
const offline = { name: 'old', ip: '10.0.0.5', state: 'OFFLINE', mac: 'D0-21-F9-6A-00-01' };
const online = { name: 'new', ip: '10.0.0.5', state: 'ONLINE', mac: 'D0-21-F9-6A-00-11' };
assert.strictEqual(buildIpIndex([offline, online]).get('10.0.0.5').name, 'new');
assert.strictEqual(buildIpIndex([online, offline]).get('10.0.0.5').name, 'new');

// Portal row matches by current IP first, then by device MAC or BSSID (= device MAC + 2).
const aps = [online, { name: 'bssid', ip: '10.0.0.9', state: 'ONLINE', mac: 'D0-21-F9-6A-D1-51' }];
const idx = buildIpIndex(aps);
assert.strictEqual(matchPortalAp({ nas_ip_address: '10.0.0.5' }, idx, aps).name, 'new');
assert.strictEqual(matchPortalAp({ nas_ip_address: '1.2.3.4', mac_address: 'D0-21-F9-6A-D1-53' }, idx, aps).name, 'bssid');
assert.strictEqual(matchPortalAp({ nas_ip_address: '1.2.3.4', mac_address: 'd0:21:f9:6a:d1:51' }, idx, aps).name, 'bssid');
assert.strictEqual(matchPortalAp({ nas_ip_address: '1.2.3.4', mac_address: null }, idx, aps), null);

// Metrics: radio config (detail) and radio stats merge by band; 2.4GHz is hidden; offline APs (empty stats) don't crash.
const m = buildMetrics(
    { uptimeSec: 60, cpuUtilizationPct: 1.1, memoryUtilizationPct: 36.4, uplink: { rxRateBps: 5, txRateBps: 6 }, interfaces: { radios: [{ frequencyGHz: 5, txRetriesPct: 5.8 }, { frequencyGHz: 2.4, txRetriesPct: 0 }] } },
    { interfaces: { radios: [{ frequencyGHz: 2.4, channel: 1, channelWidthMHz: 20, wlanStandard: '802.11n' }, { frequencyGHz: 5, channel: 44, channelWidthMHz: 40, wlanStandard: '802.11ax' }] } });
assert.deepStrictEqual(m.radios.map(r => [r.frequencyGHz, r.channel, r.txRetriesPct]), [[5, 44, 5.8]]);
assert.strictEqual(m.uptimeSec, 60);
const off = buildMetrics({ uplink: {}, interfaces: { radios: [{ frequencyGHz: 5 }] } }, null);
assert.strictEqual(off.uptimeSec, null);
assert.strictEqual(off.radios[0].txRetriesPct, null);
assert.strictEqual(buildMetrics(null, null), null);

// Pagination: server caps pages at 2 (smaller than requested); every item must still be collected once.
(async () => {
    const all = Array.from({ length: 5 }, (_, i) => i);
    const offsets = [];
    const got = await collectPages(async (offset) => { offsets.push(offset); return { data: all.slice(offset, offset + 2), totalCount: all.length }; });
    assert.deepStrictEqual(got, all);
    assert.deepStrictEqual(offsets, [0, 2, 4]);
    // no totalCount -> stop after the first page; empty page -> stop
    assert.deepStrictEqual(await collectPages(async () => ({ data: [1, 2] })), [1, 2]);
    assert.deepStrictEqual(await collectPages(async () => ({ data: [], totalCount: 9 })), []);

    // radiusprofile failures must keep previous radiusMismatch (never wipe warning or fail AP fetch)
    // and malformed JSON must never leak response body (e.g. x_secret) into logs.
    const origGet = https.get;
    const origError = console.error;
    const logs = [];
    let radiusResponder;
    let infoResponder;
    let clientsResponder;
    let staResponder = () => ({ body: { data: [] } });
    const respond = (spec) => (cb) => {
        const req = new EventEmitter();
        req.destroy = (e) => process.nextTick(() => req.emit('error', e));
        if (spec.hang) return req; // never answers
        (spec.delay ? (f) => setTimeout(f, spec.delay) : process.nextTick)(() => {
            if (spec.err) return req.emit('error', spec.err);
            const res = new EventEmitter();
            res.statusCode = spec.status ?? 200;
            res.setEncoding = () => {};
            cb(res);
            res.emit('data', typeof spec.body === 'string' ? spec.body : JSON.stringify(spec.body));
            res.emit('end');
        });
        return req;
    };

    try {
        process.env.UNIFI_UDM_URL = 'https://mock-udm.local';
        process.env.UNIFI_UDM_API_KEY = 'dummy-key';
        delete process.env.UNIFI_UDM_CA_CERT;
        delete process.env.UNIFI_UDM_SITE;
        delete process.env.UNIFI_OS_SERVER_URL;
        delete process.env.UNIFI_OS_SERVER_API_KEY;

        console.error = (...args) => logs.push(args.join(' '));
        https.get = (url, _opts, cb) => {
            const p = new URL(url).pathname;
            if (p.endsWith('/v1/info')) return respond(infoResponder())(cb);
            if (p.endsWith('/v1/sites')) return respond({ body: { data: [{ id: 's1', name: 'Default', internalReference: 'default' }], totalCount: 1 } })(cb);
            if (p.endsWith('/rest/radiusprofile')) return respond(radiusResponder())(cb);
            if (p.endsWith('/stat/sta')) return respond(staResponder())(cb);
            if (p.endsWith('/clients')) return respond(clientsResponder())(cb);
            if (p.endsWith('/devices')) return respond({ body: { data: [{ id: 'ap1', name: 'LR-01', model: 'U6', macAddress: 'D0:21:F9:6A:00:01', ipAddress: '10.0.0.1', state: 'ONLINE', features: ['accessPoint'] }], totalCount: 1 } })(cb);
            if (p.endsWith('/statistics/latest')) return respond({ body: { uptimeSec: 3600, interfaces: { radios: [] } } })(cb);
            if (p.endsWith('/devices/ap1')) return respond({ body: { interfaces: { radios: [] } } })(cb);
            return respond({ status: 404, body: '' })(cb);
        };

        infoResponder = () => ({ body: { applicationVersion: '9.0.0' } });

        // 0) Clients fail on the very first refresh -> ok true, clientsOk false, clientsByMac empty
        logs.length = 0;
        radiusResponder = () => ({ body: { data: [] } });
        clientsResponder = () => ({ status: 500, body: 'err' });
        let snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.strictEqual(snap.controllers[0].clientsOk, false);
        assert.strictEqual(snap.clientsByMac.size, 0);
        assert.strictEqual(logs.length, 1);
        assert.match(logs[0], /clients:.*HTTP 500/);

        // 1) Initial fetch detects mismatch (and clients load succeeds -> clientsOk true)
        clientsResponder = () => ({ body: { data: [], totalCount: 0 } });
        radiusResponder = () => ({ body: { data: [{ name: 'wifiradius', accounting_enabled: true, auth_servers: [{ ip: '1.1.1.1', x_secret: 'A' }], acct_servers: [{ ip: '1.1.1.1', x_secret: 'B' }] }] } });
        snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.strictEqual(snap.controllers[0].clientsOk, true);
        assert.strictEqual(snap.aps.length, 1);
        assert.deepStrictEqual(snap.radiusMismatch, [{ controller: 'UDM Pro', profile: 'wifiradius' }]);

        // 2) HTTP 500 on radiusprofile -> AP fetch still succeeds, previous mismatch is preserved, only status logged
        logs.length = 0;
        radiusResponder = () => ({ status: 500, body: 'x_secret=SHOULD_NOT_LOG' });
        snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.strictEqual(snap.aps.length, 1);
        assert.deepStrictEqual(snap.radiusMismatch, [{ controller: 'UDM Pro', profile: 'wifiradius' }]);
        assert.strictEqual(logs.length, 1);
        assert.match(logs[0], /radiusprofile: 500$/);
        assert.doesNotMatch(logs[0], /SHOULD_NOT_LOG/);

        // 3) Malformed JSON on radiusprofile with secret fragment -> mismatch preserved, body never logged
        logs.length = 0;
        const secretToken = 'SEC98765';
        radiusResponder = () => ({ status: 200, body: `${secretToken}_x_secret` });
        snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.strictEqual(snap.aps.length, 1);
        assert.deepStrictEqual(snap.radiusMismatch, [{ controller: 'UDM Pro', profile: 'wifiradius' }]);
        assert.strictEqual(logs.length, 1);
        assert.match(logs[0], /radiusprofile: parse error$/);
        assert.doesNotMatch(logs[0], new RegExp(secretToken));
        assert.doesNotMatch(logs[0], /x_secret/);

        // 4) Network error on radiusprofile -> mismatch preserved, code logged
        logs.length = 0;
        radiusResponder = () => ({ err: Object.assign(new Error('socket hang up'), { code: 'ECONNRESET' }) });
        snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.deepStrictEqual(snap.radiusMismatch, [{ controller: 'UDM Pro', profile: 'wifiradius' }]);
        assert.match(logs[0], /radiusprofile: ECONNRESET$/);

        // 5) Unexpected payload without data array -> mismatch preserved, safe log only
        logs.length = 0;
        radiusResponder = () => ({ status: 200, body: { meta: { rc: 'error' } } });
        snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.deepStrictEqual(snap.radiusMismatch, [{ controller: 'UDM Pro', profile: 'wifiradius' }]);
        assert.match(logs[0], /radiusprofile: parse error$/);

        // 5b) radiusprofile never answers -> AP refresh does not wait for it, previous mismatch kept
        logs.length = 0;
        radiusResponder = () => ({ hang: true });
        snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.strictEqual(snap.aps.length, 1);
        assert.deepStrictEqual(snap.radiusMismatch, [{ controller: 'UDM Pro', profile: 'wifiradius' }]);
        assert.strictEqual(logs.length, 0);

        // 5c) radiusprofile answers after the APs are done -> stored when it arrives, not dropped
        radiusResponder = () => ({ delay: 50, body: { data: [{ name: 'late', accounting_enabled: true, auth_servers: [{ ip: '1.1.1.1', x_secret: 'A' }], acct_servers: [{ ip: '1.1.1.1', x_secret: 'B' }] }] } });
        snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.deepStrictEqual(snap.radiusMismatch, [{ controller: 'UDM Pro', profile: 'wifiradius' }]);
        await new Promise(r => setTimeout(r, 100));
        assert.deepStrictEqual((await getSnapshot()).radiusMismatch, [{ controller: 'UDM Pro', profile: 'late' }]);

        // 6) Fixed secrets on radiusprofile -> mismatch clears
        logs.length = 0;
        radiusResponder = () => ({ body: { data: [{ name: 'wifiradius', accounting_enabled: true, auth_servers: [{ ip: '1.1.1.1', x_secret: 'A' }], acct_servers: [{ ip: '1.1.1.1', x_secret: 'A' }] }] } });
        snap = await refreshAll();
        assert.deepStrictEqual(snap.radiusMismatch, []);
        assert.strictEqual(logs.length, 0);

        // 7) Malformed JSON on general get() path (/v1/info) -> parse error never leaks body snippet
        logs.length = 0;
        infoResponder = () => ({ status: 200, body: `${secretToken}_x_secret` });
        await refreshAll();
        assert.strictEqual(logs.length, 1);
        assert.doesNotMatch(logs[0], new RegExp(secretToken));
        assert.doesNotMatch(logs[0], /x_secret/);

        // 8) Clients fetch failure (HTTP 500) -> keep previous clientsByMac while under 5 min, drop once expired; successful load refreshes list/timestamp
        const origNow = Date.now;
        try {
            infoResponder = () => ({ body: { applicationVersion: '9.0.0' } });
            radiusResponder = () => ({ body: { data: [] } });
            const oneClient = () => ({ body: { data: [{ macAddress: 'aa:bb:cc:dd:ee:ff', name: 'laptop', ipAddress: '10.0.1.5', connectedAt: '2026-12-08T00:00:00Z', uplinkDeviceId: 'ap1' }], totalCount: 1 } });
            clientsResponder = oneClient;
            snap = await refreshAll();
            assert.strictEqual(snap.controllers[0].ok, true);
            assert.strictEqual(snap.controllers[0].clientsOk, true);
            assert.strictEqual(snap.clientsByMac.get('AA-BB-CC-DD-EE-FF')?.ap?.id, 'ap1');

            logs.length = 0;
            clientsResponder = () => ({ status: 500, body: 'err' });
            snap = await refreshAll();
            assert.strictEqual(snap.controllers[0].ok, true);
            assert.strictEqual(snap.controllers[0].clientsOk, true);
            assert.strictEqual(snap.clientsByMac.get('AA-BB-CC-DD-EE-FF')?.ap?.id, 'ap1');
            assert.strictEqual(logs.length, 1);
            assert.match(logs[0], /clients:.*HTTP 500/);

            // Once last successful clients load is older than 5 minutes, kept list expires
            const later = origNow() + 5 * 60 * 1000 + 1000;
            Date.now = () => later;
            logs.length = 0;
            snap = await refreshAll();
            assert.strictEqual(snap.controllers[0].ok, true);
            assert.strictEqual(snap.controllers[0].clientsOk, false);
            assert.strictEqual(snap.clientsByMac.has('AA-BB-CC-DD-EE-FF'), false);
            assert.strictEqual(snap.clientsByMac.size, 0);
            assert.strictEqual(logs.length, 1);
            assert.match(logs[0], /clients:.*HTTP 500/);

            // Successful load restores list and refreshes timestamp, so an immediate failure keeps it again
            clientsResponder = oneClient;
            snap = await refreshAll();
            assert.strictEqual(snap.controllers[0].clientsOk, true);
            assert.strictEqual(snap.clientsByMac.get('AA-BB-CC-DD-EE-FF')?.ap?.id, 'ap1');

            clientsResponder = () => ({ status: 500, body: 'err' });
            snap = await refreshAll();
            assert.strictEqual(snap.controllers[0].clientsOk, true);
            assert.strictEqual(snap.clientsByMac.get('AA-BB-CC-DD-EE-FF')?.ap?.id, 'ap1');

            logs.length = 0;
            clientsResponder = () => ({ body: { data: [], totalCount: 0 } });
            snap = await refreshAll();
            assert.strictEqual(snap.controllers[0].clientsOk, true);
            assert.strictEqual(snap.clientsByMac.size, 0);
            assert.strictEqual(logs.length, 0);
        } finally {
            Date.now = origNow;
        }

        // 9) stat/sta maps essid onto clients; HTTP 500 -> refresh ok, clients keep ssid null, log line has no body
        infoResponder = () => ({ body: { applicationVersion: '9.0.0' } });
        radiusResponder = () => ({ body: { data: [] } });
        clientsResponder = () => ({ body: { data: [
            { macAddress: 'aa:bb:cc:dd:ee:01', name: 'laptop', ipAddress: '10.0.1.1', connectedAt: '2026-12-08T00:00:00Z', uplinkDeviceId: 'ap1' },
            { macAddress: 'aa:bb:cc:dd:ee:02', name: 'tablet', ipAddress: '10.0.1.2', connectedAt: '2026-12-08T00:00:00Z', uplinkDeviceId: 'ap1' },
        ], totalCount: 2 } });
        staResponder = () => ({ body: { data: [
            { mac: 'aa:bb:cc:dd:ee:01', essid: 'YS-Auth-WIFI-2025' },
        ] } });
        logs.length = 0;
        snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.strictEqual(snap.controllers[0].clientsOk, true);
        assert.strictEqual(snap.clientsByMac.get('AA-BB-CC-DD-EE-01')?.ssid, 'YS-Auth-WIFI-2025');
        assert.strictEqual(snap.clientsByMac.get('AA-BB-CC-DD-EE-02')?.ssid, null);
        assert.strictEqual(logs.length, 0);

        logs.length = 0;
        staResponder = () => ({ status: 500, body: 'SENSITIVE_STA_BODY_12345' });
        snap = await refreshAll();
        assert.strictEqual(snap.controllers[0].ok, true);
        assert.strictEqual(snap.controllers[0].clientsOk, true);
        assert.strictEqual(snap.clientsByMac.get('AA-BB-CC-DD-EE-01')?.ssid, null);
        assert.strictEqual(snap.clientsByMac.get('AA-BB-CC-DD-EE-02')?.ssid, null);
        assert.strictEqual(logs.length, 1);
        assert.match(logs[0], /stat\/sta: 500$/);
        assert.doesNotMatch(logs[0], /SENSITIVE_STA_BODY_12345/);
    } finally {
        https.get = origGet;
        console.error = origError;
    }

    console.log('ok: unifi matching rules + pagination + radiusprofile error handling');
})().catch(e => { console.error(e); process.exit(1); });
