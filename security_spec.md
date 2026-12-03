# DARS 2.0 Security Specification (Remediated Phase 0 — Payload-First Security TDD)

## 1. Core Data Invariants
1. **Master Default-Deny**: No collection is readable or writable unless explicitly matched, authenticated, email-verified, and active (`isActive == true && recordStatus == 'active'`).
2. **Bootstrap Admin Restriction**: `isBootstrappedAdmin()` applies strictly during fresh-start initialization before `system_metadata/bootstrap` exists. Once initialized, all administrators must hold an active `/users/{uid}` record with `roleId == 'administrator'`.
3. **No Privilege Escalation**: Users can never modify their own `roleId`, `isActive`, `zoneIds`, `agentId`, `supervisorId`, or `recordStatus`. Self-registration is locked to `roleId == 'agent'`, `isActive == false`, `email == request.auth.token.email`, empty `zoneIds`, and `version == 1`.
4. **Dynamic Role Matrix Enforcement**: Operational reads and writes validate `hasRolePermission(moduleKey, action)` against `/roles/$(userDoc().roleId)`. Revoking a permission in the Administrator Roles & Permissions Matrix immediately blocks direct Firestore API calls.
5. **Strict Agent, Supervisor & Zone Ownership**: Operational documents (`daily_reports`, `bit_subscriptions`, `bit_payments`, `bit_pages`, `bit_changes`) verify that referenced `agentId` and `zoneId` exist and are active, `agent.zoneId == incoming.zoneId`, `supervisorId` and `agentUserId` match the referenced agent, and non-admin callers belong to the target zone (`isInUserZone(zoneId)`). Access is never retained via `createdBy` after reassignment.
6. **Accountant Read-Only Financial Isolation**: Accountants are explicitly blocked (`!isAccountant()` / `isStaffWriter()`) from all operational and financial `create`, `update`, and `delete` rules regardless of client state.
7. **Financial & Workflow Integrity**: Non-admins cannot mutate `paidAmountMinor`, `outstandingBalanceMinor`, `expectedAmountMinor`, or financial `status` directly on `bit_subscriptions`, nor create `bit_payments` or `bit_previous_history` directly. Payments (`recordBitPayment`) and Bit change approvals/rejections/reversals (`reviewBitChange`) execute inside transactional Cloud Functions with duplicate `idempotencyKey` prevention.
8. **No Supervisor Self-Approval**: Supervisors cannot approve or reject `daily_reports` where `createdBy == request.auth.uid` or `agentUserId == request.auth.uid`.
9. **Audit Log & History Immutability**: `audit_logs` require `isActiveUser()`, verified `userEmail`, and `userRole == userDoc().roleId`; `audit_logs` and `bit_previous_history` forbid `update` and `delete`. `backup_history` forbids `delete` and enforces `Verified -> Restored | Failed`. `deleted_records` enforces `InRecycleBin -> Restored | Purged`.
10. **Path, Schema & Soft-Delete Bounds**: Every document ID matches `^[a-zA-Z0-9_-]+$` (`<= 128` chars), strict `hasAll`/`hasOnly` keys (including `deletedAt` on soft-deletable collections), and non-negative integer minor units (pesewas) for all GHS amounts.

## 2. Adversarial Scenarios Verified
1. **Unauthenticated Access**: Unauthenticated `get`/`list`/`write` on any collection -> `PERMISSION_DENIED`.
2. **Pending / Inactive User Access**: Signed-in user with `isActive: false` or `recordStatus: 'deleted'` attempting operational reads/writes -> `PERMISSION_DENIED`.
3. **Agent Cross-Record Access**: Agent A reading or updating Agent B's `daily_reports` or `bit_subscriptions`, or creating a record with Agent B's `agentId` -> `PERMISSION_DENIED`.
4. **Supervisor Cross-Agent / Cross-Zone Access**: Supervisor A accessing/creating records for an agent in Supervisor B's scope or outside `userDoc().zoneIds` -> `PERMISSION_DENIED`.
5. **Accountant Write Attempt**: Accountant attempting `create`/`update`/`delete` on `daily_reports`, `bit_subscriptions`, `bit_payments`, `bit_changes`, `agents`, or `zones` -> `PERMISSION_DENIED`.
6. **Self-Role / Activation Escalation**: Non-admin creating `/users/{uid}` with `roleId: 'administrator'` or `isActive: true`, or updating own `roleId`/`isActive`/`zoneIds` -> `PERMISSION_DENIED`.
7. **Cross-Zone Record Creation**: Agent or Supervisor creating a report/subscription/agent in an unauthorized zone or mismatched `agent.zoneId != incoming.zoneId` -> `PERMISSION_DENIED`.
8. **Supervisor Self-Approval**: Supervisor attempting to approve/reject a `daily_reports` doc where `createdBy == uid` or `agentUserId == uid` -> `PERMISSION_DENIED`.
9. **Direct Subscription Financial Mutation**: Agent or Supervisor updating `paidAmountMinor`, `outstandingBalanceMinor`, or `status` directly on `bit_subscriptions`, or creating `bit_payments` directly -> `PERMISSION_DENIED`.
10. **Duplicate Payment Processing**: Re-submitting the same `idempotencyKey` to `recordBitPayment` -> rejected with `already-exists` inside transaction.
11. **Audit Log Identity Spoofing**: User submitting `audit_logs` with forged `userId`, `userEmail`, or `userRole != userDoc().roleId` -> `PERMISSION_DENIED`.
12. **Unauthorized Deletion & Restoration**: Non-admin attempting soft delete, `deleted_records` access/mutation, `backup_history` deletion, or invalid `Restored -> InRecycleBin` status reversal -> `PERMISSION_DENIED`.
13. **Dynamic Permission Revocation**: Admin setting `permissions.daily_reports.create = false` on `/roles/agent` immediately blocks Agent direct Firestore `daily_reports` creation -> `PERMISSION_DENIED`.
14. **Stale `createdBy` Access After Reassignment**: Agent/Supervisor retaining access via `createdBy` after `agentUserId`/`supervisorId` reassignment -> `PERMISSION_DENIED`.
