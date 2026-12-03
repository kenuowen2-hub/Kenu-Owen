# DARS 2.0 — Dedicated Firebase Project Setup (`dars-2-db`)

DARS 2.0 is connected to the dedicated user-owned Firebase project **`dars-2-db`** with a fresh-start `(default)` Cloud Firestore database (zero legacy data or shared `savvy-mountain-j3kqt` project references).

## Connected Configuration Locations
1. **`/firebase-applet-config.json`** *(Primary Web + Electron Renderer SDK Config)*:
   - Configured with `projectId: "dars-2-db"`, `authDomain: "dars-2-db.firebaseapp.com"`, `firestoreDatabaseId: "(default)"`, `storageBucket: "dars-2-db.firebasestorage.app"`, `messagingSenderId: "599151676220"`, `appId: "1:599151676220:web:fefadf8c71305d7d8bac39"`, and `measurementId: "G-SDNREC9N13"`.
   - *(Optional CI/CD override)*: Override any public Web SDK field using `VITE_FIREBASE_*` environment variables documented in `/.env.example`.
2. **`/.firebaserc`** *(Firebase CLI Deployment Target)*:
   - `"default": "dars-2-db"`.
3. **`/firebase.json`** *(Firestore, Hosting, and Functions Deployment)*:
   - Configured with `"database": "(default)"`, `"rules": "firestore.rules"`, `"indexes": "firestore.indexes.json"`, `"public": "dist"`, and `"source": "functions"`.
4. **`/firestore.rules`** *(Security Rules)*:
   - `isBootstrappedAdmin()` matches `kenuowen2@gmail.com` (`request.auth.token.email_verified == true`).
5. **`/functions/src/index.ts`** *(Cloud Functions — Region `us-central1`)*:
   - Region is locked to `us-central1` via `setGlobalOptions({ region: 'us-central1' })`.
   - Targets the `(default)` Firestore database (or `process.env.FIRESTORE_DATABASE_ID` if overridden).
   - `assertCallerIsAdmin()` matches `kenuowen2@gmail.com` for initial bootstrapping.
6. **`/electron/main.ts`** *(Desktop Popup Allowlist)*:
   - Automatically reads `authDomain` (`dars-2-db.firebaseapp.com`) from `firebase-applet-config.json` (or `VITE_FIREBASE_AUTH_DOMAIN`).
7. **`VITE_FUNCTIONS_BASE_URL`** *(Optional Frontend Environment Variable)*:
   - Leave unset/empty until Cloud Functions are deployed (`https://us-central1-dars-2-db.cloudfunctions.net`). Email/Password and Google sign-in work without it.

## Remaining Setup Steps for Project Owner
1. **Create a Fresh `(default)` Firestore Database** *(if not already created)*:
   - In [Firebase Console (`dars-2-db`)](https://console.firebase.google.com/project/dars-2-db), go to **Build → Firestore Database → Create database**, choose **Production mode**, and leave it empty.
2. **Configure Authentication Providers & Authorized Domains**:
   - In **Build → Authentication → Sign-in method**:
     - Enable **Google** sign-in.
     - Enable **Email/Password** sign-in.
   - In **Authentication → Settings → Authorized domains**, ensure `localhost`, `dars-2-db.firebaseapp.com`, and your AI Studio preview domain(s) are listed.
3. **Deploy Firestore Security Rules & Indexes**:
   ```bash
   firebase login
   firebase use dars-2-db
   firebase deploy --only firestore:rules,firestore:indexes
   ```
4. **Optional — Deploy Cloud Functions (Requires Blaze Plan)**:
   - Upgrade `dars-2-db` to **Blaze** if you want username-to-email lookup (`resolveUsername`), server-side staff provisioning (`adminCreateStaffUser`), password resets (`adminResetStaffPassword`), and scheduled daily backups (`scheduledDailyBackup`):
   ```bash
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```
   - Then set `VITE_FUNCTIONS_BASE_URL="https://us-central1-dars-2-db.cloudfunctions.net"` and rebuild (`npm run build`).
5. **Initialize Fresh Start Admin**:
   - Sign in as `kenuowen2@gmail.com` to complete Fresh Start Onboarding (provisions `system_metadata/bootstrap`, `roles`, `permissions`, `settings/system`, and the first Administrator account).
