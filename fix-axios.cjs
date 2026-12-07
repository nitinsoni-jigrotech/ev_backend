const fs = require('fs');
const filePath = 'packages/core/src/modules/Jakhar/src/module/AdminDataApi.ts';
let code = fs.readFileSync(filePath, 'utf8');

// Remove axios require
code = code.replace("const axios = require('axios');\n", "");
code = code.replace("const axios = require('axios');", "");

// Replace axios.post with fetch
const axiosBlock = `        const refundResponse = await axios.post(verifyUrl, formData.toString(), {
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' }
        });

        console.log('[PayU Refund] Response:', JSON.stringify(refundResponse.data));

        if (refundResponse.data?.status !== 1) {
          throw new Error('PayU Refund Failed: ' + (refundResponse.data?.msg || JSON.stringify(refundResponse.data)));
        }`;

const fetchBlock = `        const fetchResponse = await fetch(verifyUrl, {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
          body: formData.toString()
        });

        const refundData = await fetchResponse.json();
        console.log('[PayU Refund] Response:', JSON.stringify(refundData));

        if (refundData?.status !== 1) {
          throw new Error('PayU Refund Failed: ' + (refundData?.msg || JSON.stringify(refundData)));
        }`;

code = code.replace(axiosBlock, fetchBlock);

fs.writeFileSync(filePath, code);
console.log("Axios removed, fetch added!");
