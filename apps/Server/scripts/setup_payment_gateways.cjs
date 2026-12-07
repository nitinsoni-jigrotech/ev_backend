/**
 * Production Payment Gateway DB Setup Script
 * Usage:
 *   node setup_payment_gateways.cjs [production|test]
 * 
 * You can also override Production Credentials via environment variables:
 *   PAYU_MERCHANT_KEY_PROD="y5WL7I"
 *   PAYU_MERCHANT_SALT_PROD="<YOUR_PAYU_PROD_SALT>"
 *   node setup_payment_gateways.cjs production
 */

const { Sequelize, DataTypes } = require('sequelize');

const DB_HOST = process.env.DB_HOST || 'localhost';
const DB_PORT = parseInt(process.env.DB_PORT || '5432', 10);
const DB_NAME = process.env.DB_NAME || 'citrine';
const DB_USER = process.env.DB_USER || 'citrine';
const DB_PASS = process.env.DB_PASS || 'citrine';

const targetMode = (process.argv[2] || process.env.PAYMENT_MODE || 'production').toLowerCase();

console.log('---------------------------------------------------------');
console.log(`🔌 Connecting to Database: postgres://${DB_USER}:****@${DB_HOST}:${DB_PORT}/${DB_NAME}`);
console.log(`🎯 Target Operating Mode: ${targetMode.toUpperCase()}`);
console.log('---------------------------------------------------------\n');

const sequelize = new Sequelize(DB_NAME, DB_USER, DB_PASS, {
  host: DB_HOST,
  port: DB_PORT,
  dialect: 'postgres',
  logging: false,
});

const PaymentGatewayConfig = sequelize.define('PaymentGatewayConfig', {
  id: { type: DataTypes.STRING, primaryKey: true },
  displayName: { type: DataTypes.STRING, allowNull: false },
  isEnabled: { type: DataTypes.BOOLEAN, defaultValue: true },
  displayOrder: { type: DataTypes.INTEGER, defaultValue: 0 },
  mode: { type: DataTypes.STRING, defaultValue: 'production' },
  iconUrl: { type: DataTypes.STRING, allowNull: true },
  description: { type: DataTypes.STRING, allowNull: true },
  supportedMethods: { type: DataTypes.JSONB, allowNull: true },
  credentials: { type: DataTypes.JSONB, allowNull: true },
  testCredentials: { type: DataTypes.JSONB, allowNull: true },
  productionCredentials: { type: DataTypes.JSONB, allowNull: true },
  modeConfig: { type: DataTypes.JSONB, allowNull: true },
}, {
  tableName: 'PaymentGatewayConfigs',
  timestamps: true,
});

