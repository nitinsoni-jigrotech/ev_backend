import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '../../..');
const migratedRoot = path.resolve(__dirname, '../..');

export function installExternalStubs() {
  if (process.env.PARITY_STUB_EXTERNALS !== '1' || globalThis.__parityExternalStubsInstalled) {
    return;
  }
  globalThis.__parityExternalStubsInstalled = true;

  const origFetch = globalThis.fetch.bind(globalThis);
  const jsonResponse = (data, status = 200) =>
    new Response(JSON.stringify(data), {
      status,
      headers: { 'content-type': 'application/json' },
    });

  globalThis.fetch = async (input, init = {}) => {
    const urlStr = typeof input === 'string' ? input : input?.url || '';
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      return origFetch(input, init);
    }
    if (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost') {
      return origFetch(input, init);
    }

    const bodyText = typeof init?.body === 'string' ? init.body : init?.body ? String(init.body) : '';
    const host = parsed.hostname.toLowerCase();
    const p = parsed.pathname.toLowerCase();

    if (host.includes('payu.in') && p.includes('postservice.php')) {
      const params = new URLSearchParams(bodyText);
      const txnid = params.get('var1') || 'txnid_stub';
      if (txnid.startsWith('wtu_stub_')) {
        return jsonResponse({
          status: 1,
          msg: '1 out of 1 Transactions Fetched Successfully',
          transaction_details: {
            [txnid]: {
              mihpayid: 'PARITY_MIH_001',
              txnid,
              status: 'success',
              unmappedstatus: 'captured',
              amt: '100.00',
              transaction_amount: '100.00',
              mode: 'UPI',
              error_Message: 'NO ERROR',
            },
          },
        });
      }
      return jsonResponse({
        status: 0,
        msg: '0 out of 1 Transactions Fetched Successfully',
        transaction_details: {
          [txnid]: { mihpayid: 'Not Found', status: 'Not Found' },
        },
      });
    }

    if (host.includes('payu') && p.includes('oauth/token')) {
      return jsonResponse({
        status: 0,
        access_token: 'parity_payout_token_001',
        token_type: 'Bearer',
        expires_in: 3600,
      });
    }

    if (host.includes('payu') && (p.includes('payout/payment') || p.includes('payout/v2/payment'))) {
      return jsonResponse({
        status: 0,
        msg: 'Transfer queued',
        data: [{ merchantRefId: 'PARITY_REF', payuRefId: 'PARITY_PAYOUT_001', status: 'SUCCESS' }],
      });
    }

    if (host.includes('payu') && p.includes('gettransactiondetails')) {
      return jsonResponse({
        status: 0,
        data: { status: 'SUCCESS', payuRefId: 'PARITY_PAYOUT_001', amount: '100.00' },
      });
    }

    if (host.includes('payu') && p.includes('getaccountdetail')) {
      return jsonResponse({
        status: 0,
        data: { accountBalance: 50000, currency: 'INR' },
      });
    }

    if (host.includes('jigro')) {
      return jsonResponse({
        status: 'SUCCESS',
        txnStatus: 'SUCCESS',
        data: { status: 'SUCCESS', amount: 100 },
      });
    }

    if (host.includes('smsfortius')) {
      return jsonResponse({ status: 'Success', code: '011', description: 'Submitted' });
    }

    if (host.includes('openstreetmap.org') || host.includes('googleapis.com')) {
      return jsonResponse({
        display_name: 'Jaipur, Rajasthan, India',
        results: [{ formatted_address: 'Jaipur, Rajasthan, India' }],
      });
    }

    return jsonResponse({ stubbed: true, url: urlStr }, 200);
  };

  // Stub Nodemailer and Firebase Admin Messaging across CJS/ESM module boundaries
  const req = createRequire(import.meta.url);
  for (const baseDir of [migratedRoot, repoRoot]) {
    try {
      const nmPath = req.resolve('nodemailer', { paths: [baseDir] });
      const nm = req(nmPath);
      if (nm && !nm.__parityPatched) {
        nm.__parityPatched = true;
        nm.createTransport = () => ({
          sendMail: async (mail) => ({
            messageId: '<parity-stub@jakhar.local>',
            accepted: mail?.to ? [mail.to] : [],
            rejected: [],
            response: '250 2.0.0 OK (stubbed)',
          }),
          verify: async () => true,
        });
      }
    } catch {
      // ignore if not resolvable from this baseDir
    }

    try {
      const fbMsgPath = req.resolve('firebase-admin/messaging', { paths: [baseDir] });
      const fbMsg = req(fbMsgPath);
      if (fbMsg && !fbMsg.__parityPatched) {
        fbMsg.__parityPatched = true;
        const stubMessaging = () => ({
          send: async () => 'projects/parity/messages/stub-001',
          sendEachForMulticast: async () => ({ successCount: 1, failureCount: 0, responses: [] }),
        });
        fbMsg.getMessaging = stubMessaging;
        if (fbMsg.default) fbMsg.default.getMessaging = stubMessaging;
      }
    } catch {
      // ignore
    }

    try {
      const fbPath = req.resolve('firebase-admin', { paths: [baseDir] });
      const fb = req(fbPath);
      if (fb && !fb.__parityPatched) {
        fb.__parityPatched = true;
        const stubMessaging = () => ({
          send: async () => 'projects/parity/messages/stub-001',
          sendEachForMulticast: async () => ({ successCount: 1, failureCount: 0, responses: [] }),
        });
        fb.messaging = stubMessaging;
        if (fb.default) fb.default.messaging = stubMessaging;
      }
    } catch {
      // ignore
    }
  }
}
