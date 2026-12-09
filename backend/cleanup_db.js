const db = require('./db');

async function cleanup() {
    const retentionDays = 7;
    console.log(`Starting Database Cleanup (Retention: ${retentionDays} days)...`);

    try {
        // Calculate the threshold date
        const thresholdDate = new Date();
        thresholdDate.setDate(thresholdDate.getDate() - retentionDays);

        // Format date for MySQL: YYYY-MM-DD HH:mm:ss
        const formattedDate = thresholdDate.toISOString().slice(0, 19).replace('T', ' ');

        // acctstarttime is the AP's clock (Event-Timestamp); an AP without NTP wrote fresh rows dated months back
        // and they were deleted the same night (2026-12-09). radacctid grows in insert order, so keep every row
        // inserted after the first one dated inside the retention window. No such row -> delete nothing.
        const [[{ keepFromId }]] = await db.query(
            'SELECT MIN(radacctid) AS keepFromId FROM radacct WHERE acctstarttime >= ?',
            [formattedDate]
        );
        if (keepFromId == null) {
            console.log('No radacct row dated inside the retention window; nothing deleted.');
            process.exit(0);
        }

        console.log(`Deleting records older than: ${formattedDate} and radacctid < ${keepFromId}`);

        // 1. Delete from radacct
        const [result] = await db.execute(
            'DELETE FROM radacct WHERE acctstarttime < ? AND radacctid < ?',
            [formattedDate, keepFromId]
        );

        console.log(`Cleanup completed successfully. Records deleted: ${result.affectedRows}`);
        process.exit(0);
    } catch (err) {
        console.error('Cleanup failed:', err.message);
        process.exit(1);
    }
}

cleanup();
