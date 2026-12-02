/**
 * Migration Script: Map existing APs to NAS IP addresses
 *
 * This script analyzes active and historical sessions to map MAC-based
 * access_points records to their corresponding NAS IP addresses.
 */

const db = require('./db');

async function migrateToNasIp() {
    console.log('Starting migration to NAS IP-based AP tracking...\n');

    try {
        // 0. Schema: add nas_ip_address (+ unique index) and make mac_address NULLable. Idempotent.
        console.log('Step 0: Ensuring access_points schema...');
        const [[{ hasCol }]] = await db.execute(`
            SELECT COUNT(*) AS hasCol FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_points' AND COLUMN_NAME = 'nas_ip_address'
        `);
        if (!hasCol) {
            await db.execute('ALTER TABLE access_points ADD COLUMN nas_ip_address VARCHAR(45) NULL AFTER id');
            console.log('  + added column nas_ip_address');
        }
        const [[{ hasIdx }]] = await db.execute(`
            SELECT COUNT(*) AS hasIdx FROM information_schema.STATISTICS
            WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = 'access_points'
              AND COLUMN_NAME = 'nas_ip_address' AND NON_UNIQUE = 0
        `);
        if (!hasIdx) {
            await db.execute('ALTER TABLE access_points ADD UNIQUE INDEX uniq_ap_nas_ip_address (nas_ip_address)');
            console.log('  + added unique index uniq_ap_nas_ip_address');
        }
        await db.execute('ALTER TABLE access_points MODIFY mac_address VARCHAR(17) NULL');
        await db.execute("UPDATE access_points SET mac_address = NULL WHERE mac_address = ''");
        console.log('  mac_address is NULLable; empty values normalized to NULL\n');

        // 1. Get mapping of BSSID -> NAS IP from recent sessions
        console.log('Step 1: Analyzing radacct sessions to find BSSID -> NAS IP mappings...');

        const [sessions] = await db.execute(`
            SELECT
                SUBSTRING_INDEX(calledstationid, ':', 1) as bssid,
                nasipaddress,
                COUNT(*) as session_count
            FROM radacct
            WHERE acctstarttime >= DATE_SUB(NOW(), INTERVAL 7 DAY)
            GROUP BY SUBSTRING_INDEX(calledstationid, ':', 1), nasipaddress
            ORDER BY session_count DESC
        `);

        console.log(`Found ${sessions.length} unique BSSID -> NAS IP combinations\n`);

        // 2. Build a map of normalized BSSID -> NAS IP
        const bssidToNasIp = new Map();

        sessions.forEach(session => {
            const bssid = session.bssid.replace(/[^a-fA-F0-9]/g, '').toUpperCase();
            const nasIp = session.nasipaddress;

            if (!bssidToNasIp.has(bssid)) {
                bssidToNasIp.set(bssid, {
                    nasIp,
                    sessionCount: session.session_count
                });
            } else {
                // If we already have this BSSID, keep the one with more sessions
                const existing = bssidToNasIp.get(bssid);
                if (session.session_count > existing.sessionCount) {
                    bssidToNasIp.set(bssid, {
                        nasIp,
                        sessionCount: session.session_count
                    });
                }
            }
        });

        console.log(`Step 2: Processing ${bssidToNasIp.size} unique BSSIDs...\n`);

        // 3. Get all APs with MAC addresses
        const [aps] = await db.execute(`
            SELECT id, mac_address, name, nas_ip_address
            FROM access_points
            WHERE mac_address IS NOT NULL AND mac_address != ''
        `);

        console.log(`Step 3: Found ${aps.length} APs with MAC addresses\n`);

        // 4. Update APs with their NAS IP
        let updated = 0;
        let skipped = 0;
        let notFound = 0;

        for (const ap of aps) {
            const normalizedMac = ap.mac_address.replace(/[^a-fA-F0-9]/g, '').toUpperCase();

            if (bssidToNasIp.has(normalizedMac)) {
                const mapping = bssidToNasIp.get(normalizedMac);

                // Update the AP with NAS IP
                await db.execute(
                    'UPDATE access_points SET nas_ip_address = ? WHERE id = ?',
                    [mapping.nasIp, ap.id]
                );

                console.log(`✓ Updated AP "${ap.name}" (${ap.mac_address}) -> ${mapping.nasIp} (${mapping.sessionCount} sessions)`);
                updated++;
            } else {
                console.log(`✗ No NAS IP found for AP "${ap.name}" (${ap.mac_address})`);
                notFound++;
            }
        }

        console.log(`\n=== Migration Summary ===`);
        console.log(`Total APs processed: ${aps.length}`);
        console.log(`Successfully updated: ${updated}`);
        console.log(`Not found in sessions: ${notFound}`);
        console.log(`Skipped: ${skipped}`);

        // 5. Show current active NAS IPs without registered APs
        console.log(`\n=== Active NAS IPs without registered APs ===`);
        const [activeNasIps] = await db.execute(`
            SELECT DISTINCT nasipaddress, COUNT(*) as active_sessions
            FROM radacct
            WHERE acctstoptime IS NULL
            GROUP BY nasipaddress
            ORDER BY nasipaddress
        `);

        const [registeredIps] = await db.execute(`
            SELECT DISTINCT nas_ip_address
            FROM access_points
            WHERE nas_ip_address IS NOT NULL
        `);

        const registeredSet = new Set(registeredIps.map(r => r.nas_ip_address));

        activeNasIps.forEach(nas => {
            if (!registeredSet.has(nas.nasipaddress)) {
                console.log(`! ${nas.nasipaddress} (${nas.active_sessions} active sessions) - will be auto-registered as "Unknown AP"`);
            }
        });

        console.log('\n✅ Migration completed successfully!');
        console.log('Note: Unknown APs will be auto-registered when you access the Access Points page.\n');

    } catch (error) {
        console.error('❌ Migration failed:', error);
        throw error;
    } finally {
        process.exit(0);
    }
}

// Run migration
migrateToNasIp();
