/**
 * Cleanup Script: Remove duplicate APs with same NAS IP
 *
 * Since we now use NAS IP instead of BSSID, we can have multiple
 * AP records with the same NAS IP (from different BSSIDs).
 * This script keeps the best-named AP for each NAS IP and removes duplicates.
 */

const db = require('./db');

async function cleanupDuplicateAps() {
    console.log('Starting duplicate AP cleanup...\n');

    try {
        // 1. Find APs with same NAS IP
        const [duplicates] = await db.execute(`
            SELECT nas_ip_address, COUNT(*) as count
            FROM access_points
            WHERE nas_ip_address IS NOT NULL
            GROUP BY nas_ip_address
            HAVING count > 1
            ORDER BY count DESC
        `);

        console.log(`Found ${duplicates.length} NAS IPs with duplicate AP records\n`);

        if (duplicates.length === 0) {
            console.log('✅ No duplicates found. Database is clean!');
            return;
        }

        let totalRemoved = 0;

        for (const dup of duplicates) {
            const nasIp = dup.nas_ip_address;
            console.log(`\n=== Processing ${nasIp} (${dup.count} records) ===`);

            // Get all APs for this NAS IP
            const [aps] = await db.execute(
                'SELECT id, name, mac_address FROM access_points WHERE nas_ip_address = ? ORDER BY name',
                [nasIp]
            );

            // Find the best AP to keep:
            // Priority: 1) Named APs (U6-LR_xx) 2) Shortest "Unknown AP" name
            let bestAp = aps[0];
            for (const ap of aps) {
                // Prefer properly named APs over "Unknown AP"
                if (!bestAp.name.startsWith('Unknown AP') && ap.name.startsWith('Unknown AP')) {
                    continue; // Keep current bestAp
                }
                if (bestAp.name.startsWith('Unknown AP') && !ap.name.startsWith('Unknown AP')) {
                    bestAp = ap; // Replace with properly named AP
                    continue;
                }
                // If both are "Unknown AP" or both are properly named, prefer shorter name
                if (ap.name.length < bestAp.name.length) {
                    bestAp = ap;
                }
            }

            console.log(`  ✓ Keeping: "${bestAp.name}" (ID: ${bestAp.id}, MAC: ${bestAp.mac_address || 'N/A'})`);

            // Remove all others
            for (const ap of aps) {
                if (ap.id !== bestAp.id) {
                    await db.execute('DELETE FROM access_points WHERE id = ?', [ap.id]);
                    console.log(`  ✗ Removed: "${ap.name}" (ID: ${ap.id}, MAC: ${ap.mac_address || 'N/A'})`);
                    totalRemoved++;
                }
            }
        }

        console.log(`\n=== Cleanup Summary ===`);
        console.log(`Duplicate NAS IPs: ${duplicates.length}`);
        console.log(`Total APs removed: ${totalRemoved}`);
        console.log('\n✅ Cleanup completed successfully!');

        // Show final AP count
        const [[{total}]] = await db.execute('SELECT COUNT(*) as total FROM access_points');
        console.log(`\nFinal AP count: ${total}`);

    } catch (error) {
        console.error('❌ Cleanup failed:', error);
        throw error;
    } finally {
        process.exit(0);
    }
}

// Run cleanup
cleanupDuplicateAps();
