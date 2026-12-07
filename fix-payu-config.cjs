const fs = require('fs');
let code = fs.readFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', 'utf8');

// Replace getPayUConfig with DB-aware resolveActivePayUConfig pattern
const oldBlock = `        try {
          const { getPayUConfig } = require('../../../../util/payu/payuConfig.js');
          const crypto = require('crypto');
          const axios = require('axios');
          
          const payuCfg = getPayUConfig();
          const command = 'cancel_refund_transaction';
            const var1 = payuTxnId;
            const var2 = String(txnId); // Our Refund Reference ID
          const var3 = amt.toFixed(2); // Amount to refund
  
          // Hash format for Refund API: key|command|var1|salt
          const hashString = \`\${payuCfg.merchantKey || ''}|\${command}|\${var1}|\${payuCfg.merchantSalt || ''}\`;
          const hash = crypto.createHash('sha512').update(hashString).digest('hex');
  
          // PayU verification API endpoint
          const formData = new URLSearchParams();
          formData.append('key', payuCfg.merchantKey || '');
          formData.append('command', command);
          formData.append('hash', hash);
          formData.append('var1', var1 || '');
          formData.append('var2', var2);
          formData.append('var3', var3);
  
          const refundResponse = await axios.post((payuCfg.verifyUrl || ''), formData.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
          });
  
          if (refundResponse.data?.status !== 1) {
            throw new Error('PayU API Refund Failed: ' + (refundResponse.data?.msg || 'Unknown error'));
          }
        } catch (payuError) {
          console.error('PayU Refund API Error:', payuError);
          throw new Error('Failed to process refund at bank/gateway level.');
        }`;

const newBlock = `        try {
          const axios = require('axios');

          // Use same DB-aware config resolver as wallet top-up (reads from PaymentGatewayConfig table first, then .env)
          let payuKey = '';
          let payuSalt = '';
          let verifyUrl = 'https://test.payu.in/merchant/postservice.php?form=2';

          try {
            const { PaymentGatewayConfig } = require('../../../../dal/layers/sequelize/model/PaymentGatewayConfig.js');
            const { getPayUConfig } = require('../../../../util/payu/payuConfig.js');
            
            const dbConfig = await PaymentGatewayConfig.findByPk('payu').catch(() => null);
            let envCfg: any = {};
            try { envCfg = getPayUConfig(); } catch (_e) {}

            const mode = (dbConfig?.mode || envCfg.mode || 'test').toLowerCase() === 'production' ? 'production' : 'test';
            const isProd = mode === 'production';
            const activeCreds = isProd
              ? dbConfig?.productionCredentials || dbConfig?.credentials
              : dbConfig?.testCredentials || dbConfig?.credentials;

            payuKey = activeCreds?.merchantKey || activeCreds?.key ||
              (isProd ? process.env.PAYU_MERCHANT_KEY_PROD : process.env.PAYU_MERCHANT_KEY_TEST) ||
              envCfg.key || envCfg.merchantKey || '';

            payuSalt = activeCreds?.merchantSalt || activeCreds?.salt ||
              (isProd ? process.env.PAYU_MERCHANT_SALT_PROD : process.env.PAYU_MERCHANT_SALT_TEST) ||
              envCfg.salt || envCfg.merchantSalt || '';

            verifyUrl = isProd
              ? 'https://info.payu.in/merchant/postservice.php?form=2'
              : 'https://test.payu.in/merchant/postservice.php?form=2';
          } catch (_cfgErr) {
            console.error('[PayU Refund] Could not load PayU config:', _cfgErr);
          }

          if (!payuKey || !payuSalt) {
            throw new Error('PayU credentials not configured. Please set up PayU gateway in Admin Settings or .env file.');
          }

          const command = 'cancel_refund_transaction';
          const var1 = payuTxnId || '';
          const var2 = String(txnId);
          const var3 = amt.toFixed(2);

          // Hash format for Refund API: key|command|var1|salt
          const { createHash } = require('crypto');
          const hashString = \`\${payuKey}|\${command}|\${var1}|\${payuSalt}\`;
          const hash = createHash('sha512').update(hashString).digest('hex');

          const formData = new URLSearchParams();
          formData.append('key', payuKey);
          formData.append('command', command);
          formData.append('hash', hash);
          formData.append('var1', var1);
          formData.append('var2', var2);
          formData.append('var3', var3);

          const refundResponse = await axios.post(verifyUrl, formData.toString(), {
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
          });

          console.log('[PayU Refund] Response:', JSON.stringify(refundResponse.data));

          if (refundResponse.data?.status !== 1) {
            throw new Error('PayU API Refund Failed: ' + (refundResponse.data?.msg || JSON.stringify(refundResponse.data)));
          }
        } catch (payuError: any) {
          console.error('PayU Refund API Error:', payuError);
          throw new Error(payuError?.message || 'Failed to process refund at bank/gateway level.');
        }`;

code = code.replace(oldBlock, newBlock);
fs.writeFileSync('packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts', code);
console.log("Done! Fixed PayU config resolver.");
