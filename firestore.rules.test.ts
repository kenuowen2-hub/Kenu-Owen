import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const rulesPath = path.resolve(process.cwd(), 'firestore.rules');
const blueprintPath = path.resolve(process.cwd(), 'firebase-blueprint.json');
const indexesPath = path.resolve(process.cwd(), 'firestore.indexes.json');
const functionsPath = path.resolve(process.cwd(), 'functions/src/index.ts');

const rulesText = fs.readFileSync(rulesPath, 'utf8');
const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf8'));
const indexesConfig = JSON.parse(fs.readFileSync(indexesPath, 'utf8'));
const functionsText = fs.readFileSync(functionsPath, 'utf8');

function extractMatchBlock(collectionName: string): string {
  const marker = `match /${collectionName}/{`;
  const start = rulesText.indexOf(marker);
  assert.ok(start !== -1, `Missing match block for /${collectionName}`);
  const afterParam = rulesText.indexOf('}', start + marker.length);
  assert.ok(afterParam !== -1, `Malformed wildcard parameter for /${collectionName}`);
  const blockStart = rulesText.indexOf('{', afterParam + 1);
  assert.ok(blockStart !== -1, `Missing opening brace for /${collectionName}`);
  let depth = 0;
  for (let i = blockStart; i < rulesText.length; i++) {
    const ch = rulesText[i];
    if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        return rulesText.slice(start, i + 1);
      }
    }
  }
  throw new Error(`Unclosed match block for /${collectionName}`);
}

