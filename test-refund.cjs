const { Sequelize, DataTypes, Op } = require('sequelize');

const sequelize = new Sequelize('jakhar_ev', 'postgres', 'password', {
    host: 'localhost',
    dialect: 'postgres',
    logging: false
});

async function runTest() {
    try {
        const topups = await sequelize.query(`SELECT * FROM "WalletTopUp" WHERE status = 'success' AND "gatewayRef" IS NOT NULL LIMIT 1`, { type: Sequelize.QueryTypes.SELECT });
        if (topups.length === 0) {
            console.log("No valid topups found for refund test!");
            process.exit(0);
        }
        const topup = topups[0];
        console.log("Found valid topup:", topup.id, "User:", topup.userId);

        const users = await sequelize.query(`SELECT * FROM "User" WHERE id = '${topup.userId}'`, { type: Sequelize.QueryTypes.SELECT });
        if (users.length === 0) {
            console.log("User not found!");
            process.exit(0);
        }
        const user = users[0];
        console.log("User Wallet Balance:", user.walletBalance);

        // Update user balance to make sure they have enough for refund
        await sequelize.query(`UPDATE "User" SET "walletBalance" = 100 WHERE id = '${user.id}'`);
        
        console.log(`Ready to test Bank Refund API for User: ${user.id} with Amount: 50`);
    } catch(e) {
        console.error(e);
    }
}
runTest();
