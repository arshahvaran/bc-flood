/**
 * BC Flood Susceptibility Explorer
 *
 * Google Earth Engine App source (Code Editor JavaScript, ui.* client API).
 * Serves the final maps of a study of flood susceptibility in British Columbia. There are two maps. The main map uses
 * nine predictors, among them roads, buildings and land cover. The second map is made without these access layers and
 * without land cover. Each map comes as a score (0-1), as five classes of equal land area and with three uncertainty
 * layers: the spread of five models, prediction sets and an Area of Applicability (AoA).
 *
 * Disclosure boundary (do not relax):
 *   - Predictor rasters are NEVER added as map layers.
 *   - Per-cell predictor values appear ONLY in the click readout, drawn from
 *     the fixed PREDICTORS allowlist below. Nothing iterates bandNames().
 *   - The transect chart/CSV carries the scores of the two maps only.
 *   - Polygon statistics carry no predictor aggregates.
 *
 * To publish a change: paste this file into the Code Editor script users/arshahvaran/flood_app:app,
 * save it, and choose Apps > bc-flood > Update app.
 *
 * Version 1.1 (2026-12-30)
 */

/* ===== 1. CONFIG - every asset ID, palette, name map and limit lives here ===== */

var ASSET_ROOT = 'projects/ee-arshahvaran/assets/flood_1/';

var CONFIG = {
  assets: {
    susceptibility: ASSET_ROOT + 'susceptibility',
    susceptibilityClass: ASSET_ROOT + 'susceptibility_class',
    physical: ASSET_ROOT + 'susceptibility_without_access',
    physicalClass: ASSET_ROOT + 'susceptibility_class_without_access',
    boundary: ASSET_ROOT + 'bc_boundary',
    aoaMask: ASSET_ROOT + 'aoa_mask',
    conformal: ASSET_ROOT + 'conformal_set',
    spread: ASSET_ROOT + 'spread',
    aoaMaskSecond: ASSET_ROOT + 'aoa_mask_without_access',
    conformalSecond: ASSET_ROOT + 'conformal_set_without_access',
    spreadSecond: ASSET_ROOT + 'spread_without_access',
    ghm: ASSET_ROOT + 'pred_ghm',
    land_cover: ASSET_ROOT + 'pred_land_cover',
    hand: ASSET_ROOT + 'pred_hand',
    slope: ASSET_ROOT + 'pred_slope',
    dist_river: ASSET_ROOT + 'pred_dist_river',
    upstream_swe: ASSET_ROOT + 'pred_upstream_swe',
    rain5_cool: ASSET_ROOT + 'pred_rain5_cool',
    dist_road: ASSET_ROOT + 'pred_dist_road',
    dist_built: ASSET_ROOT + 'pred_dist_built'
  },
  /* The score is stored as 0-10000. */
  scoreScale: 10000,
  /* Sand to dark blue ramp for the 0-1 scores, as in the paper. */
  continuousPalette: ['#ffffd4', '#a6dcb8', '#47b5c4', '#2a78b5', '#1b2a7a'],
  /* Five-class palette of the paper's map (classes 1..5). */
  classPalette: ['#ffffd4', '#a6dcb8', '#47b5c4', '#2a78b5', '#1b2a7a'],
  classNames: ['Very low', 'Low', 'Moderate', 'High', 'Very high'],
  classTextColors: ['#333333', '#333333', '#222222', '#ffffff', '#ffffff'],
  /* The two maps in the charts, as in the paper. */
  mainColor: '#1b2a7a',
  secondColor: '#1f9e9a',
  /* Uncertainty layers, as in the paper. */
  aoaWithinColor: '#c9cdc7',
  aoaExtrapolationColor: '#c0392b',
  setFloodColor: '#1b2a7a',
  setUndecidedColor: '#e7b03c',
  setNoFloodColor: '#c9cdc7',
  spreadPalette: ['#ffffe5', '#fff7bc', '#fee391', '#fec44f', '#fe9929', '#ec7014', '#cc4c02', '#993404', '#662506'],
  spreadMax: 0.12,
  /* SCANFI v3 land-cover classes (the map shows the 2025 classes). */
  landCoverNames: {
    1: 'Water', 2: 'Rock', 3: 'Soil', 4: 'Burn scars', 5: 'Lichen', 6: 'Herbaceous',
    7: 'Low shrubs', 8: 'Tall shrubs', 9: 'Treed broadleaf', 10: 'Treed mixed',
    11: 'Treed coniferous', 12: 'Coniferous with lichen', 13: 'Coniferous with rock or soil',
    14: 'Coniferous with herbs', 15: 'Coniferous with low shrubs',
    16: 'Coniferous with tall shrubs', 17: 'Cropland', 18: 'Urban', 19: 'Road', 20: 'Snow and ice'
  },
  nativeScale: 100,       // reduceRegion scale for the 100 m product
  // The assets' exact grid (EPSG:3005). Sampling with this transform reads the
  // identical pixel the source GeoTIFFs hold.
  nativeTransform: [100, 0, 273300, 0, -100, 1735800],
  minZoom: 4,
  maxZoom: 12,            // ~22 m/px at 55 N: modest overzoom for a 100 m map
  clickDebounceMs: 300,
  transect: {maxPoints: 400, minSpacingM: 100, maxErrorM: 10},
  polygon: {largeAreaKm2: 200000, smallScaleM: 100, largeScaleM: 300,
            maxPixels: 1e9, areaMaxErrorM: 100},
  defaultOpacity: 0.8,
  panelWidth: '400px',
  contentWidth: '364px',
  phoneWidth: 700         // px; below this the map goes above the panel
};

/**
 * Fixed allowlist of the nine predictors shown in the click readout.
 * This array is the ONLY enumeration of predictor bands in the app.
 * Each entry: stable band key, display label, formatter (value -> string).
 */
