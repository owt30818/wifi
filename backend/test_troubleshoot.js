// Self-check for services/diagnose.js. Run: node test_troubleshoot.js (no DB or controller needed)
const assert = require('assert');
const { diagnose } = require('./services/diagnose');

const now = Date.parse('2026-12-07T05:00:00Z');
const ago = (min) => new Date(now - min * 60000).toISOString();
const ap = (over = {}) => ({ id: 'a1', name: 'U6 LR-02', state: 'ONLINE', metrics: { uptimeSec: 9e5, cpuPct: 1, memPct: 36, radios: [{ frequencyGHz: 5, txRetriesPct: 4 }] }, ...over });
const base = { device: { status: 'allowed' }, blocked: false, hasRadcheck: true, session: null, lastSession: null, auths: [], unifiClient: null, unifiEnabled: true, sessionAp: null };
const levels = (d) => diagnose({ ...base, ...d }, now).map(o => o.level);
const texts = (d) => diagnose({ ...base, ...d }, now).map(o => o.text).join('\n');

// Unregistered device: error first
assert.strictEqual(levels({ device: null, hasRadcheck: false })[0], 'error');
assert.match(texts({ device: null, hasRadcheck: false }), /등록되지 않은/);

// Blocked device: error
assert.match(texts({ blocked: true }), /차단된 기기/);

// Healthy: connected, AP fine -> only ok/info, ends with the "no issue" hint
const healthy = { session: { ap_name: 'U6 LR-02', ssid: 'S', ip_address: '1.1.1.1', start_time: ago(30) }, unifiClient: { ap: ap() }, sessionAp: ap() };
assert.ok(!levels(healthy).some(l => l === 'error' || l === 'warn'));
assert.match(texts(healthy), /이상 징후를 찾지 못했습니다/);

// Recent rejects (unresolved) -> warn; reject then accept -> info
assert.ok(levels({ auths: [{ reply: 'Access-Reject', authdate: ago(5) }] }).includes('warn'));
const resolved = diagnose({ ...base, ...healthy, auths: [{ reply: 'Access-Accept', authdate: ago(2) }, { reply: 'Access-Reject', authdate: ago(5) }] }, now);
assert.ok(resolved.some(o => o.level === 'info' && /이후 인증 성공/.test(o.text)));
// Old rejects (> 24h) are ignored
assert.doesNotMatch(texts({ ...healthy, auths: [{ reply: 'Access-Reject', authdate: ago(26 * 60) }] }), /인증 거부/);

// Not connected anywhere -> warn with last stop time
assert.match(texts({ lastSession: { stop_time: ago(10), terminate_cause: 'Lost-Carrier' } }), /연결되어 있지 않습니다.*Lost-Carrier/);

// On UniFi but no RADIUS session -> info, not warn
assert.match(texts({ unifiClient: { ap: ap() } }), /RADIUS 세션이 없습니다/);

// AP problems surface as error/warn
assert.match(texts({ unifiClient: { ap: ap({ state: 'OFFLINE' }) } }), /OFFLINE 상태/);
assert.match(texts({ unifiClient: { ap: ap({ metrics: { uptimeSec: 600, radios: [] } }) } }), /10분 전에 재부팅/);
assert.match(texts({ unifiClient: { ap: ap({ metrics: { uptimeSec: 9e5, radios: [{ frequencyGHz: 5, txRetriesPct: 22 }] } }) } }), /재전송률이 22%/);

// A RADIUS session open for days is flagged as a missing Acct-Stop, with the UniFi connect time
const stale = texts({ session: { ap_name: 'X', start_time: ago(145314) }, unifiClient: { ap: ap(), connectedAt: ago(30) }, sessionAp: ap() });
assert.match(stale, /100일 전부터/);
assert.match(stale, /100일째 열려 있습니다.*30분 전부터/);
assert.doesNotMatch(texts(healthy), /째 열려 있습니다/);

// UniFi off -> says AP state was not checked
assert.match(texts({ unifiEnabled: false }), /UniFi 연동이 꺼져/);

// Ordering: errors before warns before info before ok
const order = { error: 0, warn: 1, info: 2, ok: 3 };
const lv = levels({ blocked: true, auths: [{ reply: 'Access-Reject', authdate: ago(1) }], unifiClient: { ap: ap() } });
assert.deepStrictEqual(lv, [...lv].sort((a, b) => order[a] - order[b]));

console.log('ok: troubleshoot diagnosis rules');
