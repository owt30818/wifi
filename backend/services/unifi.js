/**
 * UniFi Network Integration API (official, local, read-only GETs).
 * Plan: docs/UNIFI_INTEGRATION_PLAN.md. Spec checked against Network API 11.1.61.
 *
 * Controllers come from .env (UNIFI_UDM_*, UNIFI_OS_SERVER_*). A controller with an
 * empty URL or API key is skipped, so the portal behaves exactly as before.
 */
const https = require('https');
const fs = require('fs');
const net = require('net');
const { X509Certificate } = require('crypto');

const CONTROLLERS = [
    { key: 'udm', label: 'UDM Pro', prefix: 'UNIFI_UDM' },
    { key: 'os-server', label: 'UniFi OS Server', prefix: 'UNIFI_OS_SERVER' },
];

const timeoutMs = () => parseInt(process.env.UNIFI_TIMEOUT_MS, 10) || 5000;
const cacheMs = () => (parseInt(process.env.UNIFI_CACHE_SEC, 10) || 60) * 1000;
// Keep the last successful clients list across brief fetch failures, then drop it so stale devices expire.
const CLIENTS_STALE_MS = 5 * 60 * 1000;

// AA-BB-CC-DD-EE-FF, or null
const normalizeMac = (mac) => {
    const hex = String(mac || '').replace(/[^a-fA-F0-9]/g, '').toUpperCase();
    return hex.length === 12 ? hex.match(/../g).join('-') : null;
};

// Portal access_points.mac_address holds the BSSID, which on U6 LR is the device MAC + 2.
const macPlus = (mac, n) => {
    const hex = (parseInt(mac.replace(/-/g, ''), 16) + n).toString(16).toUpperCase().padStart(12, '0');
    return hex.slice(-12).match(/../g).join('-');
};

// The UniFi name wins, so renames in UniFi show up in the portal. The portal name is used only
// for APs UniFi does not know (or while the controller is unreachable and has never answered).
const displayName = (portalName, unifiName, ip) =>
    unifiName || portalName || `Unknown AP (${ip})`;

// IP -> AP. An ONLINE AP wins over a stale entry: offline APs keep their last IP.
const buildIpIndex = (aps) => {
    const index = new Map();
    for (const ap of aps) {
        if (!ap.ip) continue;
        const prev = index.get(ap.ip);
        if (prev) {
            console.warn(`[UniFi] duplicate IP ${ap.ip}: ${prev.name} (${prev.state}) / ${ap.name} (${ap.state})`);
            if (prev.state === 'ONLINE' || ap.state !== 'ONLINE') continue;
        }
        index.set(ap.ip, ap);
    }
    return index;
};

// Find the UniFi AP for a portal access_points row: current IP first, then MAC (device MAC or BSSID +2).
const matchPortalAp = (row, ipIndex, aps) => {
    if (row.nas_ip_address && ipIndex.has(row.nas_ip_address)) return ipIndex.get(row.nas_ip_address);
    const mac = normalizeMac(row.mac_address);
    if (!mac) return null;
    return aps.find(ap => ap.mac && (ap.mac === mac || macPlus(ap.mac, 2) === mac)) || null;
};

// offset/limit pagination (limit defaults to 25, max 200). Advances by what the server
// actually returned, so a smaller server-side cap never skips items.
const collectPages = async (fetchPage) => {
    const items = [];
    for (let offset = 0; ;) {
        const page = await fetchPage(offset);
        const data = page.data || [];
        items.push(...data);
        offset += data.length;
        if (!data.length || items.length >= (page.totalCount ?? items.length)) return items;
    }
};

// The site does not use 2.4GHz, so its radios are left out everywhere (AP page, troubleshoot, diagnosis).
// ponytail: fixed list; make it a setting if a band comes back into use
const HIDDEN_BANDS_GHZ = [2.4];

