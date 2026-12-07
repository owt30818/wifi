const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const dotenv = require('dotenv');
const authRoutes = require('./routes/auth');
const deviceRoutes = require('./routes/devices');
const dashboardRoutes = require('./routes/dashboard');
const userRoutes = require('./routes/users');
const accessPointsRouter = require('./routes/access_points');
const portalRoutes = require('./routes/portal');
const invitationsRouter = require('./routes/invitations');
const path = require('path');
const cluster = require('cluster');
const os = require('os');
const compression = require('compression');

if (cluster.isMaster) {
    const numCPUs = os.cpus().length;
    console.log(`Master process ${process.pid} is running. Spawning ${numCPUs} workers...`);

    for (let i = 0; i < numCPUs; i++) {
        cluster.fork();
    }

    cluster.on('exit', (worker, code, signal) => {
        console.log(`Worker process ${worker.process.pid} died. Spawning a new worker...`);
        cluster.fork();
    });
} else {
    const app = express();
    const PORT = process.env.PORT || 3000;

    // Trust proxy - only the local host and the tunnel/proxy subnet; clients outside it cannot spoof X-Forwarded-For
    app.set('trust proxy', ['loopback', '10.161.48.0/23']);

    // HTTP Compression
    app.use(compression());

    // Security Middleware
    app.use(helmet({
        contentSecurityPolicy: false // Disable CSP for SPA compatibility
    }));

    // CORS Configuration
    const allowedOrigins = process.env.CORS_ORIGINS
        ? process.env.CORS_ORIGINS.split(',')
        : ['http://localhost:3000', 'http://127.0.0.1:3000'];
    app.use(cors({
        origin: (origin, callback) => {
            // Allow requests with no origin (mobile apps, curl, etc.)
            if (!origin) return callback(null, true);
            if (allowedOrigins.includes(origin)) {
                return callback(null, true);
            }
            return callback(null, true); // Allow all for now, but log
        },
        credentials: true
    }));

    // Rate Limiting for Auth endpoints
    const authLimiter = rateLimit({
        windowMs: 15 * 60 * 1000, // 15 minutes
        max: 30, // 30 attempts per window (increased from 10 for high traffic)
        message: { error: 'Too many login attempts. Please try again later.' },
        standardHeaders: true,
        legacyHeaders: false
    });

    // General API rate limiter
    const apiLimiter = rateLimit({
        windowMs: 1 * 60 * 1000, // 1 minute
        max: 500, // 500 requests per minute (increased from 100 for 500+ concurrent users)
        message: { error: 'Too many requests. Please slow down.' },
        standardHeaders: true,
        legacyHeaders: false
    });

    app.use(express.json());

    // Public Routes (No JWT required)
    app.use('/portal', portalRoutes);

    // Protected Routes
    app.use('/api/auth', authLimiter, authRoutes);
    app.use('/api/devices', apiLimiter, deviceRoutes);
    app.use('/api/dashboard', apiLimiter, dashboardRoutes);
    app.use('/api/users', apiLimiter, userRoutes);
    app.use('/api/access-points', apiLimiter, accessPointsRouter);
    app.use('/api/troubleshoot', apiLimiter, require('./routes/troubleshoot'));

    // Sample AP metrics every 5 minutes (no-op when UniFi is not configured)
    require('./services/apHistory').start();
    app.use('/api/invitations', apiLimiter, invitationsRouter);
    app.use('/api/settings', apiLimiter, require('./routes/settings'));

    // Health Check
    app.get('/api/health', (req, res) => {
        res.send('WIFI Admin Portal API is running');
    });

    // Serve Static Frontend
    const path = require('path');
    app.use(express.static(path.join(__dirname, '../frontend/dist')));

    // SPA Fallback
    app.get(/(.*)/, (req, res) => {
        res.sendFile(path.join(__dirname, '../frontend/dist', 'index.html'));
    });

    app.listen(PORT, () => {
        console.log(`Worker process ${process.pid} started. Server running on port ${PORT}`);
    });
}
