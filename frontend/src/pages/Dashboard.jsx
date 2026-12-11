import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import ApState from '../components/ApState';
import PixelIcon from '../components/PixelIcon';
import { formatDuration } from '../utils/format';

const Dashboard = () => {
    const [stats, setStats] = useState({ total_devices: 0, blocked_devices: 0, online_users: 0, ap_distribution: [] });
    const [radius, setRadius] = useState('unknown');
    const [recent, setRecent] = useState([]);
    const [unifi, setUnifi] = useState({ enabled: false, controllers: [], not_online: [], recent_reboots: [] });

    useEffect(() => {
        const load = () => {
            axios.get('/api/dashboard/stats').then(r => setStats(r.data)).catch(console.error);
            axios.get('/api/dashboard/status').then(r => setRadius(r.data.freeradius)).catch(console.error);
            axios.get('/api/dashboard/online-users', { params: { limit: 5, sortKey: 'start_time', sortDir: 'DESC' } })
                .then(r => setRecent(r.data.data)).catch(console.error);
            axios.get('/api/dashboard/unifi').then(r => setUnifi(r.data)).catch(console.error);
        };
        load();
        const interval = setInterval(load, 30000);
        return () => clearInterval(interval);
    }, []);

    const aps = stats.ap_distribution || [];
    const maxCount = Math.max(1, ...aps.map(a => a.count));
    const radiusOk = radius === 'active';
    const downControllers = unifi.controllers.filter(c => !c.ok);
    const noClientControllers = unifi.controllers.filter(c => c.ok && !c.clientsOk);
    const apIssues = [...unifi.not_online, ...(unifi.recent_reboots || [])];
    const hhmm = (t) => (t ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '없음');

    return (
        <div>
            <h1>대시보드</h1>

            <div className="glass-panel kpi-strip">
                <Link to="/online-users" className="kpi-item"><PixelIcon name="user" /><span><b>{stats.online_users}</b>명 접속 중</span></Link>
                <span className="kpi-item"><PixelIcon name="wifi" /><span><b>{aps.length}</b>대 AP 활성</span></span>
                <Link to="/devices" className="kpi-item"><PixelIcon name="device" /><span><b>{stats.total_devices}</b>대 등록</span></Link>
                <span className={`kpi-item${stats.blocked_devices > 0 ? ' text-danger' : ''}`}><PixelIcon name="block" /><span><b>{stats.blocked_devices}</b>대 차단</span></span>
                <span className="kpi-item">
                    <PixelIcon name="led" className={radiusOk ? 'text-success' : 'text-danger pixel-blink'} />
                    <span>FreeRADIUS <b className={radiusOk ? 'text-success' : 'text-danger'}>{radiusOk ? '정상' : '중지됨'}</b></span>
                </span>
                {unifi.controllers.some(c => c.updatedAt) && (
                    <Link to="/access-points" className={`kpi-item${apIssues.length > 0 ? ' text-danger' : ''}`}>
                        <PixelIcon name="alert" className={apIssues.length > 0 ? 'pixel-blink' : undefined} />
                        <span><b>{apIssues.length}</b>대 AP 이상</span>
                    </Link>
                )}
            </div>

            {downControllers.map(c => (
                <div key={c.key} className="alert-box alert-warning dashboard-alert">
                    <b>{c.label} 연결 실패</b> ({c.error}) · 마지막 갱신 {hhmm(c.updatedAt)}. AP 상태가 최신이 아닐 수 있습니다.
                </div>
            ))}

            {(unifi.radius_mismatch || []).map(p => (
                <div key={`${p.controller}-${p.profile}`} className="alert-box alert-warning dashboard-alert">
                    <b>{p.controller} RADIUS 프로필 {p.profile}</b>: 인증 secret과 accounting secret이 다릅니다. 이 프로필을 쓰는 AP의 세션 기록이 버려집니다.
                </div>
            ))}

            {(unifi.acct_missing || []).length > 0 && (
                <div className="alert-box alert-warning dashboard-alert">
                    <b>세션 기록 누락 의심 AP {unifi.acct_missing.length}대</b>: {unifi.acct_missing.map(a => a.name).join(', ')}.
                    {' '}최근 6시간 접속자가 있었지만 RADIUS 세션 기록(radacct)이 없습니다. 운영 가이드의 &apos;accounting 누락&apos;을 확인하세요.
                </div>
            )}

            {(unifi.acct_clock_skew || []).length > 0 && (
                <div className="alert-box alert-warning dashboard-alert">
                    <b>AP 시계 오차 {unifi.acct_clock_skew.length}대</b>: {unifi.acct_clock_skew.map(a => `${a.name} (${a.days}일)`).join(', ')}.
                    {' '}최근 들어온 세션 기록의 시각이 과거 날짜라 접속 기록 조회·정리에서 빠질 수 있습니다. AP/컨트롤러의 NTP 설정을 확인하세요 (운영 가이드 &apos;accounting 누락&apos;).
                </div>
            )}

            {noClientControllers.map(c => (
                <div key={`${c.key}-no-clients`} className="alert-box alert-info dashboard-alert">
                    <b>{c.label}</b>: 접속 기기 목록을 읽지 못해 세션 기록 누락 점검을 건너뛰는 중입니다.
                </div>
            ))}

            {apIssues.length > 0 && (
                <section className="glass-panel dashboard-alert alert-panel">
                    <header className="panel-header">
                        <h3 className="text-danger">AP {apIssues.length}대 확인 필요</h3>
                        <Link to="/access-points">AP 관리 →</Link>
                    </header>
                    <table className="glass-table">
                        <thead><tr><th>AP</th><th>상태</th><th>마지막 IP</th><th>컨트롤러</th></tr></thead>
                        <tbody>
                            {apIssues.map(ap => (
                                <tr key={ap.key}>
                                    <td>{ap.name} <span className="text-muted small">{ap.model}</span></td>
                                    <td>
                                        {ap.state === 'ONLINE'
                                            ? <span className="status-badge tag-warning">재부팅 {formatDuration(ap.uptimeSec)} 전</span>
                                            : <ApState state={ap.state} />}
                                    </td>
                                    <td className="mono">{ap.ip || '-'}</td>
                                    <td className="text-secondary">{ap.controller}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </section>
            )}

            <div className="dashboard-grid">
                <section className="glass-panel">
                    <header className="panel-header">
                        <h3>AP별 접속자</h3>
                        <Link to="/access-points">AP 관리 →</Link>
                    </header>
                    <table className="glass-table">
                        <thead><tr><th>AP</th><th className="num">접속자</th><th style={{ width: '40%' }}></th></tr></thead>
                        <tbody>
                            {aps.map(ap => (
                                <tr key={ap.name}>
                                    <td>
                                        {ap.name}
                                        {ap.name.startsWith('Unknown AP') && <div className="text-warning small">이름 미등록</div>}
                                    </td>
                                    <td className="num">{ap.count}</td>
                                    <td><div className="ratio-bar" style={{ width: `${(ap.count / maxCount) * 100}%` }} /></td>
                                </tr>
                            ))}
                            {aps.length === 0 && <tr><td colSpan="3" className="text-muted">접속 중인 AP가 없습니다</td></tr>}
                        </tbody>
                    </table>
                </section>

                <section className="glass-panel">
                    <header className="panel-header">
                        <h3>최근 접속</h3>
                        <Link to="/online-users">접속자 현황 →</Link>
                    </header>
                    <table className="glass-table">
                        <thead><tr><th>기기</th><th>AP</th><th className="num">접속 시각</th></tr></thead>
                        <tbody>
                            {recent.map(s => (
                                <tr key={s.mac_address + s.start_time}>
                                    <td>
                                        <span className="mono">{s.mac_address}</span>
                                        {s.alias && <div className="text-muted small">{s.alias}</div>}
                                    </td>
                                    <td>{s.ap_name || 'Unknown AP'}</td>
                                    <td className="num">{new Date(s.start_time).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>
                                </tr>
                            ))}
                            {recent.length === 0 && <tr><td colSpan="3" className="text-muted">접속 기록이 없습니다</td></tr>}
                        </tbody>
                    </table>
                </section>
            </div>
        </div>
    );
};

export default Dashboard;
