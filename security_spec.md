# Security Specification for Oasis

## Data Invariants
- Users can only read and write their own profile.
- Users can only read and write their own sessions and messages.
- `userId` in sessions must match the authenticated `request.auth.uid`.
- Messages must belong to a valid session owned by the user.

## The "Dirty Dozen" Payloads (Deny cases)
1. Write to another user's profile.
2. Read another user's session.
3. Create a session with someone else's `userId`.
4. Update a session's `createdAt` (immutable).
5. Add a message to a session the user doesn't own.
6. Inject a large string (1MB+) into a message.
7. Spoof `updatedAt` with a client-side timestamp (must use `request.time`).
8. Create a session without required fields.
9. Change the `role` of a message from `user` to `model` after creation (terminal state-ish).
10. Read all users' PII.
11. Set a message's `content` to something other than a string.
12. Use a document ID that is dangerously long or contains illegal characters.