// NOTE: the Code Editor's JavaScript sandbox has no Object.freeze, so this
// allowlist is a plain array. It is still the ONLY place predictor bands are
// enumerated - never iterate bandNames() to build this list.
function metres(v) { return v < 1000 ? Math.round(v) + ' m' : (v / 1000).toFixed(1) + ' km'; }
var PREDICTORS = [
  {key: 'hand', label: 'Height above nearest drainage (HAND)', format: function (v) { return v.toFixed(0) + ' m'; }},
  {key: 'dist_river', label: 'Distance to river', format: metres},
  {key: 'slope', label: 'Slope', format: function (v) { return v.toFixed(1) + '°'; }},
  {key: 'rain5_cool', label: 'Cold-season 5-day precipitation', format: function (v) { return v.toFixed(0) + ' mm'; }},
  {key: 'upstream_swe', label: 'Upstream snowpack', format: function (v) { return v.toFixed(0) + ' mm'; }},
  {key: 'land_cover', label: 'Land cover (2025)', format: function (v) { var name = CONFIG.landCoverNames[Math.round(v)]; return name ? name : 'Code ' + Math.round(v); }},
  {key: 'ghm', label: 'Human modification (0 to 1)', format: function (v) { return v.toFixed(2); }},
  {key: 'dist_built', label: 'Distance to built-up land', format: metres},
  {key: 'dist_road', label: 'Distance to road', format: metres}
];

var EM_DASH = '—';

/* Shared widget styles. */
var GROUP_BG = '#f5f5f5';   /* the grey of a control group */
var STYLES = {
  caption: {fontSize: '15px', color: '#666666', margin: '3px 0 0 0'},
  section: {fontSize: '18px', fontWeight: 'bold', margin: '12px 0 4px 0', color: '#1b2a7a'},
  subhead: {fontSize: '17px', fontWeight: 'bold', margin: '12px 0 6px 0'},
  hint: {fontSize: '15px', color: '#666666', margin: '6px 0'},
  note: {fontSize: '14px', color: '#888888', margin: '6px 0'},
  error: {fontSize: '15px', color: '#cc0000', margin: '6px 0'},
  body: {fontSize: '15px', color: '#555555', margin: '6px 0 0 0'},
  /*
   * Control rows. Earth Engine pins select captions and button labels at 11px in
   * its own stylesheet (.goog-flat-menu-button, .jfk-button), and a widget's style
   * dictionary is applied to the widget's root element only, which an inherited
   * font size cannot use to beat a class rule on the child that draws the text.
   * fontSize on a ui.Select or a ui.Button therefore has no effect. A ui.Checkbox
   * draws its label in the root, so every control here is a checkbox instead, and
   * its text is whatever size this says.
   */
  choice: {fontSize: '15px', margin: '3px 0', padding: '0',
           backgroundColor: GROUP_BG},
  group: {backgroundColor: GROUP_BG, border: '1px solid #dcdcdc',
          padding: '5px 8px', margin: '0 0 2px 0', stretch: 'horizontal'}
};

/* ===== 1b. LOADING OVERLAY =====================================================
 * Earth Engine computes a map ID server-side before a single tile is requested,
 * so an app can sit blank for ten seconds or more with no feedback. This shows a
 * card over the map from the moment the script runs and clears it when the map
 * reports that no tiles are still pending.
 *
 * This block is deliberately the FIRST thing the script does. Everything below it
 * touches Earth Engine, and the card must already be on screen before any of that
 * work begins, otherwise it appears only once the map is half drawn.
 *
 * Map.onTileLoaded hands the callback an array with one entry per layer, each the
 * FRACTION of that layer's tiles still outstanding; all zero means everything is
 * drawn. It only starts firing once tiles begin arriving, which is why the card is
 * shown immediately and only ever hidden by the callback, never shown by it.
 *
 * The animated ellipsis is driven by ui.util.setInterval. Note that intervals are
 * cancelled with ui.util.clearTimeout: ui.util.clearInterval does not exist in the
 * Code Editor API and calling it throws.
 */
var loadingLabel = ui.Label('Loading map layers', {
  fontSize: '16px', color: '#333333', margin: '0', padding: '0'
});
var loadingHint = ui.Label('This can take a few seconds on first open.', {
  fontSize: '13px', color: '#777777', margin: '4px 0 0 0', padding: '0'
});
var loadingPanel = ui.Panel({
  widgets: [loadingLabel, loadingHint],
  style: {
    position: 'top-center', padding: '12px 18px', margin: '14px 0 0 0',
    backgroundColor: 'rgba(255, 255, 255, 0.94)', border: '1px solid #d0d0d0'
  }
});
Map.add(loadingPanel);

var loadingDots = 0;
var loadingTimer = ui.util.setInterval(function () {
  loadingDots = (loadingDots + 1) % 4;
  loadingLabel.setValue('Loading map layers' + new Array(loadingDots + 1).join('.'));
}, 400);

/** Tears the overlay down exactly once. */
var loadingDone = false;
function finishLoading() {
  if (loadingDone) return;
  loadingDone = true;
  ui.util.clearTimeout(loadingTimer);   // clears intervals too; clearInterval does not exist
  loadingPanel.style().set('shown', false);
}

Map.onTileLoaded(function (pending) {
  var worst = 0;
  for (var i = 0; i < pending.length; i++) {
    worst = Math.max(worst, pending[i]);
  }
  if (worst === 0) finishLoading();
});

/* Safety net: never leave the card up forever if tiles never report complete. */
ui.util.setTimeout(finishLoading, 45000);

/* ===== 2. DATA - images renamed to stable keys ===== */

/*
 * The outline is the boundary of the government of BC as one feature, simplified to a
 * tolerance of 25 m. The public GAUL province is split into two features, whose shared
 * edge would show as a line through the province.
 */
var boundary = ee.FeatureCollection(CONFIG.assets.boundary);
/** A stored score (0-10000) as 0-1. */
function score(id, name) {
  return ee.Image(id).divide(CONFIG.scoreScale).rename(name);
}
var susceptibility = score(CONFIG.assets.susceptibility, 'susceptibility');
var physical = score(CONFIG.assets.physical, 'physical');
var spread = score(CONFIG.assets.spread, 'spread');
var suscClass = ee.Image(CONFIG.assets.susceptibilityClass).rename('class');
var physicalClass = ee.Image(CONFIG.assets.physicalClass).rename('class_second');
var aoaMask = ee.Image(CONFIG.assets.aoaMask).rename('aoa');
var conformal = ee.Image(CONFIG.assets.conformal).rename('conformal');
var spreadSecond = score(CONFIG.assets.spreadSecond, 'spread_second');
var aoaMaskSecond = ee.Image(CONFIG.assets.aoaMaskSecond).rename('aoa_second');
var conformalSecond = ee.Image(CONFIG.assets.conformalSecond).rename('conformal_second');

