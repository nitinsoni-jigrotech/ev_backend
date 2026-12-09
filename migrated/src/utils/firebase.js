import fs from 'node:fs';
import path from 'node:path';
import admin from 'firebase-admin';
import { isSafeTestMode, logSafeMode, maskToken } from './safeMode.js';

let firebaseReady = false;

export function initFirebase(logger = console) {
  if (firebaseReady || admin.apps.length > 0) {
    firebaseReady = true;
    return admin;
  }

  const envPath = process.env.FIREBASE_SERVICE_ACCOUNT_PATH;
  const migratedRoot = path.resolve(import.meta.dirname, '../..');
  const candidates = [
    envPath ? path.resolve(process.cwd(), envPath) : null,
    envPath ? path.resolve(migratedRoot, envPath) : null,
    path.resolve(process.cwd(), 'firebaseServiceAccount.json'),
    path.resolve(process.cwd(), 'migrated/firebaseServiceAccount.json'),
    path.resolve(migratedRoot, 'firebaseServiceAccount.json'),
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const serviceAccount = JSON.parse(fs.readFileSync(p, 'utf8'));
        admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
        firebaseReady = true;
        return admin;
      } catch (err) {
        logger.warn?.('Failed to initialize Firebase Admin SDK:', err?.message);
      }
    }
  }
  return null;
}

export async function sendPushNotification(fcmToken, { title, body, data = {} }, logger = console) {
  if (!fcmToken) return { sent: false, reason: 'missing_token' };
  if (isSafeTestMode()) {
    logSafeMode('FCM push', maskToken(fcmToken), `title=${String(title || '').slice(0, 50)}`, logger);
    return { sent: true, messageId: 'safe-mode-fcm', safeMode: true };
  }
  const app = initFirebase(logger);
  if (!app) return { sent: false, reason: 'firebase_unconfigured' };
  try {
    const strData = {};
    for (const [k, v] of Object.entries(data || {})) {
      strData[k] = typeof v === 'string' ? v : JSON.stringify(v);
    }
    const messageId = await admin.messaging().send({
      token: fcmToken,
      notification: { title: String(title || ''), body: String(body || '') },
      data: strData,
    });
    return { sent: true, messageId };
  } catch (err) {
    const code = err?.code || err?.errorInfo?.code;
    return {
      sent: false,
      invalidToken: code === 'messaging/registration-token-not-registered',
      error: err?.message || String(err),
    };
  }
}
