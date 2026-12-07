import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import axios from 'axios';
import { Search } from 'lucide-react';
import ApState from '../components/ApState';
import ApHistory from '../components/ApHistory';
import { formatDuration } from '../utils/format';

const LEVEL = {
    error: { cls: 'alert-error', label: '문제' },
    warn: { cls: 'alert-warning', label: '주의' },
    info: { cls: 'alert-info', label: '참고' },
    ok: { cls: 'alert-success', label: '정상' },
};
const dt = (t) => (t ? new Date(t).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-');

const Troubleshoot = () => {
    const [params, setParams] = useSearchParams();
    const mac = params.get('mac');
    const [q, setQ] = useState(params.get('q') || '');
    const [results, setResults] = useState(null);
    const [loaded, setLoaded] = useState({ mac: null, report: null, error: '' }); // result for one MAC
    const [error, setError] = useState('');

    useEffect(() => {
        if (!mac) return;
        let cancelled = false;
        axios.get(`/api/troubleshoot/device/${encodeURIComponent(mac)}`)
            .then(r => !cancelled && setLoaded({ mac, report: r.data, error: '' }))
            .catch(err => !cancelled && setLoaded({ mac, report: null, error: err.response?.data?.error || '조회에 실패했습니다' }));
        return () => { cancelled = true; };
    }, [mac]);

    const current = mac && loaded.mac === mac ? loaded : null;
    const report = current?.report;
    const loading = !!mac && !current;

    const search = async (e) => {
        e.preventDefault();
        setError('');
        try {
            const r = await axios.get('/api/troubleshoot/search', { params: { q } });
            setResults(r.data);
            if (r.data.length === 1) setParams({ mac: r.data[0].mac, q });
        } catch (err) {
            setError(err.response?.data?.error || '검색에 실패했습니다');
        }
    };

    const m = report?.ap?.metrics;
    return (
        <div>
            <h1 style={{ marginBottom: '4px' }}>장애 조회</h1>
            <p className="text-secondary" style={{ marginTop: 0 }}>
                "인터넷이 끊겨요 / 느려요" 문의가 오면 기기를 찾아 포털 등록, 인증 기록, 연결된 AP 상태를 한 번에 확인합니다.
            </p>

            <form className="glass-panel" style={{ padding: '12px', display: 'flex', gap: '8px', marginBottom: '1rem' }} onSubmit={search}>
                <input className="glass-input" value={q} onChange={e => setQ(e.target.value)} placeholder="MAC 주소, 별칭, IP, 기기 이름" />
                <button className="glass-button" type="submit" style={{ display: 'flex', alignItems: 'center', gap: '6px', whiteSpace: 'nowrap' }}>
                    <Search size={16} /> 찾기
                </button>
            </form>

            {(error || current?.error) && <div className="alert-box alert-error dashboard-alert">{error || current.error}</div>}

            {results && !mac && (
                <section className="glass-panel dashboard-alert">
                    <table className="glass-table">
                        <thead><tr><th>MAC</th><th>이름</th><th>찾은 곳</th></tr></thead>
                        <tbody>
                            {results.map(r => (
                                <tr key={r.mac} style={{ cursor: 'pointer' }} onClick={() => setParams({ mac: r.mac, q })}>
                                    <td className="mono">{r.mac}</td>
                                    <td>{r.label || '-'}</td>
                                    <td className="text-secondary small">{r.sources.join(', ')}</td>
                                </tr>
                            ))}
                            {results.length === 0 && <tr><td colSpan="3" className="text-muted">찾은 기기가 없습니다</td></tr>}
                        </tbody>
                    </table>
                </section>
            )}

            {loading && <div className="text-secondary">조회 중…</div>}

            {report && !loading && (
                <>
                    <div className="dashboard-alert" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline', flexWrap: 'wrap', gap: '8px' }}>
                        <h3 style={{ margin: 0 }}><span className="mono">{report.mac}</span> {report.portal?.alias && <span className="text-secondary">· {report.portal.alias}</span>}</h3>
                        <button type="button" className="glass-button secondary" onClick={() => setParams({ q })}>← 검색 결과</button>
                    </div>

                    <section className="dashboard-alert" style={{ display: 'grid', gap: '6px' }}>
                        {report.diagnosis.map((d, i) => (
                            <div key={i} className={`alert-box ${LEVEL[d.level].cls}`}><b>{LEVEL[d.level].label}</b> · {d.text}</div>
                        ))}
                    </section>

                    <div className="dashboard-grid">
                        <section className="glass-panel">
                            <header className="panel-header"><h3>포털 등록</h3>{report.portal && <Link to={`/devices?search=${report.mac}&searchType=mac`}>단말기 관리 →</Link>}</header>
                            <table className="glass-table"><tbody>
                                <tr><th>상태</th><td>{report.portal ? <span className={`status-badge ${report.portal.status === 'blocked' ? 'status-blocked' : 'status-allowed'}`}>{report.portal.status === 'blocked' ? '차단' : '허용'}</span> : <span className="text-danger">미등록</span>}</td></tr>
                                <tr><th>그룹</th><td>{report.portal?.group_name || '-'}</td></tr>
                                <tr><th>허용 SSID</th><td>{report.portal?.allowed_ssids || '전체'}</td></tr>
                                <tr><th>RADIUS 정책</th><td className="small">{report.radcheck.length ? report.radcheck.map(c => `${c.attribute} ${c.op} ${c.value}`).join(' · ') : '없음'}</td></tr>
                            </tbody></table>
                        </section>

                        <section className="glass-panel">
                            <header className="panel-header"><h3>연결된 AP</h3>{report.ap && <Link to="/access-points">AP 관리 →</Link>}</header>
                            {report.ap ? (
                                <>
                                <table className="glass-table"><tbody>
                                    <tr><th>AP</th><td>{report.ap.name} <span className="text-muted small">{report.ap.controller}</span></td></tr>
                                    <tr><th>상태</th><td><ApState state={report.ap.state} /> {m?.uptimeSec != null && <span className="text-secondary small">가동 {formatDuration(m.uptimeSec)}</span>}</td></tr>
                                    <tr><th>CPU / 메모리</th><td>{m?.cpuPct ?? '-'}% / {m?.memPct ?? '-'}%</td></tr>
                                    <tr><th>라디오</th><td className="small">{(m?.radios || []).map(r => `${r.frequencyGHz}G ch ${r.channel || '-'} · 재전송 ${r.txRetriesPct ?? '-'}%`).join(' / ') || '-'}</td></tr>
                                    <tr><th>UniFi 접속 기기</th><td>{report.ap.clientCount ?? '-'}대</td></tr>
                                </tbody></table>
                                {report.ap.id && <div style={{ padding: '8px 12px' }}><ApHistory apId={report.ap.id} /></div>}
                                </>
                            ) : <div className="text-muted" style={{ padding: '12px' }}>연결된 AP를 찾지 못했습니다{report.unifi_enabled ? '' : ' (UniFi 연동 꺼짐)'}</div>}
                        </section>

                        <section className="glass-panel">
                            <header className="panel-header"><h3>최근 접속 (RADIUS)</h3></header>
                            <table className="glass-table">
                                <thead><tr><th>시작</th><th>종료</th><th>AP · SSID</th><th>종료 사유</th></tr></thead>
                                <tbody>
                                    {report.sessions.map((s, i) => (
                                        <tr key={i}>
                                            <td className="small">{dt(s.start_time)}</td>
                                            <td className="small">{s.stop_time ? dt(s.stop_time) : <span className="text-success">접속 중</span>}</td>
                                            <td className="small">{s.ap_name} · {s.ssid || '-'}</td>
                                            <td className="small text-secondary">{s.terminate_cause || '-'}</td>
                                        </tr>
                                    ))}
                                    {report.sessions.length === 0 && <tr><td colSpan="4" className="text-muted">접속 기록이 없습니다</td></tr>}
                                </tbody>
                            </table>
                        </section>

                        <section className="glass-panel">
                            <header className="panel-header">
                                <h3>최근 인증</h3>
                                <span className="text-secondary small">최근 {report.auth_summary.looked_at}건 중 거부 {report.auth_summary.rejects}건</span>
                            </header>
                            <table className="glass-table">
                                <thead><tr><th>시각</th><th>결과</th></tr></thead>
                                <tbody>
                                    {report.auths.map((a, i) => (
                                        <tr key={i}>
                                            <td className="small">{dt(a.authdate)}</td>
                                            <td><span className={`status-badge ${a.reply === 'Access-Accept' ? 'status-allowed' : 'status-blocked'}`}>{a.reply === 'Access-Accept' ? '성공' : '거부'}</span></td>
                                        </tr>
                                    ))}
                                    {report.auths.length === 0 && <tr><td colSpan="2" className="text-muted">인증 기록이 없습니다</td></tr>}
                                </tbody>
                            </table>
                        </section>
                    </div>
                    <p className="text-muted small">신호 세기(RSSI)와 채널 사용률은 UniFi 공식 API에 없어 여기서 볼 수 없습니다. 필요하면 UniFi 관리 화면에서 확인하세요.</p>
                </>
            )}
        </div>
    );
};

export default Troubleshoot;
