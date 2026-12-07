const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');

// Move txnId up
code = code.replace(
    /const command = 'cancel_refund_transaction';\s*const var1 = payuTxnId;\s*\/\/\s*Original PayU Transaction ID\s*const var2 = String\(txnId\);/,
    `const command = 'cancel_refund_transaction';\n          const var1 = payuTxnId;\n          const var2 = String(txnId);`
);

// We need to move `const txnId = \`WTX-REF-\${Date.now()}\`;` above the PayU logic
code = code.replace(
    /const payuTxnId = validTopUp\.gatewayRef;\s*\/\/ ==========================================\s*\/\/ REAL PAYU REFUND API INTEGRATION/,
    `const payuTxnId = validTopUp.gatewayRef;\n\n      const txnId = \`WTX-REF-\${Date.now()}\`;\n\n      // ==========================================\n      // REAL PAYU REFUND API INTEGRATION`
);

// Remove the old txnId
code = code.replace(
    /\/\/ Simulate successful refund to bank\s*const newBalance = oldBalance - amt;\s*await user\.update\(\{ walletBalance: newBalance \}\);\s*const txnId = `WTX-REF-\$\{Date\.now\(\)\}`;/,
    `// Simulate successful refund to bank\n      const newBalance = oldBalance - amt;\n      await user.update({ walletBalance: newBalance });`
);

// Fix key append
code = code.replace(
    /formData\.append\('key', payuCfg\.merchantKey\);/,
    `formData.append('key', payuCfg.merchantKey || '');`
);

// Fix sequelize EvNotification fallback
code = code.replace(
    /const EvNotification = sequelize\.models\.EvNotification \|\| sequelize\.models\.Notification; \/\/ Fallback\s*if \(EvNotification\) \{/,
    `if (EvNotification) {`
);

fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', code);
console.log("TS Fixes Applied!");
