/**
 * Rule-based first answer to "인터넷이 끊겨요 / 느려요" for one device.
 * Pure function over data the troubleshoot route collects; covered by test_troubleshoot.js.
 *
 * Levels: error (fix this first), warn (likely cause), info (context), ok (healthy).
 */

// ponytail: fixed thresholds, same values as the AP page WARN constants; move to settings if operators tune them
const LIMITS = { retriesPct: 15, cpuPct: 80, memPct: 90, rebootSec: 3600, rejectWindowMs: 24 * 3600 * 1000, staleSessionMs: 24 * 3600 * 1000, acctWindowHours: 6, clockSkewDays: 1 };
const { normalizeMac, macPlus } = require('./unifi');

const hhmm = (t) => new Date(t).toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Seoul' });
// 5 -> "5분", 90 -> "1시간", 145314 -> "100일"
const since = (t, now) => {
    const min = Math.max(0, Math.round((now - new Date(t).getTime()) / 60000));
    if (min < 60) return `${min}분`;
    if (min < 1440) return `${Math.floor(min / 60)}시간`;
    return `${Math.floor(min / 1440)}일`;
};

const diagnoseAp = (ap, now) => {
    const out = [];
    if (!ap) return out;
    if (ap.state !== 'ONLINE') {
        out.push({ level: 'error', text: `연결된 AP ${ap.name}가 ${ap.state} 상태입니다. AP 전원·케이블을 확인하세요.` });
        return out;
    }
    const m = ap.metrics || {};
    if (m.uptimeSec != null && m.uptimeSec < LIMITS.rebootSec) {
        out.push({ level: 'warn', text: `AP ${ap.name}가 ${Math.round(m.uptimeSec / 60)}분 전에 재부팅되었습니다. 그 시각에 접속이 끊겼을 수 있습니다.` });
    }
    for (const r of m.radios || []) {
        if (r.txRetriesPct != null && r.txRetriesPct >= LIMITS.retriesPct) {
            out.push({ level: 'warn', text: `AP ${ap.name}의 ${r.frequencyGHz}GHz 재전송률이 ${r.txRetriesPct}%로 높습니다. 간섭이나 약한 신호로 느려질 수 있습니다.` });
        }
    }
    if (m.cpuPct != null && m.cpuPct >= LIMITS.cpuPct) out.push({ level: 'warn', text: `AP ${ap.name}의 CPU 사용률이 ${m.cpuPct}%로 높습니다.` });
    if (m.memPct != null && m.memPct >= LIMITS.memPct) out.push({ level: 'warn', text: `AP ${ap.name}의 메모리 사용률이 ${m.memPct}%로 높습니다.` });
    return out;
};

/**
 * @param d.device       managed_devices row or null
 * @param d.blocked      true when radcheck has Auth-Type := Reject or status is blocked
 * @param d.hasRadcheck  any radcheck row for the MAC
 * @param d.session      active radacct session or null ({ ap_name, ssid, ip_address, start_time })
 * @param d.lastSession  latest finished radacct session or null ({ stop_time, terminate_cause })
 * @param d.auths        recent radpostauth rows, newest first ({ reply, authdate })
 * @param d.unifiClient  UniFi wireless client or null ({ ap, connectedAt })
 * @param d.unifiEnabled UniFi integration configured and answered at least once
 * @param d.sessionAp    UniFi AP matched from the RADIUS session NAS IP, or null
 * @param d.acctMissing  true when that AP is in findAcctGaps (no radacct rows lately)
 */
