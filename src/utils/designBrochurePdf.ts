import { jsPDF } from 'jspdf';

export interface BrochureFieldSpec {
  name: string;
  label: string;
  typeAndValues: string;
  subfields: string[];
  description: string;
}

export interface BrochureFieldGroup {
  groupTitle: string;
  uiLocation: string;
  summary: string;
  fields: BrochureFieldSpec[];
}

export interface BrochureSectionSpec {
  id: string;
  chapter: string;
  title: string;
  accentHex: string;
  overview: string;
  groups: BrochureFieldGroup[];
}

export const BROCHURE_SECTIONS: BrochureSectionSpec[] = [
  {
    id: 'telemetry',
    chapter: '01',
    title: 'GPS Telemetry, Positioning & Coordinate Systems',
    accentHex: '#0284C7',
    overview:
      'Real-time GNSS receiver telemetry, manual coordinate injection, live motion simulation, and multi-datum display formatting across the top GPS strip, map viewport, and Offline/GPS console.',
    groups: [
      {
        groupTitle: 'Live GNSS Telemetry Object (GpsTelemetry)',
        uiLocation: 'Top GPS Telemetry Strip & Map Location Marker',
        summary:
          'Continuously updated browser Geolocation / hardware orientation stream normalized into WGS84 telemetry.',
        fields: [
          {
            name: 'latitude / longitude',
            label: 'Geographic Position',
            typeAndValues: 'number | null (WGS84 decimal degrees, EPSG:4326)',
            subfields: ['DD: ±90.000000° / ±180.000000°', 'DMS: DD° MM\' SS.SS" N/S/E/W', 'UTM: Zone (1-60), Hemisphere (N/S), Easting (m), Northing (m)'],
            description:
              'Primary horizontal receiver fix displayed in the selected CoordFormat and used for GPS waypoint capture, live track logging, and map centering.',
          },
          {
            name: 'altitude / altitudeAccuracy',
            label: 'Vertical Elevation & Uncertainty',
            typeAndValues: 'number | null (meters above WGS84 ellipsoid/geoid)',
            subfields: ['altitude (m)', 'altitudeAccuracy (±m)'],
            description:
              'Recorded onto Waypoint.elevation and TrackPoint.ele fields; available directly as a Z-value in Spatial Analyst interpolation.',
          },
          {
            name: 'accuracy',
            label: 'Horizontal Accuracy & Signal Quality',
            typeAndValues: 'number | null (±meters), 4-bar signal indicator',
            subfields: ['<= 10 m: 4 bars (High)', '<= 25 m: 3 bars (Good)', '<= 50 m: 2 bars (Fair)', '> 50 m: 1 bar (Low)'],
            description:
              'Drives both the translucent blue GPS accuracy radius ring on the map and the 4-bar signal strength meter in the GPS Telemetry Strip.',
          },
          {
            name: 'speed / heading / compassHeading',
            label: 'Motion Vector & Compass Dial',
            typeAndValues: 'speed: number | null (m/s -> km/h), headings: 0-360°',
            subfields: ['speed (m/s displayed as km/h)', 'heading (COG 0-360°)', 'compassHeading (device orientation 0-360°)', 'Cardinal bearing (N, NE, E...)'],
            description:
              'Animates the SVG rotating compass dial and directional heading cone on the live map marker.',
          },
          {
            name: 'status / satellites / timestamp',
            label: 'Receiver State & Fix Timestamp',
            typeAndValues: "status: 'acquiring' | 'active' | 'denied' | 'unavailable' | 'manual'",
            subfields: ['satellitesAvailable (boolean)', 'satelliteCount (number | null)', 'timestamp (epoch ms)', 'errorMessage (string | null)'],
            description:
              'Indicates whether coordinates come from live GNSS hardware, denied/unavailable state, or manual coordinate override.',
          },
        ],
      },
      {
        groupTitle: 'Coordinate Format, Manual Position & Playback Simulation',
        uiLocation: 'GPS Strip Toggle · Offline/GPS Tab · Tracks Panel',
        summary:
          'Operator controls for switching coordinate notation, injecting fixed survey coordinates, or simulating motion along a track.',
        fields: [
          {
            name: 'coordFormat',
            label: 'Coordinate Display Toggle',
            typeAndValues: "CoordFormat: 'DD' | 'DMS' | 'UTM'",
            subfields: ['DD (Decimal Degrees)', 'DMS (Deg Min Sec)', 'UTM (Projected Easting/Northing + Zone)'],
            description:
              'Switches live telemetry readouts and search/cursor coordinate conversions instantaneously without altering stored WGS84 coordinates.',
          },
          {
            name: 'manualPosition',
            label: 'Manual Coordinates Override',
            typeAndValues: 'manLat (-90..90), manLng (-180..180), manEle (m | null)',
            subfields: ['Latitude input', 'Longitude input', 'Optional Elevation (m)', 'Set Position / Resume Live GPS actions'],
            description:
              'Locks the receiver marker at an exact known benchmark coordinate when testing indoors or setting a static base station.',
          },
          {
            name: 'gpsMotion',
            label: 'Simulated GPS Track Playback',
            typeAndValues: 'active: boolean, speedKmh: 2..120, progress: 0..1',
            subfields: ['trackId / trackName', 'speedKmh slider', 'recordWhileMoving flag', 'Play / Stop controls'],
            description:
              'Moves the live GPS marker smoothly along any saved track, travel route, or active route trace for field walkthroughs and simulation testing.',
          },
          {
            name: 'consoleRecovery',
            label: 'Navigation Console Recovery (ErrorBoundary)',
            typeAndValues: 'React ErrorBoundary -> Reload Interface | Full Page Reload',
            subfields: [
              'Isolates unexpected runtime/SHP import or rendering exceptions without losing local survey data',
              'Reload Interface recovery hook + Full Page Reload fallback',
            ],
            description:
              'Recovers gracefully from unexpected exceptions while preserving saved waypoints, polygons, tracks, and cached shapefiles.',
          },
        ],
      },
    ],
  },
  {
    id: 'waypoints',
    chapter: '02',
    title: 'Waypoints & Field Station Records',
    accentHex: '#E11D48',
    overview:
      'Point survey features with automatic station numbering, domain symbology icons, coordinate capture modes, place search conversion, and extensible attribute maps.',
    groups: [
      {
        groupTitle: 'Waypoint Data Model (Waypoint)',
        uiLocation: 'Waypoints Tab · Map Markers · Attribute Table (Waypoints)',
        summary:
          'Persisted in Firestore and local offline cache with strict schema validation and real-time sync.',
        fields: [
          {
            name: 'id / ownerId / timestamps',
            label: 'System Identity & Audit Metadata',
            typeAndValues: 'string IDs, epoch millisecond timestamps',
            subfields: ['id (wp_...)', 'ownerId (authenticated UID or local)', 'createdAtMs (epoch ms)', 'updatedAtMs (epoch ms)'],
            description:
              'Unique document key and ownership stamp used for multi-device Firestore sync and undo/redo snapshot restoration.',
          },
          {
            name: 'code / name / description',
            label: 'Station Identification & Field Notes',
            typeAndValues: 'code: auto WP-001.., name: string, description: string',
            subfields: ['code (auto-incremented short station ID)', 'name (descriptive label)', 'description (field observations)'],
            description:
              'Primary labeling fields used on map markers, Attribute Table inline editing, and Map Layout automatic feature labels.',
          },
          {
            name: 'symbol',
            label: 'Point Classification Symbol',
            typeAndValues: 'WaypointSymbol (8 domain presets)',
            subfields: [
              'survey_point (SRV)',
              'school (SCH)',
              'river (RIV)',
              'mountain (MTN)',
              'bridge (BRG)',
              'village (VLG)',
              'observation_point (OBS)',
              'sampling_point (SMP)',
            ],
            description:
              'Controls both the custom SVG icon badge rendered on the live map and the legend symbol glyph in Final Map Layout View.',
          },
          {
            name: 'latitude / longitude / elevation / temperatureC / accuracy / source',
            label: 'Spatial Geometry, MSL Elevation, Temperature & Provenance',
            typeAndValues: "lat/lng (deg), elevation (MSL m | null), temperatureC (°C | null), acc (m | null)",
            subfields: [
              'latitude (WGS84)',
              'longitude (WGS84)',
              'elevation (MSL / Elevation in meters, -12,000..100,000)',
              'temperatureC (Temperature in °C, -120..120)',
              'accuracy (±m)',
              'source (gps | map_click | manual)',
            ],
            description:
              'Stores point coordinates, Mean Sea Level vertical Z-value and ambient/sample temperature (°C) for Spatial Analyst interpolation, Attribute Table editing, and GIS exports.',
          },
          {
            name: 'attributes',
            label: 'Custom & Imported Attribute Map',
            typeAndValues: 'Record<string, string | number | boolean | null>',
            subfields: ['User-defined custom schema columns', 'Imported Shapefile .dbf / GeoJSON properties'],
            description:
              'Stores arbitrary survey observations (e.g., Soil_pH, Depth_m, Species) usable in Field Calculator, Spatial Analyst, and Layout Tables.',
          },
        ],
      },
      {
        groupTitle: 'Waypoint Capture & Search Subfields',
        uiLocation: 'Waypoints Panel Toolbar · Map Top Bar · Search Bar',
        summary:
          'Multiple entry paths for creating, filtering, and converting point stations.',
        fields: [
          {
            name: 'captureModes',
            label: 'Capture & Import Actions',
            typeAndValues: 'Mark GPS | Click Map | + Manual | Import KML | Search & Save',
            subfields: [
              'Mark GPS (instant fix snapshot with altitude)',
              'Click Map (add_waypoint mode)',
              'Manual Form (Code, Name, Symbol, Lat, Lng, MSL / Elev, Temp °C, Notes)',
              'Import KML / KMZ (.kml, .kmz archive, or Paste KML XML into Waypoints)',
              'Map Search Bar (Place name, DD, DMS, or UTM lookup)',
            ],
            description:
              'Allows surveyors to log points from GNSS, digitize on imagery, type coordinates, import Google Earth KML/KMZ placemarks, or geocode places.',
          },
          {
            name: 'kmlToWaypoints',
            label: 'KML / KMZ to Waypoints Importer',
            typeAndValues: 'KmlImportModal · KmlGeometryImportMode · Prefix & Symbol Override',
            subfields: [
              'Point Placemarks, optional Line/Polygon Centroids, or All Geometry Vertices',
              'Extracts elevation, temperatureC, symbol hints, clean HTML descriptions & ExtendedData/SchemaData',
              'Optional Code Prefix (or auto WP001..), 8-Symbol override, live preview & zoom-to-bounds',
            ],
            description:
              'Converts Google Earth KML/KMZ datasets into validated Firestore/local survey waypoints with full undoable batch history.',
          },
          {
            name: 'layerTools',
            label: 'Waypoint Layer Actions & Symbology',
            typeAndValues: 'Search Filter · Edit · Zoom · Delete · Symbology · Convert · Analyze',
            subfields: [
              'Search by code/name/notes + MSL (m) & Temp (°C) card/InfoWindow readouts',
              'Waypoint Symbology & Graduated Color modal launchers',
              'Double-click / double-tap or mobile long-press (480ms) for direct pin style edit',
              'Points -> Polygon launcher, Spatial Analyst, Attribute Table, Import KML & Import SHP',
            ],
            description:
              'Connects point stations directly into thematic pin symbology, polygon construction, raster interpolation, and tabular editing.',
          },
        ],
      },
    ],
  },
  {
    id: 'polygons',
    chapter: '03',
    title: 'Survey Polygons & Topology Operations',
    accentHex: '#10B981',
    overview:
      'Closed geodesic parcel boundaries with multi-unit area/perimeter telemetry, interactive vertex editing, split/merge topology tools, and click-to-inspect map behavior.',
    groups: [
      {
        groupTitle: 'Polygon Data Model (SurveyPolygon)',
        uiLocation: 'Polygons Tab · Map Canvas · Attribute Table (Polygons)',
        summary:
          'Validated boundary polygons capped cleanly within 3-500 vertices with #RRGGBB styling and geodesic metrics.',
        fields: [
          {
            name: 'id / name / description / visible',
            label: 'Identity, Notes & Layer Visibility',
            typeAndValues: 'id: string, name: string, description: string, visible: boolean',
            subfields: ['id (poly_...)', 'name (parcel/zone title)', 'description (notes)', 'visible (per-polygon eye toggle)'],
            description:
              'Controls individual polygon visibility on live maps and Legend inclusion; clicking a polygon reveals its area callout on demand.',
          },
          {
            name: 'strokeColor / fillColor / fillOpacity',
            label: 'Visual Styling Properties',
            typeAndValues: 'strokeColor (#RRGGBB), fillColor (#RRGGBB), fillOpacity (0.05..0.95)',
            subfields: ['6 preset survey border/fill swatches', 'Opacity slider (%)', 'Dynamic override via Layer Symbology'],
            description:
              'Defines base feature rendering colors persisted in GeoJSON/KML/Shapefile exports and overridable by Symbology rules.',
          },
          {
            name: 'vertices',
            label: 'Boundary Ring Coordinates',
            typeAndValues: 'PolygonVertex[] ({ lat, lng }, 3 to 500 vertices)',
            subfields: ['Ordered ring vertices V1..Vn', 'Uniform resampling safeguard <= 480 vertices on conversion/import'],
            description:
              'Closed WGS84 vertex ring used for rendering, point-in-polygon spatial masking, and geodesic measurements.',
          },
          {
            name: 'areaSqMeters / perimeterMeters',
            label: 'Geodesic Area & Perimeter Metrics',
            typeAndValues: 'number (m^2 and m, formatted in m^2, ha, acres, km^2)',
            subfields: ['Square meters (m^2)', 'Hectares (ha)', 'Acres (ac)', 'Square kilometers (km^2)', 'Perimeter (m / km)'],
            description:
              'Computed geodesically on the WGS84 sphere/ellipsoid whenever vertices are drawn, edited, cut, joined, or closed from paths.',
          },
        ],
      },
      {
        groupTitle: 'Digitizing, Vertex Editing, Cut & Join Subfields',
        uiLocation: 'Polygons Tab · Map Editing HUDs',
        summary:
          'Interactive topology editing tools supporting live preview, undo/redo, and non-destructive or replacement commits.',
        fields: [
          {
            name: 'drawAndEditPolygon',
            label: 'Draw & Vertex Editor Controls',
            typeAndValues: 'Modes: draw_polygon | edit_polygon',
            subfields: ['Click-to-place draft vertices (min 3)', 'Undo / Redo draft vertex', 'Drag existing vertex handles', 'Click ghost midpoint (+) to insert vertex', 'Click vertex to delete (min 3 kept)'],
            description:
              'Full boundary creation and precision vertex refinement directly over Google Maps or Offline Leaflet tiles.',
          },
          {
            name: 'cutPolygon',
            label: 'Cut / Split Polygon Tool',
            typeAndValues: 'cutTargetPolygonId, cutLinePoints[], cutPreviewPieces[][]',
            subfields: ['Target polygon selector (click on map or dropdown)', 'Multi-point cut line + Undo/Redo/Clear', 'Live piece preview (Piece A / Piece B areas)', 'replaceOriginalsOnOp toggle'],
            description:
              'Slices a selected polygon along a digitized cut polyline using robust planar clipping and calculates exact areas for each split piece.',
          },
          {
            name: 'joinPolygons',
            label: 'Join / Merge Polygons Tool',
            typeAndValues: 'joinPolygonIds[], joinBridgeGap: boolean, joinPreviewVertices[]',
            subfields: ['Multi-polygon selection checkboxes / map clicks', 'Bridge small gaps toggle (convex/corridor bridge)', 'Replace originals toggle', 'Live merged area preview'],
            description:
              'Unions 2 or more touching, overlapping, or nearby polygons into a single parcel boundary while summing or preserving metadata.',
          },
          {
            name: 'directSymbologyGestures',
            label: 'Direct Feature Symbology Launch',
            typeAndValues: 'Desktop Double-Click/Tap (<= 400ms) | Mobile Long-Press (480ms)',
            subfields: ['Double-click or double-tap any map polygon or sidebar polygon card', 'Long-press (480ms hold, <= 12px drift) on mobile touchscreens', 'Opens Polygon Symbology with top Selected Feature Style editor focused'],
            description:
              'Lets field operators adjust Fill Color, Border Color, and Opacity of an individual polygon directly from the map or list.',
          },
        ],
      },
    ],
  },
  {
    id: 'tracks',
    chapter: '04',
    title: 'Tracks, Road/River Line Digitizer & Close Path',
    accentHex: '#F97316',
    overview:
      'Live GNSS tracking, interactive Draw Line digitizer for measuring Roads and Rivers (with sinuosity & segment bearings), road-snap routing, dash styling, vertex editing, and closing paths to polygons.',
    groups: [
      {
        groupTitle: 'Survey Track & Linear Feature Data Model (SurveyTrack)',
        uiLocation: 'Tracks Tab · Map Polylines · Attribute Table (Traces)',
        summary:
          'Polyline entity storing timestamped kinematic/digitized vertices, dash patterns, category metadata, and geodesic length metrics.',
        fields: [
          {
            name: 'id / name / color / lineStyle / visible',
            label: 'Line Identity, Category Color & Dash Styling',
            typeAndValues: 'color (#RRGGBB), lineStyle: LineDashStyle, visible: boolean',
            subfields: [
              'solid (Solid Line)',
              'dashed (Dashed)',
              'long_dash (Long Dash)',
              'short_dash (Short Dash)',
              'dotted (Dotted)',
              'dash_dot (Dash-Dot)',
              'dash_dot_dot (Dash-Dot-Dot)',
            ],
            description:
              'Controls polyline rendering across Google Maps, Offline Leaflet, Map Layout SVG/PDF exports, and Legend swatches.',
          },
          {
            name: 'points (TrackPoint[])',
            label: 'Recorded or Digitized Path Vertices',
            typeAndValues: 'Array of { lat, lng, ele, timestamp, speed }',
            subfields: ['lat / lng (deg)', 'ele (m | null)', 'timestamp (epoch ms)', 'speed (m/s | null)'],
            description:
              'Ordered polyline trajectory captured from Draw Line (Road/River), GNSS recording, road-snapped tracing, map drawing, or polygon extraction.',
          },
          {
            name: 'distanceMeters / straightSpan / sinuosity',
            label: 'Linear Length, Straight Span, Sinuosity & Duration',
            typeAndValues: 'distanceMeters (m/km/ft/mi), straightSpanMeters, sinuosityRatio >= 1.0',
            subfields: [
              'Total geodesic path length (m, km, ft, mi) & segment-by-segment lengths + bearings',
              'Straight-line span (start-to-end geodesic distance) & Sinuosity Ratio (Total / Straight)',
              'featureCategory, straightSpanMeters, sinuosityRatio stored in SurveyTrack.attributes',
              'Elapsed active duration (HH:MM:SS) & Start/End timestamps',
            ],
            description:
              'Measures winding rivers, canals, highways, and trails geodesically with automatic segment bearing labels and sinuosity diagnostics.',
          },
        ],
      },
      {
        groupTitle: 'Draw Line (Roads & Rivers), Road Routing & Close-Path Subfields',
        uiLocation: 'Map Top Bar ("Draw Line") · Bottom LineDigitizerBar · Tracks Tab',
        summary:
          'Dedicated bottom-docked linear digitizer for measuring Roads/Rivers plus live GPS recording, vertex editing, and polygon closure.',
        fields: [
          {
            name: 'drawLineFeature',
            label: 'Draw Line Feature Digitizer (draw_line / edit_line)',
            typeAndValues: '7 Presets (LineFeatureCategory) + Bottom-Docked LineDigitizerBar',
            subfields: [
              'Presets: road (#F97316 solid, snap-capable), river (#38BDF8 solid), stream (#06B6D4 dashed), trail (#A855F7 short_dash), pipeline (#EF4444 dash_dot), boundary (#FACC15 long_dash), custom (#22C55E solid)',
              'Live segment length & cardinal bearing callout pills on map + straight span & sinuosity badge',
              'Drop Vertex at Map Center (+), Undo/Redo, Optional Road-Curve Snap, Save Line (>= 2 pts), Close -> Polygon (>= 3 pts)',
              'Interactive Edit Vertices mode: drag nodes, click ghost (+) midpoints to insert, or delete nodes',
            ],
            description:
              'Enables accurate digitization and measurement of roads, rivers, canals, trails, and pipelines with zero map obstruction.',
          },
          {
            name: 'liveGpsRecording',
            label: 'Live GPS Track Recorder',
            typeAndValues: "trackStatus: 'idle' | 'recording' | 'paused'",
            subfields: ['Start / Pause / Resume / Stop & Save', 'Log Manual Point', 'Active track color swatch (6 presets)', 'Live point count, distance, timer'],
            description:
              'Streams receiver fixes filtered by movement threshold and saves finished routes with custom names.',
          },
          {
            name: 'roadSnapTracing',
            label: 'Map Trace & Road Network Routing',
            typeAndValues: 'roadSnapEnabled: boolean, roadTravelMode: DRIVING | WALKING | BICYCLING',
            subfields: ['Trace Route mode (click waypoints T1..Tn on map)', 'Drag/Delete trace anchor pins', 'Undo / Redo anchor point', 'All Curves dense spline interpolation', 'Snap Existing Track to Road action'],
            description:
              'Snaps traced anchors, Draw Line roads, and live GPS paths onto real street/trail curves via the active road routing resolver.',
          },
          {
            name: 'closePathToPolygon',
            label: 'Close Path to Survey Polygon & Touch Line Editing',
            typeAndValues: 'Active Trace/Line & Saved Tracks (>= 3 pts) · 22px Touch Hit-Buffer',
            subfields: ['Dashed green closing segment preview (Tn -> T1) & clickable T1 close node', 'Trace/Line HUD "Close -> Polygon" button & Saved Track Pentagon quick action', 'Uniform resampling <= 480 vertices', 'Double-click/tap or 480ms mobile long-press via 22px polyline touch buffer to style line'],
            description:
              'Closes any traced route, drawn line, or saved polyline back to its start vertex into a Survey Polygon, and supports touch/mouse line styling.',
          },
        ],
      },
    ],
  },
  {
    id: 'draw_convert',
    chapter: '05',
    title: 'Map Workspace, Draw Sketches & Geometry Converter',
    accentHex: '#EAB308',
    overview:
      'Non-obstructing top/bottom docked map workspace, on-map freehand/geometric sketching with start-node auto-close snap, and a 3-mode batch Vector Geometry Converter.',
    groups: [
      {
        groupTitle: 'Non-Obstructing Map Workspace & Sketch Overlay (MapDrawingStroke)',
        uiLocation: 'Top Docked MapToolbar · Bottom Docked Digitizer / Draw HUD',
        summary:
          'Keeps the central basemap unobstructed via edge-docked controls and supports instant sketching with auto-closing loop detection.',
        fields: [
          {
            name: 'dockedWorkspaceLayout',
            label: 'Portrait Android & Desktop Responsive Map Toolbar',
            typeAndValues: 'Top Responsive Row · Basemap Bar · Collapsible Tools Drawer · Bottom HUDs',
            subfields: [
              'Portrait Mobile Row 1: Search, Layers, Nav, Tools (all visible without edge clipping); Row 2: Zoom +/-, Compass, GPS, Fullscreen, Legend Info, Offline/Google',
              'Dedicated Mobile Basemap Bar (< md): full-width Road / Satellite / Terrain / Topo selector visible outside Layers menu',
              'Full-width responsive Layer Drawer on mobile portrait + Tools drawer (Draw Line, Draw, Edit, Image Map Overlays, Import SHP, Spatial, Layout, Help, Undo/Redo)',
              'Bottom-docked digitizer HUDs (Draw Line, Polygon Draw/Edit/Cut/Join, Trace, Georeference, Travel Pick) leave map center clear',
            ],
            description:
              'Adapts automatically from narrow Android portrait viewports to desktop screens so primary controls and map center remain clear and reachable.',
          },
          {
            name: 'tool',
            label: 'Sketch Geometry Tool',
            typeAndValues: "MapDrawTool: 'freehand' | 'line' | 'arrow' | 'rectangle' | 'circle' | 'polygon'",
            subfields: ['freehand (Pen + 24px start-node auto-close ring)', 'line (2-pt straight line)', 'arrow (directional arrow)', 'rectangle (Box area)', 'circle (Geodesic 48-segment circle)', 'polygon (Multi-click Area)'],
            description:
              'Freehand Pen displays an emerald snap target ring + closing preview line + live area readout when returning within 24px of the start point.',
          },
          {
            name: 'color / weight / fillOpacity / subMode',
            label: 'Stroke Style & Canvas Sub-Modes',
            typeAndValues: '6 colors, weights: 2 | 4 | 7 px, subMode: draw | eraser | pan',
            subfields: ['Colors: Yellow, Orange, Red, Sky, Emerald, White', 'Line weights: 2px, 4px, 7px', 'Eraser click-to-remove', 'Pan/Zoom map lock toggle'],
            description:
              'Lets surveyors sketch annotations, erase individual strokes, or pan the underlying map without leaving Draw mode.',
          },
          {
            name: 'saveAndCloseActions',
            label: 'Survey Conversion Triggers',
            typeAndValues: 'Save to Survey | Close -> Polygon | Undo | Redo | Clear',
            subfields: ['Save to Survey (closed shapes -> Polygons, open strokes -> Tracks)', 'Close -> Polygon (closes all 3+ pt strokes directly into Survey Polygons)', 'Full Undo/Redo integration'],
            description:
              'Promotes temporary map sketches into permanent, measurable GIS Polygons or Tracks in one click.',
          },
        ],
      },
      {
        groupTitle: 'Vector Geometry Converter (GeometryConvertModal)',
        uiLocation: 'Waypoints Tab · Polygons Tab · Tracks Tab',
        summary:
          'Three-tab batch vector conversion tool preserving custom attribute schemas and computing geodesic geometry.',
        fields: [
          {
            name: 'points_to_polygon',
            label: 'Tab 1: Points -> Polygon',
            typeAndValues: "orderMode: 'sequence' | 'perimeter_angle' | 'convex_hull'",
            subfields: ['Waypoint checklist + Search + Group by attribute field', 'Vertex ordering algorithm (3 modes)', 'Name prefix, Border/Fill presets, Fill opacity slider', 'Remove converted source waypoints toggle'],
            description:
              'Connects 3 or more selected or grouped waypoints into Survey Polygons with live area and perimeter preview.',
          },
          {
            name: 'polygon_to_polyline',
            label: 'Tab 2: Polygon -> Polyline',
            typeAndValues: 'closeLoop: boolean, colorMode: preserve | custom',
            subfields: ['Polygon checklist + Search', 'Close Boundary Loop (Vn -> V1) toggle', 'Single Name / Batch Suffix', 'Match Polygon Border or Custom Line Color', 'Remove source polygons toggle'],
            description:
              'Extracts polygon boundary rings into Survey Tracks while preserving original polygon attributes.',
          },
          {
            name: 'polyline_to_polygon',
            label: 'Tab 3: Path -> Polygon',
            typeAndValues: 'tracks (>= 3 vertices), strokeColorMode: preserve | custom',
            subfields: ['Path/Track checklist + Search', 'Single Name / Batch Suffix ("Area")', 'Match Path Color or Custom Border + Fill/Opacity', 'Uniform resampling <= 480 vertices', 'Remove source tracks toggle'],
            description:
              'Converts any open or looped track/polyline with 3+ points into a valid closed Survey Polygon with geodesic area.',
          },
        ],
      },
    ],
  },
  {
    id: 'attributes',
    chapter: '06',
    title: 'Attribute Tables, Custom Schemas & Field Calculator',
    accentHex: '#0EA5E9',
    overview:
      'Spreadsheet-style attribute inspector across Waypoints, Traces/Tracks, and Polygons with custom schema columns, batch Field Calculator expressions, summary statistics, and CSV export.',
    groups: [
      {
        groupTitle: 'Attribute Schema & Table Controls',
        uiLocation: 'Map Toolbar / Survey Panels ("Attr Table")',
        summary:
          'Synchronizes built-in GIS fields, imported Shapefile .dbf columns, and user-created custom columns.',
        fields: [
          {
            name: 'layerTabs',
            label: 'Layer Selector & Filtering',
            typeAndValues: "layer: 'waypoint' | 'track' | 'polygon'",
            subfields: ['Waypoints table', 'Traces / Tracks table', 'Polygons table', 'Live keyword search & column sort (asc/desc)'],
            description:
              'Switches active tabular dataset, filters rows instantly, and offers one-click Crosshair zoom to any feature on the map.',
          },
          {
            name: 'customFieldSchema',
            label: '+ Add Field Schema Definition',
            typeAndValues: "CustomAttributeField: { key, label, type: 'text' | 'number' }",
            subfields: ['Field Label (e.g., Soil_pH, LandUse)', 'Data Type: Text or Number', 'Auto-slugged unique key', 'Remove custom field action'],
            description:
              'Numeric columns immediately become selectable Z-value inputs in Spatial Analyst and Graduated Symbology.',
          },
          {
            name: 'inlineEditing',
            label: 'Inline Cell Editor',
            typeAndValues: 'Text & numeric cell editing with Undo/Redo history',
            subfields: ['Built-in columns (Code, Name, Symbol, Lat, Lng, MSL/Elev, Temp °C, Notes)', 'Custom attribute columns', 'Enter / Blur commit'],
            description:
              'Edits attribute values directly inside the table grid while recording reversible history checkpoints.',
          },
        ],
      },
      {
        groupTitle: 'Field Calculator & Column Summary Statistics',
        uiLocation: 'Attribute Table ("Field Calc" & Bottom Stats Footer)',
        summary:
          'Batch-populates attributes from geodesic geometry or linear expressions and computes live descriptive statistics.',
        fields: [
          {
            name: 'fieldCalculator',
            label: 'Batch Field Calculator Subfields',
            typeAndValues: 'Target Column + Operation Mode (Geometry | Constant | Linear)',
            subfields: [
              'Geometry & Telemetry Metrics: Area (m^2, ha, acres), Perimeter (m), Distance (m), Vertices/Pts, Lat, Lng, MSL/Elevation, Temp °C, Row Sequence',
              'Constant Fill value',
              'Linear Scale: sourceField * k + b',
              'Apply to Filtered Rows vs All Rows',
            ],
            description:
              'Populates entire columns in one reversible transaction for rapid field metric normalization and unit conversion.',
          },
          {
            name: 'summaryStatsFooter',
            label: 'Descriptive Statistics & Exports',
            typeAndValues: 'n, min, max, mean, sum, SD (sigma)',
            subfields: ['Numeric column selector', 'Live count/min/max/mean/sum/SD readout', 'CSV Export (.csv)', 'Direct Launch Spatial Analyst (pre-fills layer & field)'],
            description:
              'Verifies data distribution before running Kriging/IDW interpolation or Choropleth classification.',
          },
        ],
      },
    ],
  },
  {
    id: 'spatial',
    chapter: '07',
    title: 'Spatial Analyst (Interpolation, Density & Masking)',
    accentHex: '#10B981',
    overview:
      'Client-side geostatistical raster interpolation engine supporting Ordinary Kriging with empirical semivariogram fitting, IDW, Kernel Density, Voronoi, polygon boundary masking, contour generation, and cross-validation.',
    groups: [
      {
        groupTitle: 'Input Sample Source & Study Polygon Masking',
        uiLocation: 'Map Top Bar ("Spatial") -> Spatial Analyst Modal',
        summary:
          'Defines vector input coordinates, numeric Z attribute, and optional polygon clipping boundaries.',
        fields: [
          {
            name: 'layer / fieldId',
            label: 'Input Vector Layer & Z-Value Field',
            typeAndValues: "layer: 'waypoint' | 'track' | 'polygon', fieldId: string",
            subfields: ['Waypoints (point coordinates)', 'Polygons (geodesic centroids)', 'Tracks (elevation points or midpoints)', 'Built-in & custom numeric fields'],
            description:
              'Extracts valid finite numeric samples (min 3 for interpolation, min 2 for Kernel Density).',
          },
          {
            name: 'clipMode / clipPolygonIds',
            label: 'Mask / Clip Base Polygon Controls',
            typeAndValues: "SpatialClipMode: 'none' | 'single' | 'all_polygons' | 'selected_polygons' | 'convex_hull'",
            subfields: [
              'none (full sample bounding box)',
              'single (clip within one base Survey Polygon)',
              'all_polygons (combine all small polygons into one unified boundary)',
              'selected_polygons (subset checklist of polygons)',
              'convex_hull (wrap multiple polygons into Single Big Polygon outer hull)',
              'filterSamplesToMask (exclude samples outside boundary)',
            ],
            description:
              'Clips both raster grid cells and contour lines cleanly inside single or combined multi-polygon study extents.',
          },
        ],
      },
      {
        groupTitle: 'Interpolation Algorithms, Grid, Contours & Diagnostics',
        uiLocation: 'Spatial Analyst Modal · Bottom-Left Legend HUD',
        summary:
          'Configurable spatial models with Leave-One-Out Cross-Validation (LOOCV) and GIS raster/vector exports.',
        fields: [
          {
            name: 'method (Kriging / IDW / KDE / Nearest)',
            label: 'Interpolation Method & Model Parameters',
            typeAndValues: "SpatialInterpolationMethod: 'kriging' | 'idw' | 'kde' | 'nearest'",
            subfields: [
              'Ordinary Kriging: variogramModel (spherical | exponential | gaussian), autoFitVariogram, nugget, sill, rangeMeters, showUncertainty (Std Error)',
              'IDW: idwPower (1.0-4.0), maxNeighbors (3-32)',
              'KDE: kdeBandwidthMeters (0=auto or custom search radius, pts/ha)',
              'Nearest / Voronoi: exact nearest-sample assignment',
            ],
            description:
              'Computes continuous surfaces on an equal-cell metric grid with live empirical variogram curve preview for Kriging.',
          },
          {
            name: 'gridAndSymbology',
            label: 'Grid Resolution, Color Ramp & Contours',
            typeAndValues: 'gridCols: 48 | 64 | 96, colorRamp: 5 ramps, opacity: 0.1..1.0',
            subfields: [
              'Grid: Fast (48 cols), Std (64 cols), Fine (96 cols)',
              'Ramps: viridis, terrain, thermal, spectral, ocean',
              'showContours (boolean), contourIntervals (5 | 7 | 10 isolines)',
            ],
            description:
              'Renders semi-transparent data-URI raster overlays plus smoothed isoline polylines directly onto the active map.',
          },
          {
            name: 'statsAndExports',
            label: 'Validation Metrics & Raster/Vector Exports',
            typeAndValues: 'LOOCV RMSE, MAE, R^2 + .asc / .geojson exports',
            subfields: ['sampleCount, min/max/mean Sample & Predicted', 'LOOCV RMSE, MAE, R^2 goodness-of-fit', 'Export Esri ASCII Grid (.asc)', 'Export Contours (.geojson)'],
            description:
              'Quantifies prediction error and exports QGIS/ArcGIS-compatible gridded surfaces and contour isolines.',
          },
        ],
      },
    ],
  },
  {
    id: 'symbology',
    chapter: '08',
    title: 'Layer Symbology, Waypoint Pins & Direct Feature Styling',
    accentHex: '#D97706',
    overview:
      'GIS thematic cartography engine for Polygons, Lines (Tracks), and Waypoints with Single/Categories/Graduated renderers, 4 classification methods, 10 color ramps, 7 line patterns, marker sizing, and direct double-tap / mobile long-press feature styling.',
    groups: [
      {
        groupTitle: 'Renderer Rule Configuration (LayerSymbologyRule)',
        uiLocation: 'Polygons / Tracks / Waypoints Panels · Layer Symbology Modal',
        summary:
          'Dynamically styles polygon fills/borders, track line dashes/widths, and waypoint pin colors/symbols/sizes across maps, legends, and layouts.',
        fields: [
          {
            name: 'layer / mode / fieldId',
            label: 'Target Layer, Renderer Mode & Value Field',
            typeAndValues: "layer: 'polygon' | 'track' | 'waypoint', mode: 'single' | 'categorized' | 'graduated'",
            subfields: [
              'Default / Single Symbol (individual feature styles or uniform layer color)',
              'Categories (unique text/symbol/code values)',
              'Graduated (numeric class intervals across 2-9 classes)',
              'Fields: Polygon (Area, Perimeter, Vertices), Track (Distance, Duration, Pts), Waypoint (MSL/Elevation, Temp °C, Symbol, Accuracy, Source, Code, Name) + Custom Columns',
            ],
            description:
              'Assigns thematic colors, dash patterns, and marker styles dynamically across Google Maps, Offline Leaflet, On-Map Legend, and Final Map Layout.',
          },
          {
            name: 'rampId / invertRamp / fillOpacity / nullColor',
            label: 'Color Ramps, Opacity & Missing Values',
            typeAndValues: '10 Symbology Ramps, invertRamp: boolean, fillOpacity: 0.15..0.95',
            subfields: ['categorical_vivid, viridis, terrain, thermal, spectral, ocean, greens, blues, reds, purples', 'Invert Ramp toggle', 'Polygon Fill Opacity slider (15-95%)', 'Null / Missing Value hex swatch (#64748B default)'],
            description:
              'Controls sequential, diverging, or qualitative palette assignment across unique categories or graduated classes.',
          },
          {
            name: 'graduatedMethod / classCount',
            label: 'Numeric Classification Subfields',
            typeAndValues: "graduatedMethod: 'jenks' | 'equal_interval' | 'quantile' | 'pretty', classCount: 3..8 (types 2..9)",
            subfields: ['Natural Breaks (Jenks)', 'Equal Interval', 'Quantile (Equal Count)', 'Pretty Breaks (Rounded ticks)', 'Per-class color, lineStyle, and waypointSymbol overrides'],
            description:
              'Computes optimal min-max range buckets and formats range labels automatically for map legends.',
          },
          {
            name: 'strokeAndLineStyle',
            label: 'Polygon Outline, Line Dash Pattern & Width Subfields',
            typeAndValues: 'strokeMode, lineStyle (7 styles), featureLineStyles, lineWidth (1.5-8 px)',
            subfields: [
              'Polygon Stroke: auto_dark (Dark Shade), keep (Feature Line), custom (#RRGGBB)',
              'Line Styles: solid, dashed, long_dash, short_dash, dotted, dash_dot, dash_dot_dot',
              'featureLineStyles (Record<trackId, LineDashStyle>) per-track dash override',
              'Line Stroke Width slider (1.5 to 8 px, 0.5 px step)',
            ],
            description:
              'Gives full cartographic control over polygon borders and dashed/dotted polyline styles at layer, class, and individual track levels.',
          },
          {
            name: 'waypointSymbologyControls',
            label: 'Waypoint Pin Color, Symbol & Marker Size Subfields',
            typeAndValues: 'markerSize: 18..38 px, featureColorOverrides, waypointSymbol',
            subfields: [
              'Single Mode: Default Red Pin (#EF4444) vs Uniform Pin Hex (#RRGGBB)',
              'Waypoint Marker Size slider (18 to 38 px, 2 px step)',
              'featureColorOverrides (Record<waypointId, hex>) + per-pin Reset',
              'Per-class waypointSymbol icon override (8 presets) & Save Colors to Layer',
            ],
            description:
              'Colors and scales waypoint station pins by symbol category, MSL elevation, temperature (°C), or individual pin override.',
          },
        ],
      },
      {
        groupTitle: 'Direct Gesture Launch & Dedicated Selected Feature Style Editor',
        uiLocation: 'Google Maps · Offline Leaflet · Survey Panels -> Top Symbology Card',
        summary:
          'Opens Layer Symbology directly on the target layer with the tapped/pressed feature pinned to a dedicated top quick-edit bar for PC and mobile.',
        fields: [
          {
            name: 'desktopAndMobileGestures',
            label: 'Cross-Platform Feature Gesture Triggers',
            typeAndValues: 'Desktop: dblclick / double-tap (<= 400ms) · Mobile: long-press (480ms)',
            subfields: [
              'Desktop Double-Click / Fast Double-Tap (checkDoubleTap 400ms threshold)',
              'Mobile Long-Press (480ms hold, 12px drift tolerance, 15ms haptic vibration)',
              'Wide 22px invisible touch hit-buffer on Lines/Tracks + contextmenu/callout suppression',
              'Auto-cancels long-press timer on map pan, zoom, drag, or multi-touch pinch',
            ],
            description:
              'Triggers LayerSymbologyModal with layer + initialFeatureId pre-selected from map shapes/markers and sidebar feature cards.',
          },
          {
            name: 'selectedFeatureStylePanel',
            label: 'Top Selected Feature Style Editor',
            typeAndValues: 'Pinned top card for focusedPolygon | focusedTrack | focusedWaypoint',
            subfields: [
              'Polygon Quick Edits: Fill Color picker, Border Color picker, Opacity slider (0-85%)',
              'Track Quick Edits: Line Color picker, Dash Pattern selector, Line Width slider (1.5-8 px)',
              'Waypoint Quick Edits: Pin Color picker (+ Reset), Live Icon badge, Pin Size (18-38 px), 8-Symbol preset grid',
              '"Use Individual Feature Style" instant switch when layer uses Categories/Graduated mode',
            ],
            description:
              'Allows immediate, mobile-friendly styling of the exact pressed feature without hunting through attribute class tables.',
          },
        ],
      },
    ],
  },
  {
    id: 'map_layout',
    chapter: '09',
    title: 'Final Map Layout Composer & Legend Wizard',
    accentHex: '#7C3AED',
    overview:
      'Print-ready cartographic sheet composer with multi-page presets, themes, basemap backdrops, Dynamic Legend Panel + 3-step Legend Wizard, scale-aware Feature Label placement, embedded Attribute Tables, and PDF/JPEG/PNG/SVG export.',
    groups: [
      {
        groupTitle: 'Sheet Setup, Marginalia & Layer Toggles',
        uiLocation: 'Map Toolbar / Export Tab -> Final Map Layout View (MapLayoutConfig)',
        summary:
          'Controls page geometry, title block metadata, grid graticule, north arrow, scale bar, and dataset extent.',
        fields: [
          {
            name: 'headingMetadata',
            label: 'Heading & Title Block Subfields',
            typeAndValues: 'title, subtitle, author, dateText, notes',
            subfields: ['Map Title', 'Subtitle', 'Author / Survey Team', 'Date String', 'Footer Marginalia Notes'],
            description:
              'Populates the cartographic header and marginalia footer block of the composed sheet.',
          },
          {
            name: 'pageAndTheme',
            label: 'Sheet Size, Theme, Backdrop & Extent',
            typeAndValues: '5 page sizes, 3 themes, 3 backdrops, 2 extent modes',
            subfields: [
              'Page Sizes: A4 Landscape, A4 Portrait, A3 Landscape, Letter Landscape, Square 1:1',
              'Themes: Classic Light, Blueprint Dark, Minimal White',
              'Backdrop: None, OSM Street Tiles, Topo Tiles',
              'Extent: Auto-Fit All Features or Current Map View',
            ],
            description:
              'Configures exact millimeter output aspect ratio, palette contrast, and geographic framing.',
          },
          {
            name: 'cartographicElements',
            label: 'North Arrow, Scale Bar, Graticule & Stats Box',
            typeAndValues: 'Boolean visibility toggles + sub-styles',
            subfields: [
              'showGrid (Lat/Lng graticule ticks)',
              'showNorthArrow + northArrowStyle (compass_rose | classic_arrow | minimal_n)',
              'showScaleBar + scaleUnits (metric | imperial | both + 1:Scale Ratio)',
              'showStatsBox (feature counts & total geodesic metrics)',
            ],
            description:
              'Draws precision cartographic orientation, scale reference bars, and coordinate frame ticks.',
          },
        ],
      },
      {
        groupTitle: 'Dynamic Legend Panel & Legend Wizard (MapLegendConfig)',
        uiLocation: 'Layout Composer -> Elements Tab -> Dynamic Legend Panel',
        summary:
          'Fine-grained wizard controlling which layers, individual features, ordering, counts, and titles appear inside the map legend.',
        fields: [
          {
            name: 'legendWizard',
            label: '3-Step Legend Wizard, Auto Active Layers & Boxed Legend Editing',
            typeAndValues: 'Steps: 1. Layers -> 2. Order & Labels -> 3. Items & Display',
            subfields: [
              'includedLayers (waypoints, tracks, polygons, drawings, imageOverlays, spatialOverlay) synced automatically when new layers are added',
              'onlyIncludeVisibleMapLayers filters legend strictly to active/visible map layers with zero empty entries',
              'Framed Legend Box & Stats/Info Box borders (stroke 1.25px + top accent bar)',
              'Direct Double-Tap / Long-Press (480 ms) on any legend title, heading, or label on the sheet (LegendHitBox) edits textOverrides in place',
              'layerOrder[], custom layerLabels, showFeatureCounts, maxItemsPerGroup (2..12), selectedPolygonIds / selectedTrackIds',
            ],
            description:
              'Keeps boxed Legends and Info blocks synchronized automatically with active layers and symbology while allowing instant in-place text edits.',
          },
        ],
      },
      {
        groupTitle: 'Feature Labels, Custom Rotating Text, Table & Exports',
        uiLocation: 'Layout Composer -> Labels Tab · Final Map Rotating View · Exports',
        summary:
          'Collision-avoiding scale labels, free-drag rotating custom text annotations over the map sheet, inset attribute tables, and print exports.',
        fields: [
          {
            name: 'featureLabels (LayerLabelConfig)',
            label: 'Polygon, Line & Waypoint Label Fields',
            typeAndValues: 'Configured independently per layer (polygon | track | waypoint)',
            subfields: [
              'enabled (boolean), fieldId (Code, Name, Area, Distance, or custom field)',
              'fontFamily (sans | serif | mono | display), fontSize (6-20 pt), fontWeight, fontStyle',
              'color (auto or custom hex swatches), haloColor, haloWidth',
              'autoFitScale (scale-fitted text sizing + overlap collision solver)',
              'textOverrides (per-feature manual label text edits)',
            ],
            description:
              'Places labels automatically at polygon poles/centroids, line midpoints, and waypoint offsets with collision avoidance across scales.',
          },
          {
            name: 'customTexts (MapCustomTextItem[])',
            label: 'Free-Drag & Rotating Custom Map Text',
            typeAndValues: 'rx, ry (normalized position), rotationDeg (-180..180°), font/color/halo',
            subfields: [
              '+ Add Text places custom annotations anywhere on the Final Map Rotating View sheet',
              'Drag text body to reposition over features + pull top rotation knob (snaps at 0°, ±45°, ±90°) or use Angle slider',
              'Double-tap / long-press (480 ms) on placed text or edit inline in Labels tab (Font, Size, Weight, Italic, Color, Halo)',
            ],
            description:
              'Lets cartographers add tilted river/road/region callouts directly onto final composed maps with SVG and PDF fidelity.',
          },
          {
            name: 'embeddedAttributeTable & exports',
            label: 'Inset Attribute Table & Sheet Exports',
            typeAndValues: 'Exports: PDF (exact mm), JPEG, PNG, SVG (vector)',
            subfields: [
              'showAttributeTable, attributeTableLayer, attributeTableTitle',
              'attributeTableColumns[], attributeTableSelectedIds, attributeTableMaxRows',
              '2.4x high-DPI rasterizer for PDF/JPEG/PNG + native vector SVG download',
            ],
            description:
              'Embeds a filtered attribute table band inside the layout and downloads print-ready sheets.',
          },
        ],
      },
    ],
  },
  {
    id: 'overlays_exchange',
    chapter: '10',
    title: 'Image Map Overlays, Polygon Clipping, SHP Library & Offline Sync',
    accentHex: '#6366F1',
    overview:
      'Import Map as Image Map Overlays with GCP/World File georeferencing, Polygon Raster Clipping (mask & cropped PNG+.pgw export), ArcGIS/KML import, Single-Shapefile Survey Library, Undo/Redo & Offline Cloud.',
    groups: [
      {
        groupTitle: 'Image Map Overlays & Polygon Raster Clipping (GeoImageOverlay)',
        uiLocation: 'Image Map Overlays Tab · Map Drag-and-Drop · Clip Sub-Tab',
        summary:
          'Imports raster maps/orthomosaics as georeferenced Image Map Overlays and clips imagery cleanly within any Survey Polygon.',
        fields: [
          {
            name: 'imageMetadata / bounds / corners',
            label: 'Import Map as Image Map Overlays & Geometry',
            typeAndValues: 'bounds (N/S/E/W), corners [TL, TR, BR, BL], rotationDeg, opacity, visible',
            subfields: [
              'Import Map via Overlays tab ("Image Map Overlays") or direct map drag-and-drop',
              'id, name, fileName, pixel width x height, rotationDeg (-180..180°), opacity (0..1), visible toggle',
            ],
            description:
              'Loads PNG/JPG site maps and drone imagery into IndexedDB-backed overlays rendered on both Live Maps and Final Map Layouts.',
          },
          {
            name: 'gcps & alignmentMethods',
            label: 'GCP, World File & Nudge Alignment',
            typeAndValues: "method: 'bounds' | 'gcp' | 'worldfile', rmsErrorMeters: number | null",
            subfields: [
              'Ground Control Points (GCPs): imageX (0..1), imageY (0..1), map lat/lng picker, residual & RMS (m)',
              'ESRI World File (.jgw / .pgw / .tfw / .wld) 6-parameter affine import',
              'Nudge Transform controls (Shift N/S/E/W in meters, Rotate ±°, Scale %, Fit to View)',
            ],
            description:
              'Supports sub-meter alignment of drone/scanned maps even without embedded GeoTIFF headers.',
          },
          {
            name: 'clipMask (RasterClipMask)',
            label: 'Clip Raster Image Within Specified Polygon',
            typeAndValues: 'polygonId, polygonName, vertices[], cropToPolygon, hideSourceOnNew',
            subfields: [
              'Target Boundary Polygon dropdown + live SVG mask & UV footprint overlap preview',
              'Crop bounds tightly to polygon extent toggle + Hide original unclipped layer option',
              'Save as New Clipped Layer, Clip This Layer, Remove Clip, and Export Clipped PNG + ESRI World File (.pgw)',
            ],
            description:
              'Masks outside pixels transparent and re-projects raster bounds cleanly to the selected polygon boundary on live maps and exports.',
          },
        ],
      },
      {
        groupTitle: 'Map Layers, KML/ArcGIS Import, SHP Library & Offline Cloud',
        uiLocation: 'Map Layers Drawer · KML & ArcGIS Modals · Export & Offline Tabs',
        summary:
          'Full-display mobile layer drawer, KML/KMZ & Shapefile import, reusable Survey Shapefile Library, offline tiles, and cloud sync.',
        fields: [
          {
            name: 'mapLayersVisibility',
            label: 'Basemaps, Full Mobile Layer Drawer & Visibility Flags',
            typeAndValues: 'activeLayer (street | satellite | terrain | topo) + 8 visibility flags',
            subfields: [
              'Engine Switch: Google Maps <-> Offline Leaflet (OSM/Esri)',
              'Full-display mobile Layer Panel / Slide-Over Drawer for narrow screens',
              'gpsMarker, waypoints, waypointLabels, polygons, tracks, drawings, imageOverlays, spatialOverlay',
            ],
            description:
              'Toggles visibility of every map layer independently with live feature counts and unobstructed mobile panel reachability.',
          },
          {
            name: 'kmlArcgisAndShpLibrary',
            label: 'KML/ArcGIS Import, GIS Exports & Saved Shapefile Library',
            typeAndValues: 'Import: KML/KMZ, SHP/DBF/PRJ/CPG/ZIP/URL · Export: GPX, KML, GeoJSON, CSV, SHP',
            subfields: [
              'KML / KMZ to Waypoints: extracts Points, Line/Polygon Centroids or Vertices, MSL, Temp, ExtendedData & SchemaData',
              'ArcGIS Shapefile CRS Reprojection: Auto (.prj), WGS84, Web Mercator (3857), UTM Zone + Hemisphere (N/S)',
              'Saved Single-Shapefile Survey Library (SavedShapefileRecord): extract & store single Polygon/Line/Waypoint SHP archives in survey cache, reload or download anytime',
            ],
            description:
              'Interoperates seamlessly with Google Earth, QGIS, and ArcGIS Pro while keeping reusable single-feature Shapefile packages inside the project.',
          },
          {
            name: 'historyOfflineCloud',
            label: 'Undo/Redo Stack, Offline Tile Cache & Cloud Sync',
            typeAndValues: 'Global AppHistorySnapshot + IndexedDB Cache + Firebase Auth/Firestore',
            subfields: [
              'Global Undo/Redo (Ctrl+Z / Ctrl+Y) across Waypoints, Polygons, Tracks, Drawings & Symbology',
              'Offline Map Bounding-Box Tile Downloader (current Z to Z+2, 600-tile guard, cache clear)',
              'Google Sign-In Cloud Sync & PWA offline installability',
            ],
            description:
              'Protects field edits against accidental deletion and keeps surveys operational in disconnected field environments.',
          },
        ],
      },
    ],
  },
  {
    id: 'travel_navigation',
    chapter: '11',
    title: 'Travel Navigation Help Engine, Voice Support & Route SHP',
    accentHex: '#0891B2',
    overview:
      'Traveler route planning with From/To lookup, map coordinate picking, Web Speech voice dictation & turn-by-turn TTS guidance, live GPS progress tracking, and Travel Route Line Shapefile storage.',
    groups: [
      {
        groupTitle: 'From / To Routing & Voice Guidance Engine (TravelRouteResult)',
        uiLocation: 'Map Top Bar ("Nav") -> TravelNavigationModal',
        summary:
          'Guides travelers from any origin to destination with road/walking/cycling routing, hands-free voice commands, and spoken turn instructions.',
        fields: [
          {
            name: 'fromEndpoint / toEndpoint (NavEndpoint)',
            label: 'Origin & Destination Endpoint Picker',
            typeAndValues: "source: 'gps' | 'search' | 'map_pick' | 'waypoint' | 'polygon' | 'coordinate'",
            subfields: [
              'Type place names, DMS/UTM/DD coordinates, or pick saved Waypoints / Polygons',
              'One-tap Use Current GPS origin, Pick From/To directly on map, and Swap From <-> To',
            ],
            description:
              'Resolves traveler origin and destination coordinates effortlessly online or from existing field survey features.',
          },
          {
            name: 'travelMode & maneuverSteps',
            label: 'Travel Mode, Road Route & Turn-by-Turn Steps',
            typeAndValues: 'DRIVING | WALKING | BICYCLING · NavManeuverStep[] · distanceMeters · durationSeconds',
            subfields: [
              'OSRM road-network geometry with turn arrows, street names, step distances & ETA',
              'Automatic direct geodesic fallback route when road data is unreachable offline',
              'Interactive step list (click/tap any maneuver to zoom map and replay instruction)',
            ],
            description:
              'Renders the active navigation corridor on Google and Offline maps with live distance and travel duration readouts.',
          },
          {
            name: 'voiceSupport',
            label: 'Web Speech Voice Guidance & Dictation',
            typeAndValues: 'SpeechSynthesis (TTS) + SpeechRecognition ("from X to Y")',
            subfields: [
              'Automatic spoken turn-by-turn announcements + Mute / Unmute & Replay Current Step controls',
              'Voice Search button parses spoken phrases ("from <Origin> to <Destination>") and builds route hands-free',
            ],
            description:
              'Enables eyes-free travel navigation for drivers, cyclists, hikers, and mobile field operators.',
          },
        ],
      },
      {
        groupTitle: 'Live Route Progress, Simulation & Travel Route Line SHP',
        uiLocation: 'TravelNavigationModal · Map Polyline · ExportPanel SHP Library',
        summary:
          'Tracks real-time travel progress along the path, supports route simulation playback, and persists the travel route as a Line Shapefile.',
        fields: [
          {
            name: 'navProgress (NavProgressState)',
            label: 'Real-Time Traveler Telemetry & Arrival Detection',
            typeAndValues: 'activeStepIndex, distanceToNextTurnMeters, remainingDistance, offRoute, arrived',
            subfields: [
              'Live remaining distance & ETA countdown as GPS advances',
              'Off-route cross-track deviation alert (> threshold) & automatic Arrival announcement',
              'Built-in Route Simulation Play/Stop toggle to preview full turn-by-turn guidance before departing',
            ],
            description:
              'Monitors traveler movement continuously against route geometry and fires timely turn/arrival cues.',
          },
          {
            name: 'travelRouteLineShapefile',
            label: 'Travel Route Line Shapefile Persistence & Export',
            typeAndValues: 'autoKeepShapefile: boolean · savedTrackId · savedShapefileName (.zip)',
            subfields: [
              'Auto-Save Route as Line Shapefile toggle (or one-tap Keep Line SHP / Download SHP .zip)',
              'Stores path both as a measurable SurveyTrack polyline and a binary Polyline Shapefile (.shp/.shx/.dbf/.prj/.cpg) in the Survey SHP Library',
            ],
            description:
              'Preserves every travel corridor as a reusable GIS line shapefile for post-trip mapping, Final Layouts, and QGIS/ArcGIS exchange.',
          },
        ],
      },
    ],
  },
];

