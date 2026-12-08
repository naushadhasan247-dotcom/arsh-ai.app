# DevNova AI Firestore Security Specification

## 1. Data Invariants
- Every `users/{uid}` document belongs exclusively to `uid == request.auth.uid`, starts on `plan: "FREE"` with `apkBuildsRemaining: 2`, and uses server timestamps (`request.time`).
- `users/{uid}` cannot be self-promoted to `"PRO"` without atomically creating a matching `payments/{paymentId}` record in the same `writeBatch` (`existsAfter` + `getAfter`).
- `payments/{paymentId}` records are immutable once `status == "captured"` and can only reference fixed INR amounts (`299` monthly / `999` yearly).
- Only the verified owner admin (`noushadalam5507@gmail.com` with `email_verified == true` or explicit `/admins/{uid}`) can list all users or all payments.

## 2. Adversarial Test Matrix ("Dirty Dozen")
1. Unauthenticated read/write on `/users/uid1` -> `PERMISSION_DENIED`
2. Unverified email spoofing admin email (`noushadalam5507@gmail.com`, `email_verified: false`) -> `PERMISSION_DENIED`
3. Self-assigning `plan: "PRO"` on `users/{uid}` create -> `PERMISSION_DENIED`
4. Setting `apkBuildsRemaining: 999` on `users/{uid}` create -> `PERMISSION_DENIED`
5. Cross-user PII read `get /users/otherUid` -> `PERMISSION_DENIED`
6. Blanket `list /users` or `list /payments` by non-admin -> `PERMISSION_DENIED`
7. Shadow field injection (`isAdmin: true`) on `users/{uid}` create/update -> `PERMISSION_DENIED`
8. Spoofed `createdAt` client timestamp (`!= request.time`) -> `PERMISSION_DENIED`
9. Updating `users/{uid}` to `PRO` without an atomic `payments/{paymentId}` write -> `PERMISSION_DENIED`
10. Creating `payments/{paymentId}` with manipulated `amountInr: 1` -> `PERMISSION_DENIED`
11. Mutating or deleting a captured `payments/{paymentId}` record -> `PERMISSION_DENIED`
12. Path ID poisoning (`> 128` chars or special chars in `{uid}`/`{paymentId}`) -> `PERMISSION_DENIED`