/**
 * The single probe image for the click readout: products plus the nine
 * allowlisted predictors, all renamed to stable keys. One reduceRegion
 * per click reads all values. This image is never added to the map.
 */
var probeImage = ee.Image.cat([
  susceptibility, suscClass, physical, physicalClass, aoaMask, conformal, spread,
  aoaMaskSecond, conformalSecond, spreadSecond,
  ee.Image(CONFIG.assets.ghm).rename('ghm'),
  ee.Image(CONFIG.assets.land_cover).rename('land_cover'),
  ee.Image(CONFIG.assets.hand).rename('hand'),
  ee.Image(CONFIG.assets.slope).rename('slope'),
  ee.Image(CONFIG.assets.dist_river).rename('dist_river'),
  ee.Image(CONFIG.assets.upstream_swe).rename('upstream_swe'),
  ee.Image(CONFIG.assets.rain5_cool).rename('rain5_cool'),
  ee.Image(CONFIG.assets.dist_road).rename('dist_road'),
  ee.Image(CONFIG.assets.dist_built).rename('dist_built')
]);

/** Transect sampling image: the two scores ONLY. */
var transectImage = ee.Image.cat([susceptibility, physical]);

/*
 * The transect chart's columns, with their types declared rather than inferred.
 * ui.Chart types a column from its first non-null value and falls back to "string"
 * for a column that holds no values at all, and Google Charts then refuses to draw
 * it: "Data column(s) for axis #0 cannot be of type string". A line drawn entirely
 * over water, over a gap in the data, or outside the province produces exactly that
 * empty column, which is why the error came and went. Declaring the types here
 * makes it impossible.
 */
var TRANSECT_COLUMNS = [
  {label: 'Distance (km)', type: 'number'},
  {label: 'Main map', type: 'number'},
  {label: 'Second map', type: 'number'}
];

/**
 * A finite number, or null. Earth Engine serialises NaN and Infinity as the
 * strings "NaN" and "Infinity", and one of those in a column would type the whole
 * column as text in the same way a missing value does.
 */
function finiteOrNull(value) {
  return (typeof value === 'number' && isFinite(value)) ? value : null;
}

/* ===== 3. MAP SETUP - basemap, controls, zoom limits, layers, outline ===== */

/* Subdued road-map style (Google Maps styler array). */
var SUBDUED_STYLE = [
  {elementType: 'geometry', stylers: [{color: '#f5f5f5'}]},
  {elementType: 'labels.text.fill', stylers: [{color: '#616161'}]},
  {elementType: 'labels.text.stroke', stylers: [{color: '#f5f5f5'}]},
  {featureType: 'administrative', elementType: 'geometry.stroke',
   stylers: [{color: '#bdbdbd'}]},
  {featureType: 'poi', stylers: [{visibility: 'off'}]},
  {featureType: 'road', elementType: 'geometry', stylers: [{color: '#ffffff'}]},
  {featureType: 'road', elementType: 'labels.icon', stylers: [{visibility: 'off'}]},
  {featureType: 'transit', stylers: [{visibility: 'off'}]},
  {featureType: 'water', elementType: 'geometry', stylers: [{color: '#cfd8dc'}]}
];

Map.setOptions('Subdued', {Subdued: SUBDUED_STYLE});
Map.setControlVisibility({all: false, zoomControl: true, scaleControl: true});
Map.setLocked(false, CONFIG.minZoom, CONFIG.maxZoom);
Map.style().set('cursor', 'crosshair');
// Centre hard-coded on purpose: Map.centerObject(boundary) evaluates the boundary on the server first,
// which took 18.6 s, and the map cannot position itself until that returns. Zoom 5 shows the whole
// province in a window of 800 by 600 px or more. Zoom 6 cuts off the south on most screens.
var OPENING_VIEW = {lon: -124.3685, lat: 54.5610, zoom: 5, phoneZoom: 4};
Map.setCenter(OPENING_VIEW.lon, OPENING_VIEW.lat, OPENING_VIEW.zoom);

/** The two maps, and what can be shown of each. One product of one map is on the screen at a time. */
var SCORE_VIS = {min: 0, max: 1, palette: CONFIG.continuousPalette};
var CLASS_VIS = {min: 1, max: 5, palette: CONFIG.classPalette};
var SPREAD_VIS = {min: 0, max: CONFIG.spreadMax, palette: CONFIG.spreadPalette};
var SET_VIS = {min: 1, max: 4, palette: [CONFIG.setFloodColor, CONFIG.setNoFloodColor,
                                         CONFIG.setUndecidedColor, CONFIG.setUndecidedColor]};
var AOA_VIS = {min: 0, max: 1, palette: [CONFIG.aoaExtrapolationColor, CONFIG.aoaWithinColor]};
var MAP_OPTIONS = [{label: 'Main map', value: 'main'}, {label: 'Second map', value: 'second'}];
var MAP_NOTES = {
  main: 'Nine predictors, with roads, buildings and land cover.',
  second: 'Made without access predictors and land cover.'
};
var PRODUCTS = [
  {value: 'classes', label: 'Five classes', main: suscClass, second: physicalClass, vis: CLASS_VIS},
  {value: 'score', label: 'Score (0 to 1)', main: susceptibility, second: physical, vis: SCORE_VIS},
  {value: 'spread', label: 'Spread of the five models', main: spread, second: spreadSecond, vis: SPREAD_VIS},
  {value: 'sets', label: 'Prediction set', main: conformal, second: conformalSecond, vis: SET_VIS},
  {value: 'aoa', label: 'Area of Applicability', main: aoaMask, second: aoaMaskSecond, vis: AOA_VIS}
];

var activeMap = 'main';
var activeProduct = 'classes';
var layerCache = {};       /* one layer for each map and product, made when it is first asked for */