// Merge per-radio config (device detail) with per-radio stats (statistics/latest) by band.
const buildMetrics = (stats, detail) => {
    if (!stats && !detail) return null;
    const bands = new Map();
    for (const r of (detail?.interfaces?.radios || [])) {
        bands.set(r.frequencyGHz, { frequencyGHz: r.frequencyGHz, channel: r.channel ?? null, channelWidthMHz: r.channelWidthMHz ?? null, wlanStandard: r.wlanStandard || null, txPowerMode: r.txPowerMode || null });
    }
    for (const r of (stats?.interfaces?.radios || [])) {
        bands.set(r.frequencyGHz, { ...(bands.get(r.frequencyGHz) || { frequencyGHz: r.frequencyGHz }), txRetriesPct: r.txRetriesPct ?? null });
    }
    return {
        uptimeSec: stats?.uptimeSec ?? null,
        lastHeartbeatAt: stats?.lastHeartbeatAt || null,
        cpuPct: stats?.cpuUtilizationPct ?? null,
        memPct: stats?.memoryUtilizationPct ?? null,
        uplinkRxBps: stats?.uplink?.rxRateBps ?? null,
        uplinkTxBps: stats?.uplink?.txRateBps ?? null,
        radios: [...bands.values()]
            .filter(r => !HIDDEN_BANDS_GHZ.includes(r.frequencyGHz))
            .sort((a, b) => a.frequencyGHz - b.frequencyGHz),
    };
};

// RADIUS profiles whose accounting server secret differs from the auth server secret on the same IP.
// FreeRADIUS then drops every Accounting-Request ("invalid Request Authenticator") while auth keeps working,
// so radacct silently stops. Only profile names leave here: secrets are never kept, returned or logged.
const acctSecretMismatches = (profiles) => (profiles || [])
    .filter(p => p.accounting_enabled !== false && (p.acct_servers || []).some(a => {
        const auth = (p.auth_servers || []).find(s => s.ip === a.ip);
        return auth && auth.x_secret !== a.x_secret;
    }))
    .map(p => p.name);

const describeError = (err) => {
    if (err.status === 401 || err.status === 403) return 'API 키 오류';
    if (err.code === 'ETIMEDOUT' || err.code === 'ECONNREFUSED' || err.code === 'EHOSTUNREACH' || err.code === 'ENOTFOUND') return '연결 불가';
    if (/certificate|self.signed|altname/i.test(err.message || '') || /CERT|SELF_SIGNED/.test(err.code || '')) return '인증서 오류';
    return err.status ? `HTTP ${err.status}` : '연결 불가';
};

