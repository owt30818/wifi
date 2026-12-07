import { useRef, useState } from 'react';

/**
 * Single-series line chart in plain SVG (no chart library).
 * - one axis, starts at 0; recessive grid; 2px line
 * - gaps where samples are missing (never draws across an outage)
 * - optional dashed reference line (e.g. warning threshold)
 * - hover: crosshair snaps to the nearest point, tooltip shows every value at that time
 *
 * points: [{ t: Date|string, value: number|null, detail?: string }]
 */
const W = 640, H = 160, PAD = { l: 36, r: 12, t: 10, b: 22 };

const niceMax = (v) => {
    if (v <= 0) return 1;
    const p = 10 ** Math.floor(Math.log10(v));
    return [1, 2, 2.5, 5, 10].map(m => m * p).find(m => m >= v);
};
const fmtTime = (d, long) => d.toLocaleString([], long
    ? { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }
    : { hour: '2-digit', minute: '2-digit' });

const MetricChart = ({ title, unit, points, stepSec, reference, referenceLabel }) => {
    const svgRef = useRef(null);
    const [hover, setHover] = useState(null);

    const data = points.map(p => ({ ...p, d: new Date(p.t) })).filter(p => !Number.isNaN(p.d.getTime()));
    const values = data.map(p => p.value).filter(v => v != null);
    if (!data.length || !values.length) {
        return (
            <figure className="metric-chart">
                <figcaption>{title}</figcaption>
                <div className="text-muted small metric-empty">아직 기록이 없습니다. 5분마다 쌓입니다.</div>
            </figure>
        );
    }

    const t0 = data[0].d.getTime(), t1 = Math.max(data[data.length - 1].d.getTime(), t0 + stepSec * 1000);
    const yMax = niceMax(Math.max(...values, reference ?? 0) * 1.1);
    const x = (ms) => PAD.l + ((ms - t0) / (t1 - t0)) * (W - PAD.l - PAD.r);
    const y = (v) => H - PAD.b - (v / yMax) * (H - PAD.t - PAD.b);

    // Break the line where a sample is missing or more than 1.5 steps apart
    let path = '', prev = null;
    for (const p of data) {
        if (p.value == null) { prev = null; continue; }
        const gap = prev && p.d - prev.d > stepSec * 1500;
        path += `${!prev || gap ? 'M' : 'L'}${x(p.d.getTime()).toFixed(1)},${y(p.value).toFixed(1)}`;
        prev = p;
    }
    const long = t1 - t0 > 36 * 3600 * 1000;
    const grid = [0, yMax / 2, yMax];

    const onMove = (e) => {
        const box = svgRef.current.getBoundingClientRect();
        const ms = t0 + ((e.clientX - box.left) / box.width * W - PAD.l) / (W - PAD.l - PAD.r) * (t1 - t0);
        let best = data[0];
        for (const p of data) if (Math.abs(p.d - ms) < Math.abs(best.d - ms)) best = p;
        setHover(best);
    };

    return (
        <figure className="metric-chart">
            <figcaption>{title}</figcaption>
            <div className="metric-chart-body">
                <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={title}
                    onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
                    {grid.map(g => (
                        <g key={g}>
                            <line className="mc-grid" x1={PAD.l} x2={W - PAD.r} y1={y(g)} y2={y(g)} />
                            <text className="mc-axis" x={PAD.l - 6} y={y(g) + 4} textAnchor="end">{+g.toFixed(1)}</text>
                        </g>
                    ))}
                    {reference != null && reference <= yMax && (
                        <g>
                            <line className="mc-ref" x1={PAD.l} x2={W - PAD.r} y1={y(reference)} y2={y(reference)} />
                            <text className="mc-axis" x={W - PAD.r} y={y(reference) - 4} textAnchor="end">{referenceLabel}</text>
                        </g>
                    )}
                    <path className="mc-line" d={path} />
                    <text className="mc-axis" x={PAD.l} y={H - 6}>{fmtTime(data[0].d, long)}</text>
                    <text className="mc-axis" x={W - PAD.r} y={H - 6} textAnchor="end">{fmtTime(data[data.length - 1].d, long)}</text>
                    {hover && (
                        <g>
                            <line className="mc-cross" x1={x(hover.d.getTime())} x2={x(hover.d.getTime())} y1={PAD.t} y2={H - PAD.b} />
                            {hover.value != null && <circle className="mc-dot" cx={x(hover.d.getTime())} cy={y(hover.value)} r="4" />}
                        </g>
                    )}
                </svg>
                {hover && (
                    <div className="mc-tip" style={{ left: `${(x(hover.d.getTime()) / W) * 100}%` }}>
                        <div>{fmtTime(hover.d, true)}</div>
                        <b>{hover.value != null ? `${hover.value}${unit}` : '기록 없음'}</b>
                        {hover.detail && <div className="text-secondary">{hover.detail}</div>}
                    </div>
                )}
            </div>
        </figure>
    );
};

export default MetricChart;
