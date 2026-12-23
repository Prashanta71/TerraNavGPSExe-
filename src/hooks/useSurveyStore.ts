import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
  type Timestamp,
} from 'firebase/firestore';
import { auth, db, googleProvider, handleFirestoreError, OperationType } from '../firebase';
import type {
  FeatureAttributeValue,
  SurveyAttributesMap,
  SurveyPolygon,
  SurveyTrack,
  Waypoint,
} from '../types/gis';

const LS_WAYPOINTS = 'terranav_waypoints_v1';
const LS_POLYGONS = 'terranav_polygons_v1';
const LS_TRACKS = 'terranav_tracks_v1';

export type CloudSyncState = 'local' | 'syncing' | 'synced' | 'offline' | 'error';

function readLocal<T>(key: string): T[] {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeLocal<T>(key: string, items: T[]) {
  try {
    localStorage.setItem(key, JSON.stringify(items));
  } catch {
    // Ignore storage quota issues
  }
}

function toMillis(val: unknown, fallback: number): number {
  if (typeof val === 'number') return val;
  if (val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return fallback;
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
}

function sanitizeAttributes(raw: unknown): SurveyAttributesMap | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const out: SurveyAttributesMap = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(raw as Record<string, unknown>)) {
    if (count >= 40) break;
    const cleanKey = rawKey.trim().slice(0, 64);
    if (!cleanKey) continue;
    let val: FeatureAttributeValue = null;
    if (typeof rawVal === 'number') {
      val = Number.isFinite(rawVal) ? rawVal : null;
    } else if (typeof rawVal === 'boolean') {
      val = rawVal;
    } else if (typeof rawVal === 'string') {
      val = rawVal.slice(0, 300);
    } else if (rawVal === null || rawVal === undefined) {
      val = null;
    } else {
      val = String(rawVal).slice(0, 300);
    }
    out[cleanKey] = val;
    count += 1;
  }
  return count > 0 ? out : undefined;
}

export interface SurveyDataSnapshot {
  waypoints: Waypoint[];
  polygons: SurveyPolygon[];
  tracks: SurveyTrack[];
}