const makeClient = ({ key, label, prefix }) => {
    const baseUrl = (process.env[`${prefix}_URL`] || '').replace(/\/+$/, '');
    const apiKey = process.env[`${prefix}_API_KEY`] || '';
    if (!baseUrl || !apiKey) return null;

    const agentOptions = { keepAlive: true };
    const caPath = process.env[`${prefix}_CA_CERT`];
    if (caPath) {
        const pem = fs.readFileSync(caPath);
        agentOptions.ca = pem;
        // Self-signed UniFi certs name "unifi.local", not the IP we connect to. Only when the URL is an IP,
        // verify against the pinned cert's own name (SAN DNS, else CN). A hostname URL is verified as usual.
        if (net.isIP(new URL(baseUrl).hostname)) {
            const cert = new X509Certificate(pem);
            const name = ((cert.subjectAltName || '').match(/DNS:([^,\s]+)/) || [])[1]
                || ((cert.subject || '').match(/CN=([^\n,]+)/) || [])[1];
            if (name) agentOptions.servername = name.trim();
        }
    }
    const agent = new https.Agent(agentOptions);

    // root: the official Integration API by default; '/proxy/network' for the classic API (same key, read-only GET).
    const get = (path, root = '/proxy/network/integration') => new Promise((resolve, reject) => {
        const req = https.get(`${baseUrl}${root}${path}`, {
            agent,
            headers: { 'X-API-Key': apiKey, Accept: 'application/json' },
            timeout: timeoutMs(),
        }, (res) => {
            res.setEncoding('utf8'); // AP/site names can be Korean; don't split multi-byte chars across chunks
            let body = '';
            res.on('data', c => { body += c; });
            res.on('error', reject);
            res.on('end', () => {
                if (res.statusCode === 200) {
                    try { return resolve(JSON.parse(body)); } catch (_) { return reject(new Error(`GET ${path} -> parse error`)); }
                }
                const err = new Error(`GET ${path} -> HTTP ${res.statusCode}`);
                err.status = res.statusCode;
                reject(err);
            });
        });
        req.on('timeout', () => { const e = new Error(`GET ${path} timeout`); e.code = 'ETIMEDOUT'; req.destroy(e); });
        req.on('error', reject);
    });

    const getAll = (path) => {
        const sep = path.includes('?') ? '&' : '?';
        return collectPages(offset => get(`${path}${sep}limit=200&offset=${offset}`));
    };

    const fetchAps = async (onRadius = () => {}) => {
        const info = await get('/v1/info');
        const wantedSite = process.env[`${prefix}_SITE`];
        const sites = (await getAll('/v1/sites')).filter(s => !wantedSite || s.name === wantedSite || s.internalReference === wantedSite);
        const aps = [];
        const clients = [];
        let clientsErr = false;
        const radiusChecks = [];
        let radiusErr = null;
        const fetches = [];
        const ssidByMac = new Map();
        for (const site of sites) {
            // The official API has no RADIUS profiles or per-client SSID; the classic one does.
            if (site.internalReference) {
                const ref = encodeURIComponent(site.internalReference);
                radiusChecks.push(get(`/api/s/${ref}/rest/radiusprofile`, '/proxy/network')
                    .then(r => {
                        if (!Array.isArray(r?.data)) throw new Error('unexpected radiusprofile payload');
                        return acctSecretMismatches(r.data);
                    })
                    .catch(err => { radiusErr = radiusErr || err; return []; })); // handled now: AP fetches below may still throw
                fetches.push(get(`/api/s/${ref}/stat/sta`, '/proxy/network')
                    .then(r => {
                        if (!Array.isArray(r?.data)) throw new Error('unexpected stat/sta payload');
                        for (const c of r.data) {
                            const mac = normalizeMac(c.mac);
                            if (mac && typeof c.essid === 'string' && c.essid) ssidByMac.set(mac, c.essid);
                        }
                    })
                    .catch(err => console.error(`[UniFi] ${label} stat/sta: ${err.status || err.code || 'parse error'}`)));
            }
            // Wireless clients and the AP they are attached to (uplinkDeviceId). SSID is attached from stat/sta above.
            fetches.push(getAll(`/v1/sites/${site.id}/clients?filter=${encodeURIComponent("type.eq('WIRELESS')")}`)
                .then(list => {
                    for (const c of list) {
                        const mac = normalizeMac(c.macAddress);
                        if (mac) clients.push({ mac, name: c.name || null, ip: c.ipAddress || null, connectedAt: c.connectedAt || null, apId: c.uplinkDeviceId || null, ssid: null });
                    }
                })
                .catch(err => { clientsErr = true; console.error(`[UniFi] ${label} clients: ${err.message}`); }));
            const devices = await getAll(`/v1/sites/${site.id}/devices?filter=${encodeURIComponent("features.contains('accessPoint')")}`);
            for (const d of devices) {
                if (!(d.features || []).includes('accessPoint')) continue; // the UDM Pro lists itself too
                aps.push({
                    controller: key,
                    controllerLabel: label,
                    site: site.name,
                    id: d.id,
                    name: d.name,
                    model: d.model,
                    mac: normalizeMac(d.macAddress),
                    ip: d.ipAddress || null,
                    state: d.state,
                    firmwareVersion: d.firmwareVersion || null,
                    firmwareUpdatable: d.firmwareUpdatable === true,
                    metrics: null,
                });
                // Per-AP stats + radio config. One AP failing (e.g. offline) must not fail the whole list.
                const ap = aps[aps.length - 1];
                const base = `/v1/sites/${site.id}/devices/${d.id}`;
                fetches.push(Promise.all([get(`${base}/statistics/latest`).catch(() => null), get(base).catch(() => null)])
                    .then(([stats, detail]) => { ap.metrics = buildMetrics(stats, detail); }));
            }
        }
        // Not awaited with the APs: a slow classic API must not delay the AP list or push it past the refresh
        // deadline. Whenever it answers (even after this refresh) onRadius stores it; a failure keeps the previous one.
        Promise.all(radiusChecks).then(lists => {
            if (!radiusErr) return onRadius(lists.flat());
            console.error(`[UniFi] ${label} radiusprofile: ${radiusErr.status || radiusErr.code || 'parse error'}`);
        });
        await Promise.all(fetches);
        for (const c of clients) c.ssid = ssidByMac.get(c.mac) || null;
        const perAp = new Map();
        for (const c of clients) perAp.set(c.apId, (perAp.get(c.apId) || 0) + 1);
        for (const ap of aps) ap.clientCount = perAp.get(ap.id) || 0;
        return { version: info.applicationVersion, aps, clients: clientsErr ? null : clients };
    };

    return { key, label, fetchAps };
};

// Per-worker cache. ponytail: each cluster worker polls on its own (2 workers x 2 controllers per minute); move to the master or DB if workers grow.
let clients;
let clientsBuiltAt = 0;
const state = new Map(); // key -> { aps, clients, clientsAt, version, updatedAt, error, errorAt, inflight }

