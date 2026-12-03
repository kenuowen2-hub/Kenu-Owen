# DARS 2.0 Security Specification (Phase 0 — Payload-First Security TDD)

## 1. Core Data Invariants
1. **Master Default-Deny**: No collection is readable or writable unless explicitly matched and verified.
2. **Identity & Email Verification**: All writes require `request.auth != null` and `request.auth.token.email_verified == true`.
3. **No Privilege Escalation**: Non-administrators can never modify `roleId`, `isActive`, `zoneIds`, or `supervisorId` on user profiles, nor create `roles`, `permissions`, `settings`, or `system_metadata`.
4. **Immutability & Temporal Integrity**: `createdAt` and `createdBy` are immutable after creation; `updatedAt` must equal `request.time` on updates (or valid server-checked ISO/timestamp convention); `audit_logs` and `bit_previous_history` are strictly append-only (no client `update` or `delete`).
5. **Path & Size Guards**: Every document ID matches `^[a-zA-Z0-9_-]+$` (`<= 128` chars), and every string/array has strict maximum bounds to prevent resource exhaustion.
6. **Precision-Safe Money**: Monetary amounts (`amountCollectedMinor`, `loanApplicantsAmountMinor`, `totalWithdrawalsMinor`, `expectedAmountMinor`, `paidAmountMinor`, `outstandingBalanceMinor`, `amountMinor`) are stored as non-negative integer minor units (pesewas), never floating-point numbers.
7. **Terminal State & Workflow Locking**: Once a `daily_reports` document is `Approved` or `Archived`, non-admin users cannot edit financial figures. Once a `bit_changes` document reaches `Rejected` or `Reversed`, it cannot be mutated by non-admins.
8. **PII Isolation**: User accounts (`users`), agent phone details (`agents`), and subscriber phone/address (`bit_subscriptions`) are never readable by unauthenticated requests or out-of-scope agents.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unverified Email Spoof**: User with email matching bootstrapped admin but `email_verified: false` attempts to write `/settings/system`. -> Expected: `PERMISSION_DENIED`.
2. **Self-Role Escalation (Create)**: New user attempts to create `/users/{uid}` with `roleId: "administrator"`. -> Expected: `PERMISSION_DENIED`.
3. **Self-Role Escalation (Update)**: Authenticated Agent attempts `updateDoc` on `/users/{uid}` changing `roleId` from `"agent"` to `"administrator"`. -> Expected: `PERMISSION_DENIED`.
4. **Shadow / Ghost Field Injection**: User submits a `daily_reports` payload containing an extra `isVerifiedAdmin: true` field. -> Expected: `PERMISSION_DENIED`.
5. **Document ID Poisoning**: Attacker attempts `setDoc` on `/daily_reports/` with a 200-char ID or invalid characters `../../etc/passwd`. -> Expected: `PERMISSION_DENIED`.
6. **Removed Field Injection**: User submits a `daily_reports` document containing deprecated fields (`newBitSubscriptions`, `bitChanges`, `cashReturned`). -> Expected: `PERMISSION_DENIED`.
7. **Negative Monetary Value**: Agent submits `daily_reports` with `amountCollectedMinor: -5000`. -> Expected: `PERMISSION_DENIED`.
8. **Client Timestamp Forgery**: Payload attempts to spoof `createdAt` with a non-server timestamp (`"1999-01-01"`). -> Expected: `PERMISSION_DENIED`.
9. **Out-of-Scope Cross-Agent Read/Write**: Agent A attempts to read or modify Agent B's `daily_reports` document. -> Expected: `PERMISSION_DENIED`.
10. **Audit Log Tampering**: Even an Administrator attempts `update` or `delete` on `/audit_logs/{logId}`. -> Expected: `PERMISSION_DENIED`.
11. **Approved Report Post-Approval Edit**: Agent attempts to modify `amountCollectedMinor` on a `daily_reports` document whose `status` is already `"Approved"`. -> Expected: `PERMISSION_DENIED`.
12. **Blanket Query Scraping**: Unauthenticated client or non-privileged user attempts an unscoped `list` on `/users` or `/audit_logs`. -> Expected: `PERMISSION_DENIED`.
