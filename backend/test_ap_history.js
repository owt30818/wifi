// Self-check for services/apHistory.js row building. Run: node test_ap_history.js (needs backend deps, no DB connection)
const assert = require('assert');
const { rowsFor, bucketOf } = require('./services/apHistory');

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

console.log('ok: ap history rows');
