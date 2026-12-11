// Minimal 16x16 crisp pixel-art icons aligned to the text baseline and theme color.
const ICONS = {
    user: (
        <>
            <rect x="6" y="2" width="4" height="4" />
            <rect x="5" y="3" width="6" height="2" />
            <rect x="4" y="8" width="8" height="2" />
            <rect x="3" y="10" width="10" height="4" />
        </>
    ),
    wifi: (
        <>
            <rect x="3" y="3" width="10" height="2" />
            <rect x="2" y="5" width="2" height="1" />
            <rect x="12" y="5" width="2" height="1" />
            <rect x="5" y="7" width="6" height="2" />
            <rect x="4" y="8" width="2" height="1" />
            <rect x="10" y="8" width="2" height="1" />
            <rect x="7" y="11" width="2" height="2" />
        </>
    ),
    device: (
        <>
            <rect x="3" y="2" width="10" height="2" />
            <rect x="3" y="10" width="10" height="2" />
            <rect x="3" y="4" width="2" height="6" />
            <rect x="11" y="4" width="2" height="6" />
            <rect x="6" y="12" width="4" height="2" />
            <rect x="4" y="13" width="8" height="1" />
        </>
    ),
    block: (
        <>
            <rect x="4" y="2" width="8" height="2" />
            <rect x="4" y="12" width="8" height="2" />
            <rect x="2" y="4" width="2" height="8" />
            <rect x="12" y="4" width="2" height="8" />
            <rect x="5" y="5" width="2" height="2" />
            <rect x="7" y="7" width="2" height="2" />
            <rect x="9" y="9" width="2" height="2" />
        </>
    ),
    led: (
        <>
            <rect x="5" y="5" width="6" height="6" />
        </>
    ),
    alert: (
        <>
            <rect x="7" y="2" width="2" height="2" />
            <rect x="6" y="4" width="2" height="2" />
            <rect x="8" y="4" width="2" height="2" />
            <rect x="5" y="6" width="2" height="2" />
            <rect x="9" y="6" width="2" height="2" />
            <rect x="4" y="8" width="2" height="2" />
            <rect x="10" y="8" width="2" height="2" />
            <rect x="3" y="10" width="2" height="2" />
            <rect x="11" y="10" width="2" height="2" />
            <rect x="2" y="12" width="12" height="2" />
            <rect x="7" y="6" width="2" height="4" />
            <rect x="7" y="11" width="2" height="1" />
        </>
    ),
};

const PixelIcon = ({ name, size = 16, className = '' }) => {
    const shapes = ICONS[name];
    if (!shapes) return null;

    return (
        <svg
            width={size}
            height={size}
            viewBox="0 0 16 16"
            fill="currentColor"
            shapeRendering="crispEdges"
            aria-hidden="true"
            className={`pixel-icon ${className}`.trim()}
        >
            {shapes}
        </svg>
    );
};

export default PixelIcon;
