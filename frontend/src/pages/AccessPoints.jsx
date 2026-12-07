import { Fragment, useEffect, useState } from 'react';
import axios from 'axios';
import { Router, Server, MapPin, Edit2, Trash2, Plus } from 'lucide-react';
import { formatMac } from '../utils/macUtils';
import ApState from '../components/ApState';
import ApHistory from '../components/ApHistory';
import { formatDuration } from '../utils/format';

// ponytail: fixed warning thresholds (UniFi publishes none); tune here if they flag too much or too little
const WARN = { retriesPct: 15, cpuPct: 80, memPct: 90, rebootSec: 3600 };
const warnCls = (bad) => (bad ? 'text-warning' : undefined);

const RadioCell = ({ radios }) => {
    if (!radios?.length) return <span className="text-muted">-</span>;
    return radios.map(r => (
        <div key={r.frequencyGHz} className="small" style={{ whiteSpace: 'nowrap' }}>
            {/* channel 0 / missing is not documented by the API: show "-" rather than guess "auto" */}
            <b>{r.frequencyGHz}G</b> ch {r.channel || '-'}{r.channelWidthMHz ? `/${r.channelWidthMHz}` : ''}
            {r.txRetriesPct != null && (
                <span className={warnCls(r.txRetriesPct >= WARN.retriesPct)}> · 재전송 {r.txRetriesPct}%</span>
            )}
        </div>
    ));
};

