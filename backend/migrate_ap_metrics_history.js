// Creates ap_metrics_history (AP metrics sampled every 5 minutes, kept 30 days).
// Safe to re-run. Back up the database first.  Run: node migrate_ap_metrics_history.js
const db = require('./db');

const SQL = `CREATE TABLE IF NOT EXISTS ap_metrics_history (
    id BIGINT AUTO_INCREMENT PRIMARY KEY,
    controller VARCHAR(20) NOT NULL,
    ap_id CHAR(36) NOT NULL,
    ap_name VARCHAR(100) NULL,
    bucket DATETIME NOT NULL,
    state VARCHAR(30) NULL,
    retries_5g DECIMAL(5,2) NULL,
    clients SMALLINT UNSIGNED NULL,
    cpu_pct DECIMAL(5,2) NULL,
    mem_pct DECIMAL(5,2) NULL,
    uptime_sec INT UNSIGNED NULL,
    UNIQUE KEY uniq_ap_bucket (ap_id, bucket),
    KEY idx_bucket (bucket)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`;

db.query(SQL)
    .then(() => { console.log('ap_metrics_history ready'); process.exit(0); })
    .catch(err => { console.error('Migration failed:', err.message); process.exit(1); });