export function useSurveyStore() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [syncState, setSyncState] = useState<CloudSyncState>('local');
  const [authError, setAuthError] = useState<string | null>(null);

  const [waypoints, setWaypoints] = useState<Waypoint[]>(() => readLocal<Waypoint>(LS_WAYPOINTS));
  const [polygons, setPolygons] = useState<SurveyPolygon[]>(() =>
    readLocal<SurveyPolygon>(LS_POLYGONS)
  );
  const [tracks, setTracks] = useState<SurveyTrack[]>(() => readLocal<SurveyTrack>(LS_TRACKS));

  const waypointsRef = useRef<Waypoint[]>(waypoints);
  const polygonsRef = useRef<SurveyPolygon[]>(polygons);
  const tracksRef = useRef<SurveyTrack[]>(tracks);

  const commitWaypoints = useCallback((updater: (prev: Waypoint[]) => Waypoint[]) => {
    const next = updater(waypointsRef.current);
    waypointsRef.current = next;
    setWaypoints(next);
    return next;
  }, []);

  const commitPolygons = useCallback((updater: (prev: SurveyPolygon[]) => SurveyPolygon[]) => {
    const next = updater(polygonsRef.current);
    polygonsRef.current = next;
    setPolygons(next);
    return next;
  }, []);

  const commitTracks = useCallback((updater: (prev: SurveyTrack[]) => SurveyTrack[]) => {
    const next = updater(tracksRef.current);
    tracksRef.current = next;
    setTracks(next);
    return next;
  }, []);

  useEffect(() => {
    waypointsRef.current = waypoints;
    writeLocal(LS_WAYPOINTS, waypoints);
  }, [waypoints]);

  useEffect(() => {
    polygonsRef.current = polygons;
    writeLocal(LS_POLYGONS, polygons);
  }, [polygons]);

  useEffect(() => {
    tracksRef.current = tracks;
    writeLocal(LS_TRACKS, tracks);
  }, [tracks]);

  // Listen for Firebase Auth state
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        setSyncState(navigator.onLine ? 'syncing' : 'offline');
        // Ensure private user profile document exists
        try {
          const userRef = doc(db, 'users', nextUser.uid);
          await setDoc(
            userRef,
            {
              uid: nextUser.uid,
              displayName: (nextUser.displayName || 'Field Surveyor').slice(0, 120),
              email: (nextUser.email || 'surveyor@example.com').slice(0, 254),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
            { merge: true }
          );
        } catch {
          // If already exists with createdAt immutable rule, try updateDoc
          try {
            const userRef = doc(db, 'users', nextUser.uid);
            await updateDoc(userRef, {
              displayName: (nextUser.displayName || 'Field Surveyor').slice(0, 120),
              email: (nextUser.email || 'surveyor@example.com').slice(0, 254),
              updatedAt: serverTimestamp(),
            });
          } catch {
            // Non-blocking profile sync
          }
        }
      } else {
        setSyncState('local');
      }
    });
    return () => unsub();
  }, []);

  // Push any local-only records to cloud when signing in
  const syncLocalRecordsToCloud = useCallback(
    async (uid: string) => {
      const localWps = readLocal<Waypoint>(LS_WAYPOINTS).filter((w) => w.ownerId === 'local');
      for (const wp of localWps) {
        const cleanId = sanitizeId(wp.id);
        const path = `waypoints/${cleanId}`;
        try {
          await setDoc(doc(db, 'waypoints', cleanId), {
            id: cleanId,
            ownerId: uid,
            code: wp.code.slice(0, 24),
            name: wp.name.slice(0, 120) || wp.code,
            description: (wp.description || '').slice(0, 1000),
            symbol: wp.symbol,
            latitude: wp.latitude,
            longitude: wp.longitude,
            elevation: wp.elevation ?? null,
            temperatureC: wp.temperatureC ?? null,
            accuracy: wp.accuracy ?? null,
            source: wp.source,
            ...(sanitizeAttributes(wp.attributes) ? { attributes: sanitizeAttributes(wp.attributes) } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      const localPolys = readLocal<SurveyPolygon>(LS_POLYGONS).filter(
        (p) => p.ownerId === 'local' && p.vertices.length >= 3
      );
      for (const poly of localPolys) {
        const cleanId = sanitizeId(poly.id);
        const path = `polygons/${cleanId}`;
        try {
          const cleanAttrs = sanitizeAttributes(poly.attributes);
          await setDoc(doc(db, 'polygons', cleanId), {
            id: cleanId,
            ownerId: uid,
            name: poly.name.slice(0, 120) || 'Survey Area',
            description: (poly.description || '').slice(0, 1000),
            strokeColor: /^#[0-9a-fA-F]{6}$/.test(poly.strokeColor)
              ? poly.strokeColor
              : '#FACC15',
            fillColor: /^#[0-9a-fA-F]{6}$/.test(poly.fillColor) ? poly.fillColor : '#22C55E',
            fillOpacity: Math.min(1, Math.max(0, poly.fillOpacity)),
            vertices: poly.vertices.slice(0, 500).map((v) => ({ lat: v.lat, lng: v.lng })),
            areaSqMeters: Math.max(0, poly.areaSqMeters),
            perimeterMeters: Math.max(0, poly.perimeterMeters),
            ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }

      const localTracks = readLocal<SurveyTrack>(LS_TRACKS).filter(
        (t) => t.ownerId === 'local' && t.points.length >= 1
      );
      for (const trk of localTracks) {
        const cleanId = sanitizeId(trk.id);
        const path = `tracks/${cleanId}`;
        try {
          const cleanAttrs = sanitizeAttributes(trk.attributes);
          await setDoc(doc(db, 'tracks', cleanId), {
            id: cleanId,
            ownerId: uid,
            name: trk.name.slice(0, 120) || 'Field Track',
            color: /^#[0-9a-fA-F]{6}$/.test(trk.color) ? trk.color : '#F97316',
            points: trk.points.slice(0, 5000).map((p) => ({
              lat: p.lat,
              lng: p.lng,
              ele: p.ele ?? null,
              timestamp: p.timestamp,
              speed: p.speed ?? null,
            })),
            distanceMeters: Math.max(0, trk.distanceMeters),
            durationSeconds: Math.max(0, trk.durationSeconds),
            startedAt: trk.startedAt,
            endedAt: Math.max(trk.startedAt, trk.endedAt),
            ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
    },
    []
  );

  // Real-time Firestore listeners (only active when authReady && user)
  useEffect(() => {
    if (!authReady || !user) return;

    void syncLocalRecordsToCloud(user.uid);

    const wpQ = query(collection(db, 'waypoints'), where('ownerId', '==', user.uid));
    const polyQ = query(collection(db, 'polygons'), where('ownerId', '==', user.uid));
    const trkQ = query(collection(db, 'tracks'), where('ownerId', '==', user.uid));

    const unsubWp = onSnapshot(
      wpQ,
      (snap) => {
        const list: Waypoint[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: data.id || d.id,
            ownerId: data.ownerId,
            code: data.code,
            name: data.name,
            description: data.description || '',
            symbol: data.symbol,
            latitude: data.latitude,
            longitude: data.longitude,
            elevation: data.elevation ?? null,
            temperatureC: data.temperatureC ?? null,
            accuracy: data.accuracy ?? null,
            source: data.source,
            attributes: sanitizeAttributes(data.attributes),
            createdAtMs: toMillis(data.createdAt, Date.now()),
            updatedAtMs: toMillis(data.updatedAt, Date.now()),
          };
        });
        list.sort((a, b) => a.createdAtMs - b.createdAtMs);
        waypointsRef.current = list;
        setWaypoints(list);
        setSyncState(navigator.onLine ? 'synced' : 'offline');
      },
      (err) => {
        setSyncState('error');
        handleFirestoreError(err, OperationType.LIST, 'waypoints');
      }
    );

    const unsubPoly = onSnapshot(
      polyQ,
      (snap) => {
        const list: SurveyPolygon[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: data.id || d.id,
            ownerId: data.ownerId,
            name: data.name,
            description: data.description || '',
            strokeColor: data.strokeColor,
            fillColor: data.fillColor,
            fillOpacity: data.fillOpacity,
            vertices: data.vertices || [],
            areaSqMeters: data.areaSqMeters || 0,
            perimeterMeters: data.perimeterMeters || 0,
            attributes: sanitizeAttributes(data.attributes),
            visible: true,
            createdAtMs: toMillis(data.createdAt, Date.now()),
            updatedAtMs: toMillis(data.updatedAt, Date.now()),
          };
        });
        list.sort((a, b) => a.createdAtMs - b.createdAtMs);
        polygonsRef.current = list;
        setPolygons(list);
        setSyncState(navigator.onLine ? 'synced' : 'offline');
      },
      (err) => {
        setSyncState('error');
        handleFirestoreError(err, OperationType.LIST, 'polygons');
      }
    );

    const unsubTrk = onSnapshot(
      trkQ,
      (snap) => {
        const list: SurveyTrack[] = snap.docs.map((d) => {
          const data = d.data();
          return {
            id: data.id || d.id,
            ownerId: data.ownerId,
            name: data.name,
            color: data.color,
            points: data.points || [],
            distanceMeters: data.distanceMeters || 0,
            durationSeconds: data.durationSeconds || 0,
            startedAt: data.startedAt,
            endedAt: data.endedAt,
            attributes: sanitizeAttributes(data.attributes),
            visible: true,
            createdAtMs: toMillis(data.createdAt, Date.now()),
            updatedAtMs: toMillis(data.updatedAt, Date.now()),
          };
        });
        list.sort((a, b) => b.createdAtMs - a.createdAtMs);
        tracksRef.current = list;
        setTracks(list);
        setSyncState(navigator.onLine ? 'synced' : 'offline');
      },
      (err) => {
        setSyncState('error');
        handleFirestoreError(err, OperationType.LIST, 'tracks');
      }
    );

    return () => {
      unsubWp();
      unsubPoly();
      unsubTrk();
    };
  }, [authReady, user, syncLocalRecordsToCloud]);

  const signInWithGoogle = useCallback(async () => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Google Sign-In failed.');
    }
  }, []);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  // Waypoint CRUD
  const addWaypoint = useCallback(
    async (wpInput: Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>) => {
      const now = Date.now();
      const id = sanitizeId(wpInput.id);
      const cleanAttrs = sanitizeAttributes(wpInput.attributes);
      const item: Waypoint = {
        ...wpInput,
        id,
        ownerId: user ? user.uid : 'local',
        code: wpInput.code.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'WP001',
        name: wpInput.name.trim().slice(0, 120) || wpInput.code,
        description: wpInput.description.slice(0, 1000),
        temperatureC: wpInput.temperatureC ?? null,
        attributes: cleanAttrs,
        createdAtMs: now,
        updatedAtMs: now,
      };

      commitWaypoints((prev) => [...prev, item]);

      if (user) {
        const path = `waypoints/${id}`;
        try {
          await setDoc(doc(db, 'waypoints', id), {
            id,
            ownerId: user.uid,
            code: item.code,
            name: item.name,
            description: item.description,
            symbol: item.symbol,
            latitude: item.latitude,
            longitude: item.longitude,
            elevation: item.elevation,
            temperatureC: item.temperatureC ?? null,
            accuracy: item.accuracy,
            source: item.source,
            ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
      return item;
    },
    [user, commitWaypoints]
  );

  const updateWaypoint = useCallback(
    async (
      id: string,
      updates: Partial<
        Pick<
          Waypoint,
          | 'code'
          | 'name'
          | 'description'
          | 'symbol'
          | 'latitude'
          | 'longitude'
          | 'elevation'
          | 'temperatureC'
          | 'accuracy'
          | 'attributes'
        >
      >
    ) => {
      const now = Date.now();
      const cleanAttrs =
        updates.attributes !== undefined ? sanitizeAttributes(updates.attributes) : undefined;
      commitWaypoints((prev) =>
        prev.map((w) =>
          w.id === id
            ? {
                ...w,
                ...updates,
                ...(updates.attributes !== undefined ? { attributes: cleanAttrs } : {}),
                updatedAtMs: now,
              }
            : w
        )
      );

      if (user) {
        const path = `waypoints/${id}`;
        const payload: Record<string, unknown> = { updatedAt: serverTimestamp() };
        if (updates.code !== undefined)
          payload.code = updates.code.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'WP001';
        if (updates.name !== undefined) payload.name = updates.name.trim().slice(0, 120) || 'Waypoint';
        if (updates.description !== undefined)
          payload.description = updates.description.slice(0, 1000);
        if (updates.symbol !== undefined) payload.symbol = updates.symbol;
        if (updates.latitude !== undefined) payload.latitude = updates.latitude;
        if (updates.longitude !== undefined) payload.longitude = updates.longitude;
        if (updates.elevation !== undefined) payload.elevation = updates.elevation;
        if (updates.temperatureC !== undefined) payload.temperatureC = updates.temperatureC;
        if (updates.accuracy !== undefined) payload.accuracy = updates.accuracy;
        if (updates.attributes !== undefined) payload.attributes = cleanAttrs ?? null;

        try {
          await updateDoc(doc(db, 'waypoints', id), payload);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [user, commitWaypoints]
  );

  const deleteWaypoint = useCallback(
    async (id: string) => {
      commitWaypoints((prev) => prev.filter((w) => w.id !== id));
      if (user) {
        const path = `waypoints/${id}`;
        try {
          await deleteDoc(doc(db, 'waypoints', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    },
    [user, commitWaypoints]
  );

  // Polygon CRUD
  const addPolygon = useCallback(
    async (polyInput: Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>) => {
      const now = Date.now();
      const id = sanitizeId(polyInput.id);
      const cleanAttrs = sanitizeAttributes(polyInput.attributes);
      const item: SurveyPolygon = {
        ...polyInput,
        id,
        ownerId: user ? user.uid : 'local',
        name: polyInput.name.trim().slice(0, 120) || 'Survey Polygon',
        description: polyInput.description.slice(0, 1000),
        vertices: polyInput.vertices.slice(0, 500),
        attributes: cleanAttrs,
        visible: true,
        createdAtMs: now,
        updatedAtMs: now,
      };
      commitPolygons((prev) => [...prev, item]);

      if (user && item.vertices.length >= 3) {
        const path = `polygons/${id}`;
        try {
          await setDoc(doc(db, 'polygons', id), {
            id,
            ownerId: user.uid,
            name: item.name,
            description: item.description,
            strokeColor: item.strokeColor,
            fillColor: item.fillColor,
            fillOpacity: item.fillOpacity,
            vertices: item.vertices.map((v) => ({ lat: v.lat, lng: v.lng })),
            areaSqMeters: item.areaSqMeters,
            perimeterMeters: item.perimeterMeters,
            ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
      return item;
    },
    [user, commitPolygons]
  );

  const updatePolygon = useCallback(
    async (
      id: string,
      updates: Partial<
        Pick<
          SurveyPolygon,
          | 'name'
          | 'description'
          | 'strokeColor'
          | 'fillColor'
          | 'fillOpacity'
          | 'vertices'
          | 'areaSqMeters'
          | 'perimeterMeters'
          | 'attributes'
          | 'visible'
        >
      >
    ) => {
      const now = Date.now();
      const cleanAttrs =
        updates.attributes !== undefined ? sanitizeAttributes(updates.attributes) : undefined;
      commitPolygons((prev) =>
        prev.map((p) =>
          p.id === id
            ? {
                ...p,
                ...updates,
                ...(updates.attributes !== undefined ? { attributes: cleanAttrs } : {}),
                updatedAtMs: now,
              }
            : p
        )
      );

      // Only sync schema fields to Firestore (visible is local UI state)
      const cloudUpdates: Record<string, unknown> = {};
      if (updates.name !== undefined)
        cloudUpdates.name = updates.name.trim().slice(0, 120) || 'Survey Polygon';
      if (updates.description !== undefined)
        cloudUpdates.description = updates.description.slice(0, 1000);
      if (updates.strokeColor !== undefined) cloudUpdates.strokeColor = updates.strokeColor;
      if (updates.fillColor !== undefined) cloudUpdates.fillColor = updates.fillColor;
      if (updates.fillOpacity !== undefined) cloudUpdates.fillOpacity = updates.fillOpacity;
      if (updates.vertices !== undefined)
        cloudUpdates.vertices = updates.vertices.slice(0, 500).map((v) => ({ lat: v.lat, lng: v.lng }));
      if (updates.areaSqMeters !== undefined) cloudUpdates.areaSqMeters = updates.areaSqMeters;
      if (updates.perimeterMeters !== undefined)
        cloudUpdates.perimeterMeters = updates.perimeterMeters;
      if (updates.attributes !== undefined) cloudUpdates.attributes = cleanAttrs ?? null;

      if (user && Object.keys(cloudUpdates).length > 0) {
        cloudUpdates.updatedAt = serverTimestamp();
        const path = `polygons/${id}`;
        try {
          await updateDoc(doc(db, 'polygons', id), cloudUpdates);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [user, commitPolygons]
  );

  const deletePolygon = useCallback(
    async (id: string) => {
      commitPolygons((prev) => prev.filter((p) => p.id !== id));
      if (user) {
        const path = `polygons/${id}`;
        try {
          await deleteDoc(doc(db, 'polygons', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    },
    [user, commitPolygons]
  );

  // Track CRUD
  const addTrack = useCallback(
    async (trkInput: Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>) => {
      const now = Date.now();
      const id = sanitizeId(trkInput.id);
      const cleanAttrs = sanitizeAttributes(trkInput.attributes);
      const item: SurveyTrack = {
        ...trkInput,
        id,
        ownerId: user ? user.uid : 'local',
        name: trkInput.name.trim().slice(0, 120) || 'Field Track',
        points: trkInput.points.slice(0, 5000),
        attributes: cleanAttrs,
        visible: true,
        createdAtMs: now,
        updatedAtMs: now,
      };
      commitTracks((prev) => [item, ...prev]);

      if (user && item.points.length >= 1) {
        const path = `tracks/${id}`;
        try {
          await setDoc(doc(db, 'tracks', id), {
            id,
            ownerId: user.uid,
            name: item.name,
            color: item.color,
            points: item.points.map((p) => ({
              lat: p.lat,
              lng: p.lng,
              ele: p.ele ?? null,
              timestamp: p.timestamp,
              speed: p.speed ?? null,
            })),
            distanceMeters: item.distanceMeters,
            durationSeconds: item.durationSeconds,
            startedAt: item.startedAt,
            endedAt: Math.max(item.startedAt, item.endedAt),
            ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, path);
        }
      }
      return item;
    },
    [user, commitTracks]
  );

  const updateTrack = useCallback(
    async (
      id: string,
      updates: Partial<
        Pick<
          SurveyTrack,
          'name' | 'color' | 'lineStyle' | 'visible' | 'points' | 'distanceMeters' | 'attributes'
        >
      >
    ) => {
      const now = Date.now();
      const sanitizedPoints = updates.points ? updates.points.slice(0, 5000) : undefined;
      const cleanAttrs =
        updates.attributes !== undefined ? sanitizeAttributes(updates.attributes) : undefined;
      commitTracks((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                ...updates,
                ...(sanitizedPoints ? { points: sanitizedPoints } : {}),
                ...(updates.attributes !== undefined ? { attributes: cleanAttrs } : {}),
                updatedAtMs: now,
              }
            : t
        )
      );

      const cloudUpdates: Record<string, unknown> = {};
      if (updates.name !== undefined)
        cloudUpdates.name = updates.name.trim().slice(0, 120) || 'Field Track';
      if (updates.color !== undefined) cloudUpdates.color = updates.color;
      if (sanitizedPoints !== undefined && sanitizedPoints.length >= 1) {
        cloudUpdates.points = sanitizedPoints.map((p) => ({
          lat: p.lat,
          lng: p.lng,
          ele: p.ele ?? null,
          timestamp: p.timestamp,
          speed: p.speed ?? null,
        }));
      }
      if (updates.distanceMeters !== undefined) {
        cloudUpdates.distanceMeters = Math.max(0, updates.distanceMeters);
      }
      if (updates.attributes !== undefined) {
        cloudUpdates.attributes = cleanAttrs ?? null;
      }

      if (user && Object.keys(cloudUpdates).length > 0) {
        cloudUpdates.updatedAt = serverTimestamp();
        const path = `tracks/${id}`;
        try {
          await updateDoc(doc(db, 'tracks', id), cloudUpdates);
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, path);
        }
      }
    },
    [user, commitTracks]
  );

  const deleteTrack = useCallback(
    async (id: string) => {
      commitTracks((prev) => prev.filter((t) => t.id !== id));
      if (user) {
        const path = `tracks/${id}`;
        try {
          await deleteDoc(doc(db, 'tracks', id));
        } catch (err) {
          handleFirestoreError(err, OperationType.DELETE, path);
        }
      }
    },
    [user, commitTracks]
  );

  // Bulk import for shapefiles / ArcGIS layers (single React state update + Firestore writeBatch chunks)
  const importSurveyBundle = useCallback(
    async (
      input: {
        waypoints: Array<Omit<Waypoint, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>;
        polygons: Array<Omit<SurveyPolygon, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>;
        tracks: Array<Omit<SurveyTrack, 'ownerId' | 'createdAtMs' | 'updatedAtMs'>>;
      },
      onProgress?: (done: number, total: number) => void
    ) => {
      const now = Date.now();
      const ownerId = user ? user.uid : 'local';

      const preparedWps: Waypoint[] = input.waypoints
        .filter(
          (w) =>
            Number.isFinite(w.latitude) &&
            Number.isFinite(w.longitude) &&
            w.latitude >= -90 &&
            w.latitude <= 90 &&
            w.longitude >= -180 &&
            w.longitude <= 180
        )
        .map((w, idx) => {
          const id = sanitizeId(w.id) || `wp_${now}_${idx}`;
          const code =
            w.code.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || `IMP${idx + 1}`;
          const name = (w.name || '').trim().slice(0, 120) || code;
          const elev =
            w.elevation !== null &&
            w.elevation !== undefined &&
            Number.isFinite(w.elevation) &&
            w.elevation >= -12000 &&
            w.elevation <= 100000
              ? w.elevation
              : null;
          const tempC =
            w.temperatureC !== null &&
            w.temperatureC !== undefined &&
            Number.isFinite(w.temperatureC) &&
            w.temperatureC >= -120 &&
            w.temperatureC <= 120
              ? w.temperatureC
              : null;
          const acc =
            w.accuracy !== null &&
            w.accuracy !== undefined &&
            Number.isFinite(w.accuracy) &&
            w.accuracy >= 0 &&
            w.accuracy <= 100000
              ? w.accuracy
              : null;
          return {
            ...w,
            id,
            ownerId,
            code,
            name,
            description: (w.description || '').slice(0, 1000),
            elevation: elev,
            temperatureC: tempC,
            accuracy: acc,
            attributes: sanitizeAttributes(w.attributes),
            createdAtMs: now,
            updatedAtMs: now,
          };
        });

      const preparedPolys: SurveyPolygon[] = input.polygons
        .map((p, idx): SurveyPolygon | null => {
          const id = sanitizeId(p.id) || `poly_${now}_${idx}`;
          const validVerts = p.vertices
            .filter(
              (v) =>
                Number.isFinite(v.lat) &&
                Number.isFinite(v.lng) &&
                v.lat >= -90 &&
                v.lat <= 90 &&
                v.lng >= -180 &&
                v.lng <= 180
            )
            .slice(0, 500)
            .map((v) => ({ lat: v.lat, lng: v.lng }));
          if (validVerts.length < 3) return null;
          return {
            ...p,
            id,
            ownerId,
            name: (p.name || '').trim().slice(0, 120) || `Imported Polygon ${idx + 1}`,
            description: (p.description || '').slice(0, 1000),
            strokeColor: /^#[0-9a-fA-F]{6}$/.test(p.strokeColor) ? p.strokeColor : '#FACC15',
            fillColor: /^#[0-9a-fA-F]{6}$/.test(p.fillColor) ? p.fillColor : '#22C55E',
            fillOpacity: Number.isFinite(p.fillOpacity)
              ? Math.min(1, Math.max(0, p.fillOpacity))
              : 0.28,
            vertices: validVerts,
            areaSqMeters: Number.isFinite(p.areaSqMeters) ? Math.max(0, p.areaSqMeters) : 0,
            perimeterMeters: Number.isFinite(p.perimeterMeters)
              ? Math.max(0, p.perimeterMeters)
              : 0,
            attributes: sanitizeAttributes(p.attributes),
            visible: true,
            createdAtMs: now,
            updatedAtMs: now,
          };
        })
        .filter((p): p is SurveyPolygon => p !== null);

      const preparedTracks: SurveyTrack[] = input.tracks
        .map((t, idx): SurveyTrack | null => {
          const id = sanitizeId(t.id) || `trk_${now}_${idx}`;
          const validPts = t.points
            .filter(
              (pt) =>
                Number.isFinite(pt.lat) &&
                Number.isFinite(pt.lng) &&
                pt.lat >= -90 &&
                pt.lat <= 90 &&
                pt.lng >= -180 &&
                pt.lng <= 180
            )
            .slice(0, 5000)
            .map((pt, pIdx) => ({
              lat: pt.lat,
              lng: pt.lng,
              ele: typeof pt.ele === 'number' && Number.isFinite(pt.ele) ? pt.ele : null,
              timestamp:
                typeof pt.timestamp === 'number' && Number.isFinite(pt.timestamp) && pt.timestamp >= 0
                  ? pt.timestamp
                  : now + pIdx * 1000,
              speed: typeof pt.speed === 'number' && Number.isFinite(pt.speed) ? pt.speed : null,
            }));
          if (validPts.length < 1) return null;
          const startedAt =
            typeof t.startedAt === 'number' && Number.isFinite(t.startedAt) && t.startedAt >= 0
              ? t.startedAt
              : validPts[0].timestamp;
          const endedAt = Math.max(
            startedAt,
            typeof t.endedAt === 'number' && Number.isFinite(t.endedAt) ? t.endedAt : startedAt
          );
          return {
            ...t,
            id,
            ownerId,
            name: (t.name || '').trim().slice(0, 120) || `Imported Line ${idx + 1}`,
            color: /^#[0-9a-fA-F]{6}$/.test(t.color) ? t.color : '#F97316',
            points: validPts,
            distanceMeters: Number.isFinite(t.distanceMeters) ? Math.max(0, t.distanceMeters) : 0,
            durationSeconds: Number.isFinite(t.durationSeconds)
              ? Math.max(0, t.durationSeconds)
              : 0,
            startedAt,
            endedAt,
            attributes: sanitizeAttributes(t.attributes),
            visible: true,
            createdAtMs: now,
            updatedAtMs: now,
          };
        })
        .filter((t): t is SurveyTrack => t !== null);

      const total = preparedPolys.length + preparedTracks.length + preparedWps.length;

      // Update local state immediately
      if (preparedPolys.length > 0) {
        commitPolygons((prev) => [...prev, ...preparedPolys]);
      }
      if (preparedTracks.length > 0) {
        commitTracks((prev) => [...preparedTracks, ...prev]);
      }
      if (preparedWps.length > 0) {
        commitWaypoints((prev) => [...prev, ...preparedWps]);
      }

      if (user && total > 0) {
        type WriteJob = { col: 'polygons' | 'tracks' | 'waypoints'; id: string; data: Record<string, unknown> };
        const jobs: WriteJob[] = [
          ...preparedPolys.map((p) => ({
            col: 'polygons' as const,
            id: p.id,
            data: {
              id: p.id,
              ownerId: user.uid,
              name: p.name,
              description: p.description,
              strokeColor: p.strokeColor,
              fillColor: p.fillColor,
              fillOpacity: p.fillOpacity,
              vertices: p.vertices,
              areaSqMeters: p.areaSqMeters,
              perimeterMeters: p.perimeterMeters,
              ...(p.attributes ? { attributes: p.attributes } : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          })),
          ...preparedTracks.map((t) => ({
            col: 'tracks' as const,
            id: t.id,
            data: {
              id: t.id,
              ownerId: user.uid,
              name: t.name,
              color: t.color,
              points: t.points,
              distanceMeters: t.distanceMeters,
              durationSeconds: t.durationSeconds,
              startedAt: t.startedAt,
              endedAt: t.endedAt,
              ...(t.attributes ? { attributes: t.attributes } : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          })),
          ...preparedWps.map((w) => ({
            col: 'waypoints' as const,
            id: w.id,
            data: {
              id: w.id,
              ownerId: user.uid,
              code: w.code,
              name: w.name,
              description: w.description,
              symbol: w.symbol,
              latitude: w.latitude,
              longitude: w.longitude,
              elevation: w.elevation,
              temperatureC: w.temperatureC ?? null,
              accuracy: w.accuracy,
              source: w.source,
              ...(w.attributes ? { attributes: w.attributes } : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          })),
        ];

        const CHUNK_SIZE = 350;
        let committed = 0;
        for (let i = 0; i < jobs.length; i += CHUNK_SIZE) {
          const slice = jobs.slice(i, i + CHUNK_SIZE);
          const batch = writeBatch(db);
          for (const job of slice) {
            batch.set(doc(db, job.col, job.id), job.data);
          }

          if (navigator.onLine) {
            try {
              await batch.commit();
            } catch (err) {
              handleFirestoreError(err, OperationType.CREATE, `${slice[0].col}/${slice[0].id}`);
            }
          } else {
            // Queue locally in Firestore persistence cache without blocking the UI offline
            setSyncState('offline');
            void batch.commit().catch(() => {
              setSyncState('error');
            });
          }
          committed += slice.length;
          onProgress?.(committed, total);
        }
      } else {
        onProgress?.(total, total);
      }

      return {
        waypoints: preparedWps,
        polygons: preparedPolys,
        tracks: preparedTracks,
      };
    },
    [user, commitPolygons, commitTracks, commitWaypoints]
  );

  const getSnapshot = useCallback(
    (): SurveyDataSnapshot => ({
      waypoints: waypointsRef.current,
      polygons: polygonsRef.current,
      tracks: tracksRef.current,
    }),
    []
  );

  const applySurveySnapshotTransition = useCallback(
    async (target: SurveyDataSnapshot) => {
      const prev = getSnapshot();

      commitWaypoints(() => target.waypoints);
      commitPolygons(() => target.polygons);
      commitTracks(() => target.tracks);

      if (!user) return;

      type BatchOp =
        | { type: 'delete'; col: 'waypoints' | 'polygons' | 'tracks'; id: string }
        | { type: 'set'; col: 'waypoints' | 'polygons' | 'tracks'; id: string; data: Record<string, unknown> }
        | { type: 'update'; col: 'waypoints' | 'polygons' | 'tracks'; id: string; data: Record<string, unknown> };

      const ops: BatchOp[] = [];

      // Waypoints diff
      const prevWpMap = new Map(prev.waypoints.map((w) => [w.id, w]));
      const nextWpMap = new Map(target.waypoints.map((w) => [w.id, w]));
      for (const oldWp of prev.waypoints) {
        if (!nextWpMap.has(oldWp.id)) {
          ops.push({ type: 'delete', col: 'waypoints', id: sanitizeId(oldWp.id) });
        }
      }
      for (const nextWp of target.waypoints) {
        const cleanId = sanitizeId(nextWp.id);
        const cleanAttrs = sanitizeAttributes(nextWp.attributes);
        const prevWp = prevWpMap.get(nextWp.id);
        if (!prevWp) {
          ops.push({
            type: 'set',
            col: 'waypoints',
            id: cleanId,
            data: {
              id: cleanId,
              ownerId: user.uid,
              code: nextWp.code.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'WP001',
              name: nextWp.name.trim().slice(0, 120) || nextWp.code,
              description: (nextWp.description || '').slice(0, 1000),
              symbol: nextWp.symbol,
              latitude: nextWp.latitude,
              longitude: nextWp.longitude,
              elevation: nextWp.elevation ?? null,
              temperatureC: nextWp.temperatureC ?? null,
              accuracy: nextWp.accuracy ?? null,
              source: nextWp.source,
              ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });
        } else {
          const changed =
            prevWp.code !== nextWp.code ||
            prevWp.name !== nextWp.name ||
            prevWp.description !== nextWp.description ||
            prevWp.symbol !== nextWp.symbol ||
            prevWp.latitude !== nextWp.latitude ||
            prevWp.longitude !== nextWp.longitude ||
            prevWp.elevation !== nextWp.elevation ||
            (prevWp.temperatureC ?? null) !== (nextWp.temperatureC ?? null) ||
            prevWp.accuracy !== nextWp.accuracy ||
            JSON.stringify(prevWp.attributes ?? null) !== JSON.stringify(nextWp.attributes ?? null);
          if (changed) {
            ops.push({
              type: 'update',
              col: 'waypoints',
              id: cleanId,
              data: {
                code: nextWp.code.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24) || 'WP001',
                name: nextWp.name.trim().slice(0, 120) || 'Waypoint',
                description: (nextWp.description || '').slice(0, 1000),
                symbol: nextWp.symbol,
                latitude: nextWp.latitude,
                longitude: nextWp.longitude,
                elevation: nextWp.elevation ?? null,
                temperatureC: nextWp.temperatureC ?? null,
                accuracy: nextWp.accuracy ?? null,
                attributes: cleanAttrs ?? null,
                updatedAt: serverTimestamp(),
              },
            });
          }
        }
      }

      // Polygons diff
      const prevPolyMap = new Map(prev.polygons.map((p) => [p.id, p]));
      const nextPolyMap = new Map(target.polygons.map((p) => [p.id, p]));
      for (const oldPoly of prev.polygons) {
        if (!nextPolyMap.has(oldPoly.id)) {
          ops.push({ type: 'delete', col: 'polygons', id: sanitizeId(oldPoly.id) });
        }
      }
      for (const nextPoly of target.polygons) {
        if (nextPoly.vertices.length < 3) continue;
        const cleanId = sanitizeId(nextPoly.id);
        const cleanAttrs = sanitizeAttributes(nextPoly.attributes);
        const cleanVerts = nextPoly.vertices.slice(0, 500).map((v) => ({ lat: v.lat, lng: v.lng }));
        const cleanStroke = /^#[0-9a-fA-F]{6}$/.test(nextPoly.strokeColor)
          ? nextPoly.strokeColor
          : '#FACC15';
        const cleanFill = /^#[0-9a-fA-F]{6}$/.test(nextPoly.fillColor)
          ? nextPoly.fillColor
          : '#22C55E';
        const cleanOpacity = Math.min(1, Math.max(0, nextPoly.fillOpacity));
        const prevPoly = prevPolyMap.get(nextPoly.id);
        if (!prevPoly) {
          ops.push({
            type: 'set',
            col: 'polygons',
            id: cleanId,
            data: {
              id: cleanId,
              ownerId: user.uid,
              name: nextPoly.name.trim().slice(0, 120) || 'Survey Polygon',
              description: (nextPoly.description || '').slice(0, 1000),
              strokeColor: cleanStroke,
              fillColor: cleanFill,
              fillOpacity: cleanOpacity,
              vertices: cleanVerts,
              areaSqMeters: Math.max(0, nextPoly.areaSqMeters),
              perimeterMeters: Math.max(0, nextPoly.perimeterMeters),
              ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });
        } else {
          const changed =
            prevPoly.name !== nextPoly.name ||
            prevPoly.description !== nextPoly.description ||
            prevPoly.strokeColor !== nextPoly.strokeColor ||
            prevPoly.fillColor !== nextPoly.fillColor ||
            prevPoly.fillOpacity !== nextPoly.fillOpacity ||
            prevPoly.areaSqMeters !== nextPoly.areaSqMeters ||
            prevPoly.perimeterMeters !== nextPoly.perimeterMeters ||
            JSON.stringify(prevPoly.vertices) !== JSON.stringify(nextPoly.vertices) ||
            JSON.stringify(prevPoly.attributes ?? null) !==
              JSON.stringify(nextPoly.attributes ?? null);
          if (changed) {
            ops.push({
              type: 'update',
              col: 'polygons',
              id: cleanId,
              data: {
                name: nextPoly.name.trim().slice(0, 120) || 'Survey Polygon',
                description: (nextPoly.description || '').slice(0, 1000),
                strokeColor: cleanStroke,
                fillColor: cleanFill,
                fillOpacity: cleanOpacity,
                vertices: cleanVerts,
                areaSqMeters: Math.max(0, nextPoly.areaSqMeters),
                perimeterMeters: Math.max(0, nextPoly.perimeterMeters),
                attributes: cleanAttrs ?? null,
                updatedAt: serverTimestamp(),
              },
            });
          }
        }
      }

      // Tracks diff
      const prevTrkMap = new Map(prev.tracks.map((t) => [t.id, t]));
      const nextTrkMap = new Map(target.tracks.map((t) => [t.id, t]));
      for (const oldTrk of prev.tracks) {
        if (!nextTrkMap.has(oldTrk.id)) {
          ops.push({ type: 'delete', col: 'tracks', id: sanitizeId(oldTrk.id) });
        }
      }
      for (const nextTrk of target.tracks) {
        if (nextTrk.points.length < 1) continue;
        const cleanId = sanitizeId(nextTrk.id);
        const cleanAttrs = sanitizeAttributes(nextTrk.attributes);
        const cleanPts = nextTrk.points.slice(0, 5000).map((p) => ({
          lat: p.lat,
          lng: p.lng,
          ele: p.ele ?? null,
          timestamp: p.timestamp,
          speed: p.speed ?? null,
        }));
        const cleanColor = /^#[0-9a-fA-F]{6}$/.test(nextTrk.color) ? nextTrk.color : '#F97316';
        const prevTrk = prevTrkMap.get(nextTrk.id);
        if (!prevTrk) {
          ops.push({
            type: 'set',
            col: 'tracks',
            id: cleanId,
            data: {
              id: cleanId,
              ownerId: user.uid,
              name: nextTrk.name.trim().slice(0, 120) || 'Field Track',
              color: cleanColor,
              points: cleanPts,
              distanceMeters: Math.max(0, nextTrk.distanceMeters),
              durationSeconds: Math.max(0, nextTrk.durationSeconds),
              startedAt: nextTrk.startedAt,
              endedAt: Math.max(nextTrk.startedAt, nextTrk.endedAt),
              ...(cleanAttrs ? { attributes: cleanAttrs } : {}),
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            },
          });
        } else {
          const changed =
            prevTrk.name !== nextTrk.name ||
            prevTrk.color !== nextTrk.color ||
            prevTrk.distanceMeters !== nextTrk.distanceMeters ||
            prevTrk.durationSeconds !== nextTrk.durationSeconds ||
            prevTrk.endedAt !== nextTrk.endedAt ||
            JSON.stringify(prevTrk.points) !== JSON.stringify(nextTrk.points) ||
            JSON.stringify(prevTrk.attributes ?? null) !==
              JSON.stringify(nextTrk.attributes ?? null);
          if (changed) {
            ops.push({
              type: 'update',
              col: 'tracks',
              id: cleanId,
              data: {
                name: nextTrk.name.trim().slice(0, 120) || 'Field Track',
                color: cleanColor,
                points: cleanPts,
                distanceMeters: Math.max(0, nextTrk.distanceMeters),
                durationSeconds: Math.max(0, nextTrk.durationSeconds),
                endedAt: Math.max(nextTrk.startedAt, nextTrk.endedAt),
                attributes: cleanAttrs ?? null,
                updatedAt: serverTimestamp(),
              },
            });
          }
        }
      }

      if (ops.length === 0) return;

      const CHUNK_SIZE = 350;
      for (let i = 0; i < ops.length; i += CHUNK_SIZE) {
        const slice = ops.slice(i, i + CHUNK_SIZE);
        const batch = writeBatch(db);
        for (const op of slice) {
          const ref = doc(db, op.col, op.id);
          if (op.type === 'delete') batch.delete(ref);
          else if (op.type === 'set') batch.set(ref, op.data);
          else batch.update(ref, op.data);
        }

        if (navigator.onLine) {
          try {
            await batch.commit();
          } catch (err) {
            handleFirestoreError(
              err,
              slice[0].type === 'delete'
                ? OperationType.DELETE
                : slice[0].type === 'set'
                  ? OperationType.CREATE
                  : OperationType.UPDATE,
              `${slice[0].col}/${slice[0].id}`
            );
          }
        } else {
          setSyncState('offline');
          void batch.commit().catch(() => {
            setSyncState('error');
          });
        }
      }
    },
    [user, getSnapshot, commitWaypoints, commitPolygons, commitTracks]
  );

  return {
    user,
    authReady,
    syncState,
    authError,
    signInWithGoogle,
    signOutUser,
    waypoints,
    polygons,
    tracks,
    addWaypoint,
    updateWaypoint,
    deleteWaypoint,
    addPolygon,
    updatePolygon,
    deletePolygon,
    addTrack,
    updateTrack,
    deleteTrack,
    importSurveyBundle,
    getSnapshot,
    applySurveySnapshotTransition,
  };
}