const diagnose = (d, now = Date.now()) => {
    const out = [];

    if (!d.device && !d.hasRadcheck) {
        out.push({ level: 'error', text: '포털에 등록되지 않은 기기입니다. RADIUS 인증이 거부되므로 먼저 기기를 등록해야 합니다.' });
    } else if (d.blocked) {
        out.push({ level: 'error', text: '차단된 기기입니다. 단말기 관리에서 허용으로 바꿔야 접속할 수 있습니다.' });
    }
    if (d.device?.allowed_ssids) out.push({ level: 'info', text: `허용 SSID가 제한되어 있습니다: ${d.device.allowed_ssids}. 다른 SSID로는 인증이 거부됩니다.` });

    const recent = (d.auths || []).filter(a => now - new Date(a.authdate).getTime() < LIMITS.rejectWindowMs);
    const rejects = recent.filter(a => a.reply === 'Access-Reject');
    if (rejects.length > 0) {
        const lastAccept = recent.find(a => a.reply === 'Access-Accept');
        const resolved = lastAccept && new Date(lastAccept.authdate) > new Date(rejects[0].authdate);
        out.push({
            level: resolved ? 'info' : 'warn',
            text: `최근 24시간 인증 거부 ${rejects.length}회${rejects.length >= (d.auths || []).length ? ' 이상' : ''} (마지막 ${hhmm(rejects[0].authdate)})${resolved ? ', 이후 인증 성공' : ''}.`,
        });
    }

    if (d.session) {
        out.push({ level: 'ok', text: `RADIUS 접속 중: ${d.session.ap_name || 'AP 미확인'} · SSID ${d.session.ssid || '-'} · IP ${d.session.ip_address || '-'} · ${since(d.session.start_time, now)} 전부터.` });
        // A session open for days usually means the Acct-Stop never arrived, not a days-long connection.
        if (now - new Date(d.session.start_time).getTime() > LIMITS.staleSessionMs) {
            const actual = d.unifiClient?.connectedAt ? ` UniFi 기준 실제 연결은 ${since(d.unifiClient.connectedAt, now)} 전부터입니다.` : '';
            out.push({ level: 'info', text: `이 RADIUS 세션은 ${since(d.session.start_time, now)}째 열려 있습니다. 접속 종료 기록이 빠졌을 수 있습니다.${actual}` });
        }
    } else if (d.unifiClient) {
        out.push({ level: 'info', text: `UniFi에는 ${d.unifiClient.ap?.name || '알 수 없는 AP'}에 연결되어 있지만 RADIUS 세션이 없습니다. RADIUS를 쓰지 않는 SSID에 접속했거나 인증이 진행 중일 수 있습니다.` });
    } else {
        const last = d.lastSession?.stop_time ? ` 마지막 접속 종료 ${hhmm(d.lastSession.stop_time)}${d.lastSession.terminate_cause ? ` (${d.lastSession.terminate_cause})` : ''}.` : '';
        out.push({ level: 'warn', text: `지금 WiFi에 연결되어 있지 않습니다.${last}` });
    }

    if (d.unifiClient && d.session && d.sessionAp && d.unifiClient.ap && d.unifiClient.ap.id !== d.sessionAp.id) {
        out.push({ level: 'info', text: `RADIUS 기록상 AP(${d.sessionAp.name})와 UniFi가 보는 AP(${d.unifiClient.ap.name})가 다릅니다. 기기가 AP 사이를 옮겨 다니는 중일 수 있습니다.` });
    }

    const ap = d.unifiClient?.ap || d.sessionAp;
    out.push(...diagnoseAp(ap, now));
    if (ap && d.acctMissing) {
        out.push({ level: 'info', text: `AP ${ap.name}는 최근 ${LIMITS.acctWindowHours}시간 접속자가 있었지만 RADIUS 세션 기록(accounting)이 없습니다. 세션이 비어 보여도 인증은 정상일 수 있습니다 (운영 가이드 'accounting 누락').` });
    }

    if (!d.unifiEnabled) out.push({ level: 'info', text: 'UniFi 연동이 꺼져 있거나 연결되지 않아 AP 상태는 확인하지 못했습니다.' });

    if (!out.some(o => o.level === 'error' || o.level === 'warn')) {
        out.push({ level: 'ok', text: '포털·인증·AP에서 이상 징후를 찾지 못했습니다. 기기 쪽(신호 세기, WiFi 재연결, 기기 설정)을 확인하세요. 신호 세기는 UniFi 화면에서 볼 수 있습니다.' });
    }
    const rank = { error: 0, warn: 1, info: 2, ok: 3 };
    return out.sort((a, b) => rank[a.level] - rank[b.level]);
};

