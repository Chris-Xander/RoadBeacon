const fs = require('fs');
const path = require('path');
const { createRequire } = require('module');

const functionsRequire = createRequire(path.resolve(__dirname, '..', 'functions', 'package.json'));
const { initializeApp } = functionsRequire('firebase-admin/app');
const { getAuth } = functionsRequire('firebase-admin/auth');
const { getFirestore } = functionsRequire('firebase-admin/firestore');

const uid = process.argv[2];
if (!uid) {
  console.error('Usage: npm run admin:claim -- <uid>');
  process.exit(1);
}

const envPath = path.resolve(__dirname, '..', '.env');
const envText = fs.existsSync(envPath) ? fs.readFileSync(envPath, 'utf8') : '';
const projectMatch = envText.match(/^VITE_FIREBASE_PROJECT_ID\s*=\s*(.+)$/m);
const projectId = process.env.FIREBASE_PROJECT_ID
  || (projectMatch ? projectMatch[1].trim().replace(/^["']|["']$/g, '') : null);

if (!projectId) {
  console.error('Set VITE_FIREBASE_PROJECT_ID in .env before running this script.');
  process.exit(1);
}

process.env.GCLOUD_PROJECT = projectId;
process.env.GOOGLE_CLOUD_PROJECT = projectId;
process.env.FIREBASE_AUTH_EMULATOR_HOST = '127.0.0.1:9099';
process.env.FIRESTORE_EMULATOR_HOST = '127.0.0.1:8080';

initializeApp({ projectId });

async function main() {
  await getAuth().setCustomUserClaims(uid, {
    role: 'platformAdmin',
    platformAdmin: true,
  });
  await getFirestore().collection('users').doc(uid).set({
    role: 'platformAdmin',
    updatedAt: new Date(),
  }, { merge: true });
  console.log(`Granted platformAdmin to ${uid} in the local emulators.`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
