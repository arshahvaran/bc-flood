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
  defaultOpacity: 0.9,
  panelWidth: '400px'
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

/* The mark of the panel as a data URI (96 x 96, from assets/logo.png). ui.Label takes no other image source. */
var PANEL_ICON = 'data:image/png;base64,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';

/* Shared widget styles. */
var GROUP_BG = '#f5f5f5';   /* the grey of a control group */
var STYLES = {
  title: {fontSize: '21px', fontWeight: 'bold', margin: '0', padding: '0',
          color: '#1b2a7a'},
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
// Centre hard-coded on purpose. Map.centerObject(boundary, 6) has to evaluate the
// boundary's centroid server-side first, measured at 18.6 s for this asset, and the
// map cannot position itself until that returns. These are the coordinates that call
// produced, so the framing is identical and the wait is gone. Zoom 6 fits the province
// with a small margin at a normal viewport width.
Map.setCenter(-124.3685, 54.5610, 6);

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
  second: 'Made without roads, buildings, human modification and land cover.'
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
var COLS = ['148px', '104px', '104px'];
function tableRow(name, main, second, bold) {
  function cell(content) {
    if (typeof content !== 'string') {
      return ui.Panel({widgets: [content], style: {width: COLS[1], margin: '0', padding: '0'}});
    }
    return ui.Label(content, {width: COLS[1], margin: '3px 0', fontSize: '15px', textAlign: 'center',
                              fontWeight: bold ? 'bold' : 'normal', color: '#222222'});
  }
  return ui.Panel({
    layout: ui.Panel.Layout.flow('horizontal'),
    widgets: [ui.Label(name, {width: COLS[0], margin: '3px 0', fontSize: '15px', color: '#555555'}),
              cell(main), cell(second)]
  });
}

/* ===== 5. INSPECT TOOL - debounced click readout from ONE reduceRegion ===== */

var activeTool = 'inspect';
var inspectRequestId = 0;  // ignores stale asynchronous responses

/** Handles a map click while the inspect tool is active. */
function handleMapClick(coords) {
  if (activeTool !== 'inspect') return;
  inspectRequestId += 1;
  var requestId = inspectRequestId;
  setResults([ui.Label('Reading values...', STYLES.hint)]);
  showMarker(coords);
  var point = ee.Geometry.Point([coords.lon, coords.lat]);
  probeImage
      .reduceRegion({reducer: ee.Reducer.first(), geometry: point,
                     crs: 'EPSG:3005', crsTransform: CONFIG.nativeTransform})
      .evaluate(function (values, error) {
        if (requestId !== inspectRequestId || activeTool !== 'inspect') return;
        if (error) {
          setResults([errorLabel('Could not read this cell: ' + error)]);
          return;
        }
        renderReadout(coords, values);
      });
}

/** Prediction sets at the 90% target. Codes 3 (both outcomes) and 4 (neither) are "undecided" in the paper. */
var SETS = {1: 'recorded flood', 2: 'no flood', 3: 'undecided', 4: 'undecided'};

/** The values of one map as text for the table. */
function column(value, cls, sd, set, aoa) {
  var idx = finiteOrNull(cls) === null ? -1 : Math.round(cls) - 1;
  return {
    score: finiteOrNull(value) === null ? EM_DASH : value.toFixed(2),
    cls: (idx >= 0 && idx < 5) ? classChip(idx, CONFIG.classNames[idx], '88px') : EM_DASH,
    sd: finiteOrNull(sd) === null ? EM_DASH : sd.toFixed(2),
    set: SETS[Math.round(set)] || EM_DASH,
    aoa: aoa === 1 ? 'inside' : aoa === 0 ? 'outside' : EM_DASH
  };
}

/** Builds the click readout card from evaluated cell values. */
function renderReadout(coords, values) {
  if (!values || (finiteOrNull(values.susceptibility) === null && finiteOrNull(values['class']) === null)) {
    setResults([ui.Label('No data here ' + EM_DASH + ' click on land inside British Columbia.', STYLES.hint)]);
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
    var v = values[p.key];
    card.push(row(p.label, (v === null || v === undefined) ? EM_DASH : p.format(v)));
  });
  setResults(card);
}

Map.onClick(ui.util.debounce(handleMapClick, CONFIG.clickDebounceMs));

/* ===== 6. TRANSECT TOOL - line -> capped, evenly spaced samples -> chart ===== */

/**
 * Samples the scores of the two maps along a drawn line and charts them.
 * The line is densified with cutLines: spacing = max(100 m, length / 399),
 * which caps the node count at 400 points.
 */