const rowMatchesAp = (r, ap) => {
    if (!ap) return false;
    if (ap.ip && r.nasipaddress === ap.ip) return true;
    const bssid = normalizeMac(r.bssid);
    return !!(bssid && ap.mac && (bssid === ap.mac || bssid === macPlus(ap.mac, 2)));
};

/**
 * APs that had clients in the window but no radacct row was written for them (accounting lost).
 * Typical cause: the controller's RADIUS profile uses a different secret for accounting than for auth.
 * @param busy  ap_metrics_history rows { ap_id, clients } ONLINE with clients > 0 in the window
 * @param acct  radacct rows { nasipaddress, bssid, mac, recent }: stopped in the window or still open
 *              (bssid = calledstationid MAC part, mac = callingstationid, recent = started or stopped in the window)
 * @param aps   current UniFi APs (for IP and MAC); an AP UniFi no longer lists is skipped, not guessed
 * @param connected  Map of MAC -> current UniFi AP object (or null). Interim updates are off, so a device attached
 *              for days has only its old Acct-Start: an open session counts only while its device is still connected
 *              to the same AP the session was recorded on. An open session of a gone or roamed device is a lost
 *              Acct-Stop and must not hide the AP (LR-01 has some from August).
 * ponytail: non-accounting SSIDs are excluded by the caller (apHistory.accountingGaps keeps only APs with a client on an SSID seen in radacct in 30d, or with unknown ssid), so an AP drops off once those clients leave and a brand-new RADIUS SSID is ignored until its first accounting row.
 * ponytail: right after accounting breaks, a device still attached to the same AP from before hides it until it leaves or roams.
 */
const findAcctGaps = (busy, acct, aps, connected = new Map()) => {
    const live = acct.filter(r => Number(r.recent) || rowMatchesAp(r, connected.get(normalizeMac(r.mac))));
    const ips = new Set(live.map(r => r.nasipaddress).filter(Boolean));
    const macs = new Set(live.map(r => normalizeMac(r.bssid)).filter(Boolean));
    const byId = new Map(aps.map(ap => [ap.id, ap]));
    return busy
        .map(b => ({ b, ap: byId.get(b.ap_id) }))
        .filter(({ ap }) => ap && !(ap.ip && ips.has(ap.ip)) && !(ap.mac && (macs.has(ap.mac) || macs.has(macPlus(ap.mac, 2)))))
        .map(({ b, ap }) => ({ id: ap.id, name: ap.name, controller: ap.controllerLabel, ip: ap.ip, clients: Number(b.clients) }));
};

/**
 * NAS whose fresh radacct rows (inserted in the window) carry timestamps days in the past: the AP clock is off
 * (no NTP), FreeRADIUS stores its Event-Timestamp, so time-based queries and cleanup_db.js miss those rows.
 * @param acct  same rows as findAcctGaps plus age_h = hours from the row's latest timestamp to server NOW()
 * @param aps   current UniFi APs, only for the name
 * The newest row per NAS decides, so a NAS stops showing as soon as one correctly dated row arrives.
 */
const findClockSkew = (acct, aps) => {
    const minAge = new Map();
    for (const r of acct) {
        const age = Number(r.age_h);
        if (!Number(r.recent) || r.age_h == null || !Number.isFinite(age)) continue;
        minAge.set(r.nasipaddress, Math.min(age, minAge.get(r.nasipaddress) ?? Infinity));
    }
    const byIp = new Map(aps.filter(ap => ap.ip).map(ap => [ap.ip, ap]));
    return [...minAge]
        .filter(([, h]) => h >= LIMITS.clockSkewDays * 24)
        .map(([ip, h]) => ({ ip, name: byIp.get(ip)?.name || ip, controller: byIp.get(ip)?.controllerLabel || null, days: Math.floor(h / 24) }))
        .sort((a, b) => b.days - a.days);
};

module.exports = { diagnose, findAcctGaps, findClockSkew, LIMITS };
