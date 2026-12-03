# DARS 2.0 — Windows Desktop Packaging Guide (Electron)

## Security Architecture
- `contextIsolation: true`
- `nodeIntegration: false`
- `sandbox: true`
- Strictly allowlisted IPC channels in `electron/preload.ts` matching `src/types/electron.d.ts`
- Local offline persistence stored in `%APPDATA%\DARS 2.0\dars2-offline.sqlite` via `node:sqlite`
- Desktop-only secrets encrypted via OS DPAPI (`electron.safeStorage`)

## Desktop Main-Process Environment Variables
- **`DARS_EXCEL_SYNC_DIR`** (Electron Main Process only — never accessed by the web app):
  - Recommended Windows value: `C:\DARS2\ExcelSync`
  - Electron automatically creates the directory recursively if missing and verifies read/write permissions before starting `ExcelWatchService`.
- **`DARS_UPDATE_FEED_URL`** (Electron Main Process / `electron-builder` only):
  - Provider: `electron-updater` **`generic`** HTTP/HTTPS static feed (`latest.yml` + `DARS-2.0-Setup-<version>.exe` + `.blockmap`).
  - Status: Not yet deployed. Leave unset until you host release artifacts on an HTTPS server; when deployed, set `DARS_UPDATE_FEED_URL` to that HTTPS directory URL.

## Packaging on a Windows Build Machine
1. Install Node.js 22+ on Windows.
2. Install dependencies:
   ```bash
   npm install
   npm install -D electron electron-builder electron-updater
   ```
3. Compile web assets, Electron TypeScript, and generate the Windows NSIS installer:
   ```bash
   npm run desktop:pack
   ```
4. Output installer is written to `release/DARS-2.0-Setup-2.0.0.exe`.
5. Upload `latest.yml`, `DARS-2.0-Setup-2.0.0.exe`, and `.blockmap` to your HTTPS release host and set `DARS_UPDATE_FEED_URL`.