/** The map layer of the active map and product. */
function activeLayer() {
  var key = activeMap + '_' + activeProduct;
  if (!layerCache[key]) {
    PRODUCTS.forEach(function (p) {
      if (p.value === activeProduct) {
        layerCache[key] = ui.Map.Layer(p[activeMap], p.vis, p.label, true, CONFIG.defaultOpacity);
      }
    });
  }
  return layerCache[key];
}
Map.layers().set(0, activeLayer());

/* BC outline on top: thin dark stroke, no fill. */
Map.layers().set(1, ui.Map.Layer(
    boundary.style({color: '#333333', width: 1.5, fillColor: '00000000'}), {}, 'British Columbia outline'));

/* ===== 4. RESULTS PANEL helpers ===== */

var resultsPanel = ui.Panel({style: {margin: '6px 0 0 0', stretch: 'horizontal'}});

/** Replaces the contents of the results panel. */
function setResults(widgets) {
  resultsPanel.clear();
  widgets.forEach(function (w) { resultsPanel.add(w); });
}

/** A red error label. */
function errorLabel(message) {
  return ui.Label(message, STYLES.error);
}

/** A name/value row: name on the left, value right-aligned. */
function row(name, value) {
  return ui.Panel({
    layout: ui.Panel.Layout.flow('horizontal'),
    widgets: [
      ui.Label(name, {margin: '3px 0', fontSize: '15px', color: '#555555', stretch: 'horizontal'}),
      ui.Label(value, {margin: '3px 0', fontSize: '15px', textAlign: 'right'})
    ]
  });
}

/** A coloured chip for class index 0..4. */
function classChip(idx, text, width) {
  var style = {
    backgroundColor: CONFIG.classPalette[idx],
    color: CONFIG.classTextColors[idx],
    padding: '3px 8px', margin: '3px 0', fontSize: '15px'
  };
  if (width) { style.width = width; style.textAlign = 'center'; }
  return ui.Label(text, style);
}

/** One row of the table that puts the two maps side by side: name, main map, second map. */
var COLS = ['148px', '104px'];
var PHONE_COLS = ['124px', '96px'];
var stacked = false;       /* true on a phone, where the map is above the panel (section 9) */
function tableRow(name, main, second, bold) {
  var cols = stacked ? PHONE_COLS : COLS;
  function cell(content) {
    if (typeof content !== 'string') {
      return ui.Panel({widgets: [content], style: {width: cols[1], margin: '0', padding: '0'}});
    }
    return ui.Label(content, {width: cols[1], margin: '3px 0', fontSize: '15px', textAlign: 'center',
                              fontWeight: bold ? 'bold' : 'normal', color: '#222222'});
  }
  return ui.Panel({
    layout: ui.Panel.Layout.flow('horizontal'),
    widgets: [ui.Label(name, {width: cols[0], margin: '3px 0', fontSize: '15px', color: '#555555'}),
              cell(main), cell(second)]
  });
}

/* ===== 5. INSPECT TOOL - debounced click readout from ONE reduceRegion ===== */

var activeTool = 'inspect';
/* One number for the requests of all tools. A new request or another tool raises it, and an answer that
 * arrives with an older number is ignored, so it cannot replace what the panel shows now. */
var requestCount = 0;

/** Handles a map click while the inspect tool is active. */
function handleMapClick(coords, startedAt) {
  if (startedAt !== requestCount) return;      /* another tool was chosen in the meantime */
  var requestId = ++requestCount;
  setResults([ui.Label('Reading values...', STYLES.hint)]);
  showMarker(coords);
  var point = ee.Geometry.Point([coords.lon, coords.lat]);
  probeImage
      .reduceRegion({reducer: ee.Reducer.first(), geometry: point,
                     crs: 'EPSG:3005', crsTransform: CONFIG.nativeTransform})
      .evaluate(function (values, error) {
        if (requestId !== requestCount) return;
        if (error) {
          setResults([errorLabel('Could not read this cell: ' + error)]);
          return;
        }
        renderReadout(coords, values);
      });
}

/** Prediction sets at the 90% target. Codes 3 (both outcomes) and 4 (neither) are "undecided" in the paper. */
var SETS = {1: 'recorded flood', 2: 'no record', 3: 'undecided', 4: 'undecided'};

/** The values of one map as text for the table. */
function column(value, cls, sd, set, aoa) {
  var idx = finiteOrNull(cls) === null ? -1 : Math.round(cls) - 1;
  return {
    score: finiteOrNull(value) === null ? EM_DASH : value.toFixed(2),
    cls: (idx >= 0 && idx < 5) ? classChip(idx, CONFIG.classNames[idx], '88px') : EM_DASH,
    sd: finiteOrNull(sd) === null ? EM_DASH : (sd < 0.005 ? '< 0.01' : sd.toFixed(2)),
    set: SETS[Math.round(set)] || EM_DASH,
    aoa: aoa === 1 ? 'inside' : aoa === 0 ? 'outside' : EM_DASH
  };
}

/** Builds the click readout card from evaluated cell values. */
function renderReadout(coords, values) {
  if (!values || (finiteOrNull(values.susceptibility) === null && finiteOrNull(values['class']) === null)) {
    setResults([ui.Label('No data here. Please click on land inside British Columbia.', STYLES.hint)]);
    return;
  }
  var a = column(values.susceptibility, values['class'], values.spread, values.conformal, values.aoa);
  var b = column(values.physical, values['class_second'], values.spread_second, values.conformal_second, values.aoa_second);
  var card = [
    ui.Label('Cell at ' + coords.lat.toFixed(4) + '°N, ' + Math.abs(coords.lon).toFixed(4) + '°W', STYLES.subhead),
    tableRow('', 'Main map', 'Second map', true),
    tableRow('Class', a.cls, b.cls),
    tableRow('Score (0 to 1)', a.score, b.score),
    tableRow('Spread (SD)', a.sd, b.sd),
    tableRow('Prediction set', a.set, b.set),
    tableRow('Applicability', a.aoa, b.aoa),
    ui.Label('Predictors of the main map', STYLES.subhead)
  ];
  PREDICTORS.forEach(function (p) {
    var v = finiteOrNull(values[p.key]);
    card.push(row(p.label, v === null ? EM_DASH : p.format(v)));
  });
  setResults(card);
}

var inspectLater = ui.util.debounce(handleMapClick, CONFIG.clickDebounceMs);
Map.onClick(function (coords) {
  if (activeTool === 'inspect') inspectLater(coords, requestCount);
});

