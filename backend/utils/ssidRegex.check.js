// Self-check: node backend/utils/ssidRegex.check.js
const assert = require('assert');
const ssidRegex = require('./ssidRegex');

assert.strictEqual(ssidRegex('.*'), '(:\\.\\*)$');
assert.strictEqual(ssidRegex(' A.B , ,Home '), '(:A\\.B|:Home)$');
assert.strictEqual(ssidRegex(' , '), null);
assert.strictEqual(ssidRegex(null), null);

const any = new RegExp(ssidRegex('.*'));
assert.ok(!any.test('AA-BB-CC-DD-EE-FF:Office'), "'.*' must not match every SSID");
assert.ok(any.test('AA-BB-CC-DD-EE-FF:.*'));
const ab = new RegExp(ssidRegex('A.B'));
assert.ok(ab.test('AA-BB-CC-DD-EE-FF:A.B'));
assert.ok(!ab.test('AA-BB-CC-DD-EE-FF:AxB'), "'A.B' must not match 'AxB'");
console.log('ssidRegex ok');
