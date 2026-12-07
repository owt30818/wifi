import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';

const Dashboard = () => {
    const [stats, setStats] = useState({ total_devices: 0, blocked_devices: 0, online_users: 0, ap_distribution: [] });
    const [radius, setRadius] = useState('unknown');
    const [recent, setRecent] = useState([]);

    useEffect(() => {
        const load = () => {
            axios.get('/api/dashboard/stats').then(r => setStats(r.data)).catch(console.error);
            axios.get('/api/dashboard/status').then(r => setRadius(r.data.freeradius)).catch(console.error);
            axios.get('/api/dashboard/online-users', { params: { limit: 5, sortKey: 'start_time', sortDir: 'DESC' } })
                .then(r => setRecent(r.data.data)).catch(console.error);
        };
        load();
        const interval = setInterval(load, 30000);
        return () => clearInterval(interval);
    }, []);

    const aps = stats.ap_distribution || [];
    const maxCount = Math.max(1, ...aps.map(a => a.count));
    const radiusOk = radius === 'active';

    return (
        <div>
            <h1>대시보드</h1>

            <div className="glass-panel kpi-strip">
                <Link to="/online-users"><b>{stats.online_users}</b>명 접속 중</Link>
                <span><b>{aps.length}</b>대 AP 활성</span>
                <Link to="/devices"><b>{stats.total_devices}</b>대 등록</Link>
                <span className={stats.blocked_devices > 0 ? 'text-danger' : undefined}><b>{stats.blocked_devices}</b>대 차단</span>
                <span>FreeRADIUS <b className={radiusOk ? 'text-success' : 'text-danger'}>{radiusOk ? '정상' : '중지됨'}</b></span>
            </div>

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
