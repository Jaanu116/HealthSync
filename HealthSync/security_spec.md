# HealthSync Firestore Security Specification

## 1. Data Invariants
1. **Patient Profile Ownership & PII Isolation**: A `/patients/{patientId}` document can only be read (`get`) or written (`create`, `update`) by the authenticated, email-verified user whose `request.auth.uid == patientId`. Collection `list` and `delete` are strictly denied.
2. **Appointment Identity & Initial State**: Every `/appointments/{appointmentId}` must have `patientId == request.auth.uid`, `id == appointmentId`, initial `status == 'upcoming'`, and server timestamps (`request.time`).
3. **Atomic Slot Locking**: Creating an appointment MUST atomically create its corresponding `/bookedSlots/{slotKey}` document in the same batch (`existsAfter` / `getAfter` enforcement). Creating an orphaned `bookedSlot` without an appointment owned by `request.auth.uid` is denied.
4. **Terminal State Locking**: Once an appointment reaches `'cancelled'` or `'completed'`, no further updates are permitted. Transitioning from `'upcoming'` to `'cancelled'` or `'completed'` may only mutate `['status', 'updatedAt']` and must atomically delete the corresponding `/bookedSlots/{slotKey}` document.
5. **Query Enforcer**: Listing `/appointments` strictly requires `resource.data.patientId == request.auth.uid`. Listing `/bookedSlots` is denied (`get` by deterministic `slotKey` only).

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Unauthenticated Appointment Read**: Anonymous user attempts `get` or `list` on `/appointments`.
2. **Unverified Email Write**: Authenticated user with `email_verified: false` attempts `create` on `/patients/{uid}`.
3. **Identity Spoofing on Appointment Create**: User A creates `/appointments/{id}` with `patientId: "userB_uid"`.
4. **Cross-Patient PII Read**: User A attempts `get` on `/patients/userB_uid`.
5. **Blanket Appointment List Scraping**: User A queries `/appointments` without `where("patientId", "==", userA.uid)`.
6. **Shadow Field Injection on Patient Profile**: User A sends `{ ..., isAdmin: true }` or `{ ..., role: "admin" }` on `/patients/{uid}`.
7. **Orphaned Slot Lock Creation**: User A creates `/bookedSlots/{slotKey}` without a matching `/appointments/{appointmentId}` in the same write batch.
8. **Orphaned Appointment Without Slot Lock**: User A creates `/appointments/{id}` without atomically reserving `/bookedSlots/{slotKey}`.
9. **Terminal State Resurrection**: User A attempts to update an already `'cancelled'` appointment back to `'upcoming'`.
10. **Immutable Field Tampering on Update**: User A attempts to change `doctorId` or `patientId` while cancelling an appointment.
11. **ID Poisoning / Oversized Payload**: User A sends a 2,000-character document ID or 10KB `reasonForVisit` string.
12. **Client-Spoofed Timestamp**: User A sends a manual timestamp instead of `request.time` for `createdAt` or `updatedAt`.
