# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

WiFi Admin Portal is a web-based administration system for managing a FreeRADIUS server. The application provides device management, user management, real-time session monitoring, and network statistics through a modern React frontend and Node.js backend.

**Current Version:** v1.0.2

## Technology Stack

- **Frontend:** React 19 with Vite, vanilla CSS (flat design, light/dark themes via `data-theme`), Lucide Icons
- **Backend:** Node.js with Express, clustering for multi-core CPU support
- **Database:** MySQL with FreeRADIUS schema
- **Authentication:** JWT tokens with bcrypt password hashing

## Development Commands

### Backend Development

```bash
cd backend

# Install dependencies
npm install

# Start the production server (with clustering)
node server.js

# Database utilities
node check_admin_db.js          # Verify admin database setup
node reset_admin_password.js    # Reset admin password
node verify_schema.js           # Check database schema
node optimize_db.js             # Apply database optimizations
node apply_schema.js            # Create required portal tables
```

### Frontend Development

```bash
cd frontend

# Install dependencies
npm install

# Development server with hot reload (proxies /api to localhost:3000)
npm run dev

# Production build
npm run build

# Lint code
npm run lint

# Preview production build
npm preview
```

## Architecture

### Backend Structure

**Entry Point:** `backend/server.js`
- Uses Node.js clustering (spawns workers based on CPU cores)
- Master process manages worker processes and auto-restarts on crash
- Each worker runs the full Express application

**Key Middleware Stack:**
1. Compression (gzip/brotli)
2. Helmet (security headers)
3. CORS (configurable allowed origins)
4. Rate limiting (per-endpoint)
5. JWT verification (protected routes)

**Database Connection:** `backend/db.js`
- Connection pool with 50 concurrent connections
- UTF-8mb4 charset for full Unicode support
- Shared across all worker processes

**Route Architecture:**

All routes follow a RESTful pattern and are mounted under `/api`:

- `/api/auth` - Authentication (login, register, role-based)
- `/api/devices` - Device management (CRUD, bulk operations, MAC address validation)
- `/api/dashboard` - Statistics with 30-second caching; `/api/dashboard/unifi` returns UniFi controller status, non-ONLINE APs, RADIUS profiles whose acct secret differs from auth (`radius_mismatch`, names only) and APs with accounting-SSID clients but no radacct inserted in 6h (`acct_missing`, `apHistory.accountingGaps`; "inserted" is by radacctid since AP clocks can be wrong) and NAS whose fresh rows are dated 1+ day back (`acct_clock_skew`, `apHistory.clockSkew`)
- `/api/users` - Portal user management
- `/api/access-points` - AP status and client counts (enriched with UniFi state/model/firmware when configured)
- `/api/invitations` - Signup invitation codes
- `/api/troubleshoot` - Per-device diagnosis (`/search?q=`, `/device/:mac`): portal registration, radcheck policy, radacct sessions, radpostauth accept/reject, UniFi client + AP state; rules in `backend/services/diagnose.js`
- `/api/settings` - Application settings (configurable APP_NAME)

**Public routes (no JWT):**
- `/portal/*` - Public portal endpoints

**Authentication Middleware:** `backend/middleware/auth.js`
- `verifyToken` - Validates JWT on all protected routes
- `isAdmin` - Checks for super_admin, sub_admin, or admin role
- `isSuperAdmin` - Stricter check for super_admin or admin only

### Frontend Structure

**Entry Point:** `frontend/src/main.jsx` → `App.jsx`

**Context:**
- `AuthContext` (`frontend/src/context/AuthContext.jsx`) - Global authentication state
  - Stores user, token, role in localStorage
  - Provides `login()`, `logout()`, `isAdmin()`, `isSuperAdmin()`, `isSubAdmin()`
  - Auto-logout on 401 responses via axios interceptor

**Routing Pattern:** `App.jsx`
- Public routes: `/login`, `/signup`
- Protected routes: Require authentication (redirect to `/login` if not logged in)
- Admin routes: Require admin/super_admin/sub_admin role (redirect to `/` if not admin)

**Pages:**
- `Dashboard.jsx` - Admin-only: KPI strip, per-AP client table, recent connections
- `Devices.jsx` - Device management with server-side pagination, search, bulk operations
- `OnlineUsers.jsx` - Admin-only: Real-time active sessions with AP/SSID details
- `Users.jsx` - Admin-only: Portal user management
- `AccessPoints.jsx` - Admin-only: AP status monitoring
- `Invitations.jsx` - Admin-only: Manage signup invitation codes
- `Troubleshoot.jsx` - Admin-only: "인터넷이 끊겨요/느려요" lookup by MAC/alias/IP with rule-based diagnosis
- `MyDevice.jsx` - Regular user view: Self-service device registration
- `Admin.jsx` - Admin user management (super admin only)
- `Login.jsx`, `Signup.jsx` - Authentication pages

**Components:**
- `Navbar.jsx` - Left sidebar for admins (one swipeable top row under 768px), top bar for regular users; theme toggle
- `Footer.jsx` - System status and version display

### Database Schema

The application uses **two database layers:**

1. **FreeRADIUS tables** (pre-existing):
   - `radcheck` - User authentication (MAC-based)
   - `radacct` - Accounting sessions (active connections)
   - `nas` - Network Access Server configuration