/* ===== 6. TRANSECT TOOL - line -> capped, evenly spaced samples -> chart ===== */

/**
 * Samples the scores of the two maps along a drawn line and charts them.
 * The line is cut into pieces of max(100 m, length / 399), which caps the count at 400.
 * A sample is the first point of a piece, and its distance is the summed length of the
 * pieces before it, because cutLines does not cut at exactly the requested distances
 * (up to 1.3 km off on a line of 860 km).
 */
function runTransect(line) {
  var requestId = ++requestCount;
  setResults([ui.Label('Sampling transect...', STYLES.hint)]);
  var length = ee.Number(line.length(1));
  var spacing = length.divide(CONFIG.transect.maxPoints - 1)
                      .max(CONFIG.transect.minSpacingM);
  var distances = ee.List.sequence(0, length, spacing);
  var segments = ee.List(
      line.cutLines({distances: distances,
                     maxError: CONFIG.transect.maxErrorM}).geometries());
  var samplePoints = ee.FeatureCollection(segments.map(function (segment) {
    segment = ee.Geometry(segment);
    return ee.Feature(ee.Geometry.Point(ee.List(segment.coordinates()).get(0)),
                      {length_m: segment.length(1)});
  }));
  var sampled = transectImage.reduceRegions({
    collection: samplePoints,
    reducer: ee.Reducer.first(),
    crs: 'EPSG:3005',
    crsTransform: CONFIG.nativeTransform
  });
  sampled.evaluate(function (fc, error) {
    if (requestId !== requestCount) return;
    if (error) {
      setResults([errorLabel('Transect sampling failed: ' + error)]);
      return;
    }
    var feats = (fc && fc.features) || [];
    var rows = [];
    var withData = 0, km = 0;
    for (var i = 0; i < feats.length; i++) {
      var props = feats[i].properties || {};
      var value = finiteOrNull(props.susceptibility);
      var other = finiteOrNull(props.physical);
      if (value !== null || other !== null) withData++;
      rows.push([km, value, other]);
      km += (finiteOrNull(props.length_m) || 0) / 1000;
    }
    if (rows.length < 2) {
      setResults([ui.Label('That line is shorter than one 100 m cell. Draw a longer one.',
                           STYLES.hint)]);
      return;
    }
    if (withData === 0) {
      setResults([ui.Label(
          'Nothing to chart, because none of the points read along that line lies on mapped land. ' +
          'The maps cover land inside British Columbia. Please draw a line over land.', STYLES.hint)]);
      return;
    }
    var chart = ui.Chart({
      dataTable: [TRANSECT_COLUMNS].concat(rows),
      chartType: 'LineChart',
      options: {
        title: 'Score along the transect',
        hAxis: {title: 'Distance (km)'},
        vAxis: {title: 'Score (0 to 1)', viewWindow: {min: 0, max: 1}},
        series: {
          0: {color: CONFIG.mainColor, lineWidth: 2},
          1: {color: CONFIG.secondColor, lineWidth: 1.5}
        },
        focusTarget: 'category',
        interpolateNulls: false,
        pointSize: withData < 30 ? 4 : 0,      /* a single value between gaps stays visible */
        legend: {position: 'top'},
        chartArea: {left: 48, right: 12}
      }
    });
    chart.style().set({stretch: 'horizontal', height: '240px'});
    /* Spacing comes from the rows themselves, so the note costs no second call. */
    var spacingM = Math.round((rows[1][0] - rows[0][0]) * 1000);
    var gaps = rows.length - withData;
    var widgets = [
      chart,
      ui.Label('Use the chart\'s pop-out button to download the two scores ' +
               'as a CSV file.', STYLES.note),
      ui.Label('Sampled ' + rows.length + ' points at ' + spacingM + ' m spacing (cap: ' +
               CONFIG.transect.maxPoints + ' points, minimum spacing ' +
               CONFIG.transect.minSpacingM + ' m).', STYLES.note)
    ];
    if (gaps > 0) {
      widgets.push(ui.Label(
          gaps === 1 ? 'One of them falls outside the mapped surface and is drawn as a gap.'
                     : gaps + ' of them fall outside the mapped surface and are drawn as gaps.',
          STYLES.note));
    }
    setResults(widgets);
  });
}

/* ===== 7. POLYGON TOOL - area-dependent scale, product statistics only ===== */

/** Computes and renders polygon statistics for the drawn polygon. */
function runPolygonStats(polygon) {
  var requestId = ++requestCount;
  setResults([ui.Label('Computing polygon statistics...', STYLES.hint)]);
  polygon.area(CONFIG.polygon.areaMaxErrorM).evaluate(function (areaM2, areaError) {
    if (requestId !== requestCount) return;
    if (areaError) {
      setResults([errorLabel('Area computation failed: ' + areaError)]);
      return;
    }
    var areaKm2 = areaM2 / 1e6;
    var scale = areaKm2 > CONFIG.polygon.largeAreaKm2 ?
        CONFIG.polygon.largeScaleM : CONFIG.polygon.smallScaleM;

    /** reduceRegion over the polygon at the chosen scale. */
    function reduce(image, reducer) {
      return image.reduceRegion({
        reducer: reducer, geometry: polygon, scale: scale,
        maxPixels: CONFIG.polygon.maxPixels, bestEffort: true
      });
    }
    var meanMedian = ee.Reducer.mean()
        .combine({reducer2: ee.Reducer.median({maxBuckets: 2000, minBucketWidth: 0.001}), sharedInputs: true});
    /* one = a prediction set with one outcome (codes 1 and 2) */
    var one = conformal.lte(2).rename('one'), oneSecond = conformalSecond.lte(2).rename('one_second');
    var stats = reduce(ee.Image.cat([susceptibility, physical]), meanMedian)
        .combine(reduce(ee.Image.cat([aoaMask, aoaMaskSecond, one, oneSecond]), ee.Reducer.mean()))
        .combine(reduce(ee.Image.cat([suscClass, physicalClass]), ee.Reducer.frequencyHistogram()));
    stats.evaluate(function (result, error) {
      if (requestId !== requestCount) return;
      if (error) {
        setResults([errorLabel('Statistics failed: ' + error)]);
        return;
      }
      renderPolygonStats(result, areaKm2, scale);
    });
  });
}

