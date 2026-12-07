import { version } from '../../package.json';

const Footer = () => {
    const currentYear = new Date().getFullYear();

    return (
        <footer className="portal-footer">
            <div className="portal-footer-inner">
                <span>&copy; {currentYear} WiFi Admin Portal. All rights reserved.</span>
                <span>v{version}</span>
            </div>
        </footer>
    );
};

export default Footer;