export function getBrochureStats() {
  const totalChapters = BROCHURE_SECTIONS.length;
  let totalGroups = 0;
  let totalFields = 0;
  let totalSubfields = 0;
  for (const s of BROCHURE_SECTIONS) {
    totalGroups += s.groups.length;
    for (const g of s.groups) {
      totalFields += g.fields.length;
      for (const f of g.fields) {
        totalSubfields += f.subfields.length;
      }
    }
  }
  return { totalChapters, totalGroups, totalFields, totalSubfields };
}

/**
 * Normalizes Unicode punctuation/math symbols into WinAnsi-safe ASCII / Latin-1 characters
 * so jsPDF standard fonts render every line cleanly with zero missing glyphs.
 */
function toPdfSafeText(input: string): string {
  return input
    .replace(/→/g, '->')
    .replace(/←/g, '<-')
    .replace(/↔/g, '<->')
    .replace(/≤/g, '<=')
    .replace(/≥/g, '>=')
    .replace(/σ/g, 'sigma')
    .replace(/ₙ/g, 'n')
    .replace(/₁/g, '1')
    .replace(/₂/g, '2')
    .replace(/—/g, '--')
    .replace(/–/g, '-')
    .replace(/“|”/g, '"')
    .replace(/‘|’/g, "'")
    .replace(/…/g, '...')
    .replace(/•/g, '-');
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '').trim();
  if (clean.length !== 6) return [14, 165, 233];
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  return [
    Number.isFinite(r) ? r : 14,
    Number.isFinite(g) ? g : 165,
    Number.isFinite(b) ? b : 233,
  ];
}

