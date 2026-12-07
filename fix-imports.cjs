const fs = require('fs');
const filePath = 'packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts';
let code = fs.readFileSync(filePath, 'utf8');

// Add imports if they don't exist
if (!code.includes("import axios from 'axios';")) {
  code = code.replace("import fs from 'fs';", "import fs from 'fs';\nimport axios from 'axios';\nimport { PaymentGatewayConfig } from '../../../../dal/layers/sequelize/model/PaymentGatewayConfig.js';\nimport { getPayUConfig } from '../../../../util/payu/payuConfig.js';");
}

// Fix the refund block
const oldBlock = `        const axios = require('axios');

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

const newBlock = `        // Use DB-aware config (same as wallet top-up flow - reads PaymentGatewayConfig table first)
        let payuKey = '';
        let payuSalt = '';
        let verifyUrl = 'https://test.payu.in/merchant/postservice.php?form=2';
        try {
          const dbConfig = await PaymentGatewayConfig.findByPk('payu').catch(() => null);

          let envCfg: any = {};
          try { envCfg = getPayUConfig(); } catch (_e) {}`;

code = code.replace(oldBlock, newBlock);

const cryptoBlockOld = `        const { createHash } = require('crypto');
        const hashString = \`\${payuKey}|\${command}|\${var1}|\${payuSalt}\`;
        const hash = createHash('sha512').update(hashString).digest('hex');`;

const cryptoBlockNew = `        const hashString = \`\${payuKey}|\${command}|\${var1}|\${payuSalt}\`;
        const hash = crypto.createHash('sha512').update(hashString).digest('hex');`;

code = code.replace(cryptoBlockOld, cryptoBlockNew);


fs.writeFileSync(filePath, code);
console.log("Imports fixed");
