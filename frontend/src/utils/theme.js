import { useSyncExternalStore } from 'react';

const STORAGE_KEY = 'theme';
const listeners = new Set();
let mediaListenerAttached = false;

const getStoredTheme = () => {
    try {
        const saved = localStorage.getItem(STORAGE_KEY);
        if (saved === 'light' || saved === 'dark') return saved;
    } catch {
        // Ignore storage errors (private mode, restricted storage, etc.)
    }
    return null;
};

const getSystemTheme = () => {
    if (typeof window !== 'undefined' && window.matchMedia) {
        return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
    }
    return 'light';
};

const applyTheme = (theme) => {
    if (typeof document !== 'undefined') {
        document.documentElement.setAttribute('data-theme', theme);
    }
};

export const getTheme = () => {
    if (typeof document !== 'undefined') {
        const attr = document.documentElement.getAttribute('data-theme');
        if (attr === 'light' || attr === 'dark') return attr;
    }
    const resolved = getStoredTheme() || getSystemTheme();
    applyTheme(resolved);
    return resolved;
};

const notify = () => {
    listeners.forEach((listener) => listener());
};

export const setTheme = (nextTheme) => {
    const theme = nextTheme === 'dark' ? 'dark' : 'light';
    applyTheme(theme);
    try {
        localStorage.setItem(STORAGE_KEY, theme);
    } catch {
        // Ignore storage errors
    }
    notify();
};

export const toggleTheme = () => {
    setTheme(getTheme() === 'dark' ? 'light' : 'dark');
};

const subscribe = (listener) => {
    listeners.add(listener);

    if (!mediaListenerAttached && typeof window !== 'undefined' && window.matchMedia) {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const onChange = (e) => {
            if (!getStoredTheme()) {
                applyTheme(e.matches ? 'dark' : 'light');
                notify();
            }
        };
        if (mq.addEventListener) {
            mq.addEventListener('change', onChange);
        } else if (mq.addListener) {
            mq.addListener(onChange);
        }
        mediaListenerAttached = true;
    }

    return () => {
        listeners.delete(listener);
    };
};

export const useTheme = () => {
    const theme = useSyncExternalStore(subscribe, getTheme, () => 'light');
    return { theme, setTheme, toggleTheme };
};
