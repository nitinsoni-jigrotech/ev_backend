import fs from 'node:fs';
import path from 'node:path';
import admin from 'firebase-admin';
import jwt from 'jsonwebtoken';
import jwksClient from 'jwks-rsa';
import { emitDomainLog } from '../utils/logger.js';
import { isSafeTestMode, logSafeMode, maskToken } from '../utils/safeMode.js';

let firebaseReady = false;
let warnedMissingFirebase = false;
const jwksClientCache = new Map();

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
    path.resolve(migratedRoot, '../packages/core/src/util/firebase/firebaseServiceAccount.json'),
  ].filter(Boolean);

  for (const p of candidates) {
    if (fs.existsSync(p)) {
      try {
        const serviceAccount = JSON.parse(fs.readFileSync(p, 'utf8'));
        admin.initializeApp({ credential: admin.credential.cert(serviceAccount) });
        firebaseReady = true;
        return admin;
      } catch (err) {
        emitDomainLog(logger, 'integrations', 'warn', `[firebase] Failed to initialize Firebase Admin SDK from "${p}": ${err?.message}`);
      }
    }
  }
  if (!warnedMissingFirebase) {
    warnedMissingFirebase = true;
    emitDomainLog(
      logger,
      'integrations',
      'warn',
      '[firebase] FIREBASE_SERVICE_ACCOUNT_PATH is missing or file not found; Firebase Admin social login & FCM are disabled.',
    );
  }
  return null;
}

function getJwksClientForUri(jwksUri) {
  if (!jwksClientCache.has(jwksUri)) {
    jwksClientCache.set(
      jwksUri,
      jwksClient({
        jwksUri,
        cache: true,
        cacheMaxAge: 10 * 60 * 1000,
        rateLimit: true,
        timeout: 8000,
      }),
    );
  }
  return jwksClientCache.get(jwksUri);
}

export async function verifyOidcJwtViaJwks({
  idToken,
  expectedIssuers,
  expectedAudiences,
  jwksUri,
  algorithms = ['RS256'],
}) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('OIDC ID token is missing');
  }
  if (!expectedAudiences || expectedAudiences.length === 0) {
    const err = new Error('OIDC audience client ID is not configured');
    err.code = 'oidc/missing-audience-config';
    throw err;
  }

  const client = getJwksClientForUri(jwksUri);
  const decodedHeader = jwt.decode(idToken, { complete: true });
  const kid = decodedHeader?.header?.kid;
  if (!decodedHeader || !kid) {
    throw new Error('OIDC JWT header missing kid');
  }

  const key = await client.getSigningKey(kid);
  const signingKey = key.getPublicKey();
  const payload = jwt.verify(idToken, signingKey, {
    algorithms,
    issuer: expectedIssuers,
    audience: expectedAudiences,
    clockTolerance: 5,
  });
  return {
    uid: String(payload.sub || ''),
    email: payload.email || undefined,
    emailVerified: payload.email_verified === true || payload.email_verified === 'true',
    name: payload.name || undefined,
    picture: payload.picture || undefined,
    iss: payload.iss,
    aud: payload.aud,
  };
}

export async function verifyGoogleTokenInfo({
  idToken,
  expectedAudiences,
  tokenInfoUrl = process.env.GOOGLE_TOKENINFO_URL || 'https://oauth2.googleapis.com/tokeninfo',
  fetchFn = fetch,
}) {
  if (!idToken || typeof idToken !== 'string') {
    throw new Error('Google ID token is missing');
  }
  if (!expectedAudiences || expectedAudiences.length === 0) {
    const err = new Error('GOOGLE_CLIENT_ID is not configured');
    err.code = 'oidc/missing-audience-config';
    throw err;
  }

  const url = `${tokenInfoUrl}?id_token=${encodeURIComponent(idToken)}`;
  const res = await fetchFn(url, { method: 'GET', signal: AbortSignal.timeout(8000) });
  if (!res.ok) {
    const err = new Error(`Google tokeninfo rejected token with HTTP ${res.status}`);
    err.code = 'auth/invalid-id-token';
    throw err;
  }
  const data = await res.json();
  const allowedIss = new Set(['https://accounts.google.com', 'accounts.google.com']);
  if (!allowedIss.has(String(data.iss || ''))) {
    const err = new Error(`Invalid Google token issuer: ${data.iss || 'missing'}`);
    err.code = 'auth/invalid-issuer';
    throw err;
  }
  if (!expectedAudiences.includes(String(data.aud || ''))) {
    const err = new Error(`Invalid Google token audience: ${data.aud || 'missing'}`);
    err.code = 'auth/invalid-audience';
    throw err;
  }
  const expSec = Number(data.exp || 0);
  if (expSec > 0 && expSec <= Math.floor(Date.now() / 1000)) {
    const err = new Error('Google ID token has expired');
    err.code = 'auth/id-token-expired';
    throw err;
  }
  return {
    uid: String(data.sub || ''),
    email: data.email || undefined,
    emailVerified: data.email_verified === true || data.email_verified === 'true',
    name: data.name || undefined,
    picture: data.picture || undefined,
    iss: data.iss,
    aud: data.aud,
  };
}

export async function sendPushNotification(fcmToken, { title, body, data = {} }, logger = console) {
  if (!fcmToken) return { sent: false, reason: 'missing_token' };
  if (isSafeTestMode()) {
    logSafeMode('FCM push', maskToken(fcmToken), `title=${String(title || '').slice(0, 50)}`, logger);
    return { sent: true, messageId: 'safe-mode-fcm', safeMode: true };
  }
  const app = initFirebase(logger);
  if (!app) return { sent: false, reason: 'firebase_unconfigured' };
  const startedAt = Date.now();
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
    emitDomainLog(
      logger,
      'integrations',
      'info',
      `[FCM] Push delivered target=${maskToken(fcmToken)} latency=${Date.now() - startedAt}ms`,
    );
    return { sent: true, messageId };
  } catch (err) {
    const code = err?.code || err?.errorInfo?.code;
    emitDomainLog(
      logger,
      'integrations',
      'error',
      `[FCM] Push failed target=${maskToken(fcmToken)} code=${code || 'unknown'} latency=${Date.now() - startedAt}ms reason=${err?.message || err}`,
      err instanceof Error ? { error: err } : {},
    );
    return {
      sent: false,
      invalidToken: code === 'messaging/registration-token-not-registered',
      error: err?.message || String(err),
    };
  }
}
