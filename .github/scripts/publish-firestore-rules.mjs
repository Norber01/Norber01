// Publishes a Firestore rules file to the Firebase project named in the service account key.
// Firebase checks the rules before using them, so a file with mistakes is rejected and the
// rules already live stay in place.
import { readFileSync } from 'node:fs';
import admin from 'firebase-admin';

const file = process.argv[2];
const key = process.env.FIREBASE_SERVICE_ACCOUNT;
if (!key) {
  console.error('The FIREBASE_SERVICE_ACCOUNT secret is not set. See poultry-tracker/FIREBASE_SETUP.md, "Publishing the rules automatically".');
  process.exit(1);
}

let account;
try {
  account = JSON.parse(key);
} catch (e) {
  console.error('FIREBASE_SERVICE_ACCOUNT must be the whole JSON key file Firebase downloads.');
  process.exit(1);
}

admin.initializeApp({ credential: admin.credential.cert(account), projectId: account.project_id });
const source = readFileSync(file, 'utf8');
const ruleset = await admin.securityRules().releaseFirestoreRulesetFromSource(source);
console.log('Published ' + file + ' to ' + account.project_id + ' as ' + ruleset.name);
