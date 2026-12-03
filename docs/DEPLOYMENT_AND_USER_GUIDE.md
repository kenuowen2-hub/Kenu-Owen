# DARS 2.0 — Deployment, Admin & User Operations Guide

## Web Deployment (Firebase Hosting)
1. Build production bundle: `npm run build`
2. Deploy Firestore rules, indexes, and Hosting:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes,hosting
   ```
3. Deploy Cloud Functions (requires Blaze plan):
   ```bash
   cd functions && npm install && cd ..
   firebase deploy --only functions
   ```

## Administrator Operations
- **Roles & Permissions**: Manage granular module permissions (`view`, `create`, `edit`, `delete`, `approve`, `reject`, `export`, `restore`, `manageSettings`) under **Users & Roles**.
- **Zones, Agents & Supervisors**: Create operational zones first, register agents tied to zones, and assign supervisors to manage zone-scoped approvals.
- **Backups & Protected Reset**: Create checksum-verified snapshots under **Data & Backups → Backups & Recovery**. The `DELETE ALL DATA` workflow automatically creates and verifies a `Pre-Destructive` backup before clearing operational collections while keeping users, roles, settings, backups, and audit logs intact.

## Daily Workflow for Agents & Supervisors
1. Submit Daily Reports (all monetary values stored in integer GHS pesewas; deprecated DARS 1.x fields excluded).
2. Track Bit Subscriptions, log Bit Payments, and request/approve Bit Changes with automatic `bit_previous_history` snapshots for reversals.
3. Work offline seamlessly; pending mutations queue in IndexedDB (Web) or SQLite (Desktop) with deterministic idempotency keys and version conflict detection.