2. **Portal tables** (created by `backend/schema.sql`):
   - `portal_admins` - Admin users (super_admin, sub_admin)
   - `portal_users` - Regular portal users (students)
   - `managed_devices` - Device metadata (alias, group, status, SSID policy)
   - `access_points` - AP friendly names and locations
   - `signup_invitations` - Invitation codes for user registration

**Critical Database Relationships:**
- `managed_devices.mac_address` links to FreeRADIUS `radcheck.username` (both use MAC format)
- `managed_devices.user_id` → `portal_users.id` (nullable, for user-owned devices)
- Active sessions join `radacct` with `managed_devices` on MAC address

**MAC Address Format:** Consistently use `AA-BB-CC-DD-EE-FF` (uppercase, dash-separated)

### Authentication & Authorization

**Three User Roles:**
1. **super_admin** - Full system access, can manage all users and admins
2. **sub_admin** - Limited admin with group/SSID restrictions
3. **user** - Regular portal users (students), can only manage their own devices

**JWT Flow:**
1. Login via `/api/auth/login` returns `{ token, username, role, allowed_groups, allowed_ssids }`
2. Frontend stores in localStorage and sets axios default header
3. All API requests include `Authorization: Bearer <token>`
4. Backend middleware verifies token on protected routes
5. Auto-logout on token expiration (401 response)

**Rate Limiting:**
- Auth endpoints: 10 attempts per 15 minutes
- General API: 100 requests per minute

### Environment Configuration

**Backend `.env` (required):**
```
PORT=3000
APP_NAME="Wifi Admin Portal"
DB_HOST=localhost
DB_USER=radius
DB_PASSWORD=<DB_PASSWORD>
DB_NAME=radius
JWT_SECRET=your_secure_random_secret_key
CORS_ORIGINS=http://localhost:3000
```

**UniFi integration (optional, `backend/.env`):** `UNIFI_UDM_*` and `UNIFI_OS_SERVER_*` (`_URL`, `_API_KEY`, `_CA_CERT`, `_SITE`), see `backend/.env.example`. Empty URL/key = that controller is skipped. `backend/services/unifi.js` calls the official local Network Integration API (read-only GETs), caches 60s per worker, pins the controller cert. Self-checks: `node backend/test_unifi.js`, `node backend/test_troubleshoot.js`, `node backend/test_ap_history.js`.

**AP metrics history:** the official API has no history, so `backend/services/apHistory.js` samples every AP every 5 minutes into `ap_metrics_history` (create with `node backend/migrate_ap_metrics_history.js`), keeps 30 days, dedups across cluster workers via `UNIQUE(ap_id, bucket)`. Read via `GET /api/access-points/history/:unifiId?range=24h|7d|30d`; charts are plain SVG (`frontend/src/components/MetricChart.jsx`).

**Frontend `.env` (optional):**
```
VITE_APP_NAME="Your Custom WiFi Name"
```
- Used for branding (browser title, navbar heading)
- Fallback: "WIFI Admin Portal"
- Applied dynamically in App.jsx via `document.title`

### Performance Optimizations

- **Node.js Clustering:** Multi-process server for CPU core utilization
- **HTTP Compression:** Gzip/Brotli for reduced payload size
- **Database Indexing:** Critical indexes on FreeRADIUS tables (applied via `optimize_db.js`)
- **Server-side Pagination:** All large data sets (devices, sessions) paginated at database level
- **Caching:** 30-second in-memory cache for dashboard statistics
- **Connection Pool:** 50 concurrent MySQL connections

### Development Notes

**Vite Development Server:**
- Frontend dev server proxies `/api/*` requests to backend at `http://localhost:3000`
- Requires backend server running separately: `cd backend && node server.js`

**Production Deployment:**
1. Build frontend: `cd frontend && npm run build`
2. Backend serves static files from `../frontend/dist`
3. SPA fallback: All non-API routes serve `index.html`

**Database Migration Scripts:**
- `backend/migrate_*.js` - Various schema migrations (historical)
- `backend/apply_schema.js` - Creates portal tables if missing
- Always backup database before running migrations

**Security Headers:**
- Helmet enabled with CSP disabled (SPA compatibility)
- CORS origins configurable via environment variable
- Rate limiting on all endpoints

**Common Development Patterns:**
- MAC addresses: Always uppercase with dashes (`AA-BB-CC-DD-EE-FF`)
- Database queries: Use parameterized queries (prepared statements)
- Error handling: Return `{ error: 'message' }` JSON for API errors
- Frontend state: Use React hooks (useState, useEffect, useContext)
- API calls: Centralized via axios with interceptors in AuthContext

### Branding Customization

Application name is configurable via environment variables:
- Backend: `APP_NAME` in `backend/.env` - affects API responses
- Frontend: `VITE_APP_NAME` in `frontend/.env` - affects UI display
- Changes require rebuild for frontend (`npm run build`)
- Frontend dynamically sets `document.title` on mount

### Common Troubleshooting

**Blank page on /Devices:**
- Check browser console for JavaScript errors
- Ensure all required state variables are initialized (e.g., `bulkGenericGroup`)

**Database connection errors:**
- Verify MySQL is running
- Check credentials in `backend/.env`
- Ensure FreeRADIUS schema is installed

**401 Unauthorized errors:**
- Token may be expired - logout and login again
- Check JWT_SECRET matches between sessions
- Verify Authorization header is being sent

**Clustering issues:**
- Check server.log for worker crashes
- Verify all workers share same database connection
- Avoid session state in worker memory (use JWT/database)