/** The shares of the five classes, from a histogram of the class codes. */
function classShares(hist) {
  var counts = [0, 0, 0, 0, 0], total = 0;
  for (var key in (hist || {})) {
    if (!hist.hasOwnProperty(key)) continue;
    var cls = Math.round(parseFloat(key));
    if (cls >= 1 && cls <= 5) { counts[cls - 1] += hist[key]; total += hist[key]; }
  }
  return counts.map(function (c) { return total > 0 ? (100 * c / total).toFixed(1) + '%' : EM_DASH; });
}

/** The area of a polygon with at most three significant figures, e.g. 0.02, 4.9, 797 or 41,200 km2. */
function areaText(km2) {
  if (km2 < 0.01) return '< 0.01 km²';
  if (km2 < 1) return km2.toFixed(2) + ' km²';
  if (km2 < 10) return km2.toFixed(1) + ' km²';
  var step = Math.pow(10, Math.max(0, Math.floor(Math.log(km2) / Math.LN10) - 2));
  return String(Math.round(km2 / step) * step).replace(/\B(?=(\d{3})+$)/g, ',') + ' km²';
}

/** Builds the polygon statistics card from evaluated results. */
function renderPolygonStats(result, areaKm2, scale) {
  function num(v) { return finiteOrNull(v) === null ? EM_DASH : v.toFixed(2); }
  function pct(v) { return finiteOrNull(v) === null ? EM_DASH : (100 * v).toFixed(1) + '%'; }
  var card = [ui.Label('Polygon of ' + areaText(areaKm2), STYLES.subhead)];
  if (finiteOrNull(result.susceptibility_mean) === null) {
    card.push(ui.Label('There are no data in this polygon. Please draw it on land inside British Columbia.', STYLES.hint));
    setResults(card);
    return;
  }
  card.push(tableRow('', 'Main map', 'Second map', true));
  card.push(tableRow('Mean score', num(result.susceptibility_mean), num(result.physical_mean)));
  card.push(tableRow('Median score', num(result.susceptibility_median), num(result.physical_median)));
  var a = classShares(result['class']), b = classShares(result['class_second']);
  for (var i = 4; i >= 0; i--) card.push(tableRow(CONFIG.classNames[i], a[i], b[i]));
  card.push(tableRow('Set with one outcome', pct(result.one), pct(result.one_second)));
  card.push(tableRow('Inside the AoA', pct(result.aoa), pct(result.aoa_second)));
  card.push(ui.Label('Shares of the polygon\'s mapped land, read at ' + scale + ' m (coarser for very large polygons).', STYLES.note));
  setResults(card);
}

/* ===== 8. DRAWING TOOLS + TOOL EXCLUSIVITY ===== */

var drawingTools = Map.drawingTools();
drawingTools.setShown(false);  // toolbar hidden; the app manages drawing

/** Removes every geometry layer from the drawing tools. */
function clearDrawings() {
  var layers = drawingTools.layers();
  while (layers.length() > 0) {
    layers.remove(layers.get(0));
  }
}
clearDrawings();

/** Marks the clicked cell (drawn in the browser, no request to Earth Engine). */
function showMarker(coords) {
  clearDrawings();
  drawingTools.layers().add(ui.Map.GeometryLayer({
    geometries: [ee.Geometry.Point([coords.lon, coords.lat])], name: 'cell', color: 'c8372d', shown: true, locked: true
  }));
}

/** Adds a fresh geometry layer and starts drawing the given shape. */
function startDrawing(shape, color) {
  var layer = ui.Map.GeometryLayer({geometries: null, name: shape, color: color});
  drawingTools.layers().add(layer);
  drawingTools.setShape(shape);
  drawingTools.draw();
}

var drawnLater = ui.util.debounce(function (geometry, startedAt) {
  if (startedAt !== requestCount) return;      /* another tool was chosen in the meantime */
  drawingTools.stop();
  /* A shape that is moved later would no longer match its result, so it is locked. */
  if (drawingTools.layers().length() > 0) drawingTools.layers().get(0).setLocked(true);
  if (activeTool === 'transect') {
    runTransect(geometry);
  } else if (activeTool === 'polygon') {
    runPolygonStats(geometry);
  }
}, CONFIG.clickDebounceMs);
drawingTools.onDraw(function (geometry) { drawnLater(geometry, requestCount); });

var TOOL_HINTS = {
  inspect: 'Click the map to compare the two maps, their uncertainty and the predictor ' +
           'values at a cell.',
  transect: 'Draw a line on the map to compare the two scores along it: click to add vertices, double-click to ' +
            'finish. Click the Transect button again for a new line.',
  polygon: 'Draw a polygon on the map: click to add vertices, double-click ' +
           'to close. Click the Polygon button again for a new polygon.'
};
var toolRadio = null;  // radio group, built in section 9

/**
 * Activates one of the mutually exclusive tools. Switching clears the
 * drawn geometries and the results card.
 */
function setActiveTool(name) {
  activeTool = name;
  requestCount++;
  if (toolRadio) toolRadio.select(name);
  drawingTools.stop();
  clearDrawings();
  setResults([ui.Label(TOOL_HINTS[name], STYLES.hint)]);
  if (name === 'transect') {
    startDrawing('line', 'c8372d');
  } else if (name === 'polygon') {
    startDrawing('polygon', '6a1b9a');
  }
  Map.style().set('cursor', name === 'inspect' ? 'crosshair' : 'hand');
}

/* ===== 9. CONTROL PANEL - layers, opacity, basemap, tools, legend, about ===== */

/**
 * A group of checkboxes driven as radio buttons: exactly one is on, and clicking
 * the one already on leaves it on. Returns the panel to place and a select() that
 * repaints the group without calling back.
 *
 * opts.horizontal lays the rows out in a line; opts.color is the colour of the
 * live row's label.
 */
