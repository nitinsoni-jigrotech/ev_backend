import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import dotenv from 'dotenv';

const [checkoutPath, status = 'success', targetArg = 'http://localhost:9080/data/ev/payu/webhook', ...flags] = process.argv.slice(2);
if (!checkoutPath || !['success', 'failure', 'pending'].includes(status)) {
  console.error('Usage: node tools/payu-webhook.mjs <checkout.json> <success|failure|pending> [webhook URL] [--tamper] [--replay]');
  process.exit(1);
}
dotenv.config({ quiet: true });
const salt = process.env.PAYU_MERCHANT_SALT_TEST || process.env.PAYU_MERCHANT_SALT;
if (!salt || (process.env.PAYU_MODE && process.env.PAYU_MODE !== 'test')) throw new Error('Configure PayU test credentials before signing');
const json = JSON.parse(await readFile(checkoutPath, 'utf8'));
const sdk = json.sdkData || json.data?.sdkData || json.data?.data?.sdkData;
if (sdk?.environment !== 1 || !sdk.transactionId || !sdk.merchantKey) throw new Error('Expected a PayU test checkout response');
const endpoint = new URL(targetArg);
if (endpoint.pathname !== '/data/ev/payu/webhook' ||
    (endpoint.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(endpoint.hostname))) {
  throw new Error('Use the PayU webhook path on localhost or an HTTPS test tunnel');
}
const fields = {
  txnid: sdk.transactionId,
  status,
  amount: sdk.amount,
  firstname: sdk.firstName,
  email: sdk.email,
  productinfo: sdk.productInfo,
  key: sdk.merchantKey,
  udf1: sdk.udf1 || '', udf2: sdk.udf2 || '', udf3: sdk.udf3 || '', udf4: sdk.udf4 || '', udf5: sdk.udf5 || '',
  mihpayid: 'local-test-' + sdk.transactionId,
};
const tokens = [salt, status, '', '', '', '', '', fields.udf5, fields.udf4, fields.udf3, fields.udf2, fields.udf1,
  fields.email, fields.firstname, fields.productinfo, fields.amount, fields.txnid, fields.key];
fields.hash = createHash('sha512').update(tokens.join('|')).digest('hex');
if (flags.includes('--tamper')) fields.amount = (Number(fields.amount) + 1).toFixed(2);
for (let attempt = 0; attempt < (flags.includes('--replay') ? 2 : 1); attempt += 1) {
  const response = await fetch(endpoint, {
    method: 'POST', body: new URLSearchParams(fields), redirect: 'error', signal: AbortSignal.timeout(10_000),
  });
  console.log(response.status, await response.text());
  if (!response.ok) process.exitCode = 1;
}
