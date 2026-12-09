# Security Specification — RaporKu SDN 2 Barukan (Kelas 6)

## 1. Data Invariants (Master Gate & Zero-Trust Rules)

1. **Default-Deny Net**: Any path not explicitly matched under `/databases/{database}/documents` is rejected (`allow read, write: if false;`).
2. **Verified Identity Mandatory**: No authentication-gated operation succeeds unless `request.auth != null && request.auth.token.email_verified == true`.
3. **Admin / Teacher Isolation**: Only the bootstrapped teacher account (`misterdwiharyono@gmail.com` with `email_verified == true`) or an active UID listed in `/admins/{uid}` may create, edit, or delete students, learning scores, official rapor grades, attendance records, schedules, school settings, or `/studentClaimIndex`.
4. **Unenumerable Parent Verification**:
   - `/studentClaimIndex/{claimKey}` is keyed by `SHA-256(nis + "|" + birthDate)` (`[a-f0-9]{64}`).
   - `allow list: if false;` prevents credential enumeration.
   - A parent can only create/update `/parentLinks/{uid}` for `uid == request.auth.uid` when `claimKey` exists in `/studentClaimIndex` AND its stored `nis` matches the incoming `nis`.
5. **No Blanket Reads & PII Isolation**:
   - `/students/{nis}` contains PII (`birthDate`, `parentName`) and is readable only by `isTeacher()` or `isParentOf(nis)`. `allow list` on `/students` is restricted strictly to `isTeacher()`.
   - Every student subcollection (`learningScores`, `grades`, `progress`, `attendance`, `messages`, `notifications`) requires `studentExists(nis)` AND `(isTeacher() || isParentOf(nis))` AND `resource.data.nis == nis` on list queries.
6. **Rapor Publish Gate (Strict Enforcement)**:
   - `/students/{nis}/grades/{gradeId}` is **strictly unreadable** by parents (`get` and `list` both return `PERMISSION_DENIED`) unless `get(/databases/$(database)/documents/students/$(nis)).data.raporPublished == true`.
7. **Strict Schemas, Bounded Sizes & Server Timestamps**:
   - Every document `create` enforces `hasAll` and `hasOnly` (blocking shadow fields).
   - Every `update` is wrapped by `isValid[Entity]` and enforces `affectedKeys().hasOnly(...)` per action, immutable IDs/`createdAt`, and `request.time` on timestamps.
   - Base64 `data:` image URLs are blocked from Firestore (`!data.heroImageUrl.matches('^data:.*')`).

## 2. The "Dirty Dozen" Adversarial Payloads

| # | Attack Vector | Target Path | Expected Outcome |
|---|---------------|-------------|------------------|
| 1 | Unverified Admin Email Spoof (`email_verified: false`) | `/students/2024001` (`create`) | `PERMISSION_DENIED` |
| 2 | Shadow Field Injection (`{ ..., isVerified: true }`) | `/students/2024001/learningScores/ls-evil` (`create`) | `PERMISSION_DENIED` |
| 3 | Cross-Parent PII Snooping (Parent of `2024001` reading `2024002`) | `/students/2024002` (`get`) | `PERMISSION_DENIED` |
| 4 | Blanket Student List Scrape by Parent | `/students` (`list`) | `PERMISSION_DENIED` |
| 5 | Unpublished Rapor Read Bypass by Linked Parent | `/students/2024001/grades` (`list`, `raporPublished == false`) | `PERMISSION_DENIED` |
| 6 | Parent Self-Assigning Arbitrary Child Without Valid `claimKey` | `/parentLinks/{uid}` (`create` with fake hash) | `PERMISSION_DENIED` |
| 7 | Claim Index Enumeration Attack | `/studentClaimIndex` (`list`) | `PERMISSION_DENIED` |
| 8 | Parent Impersonating Teacher in Message (`senderRole: 'teacher'`) | `/students/2024001/messages/m-evil` (`create`) | `PERMISSION_DENIED` |
| 9 | Parent Modifying Notification Body (`affectedKeys` shadow edit) | `/students/2024001/notifications/n-1` (`update` `title`) | `PERMISSION_DENIED` |
| 10 | Teacher / User Injecting >1MB Base64 Image into `settings/school` | `/settings/school` (`update` `heroImageUrl: "data:image/png;base64,..."`) | `PERMISSION_DENIED` |
| 11 | Client Forging Future/Past `createdAt` Timestamp | `/students/2024001/messages/m-time` (`create`) | `PERMISSION_DENIED` |
| 12 | ID Poisoning (>128 chars or illegal `/` / `.` chars in doc ID) | `/students/2024001/learningScores/../../evil` (`create`) | `PERMISSION_DENIED` |
