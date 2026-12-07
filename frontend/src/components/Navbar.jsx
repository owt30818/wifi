import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../utils/theme';
import { Wifi, LogOut, LayoutDashboard, Smartphone, Users, Router, Settings, Activity, Ticket, Stethoscope, Sun, Moon } from 'lucide-react';

const Navbar = () => {
    const appName = import.meta.env.VITE_APP_NAME || 'WIFI Admin Portal';
    const { logout, user, isAdmin, isSuperAdmin } = useAuth();
    const { theme, toggleTheme } = useTheme();
    const { pathname } = useLocation();
    const admin = isAdmin();

    const link = (to, icon, label) => (
        <Link to={to} className={`nav-link${pathname === to ? ' active' : ''}`}>{icon}{label}</Link>
    );

    // ponytail: below 768px the admin sidebar collapses to one swipeable row via CSS only; add a drawer if admins complain
    return (
        <nav className={`portal-nav${admin ? ' sidebar' : ''}`}>
            <div className="portal-brand">
                <div className="portal-brand-icon"><Wifi size={18} /></div>
                <span>{appName}</span>
            </div>

            {admin ? (
                <div className="nav-menu">
                    <div className="nav-group">
                        <div className="nav-group-label">운영</div>
                        {link('/', <LayoutDashboard size={16} />, '대시보드')}
                        {link('/online-users', <Activity size={16} />, '접속자 현황')}
                        {link('/troubleshoot', <Stethoscope size={16} />, '장애 조회')}
                        {link('/devices', <Smartphone size={16} />, '단말기 관리')}
                        {isSuperAdmin() && link('/access-points', <Router size={16} />, 'AP 관리')}
                    </div>
                    <div className="nav-group">
                        <div className="nav-group-label">계정</div>
                        {link('/users', <Users size={16} />, '사용자 관리')}
                        {link('/invitations', <Ticket size={16} />, '초대 코드')}
                        {link('/admin', <Settings size={16} />, '관리자 설정')}
                    </div>
                </div>
            ) : (
                <div className="nav-menu">{link('/', <Smartphone size={16} />, '내 기기')}</div>
            )}

            <div className="portal-nav-actions">
                <span className="text-secondary nav-user">{user?.username}</span>
                <button
                    type="button"
                    onClick={toggleTheme}
                    className="glass-button secondary theme-toggle"
                    aria-label={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
                    title={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
                >
                    {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                </button>
                <button type="button" onClick={logout} className="glass-button secondary" style={{ padding: '6px 10px', fontSize: '0.875rem' }}>
                    <LogOut size={15} />
                    로그아웃
                </button>
            </div>
        </nav>
    );
};

export default Navbar;
