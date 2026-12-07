import { useEffect, useState } from 'react';
import axios from 'axios';
import MetricChart from './MetricChart';

const RANGES = [['24h', '24시간'], ['7d', '7일'], ['30d', '30일']];
const RETRY_WARN = 15; // same as the AP page / diagnosis threshold

// History of one UniFi AP: 5G retry rate and UniFi clients, as two separate charts (different units).
const ApHistory = ({ apId, ranges = true }) => {
    const [range, setRange] = useState('24h');
    const [loaded, setLoaded] = useState({ key: null, data: null, error: '' });
    const key = `${apId}|${range}`;

    useEffect(() => {
        let cancelled = false;
        axios.get(`/api/access-points/history/${apId}`, { params: { range } })
            .then(r => !cancelled && setLoaded({ key, data: r.data, error: '' }))
            .catch(err => !cancelled && setLoaded({ key, data: null, error: err.response?.data?.error || '기록을 불러오지 못했습니다' }));
        return () => { cancelled = true; };
    }, [apId, range, key]);

    const current = loaded.key === key ? loaded : null;
    const pts = current?.data?.points || [];
    const step = current?.data?.stepSec || 300;
    const agg = step > 300; // 7d / 30d points are averages over the step

    return (
        <div className="ap-history">
            {ranges && (
                <div className="ap-history-tabs" role="tablist">
                    {RANGES.map(([v, label]) => (
                        <button key={v} type="button" role="tab" aria-selected={range === v}
                            className={`glass-button secondary${range === v ? ' active-page' : ''}`} onClick={() => setRange(v)}>
                            {label}
                        </button>
                    ))}
                    {agg && <span className="text-muted small">{step / 3600}시간 평균</span>}
                </div>
            )}
            {!current && <div className="text-secondary small">불러오는 중…</div>}
            {current?.error && <div className="alert-box alert-error">{current.error}</div>}
            {current?.data?.missingTable && <div className="alert-box alert-warning">기록 테이블이 아직 없습니다 (migrate_ap_metrics_history.js 실행 필요).</div>}
            {current?.data && !current.data.missingTable && (
                <div className="ap-history-charts">
                    <MetricChart
                        title={`5G 재전송률${agg ? ' (평균)' : ''}`}
                        unit="%"
                        stepSec={step}
                        reference={RETRY_WARN}
                        referenceLabel={`경고 기준 ${RETRY_WARN}%`}
                        points={pts.map(p => ({ t: p.t, value: p.retries_avg == null ? null : Number(p.retries_avg), detail: agg && p.retries_max != null ? `최대 ${Number(p.retries_max)}%` : null }))}
                    />
                    <MetricChart
                        title={`UniFi 접속 기기${agg ? ' (평균)' : ''}`}
                        unit="대"
                        stepSec={step}
                        points={pts.map(p => ({ t: p.t, value: p.clients_avg == null ? null : Number(p.clients_avg), detail: agg && p.clients_max != null ? `최대 ${p.clients_max}대` : null }))}
                    />
                </div>
            )}
        </div>
    );
};

export default ApHistory;
