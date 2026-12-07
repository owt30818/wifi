import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import axios from 'axios';
import { Chart as ChartJS, ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement, Title } from 'chart.js';
import { Doughnut, Bar } from 'react-chartjs-2';
import { Users, ShieldAlert, Monitor, Router, Radio } from 'lucide-react';
import { useTheme } from '../utils/theme';

ChartJS.register(ArcElement, Tooltip, Legend, CategoryScale, LinearScale, BarElement, Title);

const CHART_PALETTE = {
    light: {
        legend: '#0f172a',
        ticks: '#475569',
        grid: '#e2e8f0',
        surface: '#ffffff',
        allowedBg: '#0284c7',
        blockedBg: '#e11d48',
        apBarBg: 'rgba(5, 150, 105, 0.8)',
        apBarBorder: '#047857',
    },
    dark: {
        legend: '#e5e7eb',
        ticks: '#94a3b8',
        grid: 'rgba(255, 255, 255, 0.1)',
        surface: '#111827',
        allowedBg: 'rgba(56, 189, 248, 0.85)',
        blockedBg: 'rgba(244, 63, 94, 0.85)',
        apBarBg: 'rgba(16, 185, 129, 0.7)',
        apBarBorder: '#10b981',
    },
};

const Dashboard = () => {
    const { theme } = useTheme();
    const chartColors = CHART_PALETTE[theme] || CHART_PALETTE.light;

    const [stats, setStats] = useState({
        total_devices: 0,
        blocked_devices: 0,
        online_users: 0,
        ap_distribution: []
    });
    const [serviceStatus, setServiceStatus] = useState({
        freeradius: 'unknown'
    });

    useEffect(() => {
        const fetchStats = async () => {
            try {
                const res = await axios.get('/api/dashboard/stats');
                setStats(res.data);
            } catch (err) {
                console.error(err);
            }
        };

        const fetchStatus = async () => {
            try {
                const res = await axios.get('/api/dashboard/status');
                setServiceStatus(res.data);
            } catch (err) {
                console.error(err);
            }
        };

        fetchStats();
        fetchStatus();

        // Poll every 30 seconds
        const interval = setInterval(() => {
            fetchStats();
            fetchStatus();
        }, 30000);
        return () => clearInterval(interval);
    }, []);

    const chartData = {
        labels: ['Allowed', 'Blocked'],
        datasets: [
            {
                data: [stats.total_devices - stats.blocked_devices, stats.blocked_devices],
                backgroundColor: [chartColors.allowedBg, chartColors.blockedBg],
                borderColor: [chartColors.surface, chartColors.surface],
                borderWidth: 2,
            },
        ],
    };

    const apChartData = {
        labels: stats.ap_distribution?.map(d => d.name) || [],
        datasets: [{
            label: 'Connected Clients',
            data: stats.ap_distribution?.map(d => d.count) || [],
            backgroundColor: chartColors.apBarBg,
            borderColor: chartColors.apBarBorder,
            borderWidth: 1
        }]
    };

    return (
        <div>
            <h1>Dashboard</h1>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(300px, 100%), 1fr))', gap: '20px', marginBottom: '2rem' }}>
                <Link to="/online-users" style={{ textDecoration: 'none', color: 'inherit' }}>
                    <StatCard
                        title="Online Users"
                        value={stats.online_users}
                        icon={<Users size={28} color="var(--success)" />}
                        subtext={`${stats.ap_distribution?.length || 0} APs active`}
                    />
                </Link>
                <StatCard
                    title="Total Devices"
                    value={stats.total_devices}
                    icon={<Monitor size={28} color="var(--accent-color)" />}
                />
                <StatCard
                    title="Blocked Devices"
                    value={stats.blocked_devices}
                    icon={<ShieldAlert size={28} color="var(--danger)" />}
                />
                <StatCard
                    title="FreeRADIUS"
                    value={serviceStatus.freeradius === 'active' ? 'Running' : 'Stopped'}
                    icon={<Radio size={28} color={serviceStatus.freeradius === 'active' ? 'var(--success)' : 'var(--danger)'} />}
                    subtext={serviceStatus.freeradius === 'active' ? 'Service is healthy' : 'Service is down'}
                    statusColor={serviceStatus.freeradius === 'active' ? 'var(--success-text)' : 'var(--danger-text)'}
                />
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(min(400px, 100%), 1fr))', gap: '20px' }}>
                <div className="glass-panel" style={{ padding: '1.5rem' }}>
                    <h3>Device Status Distribution</h3>
                    <div style={{ position: 'relative', height: '300px', display: 'flex', justifyContent: 'center' }}>
                        <Doughnut
                            data={chartData}
                            options={{
                                responsive: true,
                                maintainAspectRatio: false,
                                plugins: { legend: { labels: { color: chartColors.legend } } }
                            }}
                        />
                    </div>
                </div>

                <div className="glass-panel" style={{ padding: '1.5rem' }}>
                    <h3>AP Client Distribution</h3>
                    <div style={{ position: 'relative', height: '300px' }}>
                        {stats.ap_distribution?.length > 0 ? (
                            <Bar
                                data={apChartData}
                                options={{
                                    responsive: true,
                                    maintainAspectRatio: false,
                                    plugins: { legend: { display: false }, title: { display: false } },
                                    scales: {
                                        y: { beginAtZero: true, ticks: { color: chartColors.ticks }, grid: { color: chartColors.grid } },
                                        x: { ticks: { color: chartColors.ticks }, grid: { display: false } }
                                    }
                                }}
                            />
                        ) : (
                            <div className="text-muted" style={{ height: '100%', display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center' }}>
                                <Router size={48} strokeWidth={1} style={{ marginBottom: '1rem' }} />
                                <div>No active client distribution data</div>
                            </div>
                        )}
                    </div>
                </div>
            </div>
        </div>
    );
};

const StatCard = ({ title, value, icon, subtext, statusColor }) => (
    <div className="glass-panel" style={{ padding: '1.5rem', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div>
            <h4 className="text-secondary" style={{ margin: '0 0 0.5rem 0', fontSize: '0.85rem', textTransform: 'uppercase' }}>{title}</h4>
            <div style={{ fontSize: '2.25rem', fontWeight: 'bold' }}>{value}</div>
            {subtext && <div style={{ fontSize: '0.8em', color: statusColor || 'var(--success-text)', marginTop: '4px' }}>{subtext}</div>}
        </div>
        <div className="subtle-box" style={{ padding: '0.875rem' }}>
            {icon}
        </div>
    </div>
);

export default Dashboard;
