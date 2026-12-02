# WiFi Admin Portal (v1.0.3)

A web-based administration portal for managing a FreeRADIUS server. Administrators can easily manage users, devices, and view network statistics through a modern dashboard.

## 📚 Documentation

- **[SYSTEM_STATUS.md](docs/SYSTEM_STATUS.md)** - Complete system status report and architecture overview
- **[OPERATIONS_GUIDE.md](docs/OPERATIONS_GUIDE.md)** - Daily operations, monitoring, backup, and troubleshooting
- **[NETWORK_EXPANSION_PLAN.md](docs/NETWORK_EXPANSION_PLAN.md)** - Network interface (`ens20`) expansion and FreeRADIUS integration plan
- **[CODE_REVIEW.md](docs/CODE_REVIEW.md)** - Deep-dive code review findings for bulk SSID update feature
- **[CLAUDE.md](CLAUDE.md)** - Development guidelines and project context for AI assistants
- **[CHANGELOG.md](CHANGELOG.md)** - Detailed version history

## Features

- **Dashboard**: Real-time network statistics (Online users, Device distribution, etc.) with 30s caching.
- **Online Users**: Real-time active session monitoring with AP/SSID details and server-side pagination.
- **Device Management**:
    - **Advanced Search**: Filter by MAC, Alias, or Group (Server-side).
    - **Auto-Formatting**: Automatic MAC address input formatting.
    - Register/Block/Unblock devices.
    - Bulk Upload (CSV/Text) with loading indicators.
    - Group management and CSV Export.
- **User Management**: Manage portal admin users.
- **Access Points**: View AP status and connected client counts.
- **Performance & Scalability**:
    - **Node.js Clustering**: Multi-process support for multi-core CPUs.
    - **HTTP Compression**: Gzip/Brotli support for faster loading.
    - **DB Optimization**: Indexed FreeRADIUS tables and expanded connection pool (50).
- **Security**:
    - JWT-based authentication with auto-logout.
    - Rate limiting and security headers (Helmet).
    - Configurable CORS origins.
- **UI/UX**: Modern glassmorphism design with a persistent status footer.

## Technology Stack

- **Frontend**: React (Vite), Vanilla CSS, Chart.js, Lucide Icons
- **Backend**: Node.js (Express)
- **Database**: MySQL (FreeRADIUS Schema)
- **Authentication**: JWT, bcrypt

## Installation

### Prerequisites
- Node.js (v18+)
- MySQL Server (with FreeRADIUS schema)

### 1. Backend Setup
Navigate to the `backend` directory and install dependencies:

```bash
cd backend
npm install
```

Create a `.env` file (you can copy `.env.example` as a template):

```env
PORT=3000
APP_NAME="Wifi Admin Portal"
DB_HOST=localhost
DB_USER=radius
DB_PASSWORD=<DB_PASSWORD>
DB_NAME=radius
JWT_SECRET=your_secure_random_secret_key
CORS_ORIGINS=http://localhost:3000
```

Start the server: `node server.js`

### 2. Frontend Setup
Navigate to the `frontend` directory and install dependencies:

```bash
cd frontend
npm install
```

Create a `.env` file to customize the portal branding:

```env
VITE_APP_NAME="Your Custom WiFi Name"
```

Build and serve:

```bash
npm run build
```

## Quick Start

### Production Deployment

The system is configured to auto-start on boot via systemd:

```bash
# Check service status
systemctl status wifi-admin-portal
systemctl status freeradius
systemctl status mariadb

# Restart services
sudo systemctl restart wifi-admin-portal

# View logs
journalctl -u wifi-admin-portal -f
```

**Access the portal:** http://your-server-ip:3000

For detailed operations guide, see [OPERATIONS_GUIDE.md](docs/OPERATIONS_GUIDE.md).

## Changelog

### v1.0.3 (2026-03-30)
- **AP Tracking Migration**: Migrated from BSSID to NAS IP-based AP identification
- **Performance Improvements**:
  - Rate limiting increased: 100 → 500 req/min
  - Connection pool optimized: 50 → 30 per worker (60 total)
  - Trust proxy enabled for proper rate limiting behind reverse proxy
- **Database Optimization**: Cleaned up duplicate AP records (48 → 26)
- **Documentation**: Added comprehensive system status and operations guides

### v1.0.2
- **CSV Export Fix**: Resolved character encoding issues in CSV exports
- **UI Refinement**: Improved navbar and overall user interface

### v1.0.1
- **Dynamic Title Fix**: Resolved issue where browser tab title displayed raw environment variable placeholders.
- **Improved Branding Reliability**: Added fallback values and dynamic document title updates in React.

### v1.0.0
- **Configurable Application Name**: Branding (e.g., "양서고등학교 WIFI") can now be changed via `VITE_APP_NAME` environment variable.
- **Environment Templates**: Added `.env.example` to both frontend and backend for easier setup.
- **Production Version**: Officially reached stable version 1.0.0.

### v0.8.11

### v0.8.10
- **Bug Fix**: Fixed a critical `ReferenceError` on the `/Devices` page where `bulkGenericGroup` was not defined, causing a blank page.
- **Stability**: Verified backend connectivity and service restoration after system reboot.

### v0.8.9
- **Performance Optimization**:
    - **Node.js Clustering**: Multi-core CPU utilization for high traffic.
    - **HTTP Compression**: Gzip compression for faster data transfer.
    - **DB Indexing**: Added critical indexes to FreeRADIUS tables.
    - **Connection Pool**: Increased DB concurrent connections to 50.
- **Server-side Processing**:
    - **Pagination**: Efficiently handle thousands of devices and sessions.
    - **Sorting & Searching**: Offloaded sorting/filtering to the database.
- **Caching**: 30-second in-memory cache for dashboard statistics.

### v0.8.2
- **Restored Online Users**: Standalone page for real-time session monitoring.
- **SQL Fix**: Resolved collation mismatch in cross-table joins.

### v0.8.1
- **Advanced Search**: Category-based device searching.
- **Footer**: Added persistent system status and version info.
- **UI Alignment**: Consistent styling across all management pages.

### v0.8
- **Security Hardening**: Added Helmet, Rate Limiting, and CORS configuration.

### v0.7
- **UX Improvements**: Better Bulk Add modal with loading states and auto-close.

### v0.6
- **JWT Protection**: Implemented secure authentication across all routes.

## License
MIT
