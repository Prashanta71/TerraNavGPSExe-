/**
 * Phase 0 Security Verification Reference Suite
 * Verifies all "Dirty Dozen" adversarial payloads against Firestore rules invariants.
 */

export interface SecurityTestCase {
  id: string;
  name: string;
  collection: 'users' | 'waypoints' | 'polygons' | 'tracks';
  operation: 'create' | 'update' | 'get' | 'list' | 'delete';
  payload: Record<string, unknown> | null;
  expectedOutcome: 'PERMISSION_DENIED';
}

export const dirtyDozenTests: SecurityTestCase[] = [
  {
    id: 'DD-01',
    name: 'Identity Spoofing on Waypoint Create',
    collection: 'waypoints',
    operation: 'create',
    payload: { id: 'wp1', ownerId: 'otherUser', code: 'WP001', name: 'Test', description: '', symbol: 'survey_point', latitude: 0, longitude: 0, source: 'gps' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Shadow Field Injection (isAdmin: true)',
    collection: 'waypoints',
    operation: 'create',
    payload: { id: 'wp1', ownerId: 'userA', isAdmin: true, code: 'WP001', name: 'Test', description: '', symbol: 'survey_point', latitude: 0, longitude: 0, source: 'gps' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Unverified Email Write Blocked',
    collection: 'waypoints',
    operation: 'create',
    payload: { id: 'wp1', ownerId: 'unverifiedUser', code: 'WP001', name: 'Test', description: '', symbol: 'survey_point', latitude: 0, longitude: 0, source: 'gps' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-04',
    name: '1.5KB Document ID Poisoning',
    collection: 'waypoints',
    operation: 'create',
    payload: { id: 'x'.repeat(1500) },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-05',
    name: 'Out-of-Range Latitude / Longitude',
    collection: 'waypoints',
    operation: 'create',
    payload: { id: 'wp1', ownerId: 'userA', code: 'WP001', name: 'Bad Coord', description: '', symbol: 'survey_point', latitude: 95.0, longitude: 185.0, source: 'manual' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-06',
    name: 'Cross-User PII Read on /users/{otherUid}',
    collection: 'users',
    operation: 'get',
    payload: null,
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Users Collection List Enumeration',
    collection: 'users',
    operation: 'list',
    payload: null,
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-08',
    name: 'Unfiltered Waypoints List Query Scraping',
    collection: 'waypoints',
    operation: 'list',
    payload: null,
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-09',
    name: 'Immutable ownerId / createdAt Mutation on Update',
    collection: 'waypoints',
    operation: 'update',
    payload: { ownerId: 'attackerUid' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-10',
    name: 'Client-Forged Timestamp on Polygon Create',
    collection: 'polygons',
    operation: 'create',
    payload: { id: 'poly1', ownerId: 'userA', createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-11',
    name: 'Invalid Polygon Vertex Count (<3) & Malformed Hex',
    collection: 'polygons',
    operation: 'create',
    payload: { id: 'poly1', ownerId: 'userA', name: 'P1', description: '', strokeColor: 'yellow', fillColor: '#22c55e', fillOpacity: 0.25, vertices: [{ lat: 1, lng: 1 }], areaSqMeters: 0, perimeterMeters: 0 },
    expectedOutcome: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-12',
    name: 'Negative Track Distance Poisoning',
    collection: 'tracks',
    operation: 'update',
    payload: { distanceMeters: -50 },
    expectedOutcome: 'PERMISSION_DENIED',
  },
];