const AccessPoints = () => {
    const [aps, setAps] = useState([]);
    const [openHistory, setOpenHistory] = useState(null); // UniFi AP id whose history is shown
    const [isLoading, setIsLoading] = useState(true);
    const [showModal, setShowModal] = useState(false);
    const [form, setForm] = useState({ id: null, mac_address: '', name: '', location: '' });
    const [isEdit, setIsEdit] = useState(false);
    const [error, setError] = useState('');
    const [controllers, setControllers] = useState([]);

    const fetchAps = async () => {
        try {
            setIsLoading(true);
            const res = await axios.get('/api/access-points');
            setAps(Array.isArray(res.data) ? res.data : []);
            axios.get('/api/dashboard/unifi').then(r => setControllers(r.data.controllers || [])).catch(() => setControllers([]));
        } catch (err) {
            console.error(err);
            setAps([]);
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        fetchAps();
    }, []);

    const handleSubmit = async (e) => {
        e.preventDefault();
        setError('');
        try {
            if (isEdit) {
                await axios.put(`/api/access-points/${form.id}`, form);
            } else {
                await axios.post('/api/access-points', form);
            }
            setShowModal(false);
            setForm({ id: null, mac_address: '', name: '', location: '' });
            fetchAps();
        } catch (err) {
            // Display error inline instead of alert
            setError(err.response?.data?.error || 'Operation failed');
        }
    };

    const handleDelete = async (id) => {
        if (!confirm('Are you sure?')) return;
        try {
            await axios.delete(`/api/access-points/${id}`);
            fetchAps();
        } catch (err) {
            console.error(err);
        }
    };

    const openEdit = (ap) => {
        setForm({ ...ap, name: ap.portal_name ?? ap.name, mac_address: ap.mac_address || '' });
        setIsEdit(true);
        setError('');
        setShowModal(true);
    };

    // From a UniFi-only row, prefill its MAC, current IP and name so the new row matches that AP
    const openAdd = (ap = {}) => {
        setForm({ id: null, mac_address: ap.mac_address || '', nas_ip_address: ap.nas_ip_address || '', name: ap.name || '', location: '' });
        setIsEdit(false);
        setError('');
        setShowModal(true);
    };

    return (
        <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '2rem', flexWrap: 'wrap', gap: '1rem' }}>
                <div>
                    <h1 style={{ marginBottom: '4px' }}>AP 관리</h1>
                    {controllers.map(c => (
                        <div key={c.key} className={c.ok ? 'text-secondary small' : 'text-danger small'}>
                            {c.label}: {c.ok ? `연결됨 · Network ${c.version || '-'} · AP ${c.apCount}대` : `연결 실패 (${c.error})`}
                            {c.updatedAt && ` · 마지막 갱신 ${new Date(c.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`}
                        </div>
                    ))}
                </div>
                <button className="glass-button" onClick={() => openAdd()}>
                    <Plus size={20} style={{ marginRight: '8px' }} /> Add AP
                </button>
            </div>

            <div className="glass-panel" style={{ overflowX: 'auto' }}>
                <table className="glass-table">
                    <thead>
                        <tr style={{ fontSize: '0.85rem' }}>
                            <th>이름</th>
                            <th>상태</th>
                            <th>현재 IP</th>
                            <th>가동 시간</th>
                            <th>CPU / 메모리</th>
                            <th>라디오 (채널 · 재전송률)</th>
                            <th>펌웨어</th>
                            <th>MAC (포털 등록)</th>
                            <th>위치</th>
                            <th className="num" title="RADIUS: 포털 인증 세션 / UniFi: RADIUS를 쓰지 않는 SSID를 포함한 모든 무선 기기">접속자 (RADIUS / UniFi)</th>
                            <th></th>
                        </tr>
                    </thead>
                    <tbody>
                        {aps.map((ap, idx) => (
                            <Fragment key={ap.id ?? `unifi-${ap.unifi?.id ?? idx}`}>
                            <tr>
                                <td>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                                        <Router size={16} color={ap.id ? 'var(--success)' : 'var(--text-secondary)'} />
                                        {ap.unifi?.id ? (
                                            <button type="button" className="link-button" style={{ fontWeight: ap.id ? '600' : 'normal' }}
                                                aria-expanded={openHistory === ap.unifi.id} title="기록 보기"
                                                onClick={() => setOpenHistory(openHistory === ap.unifi.id ? null : ap.unifi.id)}>
                                                {ap.name} <span className="text-muted small">{openHistory === ap.unifi.id ? '▲' : '▼'}</span>
                                            </button>
                                        ) : <span style={{ fontWeight: ap.id ? '600' : 'normal' }}>{ap.name}</span>}
                                        {!ap.id && <span className="tag-warning">포털 미등록</span>}
                                    </div>
                                    {ap.unifi?.model && <div className="text-muted small">{ap.unifi.model}</div>}
                                    {ap.unifi && ap.portal_name && ap.portal_name !== ap.name && (
                                        <div className="text-muted small">포털 이름: {ap.portal_name}</div>
                                    )}
                                </td>
                                <td><ApState state={ap.unifi?.state} /></td>
                                <td className="mono">
                                    {ap.unifi?.ip || ap.nas_ip_address || '-'}
                                    {ap.unifi?.ip && ap.nas_ip_address && ap.unifi.ip !== ap.nas_ip_address && (
                                        <div className="text-warning small">포털 등록 IP {ap.nas_ip_address}</div>
                                    )}
                                </td>
                                <td className={warnCls(ap.unifi?.state === 'ONLINE' && ap.unifi?.metrics?.uptimeSec < WARN.rebootSec)}>
                                    {ap.unifi?.state === 'ONLINE' ? formatDuration(ap.unifi?.metrics?.uptimeSec) : '-'}
                                </td>
                                <td className="small" style={{ whiteSpace: 'nowrap' }}>
                                    {ap.unifi?.metrics?.cpuPct != null ? (
                                        <>
                                            <span className={warnCls(ap.unifi.metrics.cpuPct >= WARN.cpuPct)}>{ap.unifi.metrics.cpuPct}%</span>
                                            {' / '}
                                            <span className={warnCls(ap.unifi.metrics.memPct >= WARN.memPct)}>{ap.unifi.metrics.memPct ?? '-'}%</span>
                                        </>
                                    ) : '-'}
                                </td>
                                <td><RadioCell radios={ap.unifi?.metrics?.radios} /></td>
                                <td>
                                    {ap.unifi?.firmwareVersion || '-'}
                                    {ap.unifi?.firmwareUpdatable && <span className="tag-warning" style={{ marginLeft: '6px' }}>업데이트 가능</span>}
                                </td>
                                <td className="mono">{ap.mac_address}</td>
                                <td>
                                    {ap.location && (
                                        <div className="text-secondary" style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
                                            <MapPin size={14} /> {ap.location}
                                        </div>
                                    )}
                                </td>
                                <td className="num">
                                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                                        <span style={{
                                            display: 'inline-block', width: '8px', height: '8px', borderRadius: '50%',
                                            background: ap.active_clients > 0 ? 'var(--success)' : 'var(--dot-inactive)'
                                        }}></span>
                                        {ap.active_clients}
                                        <span className="text-muted"> / {ap.unifi_clients ?? '-'}</span>
                                    </div>
                                </td>
                                <td>
                                    {ap.id ? (
                                        <div style={{ display: 'flex', gap: '4px' }}>
                                            <button
                                                className="glass-button secondary"
                                                style={{ padding: '4px', width: '28px', height: '28px' }}
                                                onClick={() => openEdit(ap)}
                                            >
                                                <Edit2 size={14} />
                                            </button>
                                            <button
                                                className="glass-button danger"
                                                style={{ padding: '4px', width: '28px', height: '28px' }}
                                                onClick={() => handleDelete(ap.id)}
                                            >
                                                <Trash2 size={14} />
                                            </button>
                                        </div>
                                    ) : (
                                        <button className="glass-button secondary" style={{ fontSize: '0.85em', padding: '4px 12px' }} onClick={() => openAdd(ap)}>
                                            등록
                                        </button>
                                    )}
                                </td>
                            </tr>
                            {openHistory && openHistory === ap.unifi?.id && (
                                <tr className="history-row">
                                    <td colSpan="11"><ApHistory apId={ap.unifi.id} /></td>
                                </tr>
                            )}
                            </Fragment>
                        ))}
                    </tbody>
                </table>
                {!isLoading && aps.length === 0 && <div className="text-muted" style={{ padding: '2rem', textAlign: 'center' }}>No APs found</div>}
                {isLoading && <div className="text-secondary" style={{ padding: '2rem', textAlign: 'center' }}>Loading...</div>}
            </div>

            {/* Modal */}
            {
                showModal && (
                    <div className="modal-backdrop">
                        <div className="modal-panel medium">
                            <h2 style={{ marginTop: 0 }}>{isEdit ? 'Edit AP' : 'Register AP'}</h2>
                            {error && (
                                <div className="alert-box alert-error" style={{ marginBottom: '1rem' }}>
                                    {error}
                                </div>
                            )}
                            <form onSubmit={handleSubmit}>
                                <div style={{ marginBottom: '1rem' }}>
                                    <label className="form-label">Friendly Name (Group)</label>
                                    <input className="glass-input" required placeholder="e.g. Conference Room"
                                        value={form.name} onChange={e => setForm({ ...form, name: e.target.value })}
                                    />
                                    <div className="field-hint">
                                        {form.unifi
                                            ? `UniFi에 연결된 AP라 화면에는 UniFi 이름(${form.unifi.name})이 표시됩니다. 이 이름은 UniFi에 연결되지 않을 때만 쓰입니다.`
                                            : 'APs with the same name will be grouped in Dashboard stats.'}
                                    </div>
                                </div>
                                <div style={{ marginBottom: '1rem' }}>
                                    <label className="form-label">MAC Address</label>
                                    <input className="glass-input" required placeholder="AA-BB-CC-DD-EE-FF" readOnly={isEdit}
                                        value={form.mac_address} onChange={e => setForm({ ...form, mac_address: formatMac(e.target.value) })}
                                    />
                                </div>
                                <div style={{ marginBottom: '1.5rem' }}>
                                    <label className="form-label">Location / Remarks</label>
                                    <input className="glass-input" placeholder="e.g. 2nd Floor, Northeast Corner"
                                        value={form.location} onChange={e => setForm({ ...form, location: e.target.value })}
                                    />
                                </div>
                                <div style={{ display: 'flex', gap: '0.75rem', justifyContent: 'flex-end' }}>
                                    <button type="button" className="glass-button secondary" onClick={() => setShowModal(false)}>Cancel</button>
                                    <button type="submit" className="glass-button">Save</button>
                                </div>
                            </form>
                        </div>
                    </div>
                )
            }
        </div >
    );
};

export default AccessPoints;