function radioGroup(options, initial, onSelect, opts) {
  opts = opts || {};
  var boxes = [];
  var lock = false;          // guards the setValue -> onChange loop

  function paint(value) {
    lock = true;
    for (var i = 0; i < options.length; i++) {
      var on = options[i].value === value;
      boxes[i].setValue(on);
      boxes[i].style().set('fontWeight', on ? 'bold' : 'normal');
      boxes[i].style().set('color', on ? (opts.color || '#222222') : '#555555');
    }
    lock = false;
  }

  options.forEach(function (opt) {
    boxes.push(ui.Checkbox({
      label: opt.label,
      value: opt.value === initial,
      onChange: function () { if (!lock) onSelect(opt.value); },
      style: {fontSize: STYLES.choice.fontSize, padding: '0',
              margin: opts.horizontal ? '3px 18px 3px 0' : '3px 0',
              backgroundColor: GROUP_BG}
    }));
  });

  var panel = ui.Panel({
    widgets: boxes,
    layout: opts.horizontal ? ui.Panel.Layout.flow('horizontal')
                            : ui.Panel.Layout.flow('vertical'),
    style: STYLES.group
  });
  paint(initial);
  return {panel: panel, select: paint};
}

/* Which map, and what to show of it. */
var mapRadio = radioGroup(MAP_OPTIONS, activeMap, function (v) { showLayer(v, activeProduct); },
                          {horizontal: true, color: '#1b2a7a'});
var mapNote = ui.Label(MAP_NOTES[activeMap], STYLES.note);
var productRadio = radioGroup(PRODUCTS, activeProduct, function (v) { showLayer(activeMap, v); }, {color: '#1b2a7a'});

/* Opacity slider bound to whichever layer is active. */
var opacitySlider = ui.Slider({
  min: 0, max: 1, value: CONFIG.defaultOpacity, step: 0.05,
  onChange: function (value) { activeLayer().setOpacity(value); },
  /* The slider's read-out is drawn in the widget root, so unlike a select caption
   * it does take the font size it is given. */
  style: {stretch: 'horizontal', margin: '0 0 2px 0', fontSize: '14px'}
});

/* Basemap selector: subdued road style (default), satellite, hybrid. */
function setBasemap(name) {
  if (name === 'Satellite') {
    Map.setOptions('SATELLITE');
  } else if (name === 'Hybrid') {
    Map.setOptions('HYBRID');
  } else {
    Map.setOptions('Subdued', {Subdued: SUBDUED_STYLE});
  }
  basemapRadio.select(name);
}
var basemapRadio = radioGroup(
    ['Road map', 'Satellite', 'Hybrid'].map(function (name) {
      return {label: name, value: name};
    }),
    'Road map', setBasemap, {horizontal: true, color: '#1b2a7a'});

/* Legend panel, re-rendered for the active layer. */
var legendPanel = ui.Panel({style: {margin: '2px 0 0 0', stretch: 'horizontal'}});

/** A legend row: colour swatch + text. */
function swatchRow(color, text) {
  return ui.Panel({
    layout: ui.Panel.Layout.flow('horizontal'),
    widgets: [
      ui.Label('', {backgroundColor: color, padding: '9px', margin: '0 10px 0 0',
                    border: '1px solid #999999'}),
      ui.Label(text, {margin: '3px 0 0 0', fontSize: '15px'})
    ],
    style: {margin: '0 0 3px 0'}
  });
}

/** A colour ramp with labels at its ends and in the middle. */
function rampLegend(palette, labels) {
  legendPanel.add(ui.Thumbnail({
    image: ee.Image.pixelLonLat().select('longitude'),
    params: {bbox: [0, 0, 1, 0.1], dimensions: '200x12', format: 'png', min: 0, max: 1, palette: palette},
    style: {stretch: 'horizontal', margin: '2px 0 0 0', maxHeight: '20px'}
  }));
  legendPanel.add(ui.Panel({
    layout: ui.Panel.Layout.flow('horizontal'),
    widgets: [
      ui.Label(labels[0], {margin: '0', fontSize: '14px'}),
      ui.Label(labels[1], {margin: '0', fontSize: '14px', textAlign: 'center', stretch: 'horizontal'}),
      ui.Label(labels[2], {margin: '0', fontSize: '14px'})
    ]
  }));
}

/** Rebuilds the legend for the active product. */
function renderLegend() {
  legendPanel.clear();
  if (activeProduct === 'score') {
    legendPanel.add(ui.Label('Relative score of recorded flood occurrence', STYLES.note));
    rampLegend(CONFIG.continuousPalette, ['0', '0.5', '1']);
  } else if (activeProduct === 'classes') {
    legendPanel.add(ui.Label('Susceptibility class (each covers 20% of the mapped land)', STYLES.note));
    var chips = [];
    for (var i = 0; i < 5; i++) {
      chips.push(ui.Label(CONFIG.classNames[i], {
        backgroundColor: CONFIG.classPalette[i], color: CONFIG.classTextColors[i], fontSize: '14px',
        width: stacked ? '64px' : '72px', textAlign: 'center', margin: '0', padding: '4px 0'
      }));
    }
    legendPanel.add(ui.Panel({widgets: chips, layout: ui.Panel.Layout.flow('horizontal')}));
  } else if (activeProduct === 'spread') {
    legendPanel.add(ui.Label('Standard deviation of the scores of the five models', STYLES.note));
    rampLegend(CONFIG.spreadPalette, ['0', '0.06', '0.12 or more']);
  } else if (activeProduct === 'sets') {
    legendPanel.add(ui.Label('Outcomes that the model cannot rule out at a 90% target', STYLES.note));
    legendPanel.add(swatchRow(CONFIG.setFloodColor, 'Recorded flood only'));
    legendPanel.add(swatchRow(CONFIG.setNoFloodColor, 'No recorded flood only'));
    legendPanel.add(swatchRow(CONFIG.setUndecidedColor, 'Undecided (both outcomes or neither)'));
  } else {
    legendPanel.add(ui.Label('Are the predictor values similar to the training data?', STYLES.note));
    legendPanel.add(swatchRow(CONFIG.aoaWithinColor, 'Inside the area'));
    legendPanel.add(swatchRow(CONFIG.aoaExtrapolationColor, 'Outside the area'));
  }
}

/** Shows one product of one map and refreshes its note, legend and opacity. */
function showLayer(map, product) {
  activeMap = map;
  activeProduct = product;
  mapRadio.select(map);
  productRadio.select(product);
  mapNote.setValue(MAP_NOTES[map]);
  var layer = activeLayer();
  layer.setOpacity(opacitySlider.getValue());
  Map.layers().set(0, layer);
  renderLegend();
}

