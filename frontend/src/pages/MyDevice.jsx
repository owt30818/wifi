import { useState, useEffect } from 'react';
import axios from 'axios';
import { Wifi, Info, CheckCircle, AlertCircle, Smartphone } from 'lucide-react';
import { formatMac } from '../utils/macUtils';

const MyDevice = () => {
    const [device, setDevice] = useState(null);
    const [loading, setLoading] = useState(true);
    const [macInput, setMacInput] = useState('');
    const [aliasInput, setAliasInput] = useState('');
    const [error, setError] = useState('');
    const [success, setSuccess] = useState('');

    const fetchDevice = async () => {
        try {
            const res = await axios.get('/api/devices');
            // API returns { data: [], pagination: ... }
            if (res.data.data && res.data.data.length > 0) {
                setDevice(res.data.data[0]);
            }
        } catch (err) {
            console.error('Failed to fetch device:', err);
        } finally {
            setLoading(false);
        }
    };

    useEffect(() => {
        fetchDevice();
    }, []);

    const handleRegister = async (e) => {
        e.preventDefault();
        setError('');
        setSuccess('');

        // Basic MAC Validation
        const macRegex = /^([0-9A-Fa-f]{2}[:-]){5}([0-9A-Fa-f]{2})$|^([0-9A-Fa-f]{12})$/;
        if (!macRegex.test(macInput)) {
            return setError('올바른 MAC 주소 형식이 아닙니다. (예: AA:BB:CC:DD:EE:FF 또는 AABBCCDDEEFF)');
        }

        try {
            await axios.post('/api/devices', {
                mac_address: macInput,
                alias: aliasInput || '내 기기'
            });
            setSuccess('기기가 성공적으로 등록되었습니다!');
            fetchDevice();
        } catch (err) {
            setError(err.response?.data?.error || '기기 등록에 실패했습니다.');
        }
    };

    if (loading) return <div className="text-secondary" style={{ padding: '50px', textAlign: 'center' }}>로딩 중...</div>;

    return (
        <div style={{ maxWidth: '800px', margin: '40px auto', padding: '0 20px' }}>
            <h1 style={{ marginBottom: '2rem', display: 'flex', alignItems: 'center', gap: '12px' }}>
                <Wifi size={32} color="var(--accent-color)" /> 내 기기 관리
            </h1>

            {device ? (
                <div className="glass-panel" style={{ padding: '2.5rem', textAlign: 'center' }}>
                    <div style={{ background: 'var(--accent-bg)', padding: '20px', borderRadius: '4px', width: 'fit-content', margin: '0 auto 1.5rem auto', border: '1px solid var(--accent-border)' }}>
                        <Smartphone size={48} color="var(--accent-color)" />
                    </div>
                    <h2 style={{ marginBottom: '0.75rem', fontSize: '1.6rem' }}>기기 등록 현황</h2>
                    <p className="text-secondary" style={{ marginBottom: '2rem' }}>현재 아래 기기가 Wi-Fi 접속용으로 등록되어 있습니다.</p>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: '16px', textAlign: 'left', maxWidth: '450px', margin: '0 auto' }}>
                        <div className="subtle-box" style={{ padding: '1.25rem 1.5rem' }}>
                            <label className="text-muted" style={{ fontSize: '0.8rem', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>기기 이름</label>
                            <div style={{ fontSize: '1.35rem', fontWeight: 'bold' }}>{device.alias}</div>
                        </div>
                        <div className="subtle-box" style={{ padding: '1.25rem 1.5rem' }}>
                            <label className="text-muted" style={{ fontSize: '0.8rem', display: 'block', marginBottom: '8px', textTransform: 'uppercase', letterSpacing: '0.5px' }}>MAC 주소</label>
                            <div className="text-accent" style={{ fontSize: '1.4rem', fontWeight: 'bold', fontFamily: 'monospace', letterSpacing: '1.5px' }}>{device.mac_address}</div>
                        </div>
                    </div>

                    <div className="subtle-box text-secondary" style={{ marginTop: '2.5rem', padding: '0.875rem 1.25rem', display: 'inline-block', fontSize: '0.9rem' }}>
                        ※ 기기 정보 변경이 필요하신 경우 반드시 <strong>관리자</strong>에게 문의해 주세요.
                    </div>
                </div>
            ) : (
                <div className="glass-panel" style={{ padding: '2rem' }}>
                    <div className="alert-box alert-warning" style={{ display: 'flex', alignItems: 'center', gap: '12px', marginBottom: '2rem', padding: '16px' }}>
                        <AlertCircle size={28} style={{ flexShrink: 0 }} />
                        <div style={{ fontSize: '0.95rem', lineHeight: '1.6' }}>
                            <strong>입력 주의:</strong> 기기는 1인당 1대만 등록 가능하며, <strong>직접 수정이 불가능</strong>합니다.<br />
                            본인의 기기가 맞는지, MAC 주소가 정확한지 반드시 확인 후 진행해 주세요.
                        </div>
                    </div>

                    {error && (
                        <div className="alert-box alert-error" style={{ marginBottom: '1.5rem', display: 'flex', alignItems: 'center', gap: '10px' }}>
                            <AlertCircle size={18} /> {error}
                        </div>
                    )}
                    {success && (
                        <div className="alert-box alert-success" style={{ marginBottom: '1.5rem' }}>
                            {success}
                        </div>
                    )}

                    <form onSubmit={handleRegister}>
                        <div style={{ marginBottom: '1.5rem' }}>
                            <label className="form-label">기기 이름 (예: 내 노트북, 갤럭시 S24)</label>
                            <input
                                type="text"
                                className="glass-input"
                                value={aliasInput}
                                onChange={(e) => setAliasInput(e.target.value)}
                                placeholder="기기를 식별할 수 있는 이름을 적어주세요."
                            />
                        </div>

                        <div style={{ marginBottom: '2rem' }}>
                            <label className="form-label">MAC 주소</label>
                            <input
                                type="text"
                                className="glass-input"
                                value={macInput}
                                onChange={(e) => setMacInput(formatMac(e.target.value))}
                                style={{ fontFamily: 'monospace', letterSpacing: '1px' }}
                                placeholder="AA:BB:CC:DD:EE:FF"
                                required
                            />
                            <p className="field-hint">
                                설정 &gt; 기기 정보 &gt; 상태 또는 Wi-Fi 설정에서 확인할 수 있습니다.
                            </p>
                        </div>

                        <button type="submit" className="glass-button" style={{ width: '100%', padding: '12px', fontSize: '1rem' }}>
                            기기 등록하기
                        </button>
                    </form>
                </div>
            )}
        </div>
    );
};

export default MyDevice;
