import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  DEFAULT_WINDOWS_EXCEL_SYNC_DIR,
  ensureSyncDirectoryReady,
  resolveDesktopExcelSyncDir,
} from '../../electron/excelWatchService.ts';
import { checkDesktopUpdates, resolveUpdateFeedConfig } from '../../electron/updater.ts';
import {
  FunctionsNotConfiguredError,
  normalizeFunctionsBaseUrl,
  resolveEmailForUsername,
} from '../services/functionsClient.ts';
import {
  auth,
  db,
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  IS_FIREBASE_CONFIGURED,
  isValidDedicatedFirebaseConfig,
  resolvedFirebaseConfig,
  SHARED_LEGACY_PROJECT_ID,
} from '../services/firebase.ts';

test('resolveDesktopExcelSyncDir enforces Windows default, honors DARS_EXCEL_SYNC_DIR, and blocks Windows paths on POSIX', () => {
  assert.equal(
    resolveDesktopExcelSyncDir({ platform: 'win32' }),
    DEFAULT_WINDOWS_EXCEL_SYNC_DIR
  );
  assert.equal(
    resolveDesktopExcelSyncDir({ envDir: 'D:\\Custom\\Sync', platform: 'win32' }),
    'D:\\Custom\\Sync'
  );
  // Hosted Linux environment must not attempt to create C:\... locally
  assert.equal(
    resolveDesktopExcelSyncDir({ envDir: 'C:\\DARS2\\ExcelSync', platform: 'linux' }),
    null
  );
  // Saved folder overrides envDir on Windows
  assert.equal(
    resolveDesktopExcelSyncDir({
      savedDir: 'E:\\TeamSync',
      envDir: 'C:\\DARS2\\ExcelSync',
      platform: 'win32',
    }),
    'E:\\TeamSync'
  );
});

test('ensureSyncDirectoryReady automatically creates missing directory and verifies read/write permissions', () => {
  const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'dars2-sync-test-'));
  const nestedDir = path.join(tempRoot, 'DARS2', 'ExcelSync');
  try {
    assert.equal(fs.existsSync(nestedDir), false);
    const res = ensureSyncDirectoryReady(nestedDir);
    assert.equal(res.ok, true);
    assert.equal(fs.existsSync(nestedDir), true);
  } finally {
    fs.rmSync(tempRoot, { recursive: true, force: true });
  }
});

test('resolveUpdateFeedConfig & checkDesktopUpdates report idle when feed server is not yet deployed and reject insecure/local paths', async () => {
  const unsetEmpty = resolveUpdateFeedConfig('');
  assert.equal(unsetEmpty.configured, false);
  assert.equal(unsetEmpty.url, null);

  const unsetMissing = resolveUpdateFeedConfig(undefined);
  assert.equal(unsetMissing.configured, false);
  assert.equal(unsetMissing.url, null);

  const status = await checkDesktopUpdates('2.0.0', undefined);
  assert.equal(status.status, 'idle');
  assert.match(status.message ?? '', /not configured/i);

  const localPath = resolveUpdateFeedConfig('C:\\DARS2\\ExcelSync');
  assert.equal(localPath.configured, false);
  assert.equal(localPath.url, null);

  const insecure = resolveUpdateFeedConfig('http://updates.example.com/win');
  assert.equal(insecure.configured, false);

  const valid = resolveUpdateFeedConfig('https://updates.dars.example.org/win/');
  assert.equal(valid.configured, true);
  assert.equal(valid.url, 'https://updates.dars.example.org/win');
});

test('functionsClient validates VITE_FUNCTIONS_BASE_URL, rejects Windows paths, and handles missing URLs safely', async () => {
  assert.equal(
    normalizeFunctionsBaseUrl('https://us-central1-dars2-dedicated-prod.cloudfunctions.net/'),
    'https://us-central1-dars2-dedicated-prod.cloudfunctions.net'
  );
  assert.equal(normalizeFunctionsBaseUrl(undefined), '');
  assert.equal(normalizeFunctionsBaseUrl(''), '');
  assert.equal(normalizeFunctionsBaseUrl('C:\\DARS2\\ExcelSync'), '');
  assert.equal(normalizeFunctionsBaseUrl('http://insecure.example.com'), '');

  await assert.rejects(
    () => resolveEmailForUsername('field_agent', ''),
    FunctionsNotConfiguredError
  );
  await assert.rejects(
    () => resolveEmailForUsername('field_agent', undefined),
    FunctionsNotConfiguredError
  );
  await assert.rejects(
    () => resolveEmailForUsername('field_agent', 'C:\\DARS2\\ExcelSync'),
    FunctionsNotConfiguredError
  );

  const originalFetch = globalThis.fetch;
  try {
    let capturedUrl = '';
    globalThis.fetch = (async (input: RequestInfo | URL) => {
      capturedUrl = String(input);
      return new Response(JSON.stringify({ email: 'agent@dars.example.org' }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    }) as typeof fetch;

    const email = await resolveEmailForUsername(
      'field_agent',
      'https://us-central1-dars2-dedicated-prod.cloudfunctions.net/'
    );
    assert.equal(
      capturedUrl,
      'https://us-central1-dars2-dedicated-prod.cloudfunctions.net/resolveUsername'
    );
    assert.equal(email, 'agent@dars.example.org');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('isValidDedicatedFirebaseConfig rejects shared legacy project and placeholder values while accepting dedicated project config', () => {
  assert.equal(
    isValidDedicatedFirebaseConfig({
      projectId: SHARED_LEGACY_PROJECT_ID,
      apiKey: 'AIzaTestKey123',
      appId: '1:123:web:abc',
    }),
    false
  );
  assert.equal(
    isValidDedicatedFirebaseConfig({
      projectId: 'REPLACE_WITH_NEW_FIREBASE_PROJECT_ID',
      apiKey: 'REPLACE_WITH_NEW_WEB_API_KEY',
      appId: 'REPLACE_WITH_NEW_WEB_APP_ID',
    }),
    false
  );
  assert.equal(
    isValidDedicatedFirebaseConfig({
      projectId: 'dars2-dedicated-prod',
      apiKey: 'AIzaRealNewProjectKey',
      appId: '1:999999999:web:abcdef123456',
    }),
    true
  );
});

test('centralized firebase initialization connects to dedicated dars-2-db project and (default) Firestore database', () => {
  assert.equal(IS_FIREBASE_CONFIGURED, true);
  assert.equal(FIREBASE_PROJECT_ID, 'dars-2-db');
  assert.notEqual(FIREBASE_PROJECT_ID, SHARED_LEGACY_PROJECT_ID);
  assert.equal(FIRESTORE_DATABASE_ID, '(default)');
  assert.equal(resolvedFirebaseConfig.authDomain, 'dars-2-db.firebaseapp.com');
  assert.equal(resolvedFirebaseConfig.storageBucket, 'dars-2-db.firebasestorage.app');
  assert.equal(resolvedFirebaseConfig.messagingSenderId, '599151676220');
  assert.equal(resolvedFirebaseConfig.appId, '1:599151676220:web:fefadf8c71305d7d8bac39');
  assert.equal(resolvedFirebaseConfig.measurementId, 'G-SDNREC9N13');
  assert.equal(auth.app.name, '[DEFAULT]');
  assert.equal(auth.app.options.projectId, 'dars-2-db');
  assert.equal(db.app, auth.app);
});
