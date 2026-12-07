const fs = require('fs');
const filePath = 'packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts';
let code = fs.readFileSync(filePath, 'utf8');

// Remove the previously added imports
code = code.replace("import axios from 'axios';\nimport { PaymentGatewayConfig } from '../../../../dal/layers/sequelize/model/PaymentGatewayConfig.js';\nimport { getPayUConfig } from '../../../../util/payu/payuConfig.js';\n", "");

// Let's add createRequire at the top if it's not there
if (!code.includes("import { createRequire } from 'module';")) {
  code = code.replace("import fs from 'fs';", "import fs from 'fs';\nimport { createRequire } from 'module';\nconst require = createRequire(import.meta.url);");
}

// Restore the block
const badBlock = `        // Use DB-aware config (same as wallet top-up flow - reads PaymentGatewayConfig table first)
        let payuKey = '';
        let payuSalt = '';
        let verifyUrl = 'https://test.payu.in/merchant/postservice.php?form=2';
        try {
          const dbConfig = await PaymentGatewayConfig.findByPk('payu').catch(() => null);

          let envCfg: any = {};
          try { envCfg = getPayUConfig(); } catch (_e) {}`;

const goodBlock = `        const axios = require('axios');

        // Use DB-aware config (same as wallet top-up flow - reads PaymentGatewayConfig table first)
        let payuKey = '';
        let payuSalt = '';
        let verifyUrl = 'https://test.payu.in/merchant/postservice.php?form=2';
        try {
          const { PaymentGatewayConfig: _PGConfig } = require('../../../../dal/layers/sequelize/model/PaymentGatewayConfig.js');
          const dbConfig = await _PGConfig.findByPk('payu').catch(() => null);

          const { getPayUConfig: _getPayUCfg } = require('../../../../util/payu/payuConfig.js');
          let envCfg: any = {};
          try { envCfg = _getPayUCfg(); } catch (_e) {}`;

code = code.replace(badBlock, goodBlock);

const cryptoBlockOld = `        const hashString = \`\${payuKey}|\${command}|\${var1}|\${payuSalt}\`;
        const hash = crypto.createHash('sha512').update(hashString).digest('hex');`;

const cryptoBlockNew = `        const { createHash } = require('crypto');
        const hashString = \`\${payuKey}|\${command}|\${var1}|\${payuSalt}\`;
        const hash = createHash('sha512').update(hashString).digest('hex');`;

code = code.replace(cryptoBlockOld, cryptoBlockNew);

fs.writeFileSync(filePath, code);
console.log("Restored require and imports!");
