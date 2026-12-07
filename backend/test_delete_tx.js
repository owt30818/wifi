// Self-check: device deletes are atomic (radcheck + managed_devices roll back together).
// Run: node test_delete_tx.js   (no DB needed; db and auth are stubbed)
const assert = require('assert');
const path = require('path');

const log = [];
let failOn = null;
const conn = {
    beginTransaction: async () => log.push('begin'),
    execute: async (sql) => {
        log.push(sql.split(' ').slice(0, 3).join(' '));
        if (failOn && sql.startsWith(failOn)) throw new Error('boom');
        return [[{ mac_address: 'AA-BB-CC-DD-EE-FF', user_id: null }]];
    },
    commit: async () => log.push('commit'),
    rollback: async () => log.push('rollback'),
    release: () => log.push('release'),
};
const stub = (rel, exports) => {
    const id = require.resolve(path.join(__dirname, rel));
    require.cache[id] = { id, filename: id, loaded: true, exports };
};
stub('db.js', { getConnection: async () => conn, execute: conn.execute });
stub('middleware/auth.js', { verifyToken: (q, s, n) => n(), isAdmin: (q, s, n) => n() });

const router = require('./routes/devices');
const handler = (method, p) => router.stack.find(l => l.route?.path === p && l.route.methods[method]).route.stack.at(-1).handle;
const call = async (method, p, req) => {
    const res = { code: 200, status(c) { this.code = c; return this; }, json(b) { this.body = b; return this; } };
    await handler(method, p)({ user: { username: 't', role: 'super_admin' }, params: {}, body: {}, ...req }, res);
    return res;
};

(async () => {
    console.log = () => {}; console.error = () => {};
    for (const [p, req] of [['/bulk', { body: { ids: [1] } }], ['/:id', { params: { id: 1 } }]]) {
        log.length = 0; failOn = 'DELETE FROM managed_devices';
        let res = await call('delete', p, req);
        assert.strictEqual(res.code, 500, p);
        assert.ok(log.includes('rollback') && !log.includes('commit') && log.at(-1) === 'release', `${p} rollback: ${log}`);

        log.length = 0; failOn = null;
        res = await call('delete', p, req);
        assert.strictEqual(res.code, 200, p);
        assert.ok(log.includes('commit') && !log.includes('rollback') && log.at(-1) === 'release', `${p} commit: ${log}`);
    }
    process.stdout.write('ok: delete routes commit/rollback atomically\n');
})().catch(e => { process.stdout.write(e.stack + '\n'); process.exit(1); });
