# ELISA-VOICE Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Default Deny**: Any unmatched path in `/databases/{database}/documents` is denied (`allow read, write: if false`).
2. **Owner-Only PII Isolation**: `/users/{userId}` stores private user attributes (`email`, `displayName`). Only an authenticated, `email_verified` user whose `request.auth.uid == userId` may read, create, or update their document.
3. **Subcollection Master Gate**: Every document under `/users/{userId}/conversations/{conversationId}` and `/users/{userId}/mediaCreations/{mediaId}` requires the parent `/users/{userId}` document to exist via `get()` and match `ownerId == request.auth.uid`.
4. **Immutable Ownership & Temporal Integrity**: `uid`, `ownerId`, and `createdAt` cannot be modified on update. `createdAt == request.time` on create and `updatedAt == request.time` on update.
5. **Strict Key & Size Enforcement**: Every document create uses `keys().hasAll(...) && keys().hasOnly(...)` and every update uses `affectedKeys().hasOnly(...)` inside an action branch wrapped by `isValid*()`. Every string validates `.size()`.

## 2. The "Dirty Dozen" Attack Payloads (All Must Return `PERMISSION_DENIED`)
1. Unauthenticated read on `/users/uid_victim`.
2. Authenticated user reading another user's `/users/uid_victim` (PII leak).
3. Unverified email (`email_verified: false`) writing `/users/uid_attacker`.
4. Creating `/users/uid_attacker` with `uid: "uid_victim"` (Identity spoofing).
5. Creating `/users/uid_attacker` with extra ghost field `isAdmin: true` (Shadow field injection).
6. Updating `/users/uid_attacker` with client-forged `createdAt` or modified `uid`.
7. Creating a conversation under `/users/uid_attacker/conversations/conv1` when parent `/users/uid_attacker` does not exist (Orphan write).
8. Creating a conversation with 2KB `conversationId` junk string (ID poisoning).
9. Creating a conversation with `ownerId: "uid_victim"` under `uid_attacker` path.
10. Updating a conversation to add a ghost field `bypassPaywall: true` via shadow update.
11. Listing `/users/uid_victim/conversations` as `uid_attacker` (Unauthorized list scraping).
12. Creating a `mediaCreations` document with `kind: "executable"` or a 10KB `prompt` (Schema/size poisoning).