function runTransect(line) {
  setResults([ui.Label('Sampling transect...', STYLES.hint)]);
  var length = ee.Number(line.length(1));
  var spacing = length.divide(CONFIG.transect.maxPoints - 1)
                      .max(CONFIG.transect.minSpacingM);
  var distances = ee.List.sequence(0, length, spacing);
  var segments = ee.List(
      line.cutLines({distances: distances,
                     maxError: CONFIG.transect.maxErrorM}).geometries());
  var samplePoints = ee.FeatureCollection(
      segments.zip(distances).map(function (pair) {
        pair = ee.List(pair);
        return ee.Feature(
            ee.Geometry(pair.get(0)).centroid(CONFIG.transect.maxErrorM),
            {distance_km: ee.Number(pair.get(1)).divide(1000)});
      }));
  var sampled = transectImage.reduceRegions({
    collection: samplePoints,
    reducer: ee.Reducer.first(),
    crs: 'EPSG:3005',
    crsTransform: CONFIG.nativeTransform
  });
  sampled.evaluate(function (fc, error) {
    if (error) {
      setResults([errorLabel('Transect sampling failed: ' + error)]);
      return;
    }
    var feats = (fc && fc.features) || [];
    var rows = [];
    var withData = 0;
    for (var i = 0; i < feats.length; i++) {
      var props = feats[i].properties || {};
      var km = finiteOrNull(props.distance_km);
      if (km === null) continue;               // no distance, nothing to plot against
      var value = finiteOrNull(props.susceptibility);
      var other = finiteOrNull(props.physical);
      if (value !== null || other !== null) withData++;
      rows.push([km, value, other]);
    }
    if (rows.length < 2) {
      setResults([ui.Label('That line is shorter than one 100 m cell. Draw a longer one.',
                           STYLES.hint)]);
      return;
    }
    if (withData === 0) {
      setResults([ui.Label(
          'Nothing to chart: no mapped cell lies under that line. The surface covers ' +
          'land inside British Columbia, so a line drawn over water, over a gap in the ' +
          'data or outside the province has no values to read.', STYLES.hint)]);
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
  setResults([ui.Label('Computing polygon statistics...', STYLES.hint)]);
  polygon.area(CONFIG.polygon.areaMaxErrorM).evaluate(function (areaM2, areaError) {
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
        .combine({reducer2: ee.Reducer.median(), sharedInputs: true});
    /* one = a prediction set with one outcome (codes 1 and 2) */
    var one = conformal.lte(2).rename('one'), oneSecond = conformalSecond.lte(2).rename('one_second');
    var stats = reduce(ee.Image.cat([susceptibility, physical]), meanMedian)
        .combine(reduce(ee.Image.cat([aoaMask, aoaMaskSecond, one, oneSecond]), ee.Reducer.mean()))
        .combine(reduce(ee.Image.cat([suscClass, physicalClass]), ee.Reducer.frequencyHistogram()));
    stats.evaluate(function (result, error) {
      if (activeTool !== 'polygon') return;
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

/** Builds the polygon statistics card from evaluated results. */
function renderPolygonStats(result, areaKm2, scale) {
  function num(v) { return finiteOrNull(v) === null ? EM_DASH : v.toFixed(2); }
  function pct(v) { return finiteOrNull(v) === null ? EM_DASH : (100 * v).toFixed(1) + '%'; }
  var card = [ui.Label('Polygon of ' + areaKm2.toFixed(1) + ' km²', STYLES.subhead)];
  if (finiteOrNull(result.susceptibility_mean) === null) {
    card.push(ui.Label('The polygon contains no data ' + EM_DASH + ' draw on land inside British Columbia.', STYLES.hint));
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

drawingTools.onDraw(ui.util.debounce(function (geometry) {
  drawingTools.stop();
  if (activeTool === 'transect') {
    runTransect(geometry);
  } else if (activeTool === 'polygon') {
    runPolygonStats(geometry);
  }
}, CONFIG.clickDebounceMs));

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
  if (toolRadio) toolRadio.select(name);
  drawingTools.stop();
  clearDrawings();
  setResults([ui.Label(TOOL_HINTS[name], STYLES.hint)]);
  if (name === 'transect') {
    startDrawing('line', '1a73e8');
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
        width: '72px', textAlign: 'center', margin: '0', padding: '4px 0'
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
      'Between places with similar access, a flood site scored above 68% of its matched places on average ' +
      '(50% by chance), compared to 63% for the height above nearest drainage (HAND) alone.',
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
    ui.Panel({
      layout: ui.Panel.Layout.flow('horizontal'),
      widgets: [
        ui.Label({value: '', imageUrl: PANEL_ICON, style: {width: '96px', height: '96px', margin: '0 12px 0 0', padding: '0'}}),
        ui.Panel({
          widgets: [
            ui.Label('BC Flood Susceptibility Explorer', STYLES.title),
            ui.Label('Two maps of recorded floods in British Columbia, with their uncertainty.', STYLES.caption)
          ],
          style: {margin: '0', padding: '0', stretch: 'horizontal'}
        })
      ],
      style: {margin: '0 0 2px 0', padding: '0', stretch: 'horizontal'}
    }),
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
  style: {width: '364px', margin: '0', padding: '0'}
});
var controlPanel = ui.Panel({
  widgets: [contentPanel],
  style: {width: CONFIG.panelWidth, padding: '8px'}
});
ui.root.insert(0, controlPanel);

/* ===== 10. INIT ===== */

renderLegend();
setActiveTool('inspect');
