import admin from 'firebase-admin';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

let isInitialized = false;

const pathsToTry = [
  path.join(__dirname, 'firebaseServiceAccount.json'),
  path.join(__dirname, '../../../../src/util/firebase/firebaseServiceAccount.json'),
  path.join(process.cwd(), 'firebaseServiceAccount.json'),
  path.join(process.cwd(), 'packages/core/src/util/firebase/firebaseServiceAccount.json')
];

let serviceAccountData: any = null;

for (const p of pathsToTry) {
  if (fs.existsSync(p)) {
    try {
      const content = fs.readFileSync(p, 'utf8').trim();
      if (content) {
        serviceAccountData = JSON.parse(content);
        break;
      }
    } catch (e) {
      // ignore
    }
  }
}

if (serviceAccountData) {
  try {
    const adminAny = admin as any;
    adminAny.initializeApp({
      credential: adminAny.cert ? adminAny.cert(serviceAccountData) : adminAny.credential.cert(serviceAccountData),
    });
    isInitialized = true;
    console.log('Firebase Admin initialized successfully.');
  } catch (error) {
    console.error('Failed to initialize Firebase Admin SDK:', error);
  }
} else {
  console.warn('Firebase Service Account file is missing, empty, or invalid. Firebase Admin not initialized.');
}

export { isInitialized };
