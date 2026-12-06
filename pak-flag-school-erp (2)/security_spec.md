# Security Specification — PAK FLAG SCHOOL ERP (Cloud Firestore)

## Phase 0: Core Data Invariants
1. **Default-Deny Catch-All**: Every undefined collection/document path inside `/databases/{database}/documents` is explicitly denied (`allow read, write: if false`).
2. **Email Verification Enforcement**: Every write operation (create, update, delete) requires `request.auth != null && request.auth.token.email_verified == true`.
3. **Bootstrapped Admin Spoof Guard**: `isBootstrappedAdmin()` requires BOTH `request.auth.token.email_verified == true` AND `request.auth.token.email == 'rehaaanwj66@gmail.com'`.
4. **Privilege Escalation Prevention**: Regular users cannot create `admins/{uid}` directly (except during locked first-run setup when `schoolSettings/main` does not yet exist or if already `isAdmin()`), and users cannot escalate their own `role` or `active` fields on `users/{uid}` updates.
5. **PII Isolation**: `users/{uid}` reads are strictly restricted to the owning user (`request.auth.uid == uid`), an admin (`isAdmin()`), or list queries scoped by `resource.data.uid == request.auth.uid` / `authorizedUids` / `isBootstrappedAdmin()`. No blanket `allow read: if isSignedIn()` anywhere on PII collections.
6. **Zero `get()`/`exists()` inside `allow list`**: Every `allow list` rule evaluates only `request.auth.token.*` or `resource.data.*` (never calling `get()` or `exists()`).
7. **Immutable Creator & Strict Schema Validation**: Every write calls `isValid[Entity](incoming())`, validates `createdByUid == request.auth.uid` on create, enforces `incoming().createdByUid == existing().createdByUid` and `incoming().createdAt == existing().createdAt` on update, enforces strict `keys().hasAll(...)` + `keys().hasOnly(...)` on create and `affectedKeys().hasOnly(...)` on update, and validates string `.size()` and array `.size()` bounds on every field.
8. **Remote Lock & Trial Integrity (`appControl/status`)**: Any signed-in user may `get` `appControl/status` (contains no PII) to verify lock/trial status; only verified Admins may create/update/delete `appControl/status`.
9. **Path Variable Hardening (`isValidId`)**: Single-document `get`, `create`, `update`, and `delete` enforce `isValidId(docId)` (`^[a-zA-Z0-9_\-]+$`, max 128 chars). `list` rules omit `isValidId()`.

## Phase 0: The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Unauthenticated Student Read**: Anonymous client attempts `get /students/1` -> `PERMISSION_DENIED`.
2. **Unverified Admin Email Spoof**: User with `email: 'rehaaanwj66@gmail.com'` and `email_verified: false` attempts `write /schoolSettings/main` -> `PERMISSION_DENIED`.
3. **Shadow Ghost Field on Student Create**: Verified teacher creates `/students/99` with extra field `isAdminApproved: true` -> rejected by `keys().hasOnly(...)` -> `PERMISSION_DENIED`.
4. **Role Escalation on Self Profile**: Verified teacher updates `/users/{theirUid}` changing `role: 'admin'` -> rejected by `affectedKeys().hasOnly(...)` -> `PERMISSION_DENIED`.
5. **Admin Marker Forgery**: Non-admin user attempts `create /admins/{theirUid}` after school setup is complete -> `PERMISSION_DENIED`.
6. **Remote Lock Bypass / Tampering**: Teacher or Parent attempts `update /appControl/status` setting `{ isLocked: false }` -> `PERMISSION_DENIED`.
7. **Resource Exhaustion / 1MB String Poisoning**: User attempts `create /students/abcdef...` with a 1500-char doc ID or `name` of 10,000 chars -> rejected by `isValidId()` and `name.size() <= 120` -> `PERMISSION_DENIED`.
8. **Creator Identity Spoofing**: Teacher attempts `create /homework/5` with `createdByUid: 'someoneElseUid'` -> rejected by `data.createdByUid == request.auth.uid` -> `PERMISSION_DENIED`.
9. **Immutable Field Mutation**: Teacher updates `/students/1` changing `createdAt` or `createdByUid` -> rejected -> `PERMISSION_DENIED`.
10. **Parent Fee Tampering**: Parent account attempts `update /feeChallans/1` setting `status: 'Paid', balanceAmount: 0` -> rejected by role & `affectedKeys()` -> `PERMISSION_DENIED`.
11. **Terminal Paid Challan Tampering by Non-Admin**: Accountant attempts `update /feeChallans/1` when `existing().status == 'Paid'` -> rejected (only `isAdmin()` can override terminal `'Paid'` status) -> `PERMISSION_DENIED`.
12. **Blanket User List Scraping**: Non-admin signed-in user attempts unfiltered `list /users` -> rejected because `resource.data.uid == request.auth.uid` fails on other users' docs -> `PERMISSION_DENIED`.
