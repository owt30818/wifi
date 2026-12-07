// Self-check for services/unifi.js matching rules. Run: node test_unifi.js (no controller or DB needed)
const assert = require('assert');
const { displayName, matchPortalAp, buildIpIndex, normalizeMac, macPlus, collectPages, buildMetrics } = require('./services/unifi');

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
    console.log('ok: unifi matching rules + pagination');
})().catch(e => { console.error(e); process.exit(1); });
