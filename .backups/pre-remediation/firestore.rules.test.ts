import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));

test('firestore.rules starts with global default-deny catch-all and rules_version 2', () => {
  assert.match(rulesText, /^rules_version\s*=\s*'2';/);
  assert.match(rulesText, /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/);
});

test('every collection in firebase-blueprint.json has an explicit match block in firestore.rules', () => {
  const collectionPaths = Object.keys(blueprint.firestore);
  assert.equal(collectionPaths.length, 20);
  for (const colPath of collectionPaths) {
    const colName = colPath.split('/')[1];
    assert.ok(
      rulesText.includes(`match /${colName}/{`),
      `Missing match block for collection /${colName}`
    );
  }
});

test('dirty dozen invariants: no blanket isSignedIn() reads, email_verified enforced, audit_logs immutable, removed fields blocked', () => {
  assert.equal(/allow\s+(read|get|list)\s*:\s*if\s+isSignedIn\(\)\s*;/.test(rulesText), false);
  assert.ok(rulesText.includes("request.auth.token.email_verified == true"));
  assert.match(rulesText, /match\s+\/audit_logs\/\{logId\}[\s\S]*allow\s+update:\s*if\s+false;\s*allow\s+delete:\s*if\s+false;/);
  assert.match(rulesText, /match\s+\/bit_previous_history\/\{historyId\}[\s\S]*allow\s+update:\s*if\s+false;\s*allow\s+delete:\s*if\s+false;/);
  assert.equal(rulesText.includes('newBitSubscriptions'), false);
  assert.equal(rulesText.includes('cashReturned'), false);
});
