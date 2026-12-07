const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');

// Fix 1: Add || '' for payuCfg in hashString
code = code.replace(
    /const hashString = `\$\{payuCfg\.merchantKey\}\|\$\{command\}\|\$\{var1\}\|\$\{payuCfg\.merchantSalt\}`;/,
    'const hashString = `${payuCfg.merchantKey || \'\'}|${command}|${var1}|${payuCfg.merchantSalt || \'\'}`;'
);

// Fix 2: Remove route: '/wallet'
code = code.replace(
    /route:\s*'\/wallet',\s*/,
    ''
);

fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', code);
console.log("Fixes Applied!");