async function main() {
  try {
    await sequelize.authenticate();
    console.log('✅ DB Connection Successful!\n');

    // 1. PayU Credentials (Supporting custom env overrides for Production Key/Salt)
    const payuTestData = {
      merchantKey: process.env.PAYU_MERCHANT_KEY_TEST || 'Eu4hA6',
      merchantSalt: process.env.PAYU_MERCHANT_SALT_TEST || 'ZjXudXwOjj6favHzET2UFuG9DhcGdAq7',
      baseUrl: 'https://test.payu.in',
    };
    const payuProdData = {
      merchantKey: process.env.PAYU_MERCHANT_KEY_PROD || 'y5WL7I',
      merchantSalt: process.env.PAYU_MERCHANT_SALT_PROD || 'CKYBwB0D44H2p6nqvVjUgIDkXdMXcwKH',
      baseUrl: 'https://secure.payu.in',
    };

    const activePayUCreds = targetMode === 'production' ? payuProdData : payuTestData;

    const [payu, payuCreated] = await PaymentGatewayConfig.findOrCreate({
      where: { id: 'payu' },
      defaults: {
        id: 'payu',
        displayName: 'PayU India',
        isEnabled: true,
        displayOrder: 1,
        mode: targetMode,
        iconUrl: 'https://payu.in/assets/images/payu-logo.svg',
        description: 'Pay via Cards, NetBanking, UPI, Wallets',
        supportedMethods: ['CARD', 'UPI', 'NETBANKING', 'WALLET'],
        testCredentials: payuTestData,
        productionCredentials: payuProdData,
        credentials: activePayUCreds,
      },
    });

    if (!payuCreated) {
      await payu.update({
        isEnabled: true,
        mode: targetMode,
        displayOrder: 1,
        testCredentials: payuTestData,
        productionCredentials: payuProdData,
        credentials: activePayUCreds,
      });
    }

    console.log(`🟢 PayU Config Initialized:`);
    console.log(`   - ID: ${payu.id}`);
    console.log(`   - Mode in DB: ${payu.mode}`);
    console.log(`   - Is Enabled: ${payu.isEnabled}`);
    console.log(`   - Merchant Key: ${(payu.credentials || {}).merchantKey}`);
    console.log(`   - Base URL: ${(payu.credentials || {}).baseUrl}`);
    if (targetMode === 'production' && (payu.credentials || {}).merchantSalt === 'ZjXudXwOjj6favHzET2UFuG9DhcGdAq7') {
      console.log(`   ⚠️ WARNING: Production Merchant Key "${(payu.credentials || {}).merchantKey}" is currently using the DEFAULT TEST SALT!`);
      console.log(`      PayU will return "errorCode: 5019 / Invalid Hash" until you set the REAL Production Salt from PayU Dashboard.`);
      console.log(`      To set real salt, run: PAYU_MERCHANT_SALT_PROD="<your_prod_salt>" node apps/Server/scripts/setup_payment_gateways.cjs production\n`);
    } else {
      console.log(`   - Merchant Salt: [SET]\n`);
    }

    // 2. JigroPay Credentials (Using correct API endpoint https://api.jigropay.com)
    const jigroPayTestData = {
      memberCode: process.env.JIGROPAY_MEMBER_CODE || 'JGP5703260',
      apiKey: process.env.JIGROPAY_API_KEY || '40930368B2E843A3A499',
      secretKey: process.env.JIGROPAY_SECRET_KEY || 'BEF7F02150214D24A1D192E9F168F15416E',
      baseUrl: process.env.JIGROPAY_BASE_URL || 'https://api.jigropay.com',
    };
    const jigroPayProdData = {
      memberCode: process.env.JIGROPAY_MEMBER_CODE || 'JGP5703260',
      apiKey: process.env.JIGROPAY_API_KEY || '40930368B2E843A3A499',
      secretKey: process.env.JIGROPAY_SECRET_KEY || 'BEF7F02150214D24A1D192E9F168F15416E',
      baseUrl: process.env.JIGROPAY_BASE_URL || 'https://api.jigropay.com',
    };

    const activeJigroCreds = targetMode === 'production' ? jigroPayProdData : jigroPayTestData;

    const [jigropay, jigroCreated] = await PaymentGatewayConfig.findOrCreate({
      where: { id: 'jigropay' },
      defaults: {
        id: 'jigropay',
        displayName: 'JigroPay',
        isEnabled: true,
        displayOrder: 2,
        mode: targetMode,
        iconUrl: 'https://jigropay.in/logo.png',
        description: 'Fast UPI and Instant PayIn Service',
        supportedMethods: ['UPI', 'PAYIN'],
        testCredentials: jigroPayTestData,
        productionCredentials: jigroPayProdData,
        credentials: activeJigroCreds,
      },
    });

    if (!jigroCreated) {
      await jigropay.update({
        isEnabled: true,
        mode: targetMode,
        displayOrder: 2,
        testCredentials: jigroPayTestData,
        productionCredentials: jigroPayProdData,
        credentials: activeJigroCreds,
      });
    }

    console.log(`🟣 JigroPay Config Initialized:`);
    console.log(`   - ID: ${jigropay.id}`);
    console.log(`   - Mode in DB: ${jigropay.mode}`);
    console.log(`   - Is Enabled: ${jigropay.isEnabled}`);
    console.log(`   - Member Code: ${(jigropay.credentials || {}).memberCode}`);
    console.log(`   - API Key: ${(jigropay.credentials || {}).apiKey}`);
    console.log(`   - Base URL: ${(jigropay.credentials || {}).baseUrl}\n`);


    console.log('---------------------------------------------------------');
    console.log('🎉 DB Payment Gateway Credentials & Modes Setup Complete!');
    console.log('---------------------------------------------------------');
  } catch (err) {
    console.error('❌ Error initializing DB Payment Gateway Configs:', err.message);
    process.exit(1);
  } finally {
    await sequelize.close();
  }
}

main();
