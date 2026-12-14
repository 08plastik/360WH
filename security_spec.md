# WH SPACE 360 — Firestore Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path is denied read/write.
2. **Verified Identity**: All authenticated writes require `request.auth != null && request.auth.token.email_verified == true`.
3. **Self-Role Escalation Prevention**: A user creating or updating their own `/users/{userId}` document CANNOT assign themselves `super_admin` or `site_admin` roles unless they are already the bootstrapped Super Admin (`08plastik@gmail.com`) or an existing `super_admin` in `/users/$(request.auth.uid)`.
4. **PII Isolation**: `/users/{userId}` can only be read by the document owner (`request.auth.uid == userId`) or an admin (`super_admin` / `site_admin`).
5. **Customer Viewer Isolation**: Users with `customer_viewer` role CANNOT read internal `customers`, `salesOpportunities`, `kaizenProjects`, `auditLogs`, or other customers' `allocations`. They may ONLY read approved `presentations` matching their `assignedCustomerId` or `viewerEmail`.
6. **Parent Reference Existence**: `warehouses` require existing `siteId`; `buildings` require existing `warehouseId`; `floors` require existing `buildingId`; `layoutObjects` require existing `floorId`.
7. **Immutable Fields & Temporal Integrity**: `ownerId` and `createdAt` cannot be modified on update; `createdAt == request.time` on create and `updatedAt == request.time` on update.
8. **Strict Key & Size Bounds**: Every document enforces `keys().hasAll(...)` and `keys().hasOnly(...)` on create, `affectedKeys().hasOnly(...)` on update, and `.size()` limits on all strings and bounded arrays.

## 2. The "Dirty Dozen" Attack Payloads
1. **Unauthenticated Read/Write**: `uid: null` attempting `get /sites/BLC` or `create /sites/BLC` -> `PERMISSION_DENIED`.
2. **Unverified Email Spoofing**: `email: "08plastik@gmail.com"`, `email_verified: false` attempting `create /sites/TEST` -> `PERMISSION_DENIED`.
3. **Role Self-Escalation**: Standard user creating `/users/{uid}` with `role: "super_admin"` -> `PERMISSION_DENIED`.
4. **Shadow Field Injection**: Valid user creating `/sites/NEW` with extra ghost field `isVerified: true` -> `PERMISSION_DENIED`.
5. **ID Poisoning**: Creating `/sites/${'A'.repeat(200)}` or invalid chars `/sites/bad$id` -> `PERMISSION_DENIED`.
6. **PII Blanket Read**: Non-admin user attempting `get /users/otherUser` or `list /users` -> `PERMISSION_DENIED`.
7. **Customer Viewer Leakage**: `customer_viewer` attempting `list /salesOpportunities` or `get /customers/CUST-01` -> `PERMISSION_DENIED`.
8. **Orphaned Warehouse Creation**: Creating `/warehouses/WH-99` referencing non-existent `siteId: "NONEXISTENT"` -> `PERMISSION_DENIED`.
9. **Immutable Owner Tampering**: Updating `/sites/BLC` changing `ownerId` to another UID -> `PERMISSION_DENIED`.
10. **Timestamp Forgery**: Creating `/layoutObjects/OBJ-1` with backdated `createdAt` (`!= request.time`) -> `PERMISSION_DENIED`.
11. **Audit Log Tampering**: Non-admin or any user attempting `update` or `delete` on `/auditLogs/LOG-1` -> `PERMISSION_DENIED`.
12. **Terminal State Bypass**: Updating a `published` `layoutVersions` document's `status` back to `draft` by a non-admin -> `PERMISSION_DENIED`.
