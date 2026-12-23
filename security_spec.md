# Firestore Security Specification

## 1. Data Invariants
1. Every document in `waypoints`, `polygons`, and `tracks` MUST belong to a verified authenticated user (`ownerId == request.auth.uid`) and have immutable `ownerId` and `createdAt` fields.
2. User profiles in `users/{userId}` contain PII (`email`) and MUST only be readable/writable by the owning user (`userId == request.auth.uid`), with `list` explicitly denied.
3. All document IDs (`userId`, `waypointId`, `polygonId`, `trackId`) MUST conform to `^[a-zA-Z0-9_\-]+$` and be at most 128 characters.
4. All numeric coordinates MUST lie within valid WGS84 geographic bounds (`latitude` in `[-90, 90]`, `longitude` in `[-180, 180]`), and measurements (`areaSqMeters`, `perimeterMeters`, `distanceMeters`, `durationSeconds`) MUST be non-negative.
5. All strings MUST have strict `.size()` caps and all arrays (`vertices <= 500`, `points <= 5000`) MUST be bounded and element-checked.
6. All `create` operations MUST enforce exact required + allowed key sets and `createdAt == request.time`, `updatedAt == request.time`.
7. All `update` operations MUST validate the full incoming entity, enforce `updatedAt == request.time`, keep `ownerId` and `createdAt` immutable, and restrict `affectedKeys()` to explicitly permitted action fields.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing (Waypoint Create)**: Authenticated as `userA`, attempt to create `/waypoints/wp1` with `ownerId: "userB"`. Expected: `PERMISSION_DENIED`.
2. **Shadow / Ghost Field Injection (Waypoint Create)**: Create `/waypoints/wp1` with extra key `isAdmin: true`. Expected: `PERMISSION_DENIED`.
3. **Unverified Email Write**: Authenticated with `email_verified: false`, attempt to create `/waypoints/wp1`. Expected: `PERMISSION_DENIED`.
4. **ID Poisoning (1.5KB Document ID)**: Attempt to write `/waypoints/<1500-char-id>`. Expected: `PERMISSION_DENIED`.
5. **Out-of-Range Coordinates**: Create `/waypoints/wp1` with `latitude: 120.5` or `longitude: -220`. Expected: `PERMISSION_DENIED`.
6. **PII Cross-User Read**: Authenticated as `userA`, attempt `get` on `/users/userB`. Expected: `PERMISSION_DENIED`.
7. **Users Collection Scraping**: Attempt `list` on `/users`. Expected: `PERMISSION_DENIED`.
8. **Blanket Query Scraping**: Attempt `list` on `/waypoints` without `where('ownerId', '==', auth.uid)`. Expected: `PERMISSION_DENIED`.
9. **Immutable Field Tampering (Update)**: Update `/waypoints/wp1` changing `ownerId` or `createdAt`. Expected: `PERMISSION_DENIED`.
10. **Client-Forged Timestamp**: Create `/polygons/poly1` with `createdAt: Timestamp(2020-01-01)` instead of server `request.time`. Expected: `PERMISSION_DENIED`.
11. **Array Exhaustion / Invalid Polygon Vertex**: Create `/polygons/poly1` with fewer than 3 vertices or invalid hex color `"red"`. Expected: `PERMISSION_DENIED`.
12. **Negative Area / Distance Poisoning**: Update `/tracks/trk1` setting `distanceMeters: -50`. Expected: `PERMISSION_DENIED`.
