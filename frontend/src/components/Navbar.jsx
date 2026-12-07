import { useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../utils/theme';
import { Wifi, LogOut, LayoutDashboard, Smartphone, Users, Router, Settings, ChevronLeft, ChevronRight, Sun, Moon } from 'lucide-react';

const Navbar = () => {
    const appName = import.meta.env.VITE_APP_NAME || 'WIFI Admin Portal';
    const { logout, user, isAdmin, isSuperAdmin } = useAuth();
    const { theme, toggleTheme } = useTheme();
    const location = useLocation();
    const menuRef = useRef(null);
    const [canScroll, setCanScroll] = useState({ left: false, right: false });

    // Show chevrons only when the menu overflows in that direction
    const updateScroll = () => {
        const el = menuRef.current;
        if (!el) return;
        setCanScroll({
            left: el.scrollLeft > 1,
            right: el.scrollLeft + el.clientWidth < el.scrollWidth - 1
        });
    };

    useEffect(() => {
        const el = menuRef.current;
        if (!el) return;
        const observer = new ResizeObserver(updateScroll);
        observer.observe(el);
        return () => observer.disconnect();
    }, []);

    const scrollMenu = (dir) => {
        const el = menuRef.current;
        el.scrollBy({ left: dir * el.clientWidth * 0.7, behavior: 'smooth' });
    };

    return (
        <nav className="glass-panel portal-nav">
            <div className="portal-brand">
                <div className="portal-brand-icon">
                    <Wifi size={20} />
                </div>
                <span>{appName}</span>
            </div>

            <div className="portal-nav-links">
                {canScroll.left && <ChevronButton dir={-1} onClick={() => scrollMenu(-1)} />}
                <div ref={menuRef} onScroll={updateScroll} className="portal-nav-scroll">
                    {isAdmin() ? (
                        <>
                            <NavLink to="/" current={location.pathname} icon={<LayoutDashboard size={17} />}>대시보드</NavLink>
                            <NavLink to="/devices" current={location.pathname} icon={<Smartphone size={17} />}>단말기 관리</NavLink>
                            <NavLink to="/online-users" current={location.pathname} icon={<Users size={17} />}>접속자 현황</NavLink>
                            <NavLink to="/users" current={location.pathname} icon={<Users size={17} />}>사용자 관리</NavLink>
                            <NavLink to="/admin" current={location.pathname} icon={<Settings size={17} />}>관리자 설정</NavLink>
                            {isSuperAdmin() && (
                                <NavLink to="/access-points" current={location.pathname} icon={<Router size={17} />}>AP 관리</NavLink>
                            )}
                        </>
                    ) : (
                        <NavLink to="/" current={location.pathname} icon={<Smartphone size={17} />}>내 기기</NavLink>
                    )}
                </div>
                {canScroll.right && <ChevronButton dir={1} onClick={() => scrollMenu(1)} />}
            </div>

            <div className="portal-nav-actions">
                <span className="text-secondary" style={{ fontSize: '0.875rem', marginRight: '4px' }}>{user?.username}</span>
                <button
                    type="button"
                    onClick={toggleTheme}
                    className="glass-button secondary theme-toggle"
                    aria-label={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
                    title={theme === 'dark' ? '라이트 모드로 전환' : '다크 모드로 전환'}
                >
                    {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
                </button>
                <button
                    onClick={logout}
                    className="glass-button secondary"
                    style={{ padding: '6px 12px', fontSize: '0.875rem' }}
                >
                    <LogOut size={15} />
                    로그아웃
                </button>
            </div>
        </nav>
    );
};

const ChevronButton = ({ dir, onClick }) => (
    <button
        type="button"
        onClick={onClick}
        className="nav-chevron"
        aria-label={dir < 0 ? '메뉴 왼쪽으로 이동' : '메뉴 오른쪽으로 이동'}
    >
        {dir < 0 ? <ChevronLeft size={16} /> : <ChevronRight size={16} />}
    </button>
);

const NavLink = ({ to, current, icon, children }) => {
    const active = current === to;
    return (
        <Link to={to} className={`nav-link${active ? ' active' : ''}`}>
            {icon}
            {children}
        </Link>
    );
};

export default Navbar;
