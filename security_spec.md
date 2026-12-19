# Shelly Security Specification

## 1. Data Invariants
1. Every document lives strictly under `/users/{userId}` and can only be read, listed, created, updated, or deleted by the verified user matching `userId`.
2. Every document ID matches `^[a-zA-Z0-9_\-]+$` and is at most 128 characters.
3. Every sub-document under `/users/{userId}/studySets/{setId}/...` verifies parent existence (`exists(...)`) and ownership (`ownerId == request.auth.uid`) on create/update.
4. `ownerId`, `studySetId`, and `createdAt` are immutable after creation.
5. `createdAt` on create and `updatedAt` on create/update must equal `request.time`.
6. Quiz attempts (`quizAttempts`) and activity logs (`studyLogs`) are immutable after creation (no updates allowed).
7. Shadow/extra keys are rejected on both create (`hasOnly`) and update (`affectedKeys().hasOnly(...)`).
8. All write operations require verified Google accounts (`request.auth.token.email_verified == true`).

## 2. Adversarial Payloads Covered ("Dirty Dozen")
1. Unauthenticated read on `/users/{uid}/studySets` → DENIED
2. Cross-user read on `/users/{otherUid}/studySets/{setId}` → DENIED
3. Unverified email write (`email_verified: false`) → DENIED
4. Spoofed `ownerId` different from `request.auth.uid` on create → DENIED
5. Shadow field injection (`isAdmin: true`) on `UserProfile` create → DENIED
6. Mutating immutable `ownerId` or `createdAt` on `StudySet` update → DENIED
7. Client-forged `createdAt` timestamp not equal to `request.time` → DENIED
8. Invalid path ID containing spaces or > 128 chars → DENIED
9. Oversized `sourceText` (> 250,000 chars) on `StudyMaterial` → DENIED
10. Updating immutable `QuizAttempt` or `StudyLog` document → DENIED
11. Out-of-range `dailyGoal` (0 or 999) on `UserProfile` → DENIED
12. Creating a `Flashcard` under a non-existent `studySetId` → DENIED