export function generateDesignBrochurePdf(
  filename = 'TerraNav_Field_GIS_Design_Brochure.pdf'
): { pageCount: number; filename: string } {
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = 210;
  const pageH = 297;
  const marginX = 14;
  const contentW = pageW - marginX * 2; // 182 mm
  const headerBottomY = 17;
  const footerTopY = 283;
  const maxContentY = 278;

  const stats = getBrochureStats();
  const generatedDate = new Date().toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });

  // Track chapter start pages for TOC update at the end if needed
  const chapterStartPages: Record<string, number> = {};
  const pageHeaderSectionTitles: Record<number, string> = {};

  // =========================================================================
  // PAGE 1: ARCHITECTURAL COVER PAGE
  // =========================================================================
  pdf.setFillColor(11, 17, 32); // #0B1120
  pdf.rect(0, 0, pageW, pageH, 'F');

  // Top & bottom subtle accent bars
  pdf.setFillColor(14, 165, 233); // Sky
  pdf.rect(0, 0, pageW * 0.45, 2.2, 'F');
  pdf.setFillColor(16, 185, 129); // Emerald
  pdf.rect(pageW * 0.45, 0, pageW * 0.35, 2.2, 'F');
  pdf.setFillColor(245, 158, 11); // Amber
  pdf.rect(pageW * 0.8, 0, pageW * 0.2, 2.2, 'F');

  // Subtle architectural survey grid lines in upper cover hero
  pdf.setDrawColor(30, 41, 59);
  pdf.setLineWidth(0.25);
  for (let gx = 14; gx <= 196; gx += 18.2) {
    pdf.line(gx, 12, gx, 112);
  }
  for (let gy = 14; gy <= 112; gy += 16.3) {
    pdf.line(14, gy, 196, gy);
  }

  // Vector GIS Emblem (top-right inside hero grid)
  const ex = 158;
  const ey = 30;
  pdf.setFillColor(15, 23, 42);
  pdf.setDrawColor(51, 65, 85);
  pdf.setLineWidth(0.4);
  pdf.roundedRect(ex, ey, 34, 34, 3, 3, 'FD');
  // Polygon inside emblem
  pdf.setFillColor(16, 185, 129);
  pdf.setDrawColor(52, 211, 153);
  pdf.setLineWidth(0.5);
  pdf.triangle(ex + 6, ey + 24, ex + 16, ey + 8, ex + 28, ey + 19, 'FD');
  // Route line inside emblem
  pdf.setDrawColor(249, 115, 22);
  pdf.setLineWidth(0.7);
  pdf.line(ex + 5, ey + 27, ex + 14, ey + 18);
  pdf.line(ex + 14, ey + 18, ex + 26, ey + 26);
  // Waypoint pins
  pdf.setFillColor(225, 29, 72);
  pdf.circle(ex + 16, ey + 8, 1.5, 'F');
  pdf.setFillColor(56, 189, 248);
  pdf.circle(ex + 28, ey + 19, 1.5, 'F');
  pdf.setFillColor(250, 204, 21);
  pdf.circle(ex + 6, ey + 24, 1.5, 'F');

  // Cover Kicker
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(9);
  pdf.setTextColor(56, 189, 248);
  pdf.text('TECHNICAL DESIGN BROCHURE  |  DATA & INTERFACE SPECIFICATION', marginX, 26);

  // Main Title
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(26);
  pdf.setTextColor(248, 250, 252);
  pdf.text('TerraNavGPS Premium', marginX, 42);

  // Subtitle
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(12.5);
  pdf.setTextColor(203, 213, 225);
  const subLines = pdf.splitTextToSize(
    'Comprehensive Field & Subfield Design Architecture across GNSS Telemetry, Road/River Digitizing, Travel Navigation with Voice & Route SHP, Polygon Raster Clipping, Spatial Analyst, Symbology, Interactive Map Layout & Offline Sync.',
    132
  );
  pdf.text(subLines, marginX, 52);

  // KPI Summary Strip
  const kpiY = 82;
  const kpiW = (contentW - 9) / 4;
  const kpis = [
    { val: String(stats.totalChapters), lbl: 'Core Modules', color: [56, 189, 248] as [number, number, number] },
    { val: String(stats.totalGroups), lbl: 'Feature Subsystems', color: [16, 185, 129] as [number, number, number] },
    { val: String(stats.totalFields), lbl: 'Documented Fields', color: [245, 158, 11] as [number, number, number] },
    { val: String(stats.totalSubfields), lbl: 'Detailed Subfields', color: [244, 114, 182] as [number, number, number] },
  ];
  kpis.forEach((k, idx) => {
    const kx = marginX + idx * (kpiW + 3);
    pdf.setFillColor(15, 23, 42);
    pdf.setDrawColor(51, 65, 85);
    pdf.setLineWidth(0.35);
    pdf.roundedRect(kx, kpiY, kpiW, 20, 2, 2, 'FD');
    pdf.setFont('courier', 'bold');
    pdf.setFontSize(15);
    pdf.setTextColor(k.color[0], k.color[1], k.color[2]);
    pdf.text(k.val, kx + 4, kpiY + 9.5);
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8);
    pdf.setTextColor(148, 163, 184);
    pdf.text(k.lbl, kx + 4, kpiY + 15.5);
  });

  // Brochure Directory / Chapters Index on Cover
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(10.5);
  pdf.setTextColor(226, 232, 240);
  pdf.text('Module & Specification Directory', marginX, 116);

  pdf.setDrawColor(51, 65, 85);
  pdf.setLineWidth(0.3);
  pdf.line(marginX, 118.5, marginX + contentW, 118.5);

  const dirStartY = 122;
  const dirMaxY = 272;
  const rowH = Math.min(14.2, (dirMaxY - dirStartY) / Math.max(1, BROCHURE_SECTIONS.length));
  const cardH = Math.max(10.8, rowH - 1.6);
  let dirY = dirStartY;
  BROCHURE_SECTIONS.forEach((sec) => {
    const [r, g, b] = hexToRgb(sec.accentHex);
    const fieldCount = sec.groups.reduce((s, grp) => s + grp.fields.length, 0);
    const subCount = sec.groups.reduce(
      (s, grp) => s + grp.fields.reduce((a, f) => a + f.subfields.length, 0),
      0
    );

    pdf.setFillColor(15, 23, 42);
    pdf.setDrawColor(30, 41, 59);
    pdf.setLineWidth(0.25);
    pdf.roundedRect(marginX, dirY, contentW, cardH, 1.5, 1.5, 'FD');

    // Chapter badge box
    const badgeH = Math.max(6.8, cardH - 4.6);
    pdf.setFillColor(r, g, b);
    pdf.roundedRect(marginX + 2.5, dirY + (cardH - badgeH) / 2, 8.5, badgeH, 1, 1, 'F');
    pdf.setFont('courier', 'bold');
    pdf.setFontSize(8.3);
    pdf.setTextColor(255, 255, 255);
    pdf.text(sec.chapter, marginX + 6.75, dirY + cardH / 2 + 1.1, { align: 'center' });

    // Chapter Title & Overview snippet
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(9.1);
    pdf.setTextColor(248, 250, 252);
    pdf.text(toPdfSafeText(sec.title), marginX + 14, dirY + 4.9);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.3);
    pdf.setTextColor(148, 163, 184);
    const shortOv = toPdfSafeText(sec.overview);
    const clippedOv = shortOv.length > 94 ? `${shortOv.slice(0, 91)}...` : shortOv;
    pdf.text(clippedOv, marginX + 14, dirY + cardH - 2.3);

    // Right counts
    pdf.setFont('courier', 'normal');
    pdf.setFontSize(7.4);
    pdf.setTextColor(203, 213, 225);
    pdf.text(
      `${fieldCount} fields / ${subCount} subfields`,
      marginX + contentW - 3.5,
      dirY + 4.8,
      { align: 'right' }
    );

    dirY += rowH;
  });

  // Cover Footer Metadata
  pdf.setDrawColor(51, 65, 85);
  pdf.setLineWidth(0.3);
  pdf.line(marginX, 276, marginX + contentW, 276);
  pdf.setFont('helvetica', 'normal');
  pdf.setFontSize(8);
  pdf.setTextColor(148, 163, 184);
  pdf.text(
    `Spatial Reference: WGS 84 (EPSG:4326)  |  Generated ${generatedDate}`,
    marginX,
    282.5
  );
  pdf.text('TerraNavGPS Premium Architecture Guide', marginX + contentW, 282.5, {
    align: 'right',
  });

  // =========================================================================
  // CONTENT PAGES: DETAILED SPECIFICATION BY CHAPTER
  // =========================================================================
  let currentPage = 1;
  let cursorY = headerBottomY + 4;
  let activeSectionTitle = '';

  const startNewContentPage = (sectionTitle: string) => {
    pdf.addPage();
    currentPage += 1;
    activeSectionTitle = sectionTitle;
    pageHeaderSectionTitles[currentPage] = sectionTitle;

    // Clean white sheet background
    pdf.setFillColor(255, 255, 255);
    pdf.rect(0, 0, pageW, pageH, 'F');
    cursorY = headerBottomY + 5;
  };

  // Column geometry inside 182 mm content width
  const col1W = 46; // Field / Control
  const col2W = 66; // Type & Subfields
  const col3W = contentW - col1W - col2W; // 70 mm Behavior & Cartographic Role

  const drawTableHeader = (accentRgb: [number, number, number]) => {
    pdf.setFillColor(241, 245, 249); // #F1F5F9
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.25);
    pdf.rect(marginX, cursorY, contentW, 7, 'FD');

    pdf.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    pdf.rect(marginX, cursorY, 1.4, 7, 'F');

    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.6);
    pdf.setTextColor(30, 41, 59);
    pdf.text('FIELD / IDENTIFIER', marginX + 3.2, cursorY + 4.7);
    pdf.text('TYPE, VALUES & SUBFIELDS', marginX + col1W + 2.5, cursorY + 4.7);
    pdf.text('DETAILED ROLE & BEHAVIOR', marginX + col1W + col2W + 2.5, cursorY + 4.7);

    // Column dividers
    pdf.line(marginX + col1W, cursorY, marginX + col1W, cursorY + 7);
    pdf.line(marginX + col1W + col2W, cursorY, marginX + col1W + col2W, cursorY + 7);

    cursorY += 7;
  };

  for (const sec of BROCHURE_SECTIONS) {
    const accentRgb = hexToRgb(sec.accentHex);

    // Start each major module chapter cleanly on a new page for brochure readability
    startNewContentPage(`${sec.chapter}. ${sec.title}`);
    chapterStartPages[sec.id] = currentPage;

    // Chapter Banner
    const ovLines = pdf.splitTextToSize(toPdfSafeText(sec.overview), contentW - 22);
    const bannerH = Math.max(20, 12.5 + ovLines.length * 4);

    pdf.setFillColor(248, 250, 252);
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.3);
    pdf.roundedRect(marginX, cursorY, contentW, bannerH, 1.8, 1.8, 'FD');

    // Accent strip top
    pdf.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    pdf.rect(marginX, cursorY, contentW, 1.5, 'F');

    // Chapter index chip
    pdf.setFillColor(accentRgb[0], accentRgb[1], accentRgb[2]);
    pdf.roundedRect(marginX + 3.5, cursorY + 4, 10, 8, 1.2, 1.2, 'F');
    pdf.setFont('courier', 'bold');
    pdf.setFontSize(10);
    pdf.setTextColor(255, 255, 255);
    pdf.text(sec.chapter, marginX + 8.5, cursorY + 9.4, { align: 'center' });

    // Chapter Title
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(12.5);
    pdf.setTextColor(15, 23, 42);
    pdf.text(toPdfSafeText(sec.title), marginX + 16.5, cursorY + 9.2);

    // Chapter Overview
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(8.3);
    pdf.setTextColor(71, 85, 105);
    pdf.text(ovLines, marginX + 16.5, cursorY + 14.4);

    cursorY += bannerH + 5;

    for (const grp of sec.groups) {
      const grpSummaryLines = pdf.splitTextToSize(toPdfSafeText(grp.summary), contentW - 4);
      const grpHeaderNeeded = 13 + grpSummaryLines.length * 3.8 + 18;
      if (cursorY + grpHeaderNeeded > maxContentY) {
        startNewContentPage(`${sec.chapter}. ${sec.title}`);
      }

      // Group Title & UI Location row
      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(10);
      pdf.setTextColor(15, 23, 42);
      pdf.text(toPdfSafeText(grp.groupTitle), marginX, cursorY + 3.8);

      pdf.setFont('helvetica', 'bold');
      pdf.setFontSize(7.5);
      pdf.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
      pdf.text(toPdfSafeText(grp.uiLocation), marginX + contentW, cursorY + 3.8, {
        align: 'right',
      });

      cursorY += 5.5;
      pdf.setFont('helvetica', 'normal');
      pdf.setFontSize(8);
      pdf.setTextColor(100, 116, 139);
      pdf.text(grpSummaryLines, marginX, cursorY + 2.4);
      cursorY += grpSummaryLines.length * 3.7 + 2;

      drawTableHeader(accentRgb);

      grp.fields.forEach((field, fIdx) => {
        // Pre-calculate text wrapping for all 3 columns
        pdf.setFont('courier', 'bold');
        pdf.setFontSize(7.6);
        const nameLines = pdf.splitTextToSize(toPdfSafeText(field.name), col1W - 5);

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.6);
        const labelLines = pdf.splitTextToSize(toPdfSafeText(field.label), col1W - 5);

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.5);
        const typeLines = pdf.splitTextToSize(toPdfSafeText(field.typeAndValues), col2W - 5);

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.4);
        const subLinesAll: string[] = [];
        field.subfields.forEach((sf) => {
          const wrapped = pdf.splitTextToSize(`- ${toPdfSafeText(sf)}`, col2W - 5.5);
          subLinesAll.push(...wrapped);
        });

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.6);
        const descLines = pdf.splitTextToSize(toPdfSafeText(field.description), col3W - 5);

        const col1H = nameLines.length * 3.4 + labelLines.length * 3.4 + 4;
        const col2H = typeLines.length * 3.4 + subLinesAll.length * 3.35 + 4.5;
        const col3H = descLines.length * 3.5 + 4;
        const rowHeight = Math.max(12, col1H, col2H, col3H) + 1.5;

        if (cursorY + rowHeight > maxContentY) {
          startNewContentPage(`${sec.chapter}. ${sec.title}`);
          // Repeat context label briefly + table header
          pdf.setFont('helvetica', 'bold');
          pdf.setFontSize(8.2);
          pdf.setTextColor(71, 85, 105);
          pdf.text(`${toPdfSafeText(grp.groupTitle)} (continued)`, marginX, cursorY + 2.8);
          cursorY += 5;
          drawTableHeader(accentRgb);
        }

        // Row background (alternating subtle neutral tint)
        if (fIdx % 2 === 1) {
          pdf.setFillColor(248, 250, 252);
        } else {
          pdf.setFillColor(255, 255, 255);
        }
        pdf.setDrawColor(226, 232, 240);
        pdf.setLineWidth(0.2);
        pdf.rect(marginX, cursorY, contentW, rowHeight, 'FD');

        // Column vertical hairlines
        pdf.line(marginX + col1W, cursorY, marginX + col1W, cursorY + rowHeight);
        pdf.line(
          marginX + col1W + col2W,
          cursorY,
          marginX + col1W + col2W,
          cursorY + rowHeight
        );

        // Col 1: Field name + human label
        let y1 = cursorY + 4;
        pdf.setFont('courier', 'bold');
        pdf.setFontSize(7.6);
        pdf.setTextColor(15, 23, 42);
        pdf.text(nameLines, marginX + 2.5, y1);
        y1 += nameLines.length * 3.4 + 0.6;

        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.6);
        pdf.setTextColor(accentRgb[0], accentRgb[1], accentRgb[2]);
        pdf.text(labelLines, marginX + 2.5, y1);

        // Col 2: Type + Subfields
        let y2 = cursorY + 4;
        pdf.setFont('helvetica', 'bold');
        pdf.setFontSize(7.5);
        pdf.setTextColor(30, 41, 59);
        pdf.text(typeLines, marginX + col1W + 2.5, y2);
        y2 += typeLines.length * 3.4 + 1;

        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.4);
        pdf.setTextColor(71, 85, 105);
        if (subLinesAll.length > 0) {
          pdf.text(subLinesAll, marginX + col1W + 2.5, y2);
        }

        // Col 3: Description
        pdf.setFont('helvetica', 'normal');
        pdf.setFontSize(7.6);
        pdf.setTextColor(51, 65, 85);
        pdf.text(descLines, marginX + col1W + col2W + 2.5, cursorY + 4);

        cursorY += rowHeight;
      });

      cursorY += 5.5;
    }
  }

  // =========================================================================
  // PASS 2: STAMP RUNNING HEADERS, PAGE NUMBERS, AND COVER TOC PAGE NUMBERS
  // =========================================================================
  const totalPages = pdf.getNumberOfPages();

  // Stamp exact page numbers onto Cover directory rows
  pdf.setPage(1);
  let coverRowY = dirStartY;
  BROCHURE_SECTIONS.forEach((sec) => {
    const startPg = chapterStartPages[sec.id] ?? 2;
    pdf.setFont('courier', 'bold');
    pdf.setFontSize(7.4);
    pdf.setTextColor(56, 189, 248);
    pdf.text(`p. ${startPg}`, marginX + contentW - 3.5, coverRowY + cardH - 2.3, { align: 'right' });
    coverRowY += rowH;
  });

  // Stamp clean header & footer on pages 2..totalPages
  for (let p = 2; p <= totalPages; p++) {
    pdf.setPage(p);
    const secTitle = pageHeaderSectionTitles[p] || activeSectionTitle;

    // Header
    pdf.setFont('helvetica', 'bold');
    pdf.setFontSize(7.8);
    pdf.setTextColor(100, 116, 139);
    pdf.text('TerraNavGPS Premium  |  Design & Field Specification Brochure', marginX, 11.5);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.8);
    pdf.setTextColor(30, 41, 59);
    pdf.text(toPdfSafeText(secTitle), marginX + contentW, 11.5, { align: 'right' });

    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.3);
    pdf.line(marginX, 14, marginX + contentW, 14);

    // Footer
    pdf.setDrawColor(203, 213, 225);
    pdf.setLineWidth(0.3);
    pdf.line(marginX, footerTopY, marginX + contentW, footerTopY);

    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(7.8);
    pdf.setTextColor(100, 116, 139);
    pdf.text(`WGS 84 (EPSG:4326)  |  ${generatedDate}`, marginX, footerTopY + 5);

    pdf.setFont('courier', 'bold');
    pdf.setFontSize(8);
    pdf.setTextColor(51, 65, 85);
    pdf.text(`Page ${p} of ${totalPages}`, marginX + contentW, footerTopY + 5, {
      align: 'right',
    });
  }

  pdf.save(filename);
  return { pageCount: totalPages, filename };
}