test('firestore.rules starts with global default-deny catch-all and rules_version 2', () => {
  assert.match(rulesText, /^rules_version\s*=\s*'2';/);
  assert.match(
    rulesText,
    /match\s+\/\{document=\*\*\}\s*\{\s*allow\s+read,\s*write:\s*if\s+false;\s*\}/
  );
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

test('Adversarial Scenario 1 & 2: bootstrap admin locked post-init, email_verified enforced, no blanket signed-in reads', () => {
  assert.equal(/allow\s+(read|get|list)\s*:\s*if\s+isSignedIn\(\)\s*;/.test(rulesText), false);
  assert.ok(rulesText.includes('request.auth.token.email_verified == true'));
  assert.match(
    rulesText,
    /function\s+isBootstrappedAdmin\(\)[\s\S]*!exists\(\/databases\/\$\(database\)\/documents\/system_metadata\/bootstrap\)/
  );
  const settingsBlock = extractMatchBlock('settings');
  assert.match(settingsBlock, /allow\s+get:\s*if\s+isValidId\(settingId\)\s*&&\s*isActiveUser\(\);/);
});

test('Adversarial Scenario 3 & 4: Accountant is strictly read-only across rules and functions, and dynamic role permissions are enforced', () => {
  assert.match(rulesText, /function\s+isStaffWriter\(\)\s*\{\s*return\s+isAdmin\(\)\s*\|\|\s*isSupervisor\(\)\s*\|\|\s*isAgent\(\);\s*\}/);
  assert.match(rulesText, /function\s+hasRolePermission\(moduleKey,\s*action\)/);

  const rolesBlock = extractMatchBlock('roles');
  assert.match(rolesBlock, /isAccountantReadOnlyPermissions\(incoming\(\)\.permissions\)/);

  for (const col of ['agents', 'daily_reports', 'bit_subscriptions', 'bit_pages', 'bit_changes', 'notifications', 'sync_logs', 'sync_conflicts']) {
    const block = extractMatchBlock(col);
    assert.match(block, /allow\s+create:[\s\S]*isStaffWriter\(\)/, `/${col} create must require isStaffWriter()`);
  }

  for (const col of ['zones', 'agents', 'supervisor_assignments', 'daily_reports', 'bit_subscriptions', 'bit_payments', 'bit_pages', 'bit_changes']) {
    const block = extractMatchBlock(col);
    assert.match(block, /hasRolePermission\(/, `/${col} must enforce hasRolePermission()`);
  }
});

test('Adversarial Scenario 5, 6, 7: cross-zone/ownership checks, no createdBy read/update fallback, no supervisor self-approval', () => {
  for (const col of ['agents', 'daily_reports', 'bit_subscriptions', 'bit_payments', 'bit_pages', 'bit_changes']) {
    const block = extractMatchBlock(col);
    const getListSection = block.slice(0, block.indexOf('allow create:'));
    assert.equal(
      getListSection.includes('createdBy'),
      false,
      `/${col} get/list must not fall back to createdBy`
    );
    assert.equal(
      /\|\|\s*\(?[^)]*existing\(\)\.createdBy\s*==\s*request\.auth\.uid/.test(block),
      false,
      `/${col} update must not allow createdBy as an || ownership fallback`
    );
  }

  const dailyBlock = extractMatchBlock('daily_reports');
  assert.match(dailyBlock, /agentMatchesOperationalRecord\(incoming\(\)\)/);
  assert.match(dailyBlock, /callerOwnsOperationalCreate\(incoming\(\)\)/);
  assert.match(dailyBlock, /existing\(\)\.createdBy\s*!=\s*request\.auth\.uid/);
  assert.match(dailyBlock, /existing\(\)\.agentUserId\s*!=\s*request\.auth\.uid/);
  assert.match(dailyBlock, /hasRolePermission\('daily_reports',\s*'approve'\)/);
  assert.match(dailyBlock, /hasRolePermission\('daily_reports',\s*'reject'\)/);
});

test('Adversarial Scenario 8, 9, 10: financial write protection on subscriptions, payments, bit_changes, bit_previous_history', () => {
  const subsBlock = extractMatchBlock('bit_subscriptions');
  assert.match(subsBlock, /incoming\(\)\.paidAmountMinor\s*==\s*0/);
  assert.match(subsBlock, /incoming\(\)\.outstandingBalanceMinor\s*==\s*incoming\(\)\.expectedAmountMinor/);
  assert.match(subsBlock, /affectedKeys\(\)\.hasOnly\(\[\s*'subscriberPhone',\s*'subscriberAddress',\s*'notes'/);

  const paymentsBlock = extractMatchBlock('bit_payments');
  assert.match(paymentsBlock, /allow\s+create:[\s\S]*isAdmin\(\)/);
  assert.match(paymentsBlock, /allow\s+update:[\s\S]*isAdmin\(\)/);

  const changesBlock = extractMatchBlock('bit_changes');
  assert.match(changesBlock, /incoming\(\)\.approvalStatus\s*==\s*'Pending'/);
  assert.match(changesBlock, /allow\s+update:[\s\S]*isAdmin\(\)/);

  const historyBlock = extractMatchBlock('bit_previous_history');
  assert.match(historyBlock, /allow\s+create:[\s\S]*isAdmin\(\)/);
  assert.match(historyBlock, /allow\s+update:\s*if\s+false;\s*allow\s+delete:\s*if\s+false;/);
});

test('Adversarial Scenario 11, 12, 13: audit_logs identity lock, backup/deleted state machines, zone-scoped sync_conflicts', () => {
  const auditBlock = extractMatchBlock('audit_logs');
  assert.match(auditBlock, /allow\s+create:[\s\S]*isActiveUser\(\)/);
  assert.match(auditBlock, /incoming\(\)\.userEmail\.lower\(\)\s*==\s*request\.auth\.token\.email\.lower\(\)/);
  assert.match(auditBlock, /incoming\(\)\.userRole\s*==\s*userDoc\(\)\.roleId/);
  assert.match(auditBlock, /allow\s+update:\s*if\s+false;\s*allow\s+delete:\s*if\s+false;/);

  const backupBlock = extractMatchBlock('backup_history');
  assert.match(backupBlock, /existing\(\)\.status\s*==\s*'Verified'/);
  assert.match(backupBlock, /allow\s+delete:\s*if\s+false;/);

  const deletedBlock = extractMatchBlock('deleted_records');
  assert.match(deletedBlock, /existing\(\)\.status\s*==\s*'InRecycleBin'/);
  assert.match(deletedBlock, /allow\s+delete:[\s\S]*existing\(\)\.status\s*!=\s*'Restored'/);

  const conflictBlock = extractMatchBlock('sync_conflicts');
  assert.match(conflictBlock, /isSupervisor\(\)\s*&&\s*'zoneId'\s*in\s*existing\(\)\s*&&\s*isInUserZone\(existing\(\)\.zoneId\)/);
  assert.match(conflictBlock, /existing\(\)\.status\s*==\s*'Open'/);
});

test('Adversarial Scenario 14: all composite queries in darsService and Cloud Functions have matching indexes', () => {
  const requiredIndexes: Array<{ collection: string; fields: string[] }> = [
    { collection: 'daily_reports', fields: ['supervisorId', 'zoneId', 'createdAt'] },
    { collection: 'daily_reports', fields: ['agentUserId', 'createdAt'] },
    { collection: 'bit_subscriptions', fields: ['supervisorId', 'zoneId', 'createdAt'] },
    { collection: 'bit_subscriptions', fields: ['agentUserId', 'createdAt'] },
    { collection: 'bit_payments', fields: ['supervisorId', 'zoneId', 'createdAt'] },
    { collection: 'bit_payments', fields: ['agentUserId', 'createdAt'] },
    { collection: 'bit_changes', fields: ['supervisorId', 'zoneId', 'createdAt'] },
    { collection: 'bit_changes', fields: ['agentUserId', 'createdAt'] },
    { collection: 'agents', fields: ['supervisorId', 'zoneId'] },
    { collection: 'supervisor_assignments', fields: ['supervisorId', 'zoneId', 'createdAt'] },
    { collection: 'audit_logs', fields: ['userId', 'createdAt'] },
    { collection: 'sync_logs', fields: ['userId', 'createdAt'] },
    { collection: 'sync_conflicts', fields: ['zoneId', 'createdAt'] },
    { collection: 'sync_conflicts', fields: ['createdBy', 'createdAt'] },
    { collection: 'notifications', fields: ['recipientUid', 'createdAt'] },
    { collection: 'users', fields: ['usernameLower', 'isActive', 'recordStatus'] },
  ];

  for (const reqIdx of requiredIndexes) {
    const matched = indexesConfig.indexes.some(
      (idx: { collectionGroup: string; fields: Array<{ fieldPath: string }> }) =>
        idx.collectionGroup === reqIdx.collection &&
        idx.fields.map((f) => f.fieldPath).join(',') === reqIdx.fields.join(',')
    );
    assert.ok(
      matched,
      `Missing composite index for ${reqIdx.collection} (${reqIdx.fields.join(', ')})`
    );
  }
});

test('Cloud Functions implement transactional recordBitPayment, reviewBitChange, checkUsernameAvailability, and bootstrapInitialAdmin safely', () => {
  assert.match(functionsText, /export\s+const\s+recordBitPayment\s*=\s*onCall/);
  assert.match(functionsText, /export\s+const\s+bootstrapInitialAdmin\s*=\s*onCall/);
  assert.match(functionsText, /db\.runTransaction/);
  assert.match(functionsText, /where\('idempotencyKey',\s*'==',\s*cleanKey\)/);
  assert.match(functionsText, /export\s+const\s+reviewBitChange\s*=\s*onCall/);
  assert.match(functionsText, /String\(change\.createdBy\s*\?\?\s*''\)\s*===\s*ctx\.uid/);
  assert.match(functionsText, /export\s+const\s+checkUsernameAvailability\s*=\s*onCall/);
  assert.equal(functionsText.includes('savvy-mountain-j3kqt'), false);
});

test('One-time bootstrap rules enforce immutability, verified email/UID match, and no pre-bootstrap spoofing', () => {
  const sysMetaBlock = extractMatchBlock('system_metadata');
  assert.match(sysMetaBlock, /metaId\s*==\s*'bootstrap'/);
  assert.match(sysMetaBlock, /isBootstrappedAdmin\(\)/);
  assert.match(sysMetaBlock, /incoming\(\)\.initialized\s*==\s*true/);
  assert.match(sysMetaBlock, /incoming\(\)\.firstAdminUid\s*==\s*request\.auth\.uid/);
  assert.match(sysMetaBlock, /allow\s+update:[\s\S]*metaId\s*!=\s*'bootstrap'[\s\S]*isVerifiedRole\('administrator'\)/);
  assert.match(sysMetaBlock, /allow\s+delete:\s*if\s+false;/);

  const usersBlock = extractMatchBlock('users');
  assert.match(usersBlock, /isBootstrappedAdmin\(\)\s*&&[\s\S]*request\.auth\.uid\s*==\s*userId/);
  assert.match(usersBlock, /exists\(\/databases\/\$\(database\)\/documents\/system_metadata\/bootstrap\)/);

  const darsServiceText = fs.readFileSync(
    path.resolve(process.cwd(), 'src/services/darsService.ts'),
    'utf8'
  );
  assert.match(darsServiceText, /runTransaction\(db,\s*async\s*\(tx\)/);
  assert.equal(
    /initializeFreshDatabase\s*\(\s*params\s*:\s*\{[^}]*\b(uid|email|roleId)\b/.test(darsServiceText),
    false,
    'initializeFreshDatabase must derive uid/email/roleId strictly from auth.currentUser, not caller params'
  );
});
