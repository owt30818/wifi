import { version } from '../../package.json';

const Footer = () => {
    const currentYear = new Date().getFullYear();

    return (
        <footer className="portal-footer">
            <div className="portal-footer-inner">
                <span>&copy; {currentYear} WiFi Admin Portal. All rights reserved.</span>
                <span title="빌드 커밋 · 빌드 날짜">v{version} · {import.meta.env.VITE_BUILD_ID}</span>
            </div>
        </footer>
    );
};

export default Footer;