/*
 * Tool buttons (mutually exclusive; active one is highlighted).
 * The glyphs are plain geometric unicode (circled plus, diagonal line, white
 * diamond), not emoji, so every browser renders them as text at label weight.
 */
toolRadio = radioGroup(
    [{label: '⊕ Inspect', value: 'inspect'},
     {label: '╱ Transect', value: 'transect'},
     {label: '◇ Polygon', value: 'polygon'}],
    activeTool, setActiveTool, {horizontal: true, color: '#2a78b5'});

/* About section: collapsed until the reader asks for it. */
var REPO_URL = 'https://github.com/arshahvaran/bc-flood';
var ABOUT_TEXT_STYLE = {fontSize: '14px', color: '#555555', margin: '0 0 8px 0'};
var ABOUT_LINK_STYLE = {fontSize: '14px', color: '#1a73e8', margin: '0 0 8px 0'};
var ABOUT_PARAGRAPHS = [
  'The score shows where conditions resemble those at places where a flood was recorded in 2000-2025. ' +
      'It refers to a sample in which flood sites and places without a flood record have equal weight, so it ranks ' +
      'places. It is not the probability of a flood in a year.',
  'Floods are often recorded where people live and travel, so the score of the main map also reflects access. ' +
      'Between places with similar access, a flood site scored above 68% of its matched places on average with the ' +
      'main map, 62% with the second map and 63% with the height above nearest drainage (HAND) alone (50% by ' +
      'chance). The lead of the main map over HAND is uncertain.',
  'The second map leaves out the access predictors and land cover. It is not corrected for flood reporting, and ' +
      'between places with similar access it showed no detectable advantage over HAND. We recommend reading both ' +
      'maps together with HAND, which is listed for each clicked cell.',
  'Neither map replaces an engineering floodplain map. They give no flood depth, extent or return period.',
  'The positions of the flood records can be off by up to 500 m, and their uncertainty is unknown for 40% of the ' +
      'flood sites. Please interpret fine patterns with care.',
  'A class is a rank, and each class covers 20% of the mapped land. Very high does not mean that a flood is likely.',
  'Outside the Area of Applicability, the predictor values are unlike those in the training data.',
  'This app serves the final maps only and does not distribute the input rasters. Predictor values are shown ' +
      'for a clicked cell only. A dash means that the layer has no value there.'
];
var aboutWidgets = [];   /* the toggle button below is the heading */
ABOUT_PARAGRAPHS.forEach(function (text) {
  aboutWidgets.push(ui.Label(text, ABOUT_TEXT_STYLE));
});
aboutWidgets.push(ui.Label('Source, license and citation:', {fontSize: '14px', color: '#555555', margin: '0 0 4px 0'}));
/* ui.Label takes (text, style, url); the third argument makes it a link. */
aboutWidgets.push(ui.Label(REPO_URL, ABOUT_LINK_STYLE, REPO_URL));
var aboutPanel = ui.Panel({
  widgets: aboutWidgets,
  style: {shown: false, margin: '4px 0 4px 0', stretch: 'horizontal'}
});
var aboutToggle = ui.Checkbox({
  label: 'About this app',
  value: false,
  onChange: function (checked) { aboutPanel.style().set('shown', checked); },
  style: {fontSize: '16px', fontWeight: 'bold', color: '#333333',
          margin: '0', padding: '0', backgroundColor: GROUP_BG}
});
var aboutBox = ui.Panel({
  widgets: [aboutToggle],
  style: {backgroundColor: GROUP_BG, border: '1px solid #dcdcdc',
          padding: '5px 8px', margin: '14px 0 0 0', stretch: 'horizontal'}
});

/*
 * Assemble the left panel. Everything sits in a column of fixed width: the panel
 * scrolls, and a scrollbar takes its width from the inside, so without this the
 * whole panel re-flowed - every control changing width - the moment About was
 * opened. 364 px clears the widest scrollbar a 400 px panel can show.
 */
var contentPanel = ui.Panel({
  widgets: [
    /* The page header of the published app shows the logo and the name. */
    ui.Label('Two maps of susceptibility to recorded floods in British Columbia, with their ' +
             'uncertainty.', STYLES.caption),
    ui.Label('Map', STYLES.section),
    mapRadio.panel,
    mapNote,
    ui.Label('Show', STYLES.section),
    productRadio.panel,
    ui.Label('Legend', STYLES.section),
    legendPanel,
    ui.Label('Opacity', STYLES.note),
    opacitySlider,
    ui.Label('Basemap', STYLES.section),
    basemapRadio.panel,
    ui.Label('Tools', STYLES.section),
    toolRadio.panel,
    resultsPanel,
    aboutBox,
    aboutPanel
  ],
  style: {width: CONFIG.contentWidth, margin: '0', padding: '0'}
});
var controlPanel = ui.Panel({
  widgets: [contentPanel],
  style: {width: CONFIG.panelWidth, padding: '8px'}
});
ui.root.insert(0, controlPanel);

/*
 * On a phone the panel would cover the whole screen and hide the map. The map then goes on top and the
 * panel below it. Earth Engine calls this once at the start and after each change of the window.
 */
var firstLayout = true;
ui.root.onResize(function (device) {
  var narrow = device.width < CONFIG.phoneWidth, atStart = firstLayout;
  firstLayout = false;
  if (narrow === stacked) return;
  stacked = narrow;
  ui.root.remove(controlPanel);
  ui.root.setLayout(ui.Panel.Layout.flow(narrow ? 'vertical' : 'horizontal'));
  controlPanel.style().set({width: narrow ? '100%' : CONFIG.panelWidth, height: narrow ? '55%' : '100%'});
  contentPanel.style().set('width', narrow ? '96%' : CONFIG.contentWidth);
  ui.root.insert(narrow ? 1 : 0, controlPanel);
  if (atStart) Map.setCenter(OPENING_VIEW.lon, OPENING_VIEW.lat, OPENING_VIEW.phoneZoom);
  renderLegend();
});

/* ===== 10. INIT ===== */

renderLegend();
setActiveTool('inspect');