// Built once; rebuilt after the cache period while one has a config error (e.g. the CA file was missing at startup).
const getClients = () => {
    const retry = clients && clients.some(c => c.configError) && Date.now() - clientsBuiltAt > cacheMs();
    if (!clients || retry) {
        clientsBuiltAt = Date.now();
        clients = CONTROLLERS.map(c => {
            try { return makeClient(c); } catch (e) {
                console.error(`[UniFi] ${c.label} config error: ${e.message}`);
                const caMissing = e.code === 'ENOENT';
                return { key: c.key, label: c.label, configError: caMissing ? '인증서 파일 없음' : '설정 오류' };
            }
        }).filter(Boolean);
    }
    return clients;
};

// The socket timeout is per request and a refresh makes several, so also cap the whole refresh.
const withDeadline = (promise, ms) => {
    let timer;
    const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(Object.assign(new Error(`refresh exceeded ${ms}ms`), { code: 'ETIMEDOUT' })), ms);
    });
    return Promise.race([promise, deadline]).finally(() => clearTimeout(timer));
};

const refresh = (client) => {
    const s = state.get(client.key) || {};
    state.set(client.key, s);
    if (s.inflight) return s.inflight;
    s.inflight = withDeadline(client.fetchAps(mismatch => { s.radiusMismatch = mismatch; }), timeoutMs() * 2)
        .then(({ version, aps, clients }) => {
            const now = Date.now();
            const keepClients = s.clients && s.clientsAt != null && now - s.clientsAt < CLIENTS_STALE_MS;
            Object.assign(s, {
                aps,
                clients: clients ?? (keepClients ? s.clients : null),
                clientsAt: clients ? now : s.clientsAt,
                version,
                updatedAt: new Date(now),
                error: null,
            });
        })
        .catch(err => {
            s.error = describeError(err);
            s.errorAt = new Date();
            console.error(`[UniFi] ${client.label}: ${err.message}`);
        })
        .finally(() => { s.inflight = null; });
    return s.inflight;
};

/**
 * Snapshot of all configured controllers. Serves the cached data right away and refreshes
 * in the background once stale; only the very first call waits (bounded by the timeout).
 */
const getSnapshot = async () => {
    const list = getClients();
    const waits = [];
    for (const client of list) {
        if (client.configError) continue;
        const s = state.get(client.key);
        const lastTry = s && Math.max(s.updatedAt?.getTime() || 0, s.errorAt?.getTime() || 0);
        if (!s || !lastTry) waits.push(refresh(client));
        else if (Date.now() - lastTry > cacheMs()) refresh(client);
    }
    await Promise.all(waits);

    const controllers = list.map(c => {
        const s = state.get(c.key) || {};
        return {
            key: c.key,
            label: c.label,
            ok: !c.configError && !s.error && !!s.updatedAt,
            clientsOk: Array.isArray(s.clients),
            error: c.configError || s.error || null,
            version: s.version || null,
            updatedAt: s.updatedAt || null,
            apCount: (s.aps || []).length,
        };
    });
    const aps = list.flatMap(c => (state.get(c.key) || {}).aps || []);
    // MAC -> { client, ap }. The same MAC on two controllers keeps the first one found.
    const clientsByMac = new Map();
    for (const c of list) {
        const st = state.get(c.key) || {};
        const apById = new Map((st.aps || []).map(ap => [ap.id, ap]));
        for (const cl of st.clients || []) if (!clientsByMac.has(cl.mac)) clientsByMac.set(cl.mac, { ...cl, ap: apById.get(cl.apId) || null });
    }
    const radiusMismatch = list.flatMap(c => ((state.get(c.key) || {}).radiusMismatch || []).map(profile => ({ controller: c.label, profile })));
    return { enabled: list.length > 0, controllers, aps, ipIndex: buildIpIndex(aps), clientsByMac, radiusMismatch };
};

// Force a fresh fetch from every controller (used by the 5-minute history recorder).
const refreshAll = async () => {
    await Promise.all(getClients().filter(c => !c.configError).map(refresh));
    return getSnapshot();
};

const isConfigured = () => getClients().length > 0;

module.exports = { getSnapshot, refreshAll, isConfigured, displayName, matchPortalAp, buildIpIndex, normalizeMac, macPlus, collectPages, buildMetrics, acctSecretMismatches };
