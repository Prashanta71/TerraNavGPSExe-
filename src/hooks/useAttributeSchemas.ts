import { useCallback, useEffect, useState } from 'react';
import type {
  AttributeFieldType,
  CustomAttributeField,
  SpatialLayerTarget,
  SurveyPolygon,
  SurveyTrack,
  Waypoint,
} from '../types/gis';

const LS_ATTR_SCHEMA_KEY = 'terranav_attr_schema_v1';

type SchemaByLayer = Record<SpatialLayerTarget, CustomAttributeField[]>;

const EMPTY_SCHEMA: SchemaByLayer = {
  waypoint: [],
  track: [],
  polygon: [],
};

function readSchema(): SchemaByLayer {
  try {
    const raw = localStorage.getItem(LS_ATTR_SCHEMA_KEY);
    if (!raw) return EMPTY_SCHEMA;
    const parsed = JSON.parse(raw) as Partial<SchemaByLayer>;
    return {
      waypoint: Array.isArray(parsed.waypoint) ? parsed.waypoint : [],
      track: Array.isArray(parsed.track) ? parsed.track : [],
      polygon: Array.isArray(parsed.polygon) ? parsed.polygon : [],
    };
  } catch {
    return EMPTY_SCHEMA;
  }
}

export function sanitizeFieldKey(raw: string): string {
  return raw
    .trim()
    .replace(/\s+/g, '_')
    .replace(/[^a-zA-Z0-9_-]/g, '')
    .slice(0, 64);
}

export function getMergedFieldsForLayer(
  layer: SpatialLayerTarget,
  schemaFields: CustomAttributeField[],
  records: Array<Waypoint | SurveyTrack | SurveyPolygon>
): CustomAttributeField[] {
  const byKey = new Map<string, CustomAttributeField>();
  for (const f of schemaFields) {
    if (f.key) byKey.set(f.key, f);
  }

  for (const rec of records) {
    if (!rec.attributes) continue;
    for (const [key, val] of Object.entries(rec.attributes)) {
      if (!key) continue;
      if (!byKey.has(key)) {
        const inferredType: AttributeFieldType = typeof val === 'number' ? 'number' : 'text';
        byKey.set(key, {
          key,
          label: key,
          type: inferredType,
        });
      }
    }
  }

  // Keep schema order first, then discovered keys alphabetically
  const schemaKeys = new Set(schemaFields.map((f) => f.key));
  const ordered = [
    ...schemaFields.filter((f) => byKey.has(f.key)),
    ...Array.from(byKey.values())
      .filter((f) => !schemaKeys.has(f.key))
      .sort((a, b) => a.key.localeCompare(b.key)),
  ];

  // Respect layer semantic limit (Firestore max 40 attributes per feature)
  void layer;
  return ordered.slice(0, 40);
}

export function useAttributeSchemas() {
  const [schemas, setSchemas] = useState<SchemaByLayer>(() => readSchema());

  useEffect(() => {
    try {
      localStorage.setItem(LS_ATTR_SCHEMA_KEY, JSON.stringify(schemas));
    } catch {
      // Ignore quota errors
    }
  }, [schemas]);

  const addField = useCallback(
    (layer: SpatialLayerTarget, labelRaw: string, type: AttributeFieldType): CustomAttributeField | null => {
      const cleanLabel = labelRaw.trim().slice(0, 64);
      if (!cleanLabel) return null;
      const key = sanitizeFieldKey(cleanLabel);
      if (!key) return null;

      const field: CustomAttributeField = {
        key,
        label: cleanLabel,
        type,
      };

      setSchemas((prev) => {
        const current = prev[layer];
        if (current.some((f) => f.key.toLowerCase() === key.toLowerCase())) {
          return prev;
        }
        if (current.length >= 40) return prev;
        return {
          ...prev,
          [layer]: [...current, field],
        };
      });

      return field;
    },
    []
  );

  const removeField = useCallback((layer: SpatialLayerTarget, key: string) => {
    setSchemas((prev) => ({
      ...prev,
      [layer]: prev[layer].filter((f) => f.key !== key),
    }));
  }, []);

  return {
    schemas,
    addField,
    removeField,
  };
}
