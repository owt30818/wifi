// Self-check for services/diagnose.js. Run: node test_troubleshoot.js (no DB or controller needed)
const assert = require('assert');
const { diagnose, findAcctGaps } = require('./services/diagnose');
const { acctSecretMismatches } = require('./services/unifi');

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

// Accounting gap: AP with clients but no radacct row by NAS IP or BSSID (= AP MAC + 2) -> flagged
const uapA = { id: 'a', name: 'LR-A', ip: '10.0.0.1', mac: 'D0-21-F9-6A-00-01' };
const uapB = { id: 'b', name: 'LR-B', ip: '10.0.0.2', mac: 'D0-21-F9-6A-00-11' };
const uapC = { id: 'c', name: 'LR-C', ip: '10.0.0.3', mac: 'D0-21-F9-6A-00-21' };
const busy = [{ ap_id: 'a', clients: 3 }, { ap_id: 'b', clients: '5' }, { ap_id: 'c', clients: 1 }, { ap_id: 'gone', clients: 9 }];
const acct = [{ nasipaddress: '10.0.0.1', bssid: 'X', recent: 1 }, { nasipaddress: '9.9.9.9', bssid: 'D0-21-F9-6A-00-13', recent: '1' }];
assert.deepStrictEqual(findAcctGaps(busy, acct, [uapA, uapB, uapC]).map(g => [g.name, g.clients]), [['LR-C', 1]]);
// Old open session on C (no interim updates): counts only while that device is still connected to C
const openOnC = [...acct, { nasipaddress: '10.0.0.3', bssid: null, mac: 'aa:bb:cc:dd:ee:ff', recent: 0 }];
assert.deepStrictEqual(findAcctGaps(busy, openOnC, [uapA, uapB, uapC], new Map([['AA-BB-CC-DD-EE-FF', uapC]])), []);
assert.deepStrictEqual(findAcctGaps(busy, openOnC, [uapA, uapB, uapC], new Map([['AA-BB-CC-DD-EE-FF', uapA]])).map(g => g.name), ['LR-C']);
assert.deepStrictEqual(findAcctGaps(busy, openOnC, [uapA, uapB, uapC], new Map()).map(g => g.name), ['LR-C']);
// Same for open session matched by BSSID (= AP MAC + 2)
const openOnCByBssid = [...acct, { nasipaddress: '9.9.9.9', bssid: 'd0:21:f9:6a:00:23', mac: 'aa:bb:cc:dd:ee:ff', recent: 0 }];
assert.deepStrictEqual(findAcctGaps(busy, openOnCByBssid, [uapA, uapB, uapC], new Map([['AA-BB-CC-DD-EE-FF', uapC]])), []);
assert.deepStrictEqual(findAcctGaps(busy, openOnCByBssid, [uapA, uapB, uapC], new Map([['AA-BB-CC-DD-EE-FF', uapA]])).map(g => g.name), ['LR-C']);
assert.match(texts({ unifiClient: { ap: ap() }, acctMissing: true }), /세션 기록\(accounting\)이 없습니다/);
assert.doesNotMatch(texts({ unifiClient: { ap: ap() } }), /accounting/);

// RADIUS profile: acct secret != auth secret on the same server -> profile name only (never the secret)
const srv = (ip, x_secret) => ({ ip, port: 1812, x_secret });
const mism = acctSecretMismatches([
    { name: 'ok', accounting_enabled: true, auth_servers: [srv('1.1.1.1', 'a')], acct_servers: [srv('1.1.1.1', 'a')] },
    { name: 'bad', accounting_enabled: true, auth_servers: [srv('1.1.1.1', 'a')], acct_servers: [srv('1.1.1.1', 'b')] },
    { name: 'off', accounting_enabled: false, auth_servers: [srv('1.1.1.1', 'a')], acct_servers: [srv('1.1.1.1', 'b')] },
    { name: 'other-host', accounting_enabled: true, auth_servers: [srv('1.1.1.1', 'a')], acct_servers: [srv('2.2.2.2', 'b')] },
    { name: 'Default', auth_servers: [srv(undefined, 'a')], acct_servers: [] },
]);
assert.deepStrictEqual(mism, ['bad']);

console.log('ok: troubleshoot diagnosis rules');
