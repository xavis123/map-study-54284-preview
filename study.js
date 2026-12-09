/* Map reading study, Monash project 54284. DEMO V2, made 03/12/2026 for the supervisors, changed 04/12/2026
   after their feedback (README.md, "Changes 04/12/2026"). Not for participants.

   Three survey questions, then Part 1 (still maps: task 3, circles on the map, on both maps, and task 2, click the
   place of a marked dot, on the map with dots), then Part 2 (task 1, compare A and B, on the four maps used with the
   mouse, and task 2 on the two with dots), then six questions at the end. That is 18 answers a session.
   The map order comes from the participant group, ?group=1 to 8. Every map is turned as config.json "view" says,
   and nothing on screen names the country or its places until the last questions.

   Part 1 shows the two maps as still pictures. Part 2 shows four interactive maps, each map type
   with Way 1 (point at one area or dot) and with Way 2 (a circle around the mouse with a list).

   All answers stay in this page. At the end the researcher saves them as one JSON file on the
   study computer. Nothing is sent over the network. */
(function () {
  'use strict';

  /* ---------- data, sizes and small helpers ---------- */

  const STUDY = window.STUDY_DATA;            // made by tools/bundle.mjs
  const SCENES = STUDY.scenes;                // the two maps: choropleth and necklace
  const CFG = STUDY.config;                    // marked areas, rings and screen order (data/config.json)
  const META = STUDY.meta;                    // colour key stops, dot size classes, app build
  const W = 940, H = 620;                     // map frame of the app, in map units

  /* Leave the states in config.json "hideStates" off every map (Nghi, 04/12/2026: no Tasmania).
     Their areas and dots are removed from the scene, and so are the outlines and dashed lines that
     belong to them: any path or line, other than an area or a dot, whose box overlaps the box of the
     removed areas and is at most four times its size. The other outlines (the mainland, the strand guides)
     never touch that box. This runs once, before anything reads the scenes. */
  (function hideStates() {
    const hide = new Set(CFG.hideStates || []);
    if (!hide.size) return;
    Object.values(SCENES).forEach(scene => {
      const codes = Object.keys(scene.areas).filter(code => hide.has(scene.areas[code].state));
      if (!codes.length) return;
      const drop = new Set(codes);
      const holder = document.createElement('div');
      holder.style.cssText = 'position:absolute;left:-10000px;top:0;width:940px;height:620px;visibility:hidden';
      holder.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}">${scene.svg}</svg>`;
      document.body.appendChild(holder);
      const root = holder.firstChild, origin = root.getBoundingClientRect();
      const box = e => { const b = e.getBoundingClientRect();
        return [b.left - origin.left, b.top - origin.top, b.right - origin.left, b.bottom - origin.top]; };
      const gone = [...root.querySelectorAll('[data-code]')].filter(e => drop.has(e.dataset.code));
      const u = gone.map(box).reduce((a, b) => [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]);
      const uArea = (u[2] - u[0]) * (u[3] - u[1]);
      const extras = [...root.querySelectorAll('path:not([data-code]), line')].filter(e => {
        const b = box(e);
        const overlaps = b[0] <= u[2] + 2 && b[2] >= u[0] - 2 && b[1] <= u[3] + 2 && b[3] >= u[1] - 2;
        return overlaps && (b[2] - b[0]) * (b[3] - b[1]) <= 4 * uArea;
      });
      [...gone, ...extras].forEach(e => e.remove());
      scene.svg = root.innerHTML;
      holder.remove();
      codes.forEach(code => { delete scene.areas[code]; if (scene.beads) delete scene.beads[code]; });
      scene.hidden = { states: [...hide], areas: codes.length, outlines: extras.length };
    });
  })();
  const CENTRE = [470, 330];                  // rough centre of the land in the map frame, before turning

  /* How the maps are turned (config.json "view"): rotate around the frame centre, then mirror left and right.
     VIEW maps a point of the app's map frame to where it shows on the page frame. */
  const VIEW = (() => {
    const v = CFG.view || {}, a = (v.rotate || 0) * Math.PI / 180, cx = W / 2, cy = H / 2;
    let m = [Math.cos(a), Math.sin(a), -Math.sin(a), Math.cos(a), 0, 0];
    m[4] = cx - m[0] * cx - m[2] * cy;
    m[5] = cy - m[1] * cx - m[3] * cy;
    if (v.mirror) m = [-m[0], m[1], -m[2], m[3], W - m[4], m[5]];
    m = m.map(x => Math.abs(x) < 1e-9 ? 0 : +x.toFixed(6));
    return { m, attr: `matrix(${m.join(',')})`, apply: p => [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]] };
  })();
  const LENS_R = CFG.lensRadius || 10;        // Way 2 circle radius, in map units
  const CIRCLE_R = [30, 50, 80];              // task 3 circle radii (small, medium, large), in map units
  const CIRCLE_MAX = 3;                       // task 3: at most this many circles
  const LIST_DELAY_MS = 120;                  // Way 2: after a fast move the list updates once the mouse rests this long
  const LIST_FAST_PX_MS = 1.0;                // Way 2: a move faster than this (page px per ms) counts as a fast move
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const params = new URLSearchParams(location.search);

  // Short way to get an element by its id.
  const $ = id => document.getElementById(id);

  // Make an SVG element with the given attributes and add it to a parent.
  const el = (tag, attrs, parent) => {
    const node = document.createElementNS(SVG_NS, tag);
    for (const key in attrs) node.setAttribute(key, attrs[key]);
    if (parent) parent.appendChild(node);
    return node;
  };

  // Escape text before it goes into HTML.
  const HTML_CHARS = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' };
  const esc = text => String(text).replace(/[&<>"]/g, c => HTML_CHARS[c]);

  // Milliseconds since the page opened, rounded.
  const now = () => Math.round(performance.now());

  /* ---------- question text of demo v2 (study-design-review-0212.md, section 4.1) ---------- */

  const T = {
    skip: 'You can skip any question.',
    s1: ['How old are you?',
      ['18 to 24', '25 to 34', '35 to 44', '45 or over', 'I prefer not to say']],
    s2: ['Have you had any training in making maps, or in GIS (computer mapping software)?',
      ['Yes', 'No']],
    s3: ['How often do you look at maps that show data, such as election maps or weather maps?',
      ['Often (daily to weekly)', 'Sometimes (monthly)', 'Rarely (a few times a year)', 'Never']],
    t1: ['Two areas are marked with the letters A and B. Which one has the higher rate?',
      ['A', 'B', 'About the same', 'I cannot tell']],
    t2: ['One dot is marked with the letter D. Click on the place on the map that this dot belongs to.'],
    t3: ['Look at the whole map. Where are most of the areas with a rate above the average? '
      + 'Drag circles onto those parts of the map. You can use up to three circles.'],
    e1: ['How easy was it to answer the questions on each map?',
      ['Very hard', 'Hard', 'Neither', 'Easy', 'Very easy']],
    e2: ['Which way of using the mouse helped you more?',
      ['Way 1, pointing at one dot or area', 'Way 2, the circle around the mouse', 'Both helped the same',
        'Neither helped']],
    e3: ['Put the two kinds of map in order, from the one you like most to the one you like least.'],
    e4: ['Did any of the maps remind you of a real place? If yes, which one?'],
    e5: ['How well do you know the map of Australia, for example where the states and the big cities are?',
      ['Very well', 'Quite well', 'A little', 'Not at all']],
    e6: ['Is there anything about the maps, or the two ways of using the mouse, that you want to tell us?']
  };

  const P1_INTRO = [
    'You will see the same data on two maps, one map at a time. Each map shows the areas of one country. '
      + 'The colour of an area shows if its index value is higher or lower than the average of all areas. '
      + 'We will not ask about your own health.',
    'In this part each map is a still picture. To answer, you pick one of the answers, click on the map, '
      + 'or place circles on the map. '
      + 'In Part 2 you will use four maps with the mouse.',
    'On some maps the small areas are also drawn as round dots outside the map. The colour of a dot shows the '
      + 'rate of its area. A bigger dot means more people live there. A letter or the ring can be on the dots. '
      + 'Then the question is about those dots.',
    'Please answer each question as correctly and as quickly as you can. The time for each question is '
      + 'recorded. If you need a break, take it between two questions.'
  ];
  const WAY1 = 'Way 1, point at one dot or area: when you point at a dot or an area, the map shows its name '
    + 'and its rate.';
  const WAY1_DOTS = 'On maps with dots, the dot and its place on the map get a red ring, and a line joins them.';
  const WAY2 = 'Way 2, a circle around the mouse: a circle moves with the mouse, and all the areas inside the '
    + 'circle are picked. A list next to the map shows these areas, with the highest rate first.';
  const WAY2_DOTS = 'On maps with dots, the dots of these areas stay bright and lines join them to their places.';
  const P2_INTRO = [
    'In this part you will use four maps with the mouse. Each map uses one of two ways to help you. '
      + 'Before each map we tell you which way it uses.',
    WAY1 + ' ' + WAY1_DOTS,
    WAY2 + ' ' + WAY2_DOTS,
    'To answer, you click on the map or pick one of the answers.'
  ];
  const MAP_NAME = { choropleth: 'Map with areas only', necklace: 'Map with dots around the coast' };
  const LENS_HINT = '<div class="lh">Move the mouse over the map. The areas inside the circle are listed here.</div>';

  /* ---------- the list of screens, built from config.json and the participant group ---------- */

  /* Order group 1 to 8, from ?group= in the address (the researcher bar sets it). Groups 1 to 4 use the
     four rows of a balanced Latin square for Part 2, groups 5 to 8 use the same rows with the Part 1
     order turned round, so every Part 2 order meets both Part 1 orders. */
  const GROUP = Math.min(8, Math.max(1, parseInt(params.get('group'), 10) || 1));
  const LATIN = [
    ['choro_way1', 'choro_way2', 'neck_way1', 'neck_way2'],
    ['choro_way2', 'neck_way2', 'choro_way1', 'neck_way1'],
    ['neck_way1', 'choro_way1', 'neck_way2', 'choro_way2'],
    ['neck_way2', 'neck_way1', 'choro_way2', 'choro_way1']
  ];
  const row = (GROUP - 1) % 4;
  const choroFirst = (row % 2 === 0) !== (GROUP > 4);
  const P1_ORDER = choroFirst ? ['choropleth', 'necklace'] : ['necklace', 'choropleth'];
  const P2_ORDER = LATIN[row];

  const screens = [];
  const add = screen => { screens.push(screen); return screen; };

  // Letters A and B on two areas. They are drawn on the place (the area), never on a dot.
  const abMarks = set => [
    { letter: 'A', code: set.A, on: 'place', turn: -30 },
    { letter: 'B', code: set.B, on: 'place', turn: 30 }
  ];

  // Start screen and the three survey questions. The fourth, about knowing the map of Australia, is asked at the
  // end, so it does not tell people which country the turned maps show (Nghi, 04/12/2026).
  add({
    id: 'start', part: 'Welcome', type: 'info', title: 'Map reading study',
    body: [
      'Thank you for taking part.',
      'In this study you look at maps and answer short questions. First there are three '
        + 'questions about you. Then Part 1 has still maps and Part 2 has maps you use with the mouse.',
      T.skip,
      'Press Next when you are ready.'
    ]
  });
  ['s1', 's2', 's3'].forEach((key, i) => add({
    id: key, part: 'Preliminary survey', qnum: 'Question ' + (i + 1) + ' of 3',
    type: 'choice', q: key, text: T[key][0], options: T[key][1]
  }));

  // Task 1 (compare A and B) on the maps used with the mouse, task 2 (dot to place) on maps with dots, task 3 (pattern) on still maps.
  const t1 = (base, id, set) => add({ ...base, id, q: 't1', type: 'choice', text: T.t1[0], options: T.t1[1],
    marks: abMarks(set), truth: set.answer });
  const t2 = (base, id, code) => add({ ...base, id, q: 't2', type: 'click', want: 'place', text: T.t2[0],
    marks: [{ letter: 'D', code, on: 'bead', turn: 0 }], truth: code });
  // Task 3: the participant places up to three circles on the map (supervisors, 04/12/2026).
  const t3 = (base, id) => add({ ...base, id, q: 't3', type: 'circles', text: T.t3[0] });

  // Part 1: each still map once, in the order of the group.
  const P1_PART = 'Part 1: Still maps';
  add({ id: 'p1-intro', part: P1_PART, type: 'info', title: P1_PART, body: P1_INTRO });
  const P1 = CFG.part1;
  P1_ORDER.forEach((kind, mapIndex) => {
    const m = P1.maps[kind];
    const short = kind === 'choropleth' ? 'choro' : 'neck';
    const base = { part: P1_PART, map: kind, way: 0, mapId: 'still_' + short,
      mapTitle: 'Still map ' + (mapIndex + 1) + ' of ' + P1_ORDER.length };
    // No task 1 on the still maps: by then people almost know the question (supervisors, 04/12/2026).
    if (kind === 'necklace') t2(base, `p1-${short}-t2`, m.D);
    t3(base, `p1-${short}-t3`);
  });

  // Part 2: an intro screen per map that says which way it uses, then task 1, and task 2 on maps with dots.
  const P2_PART = 'Part 2: Maps you use with the mouse';
  add({ id: 'p2-intro', part: P2_PART, type: 'info', title: P2_PART, body: P2_INTRO });
  const P2 = CFG.part2;
  P2_ORDER.forEach((mapId, mapIndex) => {
    const m = P2.maps[mapId];
    const dots = m.kind === 'necklace';
    const mapLabel = `Map ${mapIndex + 1} of ${P2_ORDER.length}`;
    const base = { part: P2_PART, map: m.kind, way: m.way, mapId, mapTitle: `${mapLabel}, Way ${m.way}` };
    const wayText = m.way === 1 ? [WAY1, dots ? WAY1_DOTS : null] : [WAY2, dots ? WAY2_DOTS : null];
    add({ ...base, id: `p2-${mapId}-intro`, type: 'info', title: `${mapLabel} uses Way ${m.way}`,
      body: [...wayText.filter(Boolean), 'Try it on the map now. Press Next when you are ready for the questions.'] });
    t1(base, `p2-${mapId}-t1`, m.set);
    if (dots) t2(base, `p2-${mapId}-t2`, m.D);
  });

  // Questions asked once at the end, then the last screen.
  const END_PART = 'At the end';
  const RATE_ROWS = [
    ['still_choro', 'Still map with areas only'],
    ['still_neck', 'Still map with dots around the coast'],
    ['choro_way1', 'Map with areas only, Way 1'],
    ['choro_way2', 'Map with areas only, Way 2'],
    ['neck_way1', 'Map with dots, Way 1'],
    ['neck_way2', 'Map with dots, Way 2']
  ];
  add({ id: 'end-rate', part: END_PART, q: 'e1', type: 'rategrid', text: T.e1[0], options: T.e1[1], rows: RATE_ROWS });
  add({ id: 'end-way', part: END_PART, q: 'e2', type: 'choice', text: T.e2[0], options: T.e2[1] });
  add({ id: 'end-rank', part: END_PART, q: 'e3', type: 'rank', text: T.e3[0], items: ['choropleth', 'necklace'] });
  add({ id: 'end-place', part: END_PART, q: 'e4', type: 'text', text: T.e4[0] });
  add({ id: 'end-know', part: END_PART, q: 'e5', type: 'choice', text: T.e5[0], options: T.e5[1] });
  add({ id: 'end-comment', part: END_PART, q: 'e6', type: 'text', text: T.e6[0] });
  add({ id: 'done', part: 'Finished', type: 'done' });

  // Label shown above each question and stored in the results.
  const qNumber = { t1: 'Task 1', t2: 'Task 2', t3: 'Task 3',
    e1: 'End question 1 of 6', e2: 'End question 2 of 6', e3: 'End question 3 of 6',
    e4: 'End question 4 of 6', e5: 'End question 5 of 6', e6: 'End question 6 of 6' };

  /* ---------- the results record ---------- */

  const R = {
    study: '54284',
    version: 'demo v2',
    group: GROUP,
    part1Order: P1_ORDER,
    part2Order: P2_ORDER,
    participant: '',
    started: new Date().toISOString(),
    finished: null,
    page: { width: innerWidth, height: innerHeight, mapFrame: [W, H] },
    data: {
      appBuild: META.appBuild, exported: META.exported, strands: META.strands, lensRadius: LENS_R,
      config: JSON.parse(JSON.stringify(CFG))   // the exact markers used, so the answers can be scored later
    },
    order: screens.map(s => s.id),
    responses: {}
  };
  let cur = -1;          // index of the screen on show
  let shownAt = 0;       // time the current screen was shown
  let saved = false;     // true once the results file was saved

  // The response record of a screen, made the first time the screen is shown.
  const rec = s => R.responses[s.id] || (R.responses[s.id] = {
    id: s.id, part: s.part, map: s.map || null, mapId: s.mapId || null, way: s.way || 0,
    question: s.q ? qNumber[s.q] || s.q : null,
    answer: null, strokes: [], clicks: [], pointer: [], ms: 0, visits: 0,
    ...(s.type === 'circles' ? { circles: [], inside: [], events: [] } : {})
  });

  /* ---------- map drawing ---------- */

  const svg = $('map');
  const gXf = $('xf');          // base and highlights, turned as config.json "view" says
  $('xf').setAttribute('transform', VIEW.attr);
  $('xfInk').setAttribute('transform', VIEW.attr);
  const gBase = $('base');      // the map as the app drew it
  const gHi = $('hilite');      // Way 1 and Way 2 highlights
  const gMarks = $('marks');    // rings and letters
  const gInk = $('ink');        // what the participant draws or clicks
  const tip = $('tip');
  let scene = null, sceneKind = null;

  /* Put one of the two maps into the SVG. Nothing happens if it is already there.
     The necklace map comes from the app with pointer-events="none" on its land areas, so the mouse
     would never find an area there. That attribute is removed, so Way 1 and question 12 work on the land. */
  function drawScene(kind) {
    if (sceneKind === kind) return;
    sceneKind = kind;
    scene = SCENES[kind];
    gBase.innerHTML = scene.svg;
    gBase.querySelectorAll('path[data-area]').forEach(area => area.removeAttribute('pointer-events'));
    // The app draws the land of the necklace map at half strength. Here it is drawn at full strength,
    // so an area and its dot show the same colour (supervisors, 04/12/2026).
    if (kind === 'necklace') gBase.querySelectorAll('path[data-area]').forEach(area => area.setAttribute('fill-opacity', '1'));
  }

  // Mouse position on the page turned into map units.
  const toMap = ev => {
    const pt = svg.createSVGPoint();
    pt.x = ev.clientX;
    pt.y = ev.clientY;
    const q = pt.matrixTransform(gXf.getScreenCTM().inverse());   // back to the app's map frame, before turning
    return [q.x, q.y];
  };
  const anchor = code => scene.areas[code].anchor;                          // centre of an area
  const beadXY = code => [scene.beads[code].x, scene.beads[code].y];        // centre of a dot
  /* Real area names are not shown, so the map cannot be recognised by them. Every area is "Area n",
     n in the order of the area codes, the same number on every map. */
  const AREA_NO = {};
  [...new Set([...Object.keys(SCENES.choropleth.areas), ...Object.keys(SCENES.necklace.areas)])].sort()
    .forEach((code, i) => { AREA_NO[code] = i + 1; });
  const areaLabel = code => 'Area ' + AREA_NO[code];
  const rateText = a => a.sir == null ? 'No data published for this area'
    : `Rate: ${a.sir.toFixed(2)} times the average of all areas`;

  /* Code of the area under the mouse, or null. */
  function areaAt(ev) {
    for (const node of document.elementsFromPoint(ev.clientX, ev.clientY)) {
      if (node.dataset && node.dataset.area) return node.dataset.code;
    }
    return null;
  }

  /* Code of the dot under a map point (with 2 units of slack), the nearest one if several, or null. */
  function beadAt(p) {
    if (!scene.beads || !Object.keys(scene.beads).length) return null;
    let best = null, bestDist = Infinity;
    for (const code in scene.beads) {
      const b = scene.beads[code];
      const d = Math.hypot(b.x - p[0], b.y - p[1]);
      if (d <= b.r + 2 && d < bestDist) { bestDist = d; best = code; }
    }
    return best;
  }

  /* Draw the ring and the letters (A, B, C, D) of a screen.
     Letters sit inland of a place and seaward of a dot, so they never cover the dots they point to.
     When a screen has two letters (A and B) they are pushed apart along the coast, the letter whose
     target lies further that way going that way, so the two pointer lines never cross. */
  function drawMarks(s) {
    gMarks.innerHTML = '';
    if (s.ring) {
      const r = s.ring;
      el('circle', { cx: r.cx, cy: r.cy, r: r.r, fill: 'none', stroke: '#fff', 'stroke-width': 5 }, gMarks);
      el('circle', { cx: r.cx, cy: r.cy, r: r.r, fill: 'none', stroke: '#1f2328', 'stroke-width': 2 }, gMarks);
    }

    // For each letter: its target point, the direction away from it, and the direction along the coast.
    const marks = (s.marks || []).map(m => {
      // Letters are drawn on the page frame, so the map point goes through the turn first.
      const target = VIEW.apply(m.on === 'bead' ? beadXY(m.code) : anchor(m.code));
      const centre = VIEW.apply(CENTRE);
      let dx = target[0] - centre[0], dy = target[1] - centre[1];
      const len = Math.hypot(dx, dy) || 1;
      dx /= len;
      dy /= len;
      const out = m.on === 'bead' ? 1 : -1;     // dots: push out to sea, places: push inland
      return { m, t: target, ux: dx * out, uy: dy * out, px: -dy, py: dx };
    });
    if (marks.length === 2) {
      const [a, b] = marks;
      const posA = a.t[0] * a.px + a.t[1] * a.py;
      const posB = b.t[0] * a.px + b.t[1] * a.py;
      a.side = posA >= posB ? 1 : -1;
      b.side = -a.side;
    }

    marks.forEach(({ m, t, ux, uy, px, py, side }) => {
      const reach = m.on === 'bead' ? 74 : 46;     // dots get the longer pointer so the letter clears all five strands
      const spread = side ? 24 : 0;
      let lx = t[0] + ux * reach + px * spread * (side || 0);
      let ly = t[1] + uy * reach + py * spread * (side || 0);
      lx = Math.max(14, Math.min(W - 14, lx));
      ly = Math.max(14, Math.min(H - 14, ly));

      const g = el('g', { 'data-mark': m.letter }, gMarks);
      // The pointer line starts at the edge of the letter box, not its centre.
      const d = Math.hypot(t[0] - lx, t[1] - ly) || 1;
      const ex = lx + (t[0] - lx) * (11 / d), ey = ly + (t[1] - ly) * (11 / d);
      // On a place the white edge of the line stops 4 units short, and there is no dot at the end,
      // so nothing covers the small area the line points to (supervisors, 04/12/2026).
      const hx = t[0] + (ex - t[0]) * Math.min(1, 4 / d), hy = t[1] + (ey - t[1]) * Math.min(1, 4 / d);
      const halo = m.on === 'bead' ? [t[0], t[1]] : [hx, hy];
      el('line', { x1: ex, y1: ey, x2: halo[0], y2: halo[1], stroke: '#fff', 'stroke-width': 3 }, g);
      el('line', { x1: ex, y1: ey, x2: t[0], y2: t[1], stroke: '#1f2328', 'stroke-width': 1.2, 'data-tip': '1' }, g);
      if (m.on === 'bead') {
        const r = scene.beads[m.code].r + 2.5;
        el('circle', { cx: t[0], cy: t[1], r, fill: 'none', stroke: '#1f2328', 'stroke-width': 1.5 }, g);
      }
      el('rect', { x: lx - 10, y: ly - 10, width: 20, height: 20, rx: 3, fill: '#fff', stroke: '#1f2328',
        'stroke-width': 1.4 }, g);
      const label = el('text', { x: lx, y: ly + 5, 'text-anchor': 'middle', 'font-size': 14, 'font-weight': 700,
        fill: '#1f2328', 'font-family': 'Segoe UI, Arial, sans-serif' }, g);
      label.textContent = m.letter;
    });
  }

  /* Draw the colour key under the map, and the dot size key on the necklace map. */
  function drawKeys(kind) {
    const stops = META.colourStops;
    const lo = stops[0][0], hi = stops[stops.length - 1][0];
    const pct = v => ((v - lo) / (hi - lo) * 100).toFixed(2) + '%';
    const gradient = 'linear-gradient(to right,' + stops.map(([v, c]) => `${c} ${pct(v)}`).join(',') + ')';
    let html = '<div class="ckey">'
      + '<div>Colour: index value compared with the average of all areas</div>'
      + `<div class="bar" style="background:${gradient}"></div>`
      + '<div class="ticks">'
      + `<span style="left:0;transform:none">${lo.toFixed(2)}</span>`
      + `<span style="left:${pct(1)}">1.00 = average</span>`
      + `<span style="left:100%;transform:translateX(-100%)">${hi.toFixed(2)}</span>`
      + '</div>'
      + '<div class="ends"><span>Lower than average</span><span>Higher than average</span></div>'
      + `<div class="np"><i style="background:${META.npColour}"></i>No data published</div>`
      + '</div>';

    if (kind === 'necklace') {
      // Dots in the key are drawn at the same size as on the map, so scale them with the map.
      const scale = (svg.getBoundingClientRect().width || W) / W;
      const labels = ['up to 30,000 people', '30,000 to 50,000', '50,000 to 80,000', 'over 80,000'];
      let y = 0, rows = '';
      META.beadClasses.forEach((sizeClass, i) => {
        const r = sizeClass.r * scale;
        const rowHeight = Math.max(r * 2 + 6, 20);
        y += rowHeight;
        const mid = y - rowHeight / 2;
        rows += `<circle cx="14" cy="${mid}" r="${r}" fill="#e2e8f0" stroke="#475569"/>`
          + `<text x="32" y="${mid + 4}" font-size="13" fill="#475569">${labels[i]}</text>`;
      });
      html += `<div class="skey"><div>Dot size: number of people in the area</div><svg width="200" height="${y}">${rows}</svg></div>`;
    }
    $('keys').innerHTML = html;
  }

  /* ---------- Way 1 and Way 2 (Part 2) ---------- */

  let way = 0;              // 0 on still maps, 1 or 2 on the interactive maps
  let lastFocus = null;     // Way 1: code of the area or dot pointed at last
  let lastSample = 0;       // Way 2: time the circle position was last recorded
  let listTimer = null;     // Way 2: pending update of the list
  let lensKey = null;       // Way 2: codes of the areas in the circle last drawn, joined, so work is done only when they change
  let lensCircle = null;    // Way 2: the dashed circle, moved on each mouse move instead of drawn again
  let lensLines = null;     // Way 2: group holding the lines from picked dots to their places (necklace)
  let lastMove = null;      // Way 2: [time, x, y] of the last mouse move, to tell a fast move from a slow one
  let way1Code = null;      // Way 1: code drawn last, so the outline is drawn again only when it changes

  /* Remove every highlight and the tooltip, and make all dots bright again. */
  function clearHi() {
    gHi.innerHTML = '';
    lensKey = null; lensCircle = null; lensLines = null; way1Code = null;
    tip.hidden = true;
    if (sceneKind === 'necklace') {
      gBase.querySelectorAll('circle[data-bead]').forEach(c => c.removeAttribute('style'));
    }
  }

  /* Show the name and rate of an area next to the mouse, kept inside the map box. */
  function showTip(ev, a) {
    tip.innerHTML = `<b>${esc(areaLabel(a.code))}</b>${esc(rateText(a))}`;
    tip.hidden = false;
    const box = $('mapWrap').getBoundingClientRect();
    let x = ev.clientX - box.left + 16, y = ev.clientY - box.top + 14;
    if (x + 270 > box.width) x = ev.clientX - box.left - 16 - tip.offsetWidth;
    if (y + 70 > box.height) y = ev.clientY - box.top - 14 - tip.offsetHeight;
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }

  /* Way 1: point at one area or dot. On the necklace map the dot and its place get a red ring and
     a red line joins them. On the choropleth the area gets a red outline. */
  function way1(ev) {
    const p = toMap(ev);
    const code = (sceneKind === 'necklace' && beadAt(p)) || areaAt(ev);
    if (code && code === way1Code) { showTip(ev, scene.areas[code]); return; }   // same area: only move the tooltip
    gHi.innerHTML = '';
    way1Code = code;
    if (!code) { tip.hidden = true; noteFocus(null); return; }
    const a = scene.areas[code];
    if (sceneKind === 'necklace') {
      const b = scene.beads[code], t = a.anchor;
      el('line', { x1: b.x, y1: b.y, x2: t[0], y2: t[1], stroke: '#fff', 'stroke-width': 3.2 }, gHi);
      el('line', { x1: b.x, y1: b.y, x2: t[0], y2: t[1], stroke: '#c62828', 'stroke-width': 1.6, 'data-way1': 'line' }, gHi);
      el('circle', { cx: b.x, cy: b.y, r: b.r + 3, fill: 'none', stroke: '#c62828', 'stroke-width': 2.2, 'data-way1': 'ring' }, gHi);
      el('circle', { cx: t[0], cy: t[1], r: 7, fill: 'none', stroke: '#c62828', 'stroke-width': 2.2, 'data-way1': 'ring' }, gHi);
    } else {
      const src = gBase.querySelector(`path[data-area][data-code="${code}"]`);
      if (src) {
        const outline = el('path', { d: src.getAttribute('d'), fill: 'none', stroke: '#c62828', 'stroke-width': 2,
          'data-way1': 'outline' }, gHi);
        const transform = src.parentNode.getAttribute('transform');
        if (transform) outline.setAttribute('transform', transform);
      }
    }
    showTip(ev, a);
    noteFocus(code);
  }

  /* Way 1: record what the mouse points at, once each time it changes. */
  function noteFocus(code) {
    if (code === lastFocus) return;
    lastFocus = code;
    const s = screens[cur];
    if (s && s.way) rec(s).pointer.push([now() - shownAt, code]);
  }

  /* Way 2: a circle follows the mouse and picks every area whose centre is inside it.
     On the necklace map the dots of the picked areas stay bright and lines join them to their places.
     The circle position and how many areas it holds are recorded every 200 ms. */
  function way2(ev) {
    const p = toMap(ev);
    // The circle is made once and then only moved, so a mouse move does not rebuild the highlight layer.
    if (!lensCircle || lensCircle.parentNode !== gHi) {
      gHi.innerHTML = '';
      lensLines = el('g', {}, gHi);
      lensCircle = el('circle', { r: LENS_R, fill: 'rgba(15,23,42,0.04)', stroke: '#111827', 'stroke-width': 1.4,
        'stroke-dasharray': '4 3', 'data-way2': 'circle' }, gHi);
      lensKey = null;
    }
    lensCircle.setAttribute('cx', p[0]);
    lensCircle.setAttribute('cy', p[1]);

    // Areas in the circle, highest rate first, areas with no data last, ties by name.
    const rate = a => a.sir == null ? -1 : a.sir;
    const picked = Object.values(scene.areas)
      .filter(a => a.anchor && Math.hypot(a.anchor[0] - p[0], a.anchor[1] - p[1]) <= LENS_R)
      .sort((x, y) => rate(y) - rate(x) || x.code.localeCompare(y.code));

    // How fast the mouse moves, in page pixels per ms.
    const tm = now();
    const speed = lastMove && tm > lastMove[0]
      ? Math.hypot(ev.clientX - lastMove[1], ev.clientY - lastMove[2]) / (tm - lastMove[0]) : 0;
    lastMove = [tm, ev.clientX, ev.clientY];

    const key = picked.map(a => a.code).join(',');
    if (key !== lensKey) {
      lensKey = key;
      if (sceneKind === 'necklace') {
        const pickedCodes = new Set(picked.map(a => a.code));
        gBase.querySelectorAll('circle[data-bead]').forEach(c => {
          c.style.opacity = pickedCodes.has(c.dataset.code) ? '1' : '0.15';
        });
        lensLines.innerHTML = '';
        picked.forEach(a => {
          const b = scene.beads[a.code];
          el('line', { x1: b.x, y1: b.y, x2: a.anchor[0], y2: a.anchor[1], stroke: '#334155', 'stroke-width': 0.9,
            opacity: 0.8, 'data-way2': 'line' }, lensLines);
        });
      }
      // The list follows the circle at once while the mouse moves at reading speed. After a fast move
      // (for example a quick move from the map to the list) it waits until the mouse rests, so the list is kept.
      clearTimeout(listTimer);
      if (speed < LIST_FAST_PX_MS) showLensList(picked);
      else listTimer = setTimeout(() => { listTimer = null; showLensList(picked); }, LIST_DELAY_MS);
    } else if (listTimer && speed < LIST_FAST_PX_MS) {
      // Same areas, but the mouse has slowed down: show the waiting list now.
      clearTimeout(listTimer); listTimer = null;
      showLensList(picked);
    }

    const t = tm;
    if (t - lastSample > 200) {
      lastSample = t;
      const s = screens[cur];
      if (s && s.way) rec(s).pointer.push([t - shownAt, +p[0].toFixed(1), +p[1].toFixed(1), picked.length]);
    }
  }

  /* Write the Way 2 list: the areas in the circle, highest rate first. */
  function showLensList(picked) {
    const list = $('lensList');
    list.hidden = false;
    if (picked.length) {
      const plural = picked.length > 1 ? 's' : '';
      const rows = picked.map(a => `<li data-code="${a.code}"><i style="background:${a.fill}"></i>`
        + `<span>${esc(areaLabel(a.code))}</span><b>${a.sir == null ? 'no data' : a.sir.toFixed(2)}</b></li>`).join('');
      list.innerHTML = `<div class="lh">${picked.length} area${plural} in the circle, highest rate first</div><ol>${rows}</ol>`;
    } else if (list.querySelector('li')) {
      // The circle is empty (for example over the sea): keep the last list so it can still be read.
      keepLastList();
    } else {
      list.innerHTML = '<div class="lh">No area has its centre inside the circle. Move the circle over the map.</div>';
    }
  }

  /* Way 2 keeps its last list of areas when the circle becomes empty or the mouse leaves the map,
     so the participant can move to the list and scroll it. The heading says it is the last list. */
  function keepLastList() {
    const head = $('lensList').querySelector('.lh');
    const count = $('lensList').querySelectorAll('li').length;
    if (head && count) head.textContent = `Last areas in the circle: ${count}, highest rate first`;
  }

  /* The mouse left the map: remove the highlights, keep the Way 2 list. */
  function leaveMap() {
    clearHi();
    lastFocus = null;
    clearTimeout(listTimer);
    if (way === 2) keepLastList();
  }

  /* ---------- drawing on the still maps and clicking on the interactive maps ---------- */

  let stroke = null;      // the line being drawn, while the pen or mouse button is down

  // A map point rounded to 0.1 map units, as stored in the results.
  const roundPoint = p => [+p[0].toFixed(1), +p[1].toFixed(1)];

  /* Draw again the lines of the current screen, and a blue ring on its last click. */
  function inkRedraw(s) {
    gInk.innerHTML = '';
    (rec(s).circles || []).forEach((c, i) => el('circle', { cx: c.x, cy: c.y, r: c.r, fill: 'rgba(29,78,216,0.12)',
      stroke: '#1d4ed8', 'stroke-width': 2.4, 'data-circle': i }, gInk));
    rec(s).strokes.forEach(st => el('polyline', {
      points: st.points.map(p => p[0] + ',' + p[1]).join(' '),
      fill: 'none', stroke: '#1d4ed8', 'stroke-width': 2.6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round'
    }, gInk));
    (rec(s).clicks || []).slice(-1).forEach(c => {
      el('circle', { cx: c.x, cy: c.y, r: 9, fill: 'none', stroke: '#1d4ed8', 'stroke-width': 2.4, 'data-click': '1' }, gInk);
      el('circle', { cx: c.x, cy: c.y, r: 2, fill: '#1d4ed8' }, gInk);
    });
  }

  /* ---------- task 3: circles ---------- */

  let armed = 0;          // radius picked in the tray with a plain click, placed by the next click on the map
  let dragging = null;    // { r, i } while a circle is dragged from the tray (i null) or on the map (i its index)

  // Areas whose centre lies inside at least one circle, saved with the answer so it can be scored.
  const insideCodes = circles => Object.values(scene.areas)
    .filter(a => a.anchor && circles.some(c => Math.hypot(a.anchor[0] - c.x, a.anchor[1] - c.y) <= c.r))
    .map(a => a.code).sort();

  // Save the circles of the screen as its answer, note what happened, and draw again.
  function saveCircles(s, act, i, c) {
    const r = rec(s);
    r.answer = r.circles.map(c => ({ ...c }));
    r.inside = insideCodes(r.circles);
    r.events.push({ t: now() - shownAt, act, i, x: c ? c.x : null, y: c ? c.y : null, r: c ? c.r : null });
    inkRedraw(s);
    updateTray(s);
  }

  // The tray shows the three sizes. It is greyed out once three circles are on the map.
  function updateTray(s) {
    const full = rec(s).circles.length >= CIRCLE_MAX;
    document.querySelectorAll('#tray [data-r]').forEach(b => {
      b.disabled = full;
      b.classList.toggle('armed', !full && +b.dataset.r === armed);
    });
    const left = CIRCLE_MAX - rec(s).circles.length;
    const note = $('trayNote');
    if (note) note.textContent = left ? `You can place ${left} more circle${left > 1 ? 's' : ''}.` : 'You have placed three circles.';
  }

  // Is a page point over the map picture?
  const overMap = ev => {
    const box = svg.getBoundingClientRect();
    return ev.clientX >= box.left && ev.clientX <= box.right && ev.clientY >= box.top && ev.clientY <= box.bottom;
  };

  // The circle being dragged, drawn on top of the others.
  function ghost(ev) {
    const old = gInk.querySelector('[data-ghost]');
    if (old) old.remove();
    if (!dragging || !overMap(ev)) return;
    const p = toMap(ev);
    el('circle', { cx: p[0], cy: p[1], r: dragging.r, fill: 'rgba(29,78,216,0.18)', stroke: '#1d4ed8',
      'stroke-width': 2.4, 'stroke-dasharray': '6 4', 'data-ghost': '1' }, gInk);
  }

  // Start a drag from the tray. A plain click (no move onto the map) picks the size for the next click on the map.
  function trayDown(ev) {
    const s = screens[cur];
    if (!s || s.type !== 'circles' || ev.currentTarget.disabled) return;
    ev.preventDefault();
    dragging = { r: +ev.currentTarget.dataset.r, i: null, moved: false };
  }
  document.addEventListener('pointermove', ev => {
    if (!dragging) return;
    dragging.moved = true;
    if (dragging.i === null) { ghost(ev); return; }
    const s = screens[cur];
    const c = rec(s).circles[dragging.i];
    const p = toMap(ev);
    c.x = +p[0].toFixed(1);
    c.y = +p[1].toFixed(1);
    inkRedraw(s);
  });
  document.addEventListener('pointerup', ev => {
    if (!dragging) return;
    const s = screens[cur], d = dragging;
    dragging = null;
    ghost(ev);
    if (!s || s.type !== 'circles') return;
    if (d.i !== null) {                                        // a circle on the map was moved
      if (d.moved) saveCircles(s, 'move', d.i, rec(s).circles[d.i]);
      return;
    }
    if (overMap(ev) && rec(s).circles.length < CIRCLE_MAX) {   // dropped from the tray onto the map
      const p = toMap(ev);
      const c = { x: +p[0].toFixed(1), y: +p[1].toFixed(1), r: d.r, t: now() - shownAt };
      rec(s).circles.push(c);
      armed = 0;
      saveCircles(s, 'place', rec(s).circles.length - 1, c);
    } else if (!overMap(ev)) {                                 // a plain click in the tray: pick this size
      armed = armed === d.r ? 0 : d.r;
      updateTray(s);
    }
  });

  // Pen or mouse down: start a line on a drawing screen, or record a click on a click screen.
  svg.addEventListener('pointerdown', ev => {
    const s = screens[cur];
    if (!s) return;
    if (s.type === 'circles') {
      const p = toMap(ev), r = rec(s);
      if (armed && r.circles.length < CIRCLE_MAX) {            // size picked in the tray, now placed here
        const c = { x: +p[0].toFixed(1), y: +p[1].toFixed(1), r: armed, t: now() - shownAt };
        r.circles.push(c);
        armed = 0;
        saveCircles(s, 'place', r.circles.length - 1, c);
        return;
      }
      // Grab the smallest circle under the pointer, to move it.
      let pick = null;
      r.circles.forEach((c, i) => {
        if (Math.hypot(c.x - p[0], c.y - p[1]) <= c.r && (pick === null || c.r < r.circles[pick].r)) pick = i;
      });
      if (pick !== null) {
        ev.preventDefault();
        dragging = { r: r.circles[pick].r, i: pick, moved: false };
      }
      return;
    }
    if (s.type === 'draw') {
      svg.setPointerCapture(ev.pointerId);
      stroke = { t0: now() - shownAt, pointerType: ev.pointerType, points: [roundPoint(toMap(ev))] };
      rec(s).strokes.push(stroke);
      inkRedraw(s);
    } else if (s.type === 'click') {
      const p = toMap(ev);
      const bead = sceneKind === 'necklace' ? beadAt(p) : null;
      const area = areaAt(ev);
      rec(s).clicks.push({ t: now() - shownAt, x: +p[0].toFixed(1), y: +p[1].toFixed(1), bead, area });
      // q11 wants a dot, q12 wants a place, q10 takes either.
      rec(s).answer = s.want === 'bead' ? bead : s.want === 'place' ? area : (bead || area);
      inkRedraw(s);
    }
  });

  // Mouse move: extend the line being drawn, or run Way 1 or Way 2.
  svg.addEventListener('pointermove', ev => {
    const s = screens[cur];
    if (!s) return;
    if (stroke && s.type === 'draw') {
      stroke.points.push(roundPoint(toMap(ev)));
      inkRedraw(s);
      return;
    }
    if (way === 1) way1(ev);
    else if (way === 2) way2(ev);
  });

  const endStroke = () => { stroke = null; };
  svg.addEventListener('pointerup', endStroke);
  svg.addEventListener('pointercancel', endStroke);
  svg.addEventListener('pointerleave', () => { if (!stroke) leaveMap(); });

  $('undo').onclick = () => {
    const s = screens[cur];
    if (s.type === 'circles') {
      const c = rec(s).circles.pop();
      if (c) saveCircles(s, 'remove', rec(s).circles.length, c);
      return;
    }
    rec(s).strokes.pop();
    inkRedraw(s);
  };
  $('clear').onclick = () => {
    const s = screens[cur];
    if (s.type === 'circles') {
      if (rec(s).circles.length) { rec(s).circles.length = 0; saveCircles(s, 'clear', null, null); }
      return;
    }
    rec(s).strokes.length = 0;
    inkRedraw(s);
  };

  /* ---------- question widgets ---------- */

  // The same full-strength land as drawScene, for the small pictures.
  const fullStrength = svgText => svgText.replace(/<path[^>]*>/g,
    tag => tag.includes('data-area') ? tag.replace(/fill-opacity="[0-9.]+"/, 'fill-opacity="1"') : tag);

  /* A small picture of one of the two maps, for questions 15 and 16. */
  function thumb(kind) {
    return `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(MAP_NAME[kind])}">`
      + `<g transform="${VIEW.attr}">${fullStrength(SCENES[kind].svg)}</g></svg>`;
  }

  /* Radio buttons for a choice question, or a row of five for the agreement scale. */
  function choiceHtml(s, r) {
    const radio = (option, i) => `<input type="radio" name="ans" value="${i}"${r.answer === option ? ' checked' : ''}>`;
    const open = '<fieldset class="choices"><legend class="hint" hidden>Answer</legend>';
    if (s.type === 'scale') {
      const cells = s.options.map((o, i) => `<label>${radio(o, i)}<span>${esc(o)}</span></label>`).join('');
      return open + '<div class="likert">' + cells + '</div></fieldset>';
    }
    const rows = s.options.map((o, i) => `<label class="choice">${radio(o, i)}<span>${esc(o)}</span></label>`).join('');
    return open + rows + '</fieldset>';
  }

  /* Question 15: the two maps in the participant's order, with buttons to move each one. */
  function rankHtml(order) {
    const items = order.map((kind, i) => {
      const upDisabled = i ? '' : 'disabled';
      const downDisabled = i < order.length - 1 ? '' : 'disabled';
      return `<li data-k="${kind}"><span class="pos">${i + 1}</span>${thumb(kind)}`
        + `<span><span class="cap">${esc(MAP_NAME[kind])}</span><span class="moves">`
        + `<button type="button" class="btn" data-up="${i}" ${upDisabled}>Move up</button>`
        + `<button type="button" class="btn" data-dn="${i}" ${downDisabled}>Move down</button>`
        + '</span></span></li>';
    }).join('');
    return '<p class="hint">Number 1 is the map you like most.</p><ol class="rank">' + items + '</ol>';
  }

  /* Question 16: pick one of the two map pictures. */
  function pickMapHtml(kinds, r) {
    const items = kinds.map(kind => `<label class="pick"><span class="frame">${thumb(kind)}</span>`
      + `<span class="row"><input type="radio" name="ans" value="${kind}"${r.answer === kind ? ' checked' : ''}>`
      + `<span class="cap">${esc(MAP_NAME[kind])}</span></span></label>`).join('');
    return '<div class="picks">' + items + '</div>';
  }

  /* End question 1: one row per map, five answers per row. Each row is answered on its own. */
  function rateGridHtml(s, r) {
    const head = s.options.map(o => `<th>${esc(o)}</th>`).join('');
    const rows = s.rows.map(([key, label]) => '<tr><th scope="row">' + esc(label) + '</th>'
      + s.options.map((o, i) => `<td><input type="radio" name="rate_${key}" data-row="${key}" value="${i}"`
        + `${r.answer[key] === o ? ' checked' : ''} aria-label="${esc(label)}: ${esc(o)}"></td>`).join('')
      + '</tr>').join('');
    return `<table class="rategrid"><thead><tr><th></th>${head}</tr></thead><tbody>${rows}</tbody></table>`;
  }

  /* Write the question side of a screen and connect its answer widgets to the results record. */
  function renderQ(s) {
    const body = $('qBody');
    const r = rec(s);

    if (s.type === 'info') {
      body.innerHTML = `<h2>${esc(s.title)}</h2>` + s.body.map(p => `<p>${esc(p)}</p>`).join('');
      return;
    }
    if (s.type === 'done') {
      body.innerHTML = '<h2>Thank you</h2><p>You have finished the study. Please tell the researcher.</p>'
        + '<p class="done hint">For the researcher: <a href="#" id="dl">Download results</a>. '
        + 'The file is saved on this computer only.</p>';
      $('dl').onclick = e => { e.preventDefault(); download(); };
      return;
    }

    let num = '';
    if (s.qnum) num = `<div class="qnum">${s.qnum}</div>`;
    else if (s.q && qNumber[s.q]) num = `<div class="qnum">${qNumber[s.q]}</div>`;
    const lead = s.q && T[s.q][2] ? `<p>${esc(T[s.q][2])}</p>` : '';
    let html = num + lead + `<h2>${esc(s.text)}</h2>`;

    if (s.type === 'choice' || s.type === 'scale') {
      html += choiceHtml(s, r);
    } else if (s.type === 'draw') {
      html += '<p class="hint">Draw on the map with the pen or the mouse. You can undo or clear your lines.</p>';
    } else if (s.type === 'click') {
      html += '<p class="hint">Click on the map. You can click again to change your answer.</p>';
    } else if (s.type === 'circles') {
      // The tray: one button per circle size, drawn at the size it has on the map.
      const scale = (svg.getBoundingClientRect().width || W) / W;
      const names = ['Small', 'Medium', 'Large'];
      const items = CIRCLE_R.map((r, i) => {
        const px = Math.round(r * scale), box = px * 2 + 8;
        return `<button type="button" class="tray-item" data-r="${r}" aria-label="${names[i]} circle">`
          + `<svg width="${box}" height="${box}"><circle cx="${box / 2}" cy="${box / 2}" r="${px}" fill="rgba(29,78,216,0.12)"`
          + ` stroke="#1d4ed8" stroke-width="2"/></svg><span>${names[i]}</span></button>`;
      }).join('');
      html += '<p class="hint">Drag a circle onto the map, or click a circle and then click on the map. '
        + 'Drag a circle on the map to move it.</p>'
        + `<div id="tray">${items}</div><p class="hint" id="trayNote"></p>`;
    } else if (s.type === 'text') {
      html += `<textarea id="free" aria-label="Your answer">${esc(r.answer || '')}</textarea>`;
    } else if (s.type === 'rank') {
      r.answer = r.answer || s.items.slice();
      html += rankHtml(r.answer);
    } else if (s.type === 'pickmap') {
      html += pickMapHtml(s.items, r);
    } else if (s.type === 'rategrid') {
      r.answer = r.answer || {};
      html += rateGridHtml(s, r);
    }
    body.innerHTML = html;

    // Store the answer as soon as it changes.
    body.querySelectorAll('input[name="ans"]').forEach(input => {
      input.onchange = () => { r.answer = s.type === 'pickmap' ? input.value : s.options[+input.value]; };
    });
    const swap = (i, j) => { [r.answer[i], r.answer[j]] = [r.answer[j], r.answer[i]]; renderQ(s); };
    body.querySelectorAll('[data-up]').forEach(btn => { btn.onclick = () => swap(+btn.dataset.up - 1, +btn.dataset.up); });
    body.querySelectorAll('[data-dn]').forEach(btn => { btn.onclick = () => swap(+btn.dataset.dn + 1, +btn.dataset.dn); });
    body.querySelectorAll('input[data-row]').forEach(input => {
      input.onchange = () => { r.answer[input.dataset.row] = s.options[+input.value]; };
    });
    const freeText = $('free');
    if (freeText) freeText.oninput = () => { r.answer = freeText.value; };
    if (s.type === 'circles') {
      body.querySelectorAll('#tray [data-r]').forEach(b => { b.onpointerdown = trayDown; });
      updateTray(s);
    }
  }

  /* ---------- moving between screens ---------- */

  /* Add the time spent on the current screen to its record. */
  function leave() {
    const s = screens[cur];
    if (!s) return;
    rec(s).ms += now() - shownAt;
    stroke = null;
  }

  /* Show screen number i: the map if the screen has one, its marks and keys, and the question. */
  function show(i) {
    leave();
    cur = Math.max(0, Math.min(screens.length - 1, i));
    const s = screens[cur];
    rec(s).visits += 1;
    if (zoomed) rec(s).zoomed = true;
    shownAt = now();

    $('partName').textContent = s.part;
    $('progress').style.width = (100 * cur / (screens.length - 1)).toFixed(1) + '%';
    const hasMap = !!s.map;
    $('mapCol').hidden = !hasMap;
    $('screen').classList.toggle('wide', !hasMap);
    $('lensList').hidden = true;
    way = 0;
    clearHi();
    clearTimeout(listTimer);

    if (hasMap) {
      drawScene(s.map);
      $('mapTitle').textContent = s.mapTitle || '';
      drawMarks(s);
      drawKeys(s.map);
      way = s.way || 0;
      if (way === 2) {
        $('lensList').hidden = false;
        $('lensList').innerHTML = LENS_HINT;
      }
      inkRedraw(s);
    }
    svg.classList.toggle('drawing', s.type === 'draw');
    svg.classList.toggle('clicking', s.type === 'click');
    svg.classList.toggle('placing', s.type === 'circles');
    armed = 0;
    dragging = null;
    $('drawTools').hidden = s.type !== 'draw' && s.type !== 'circles';
    $('undo').textContent = s.type === 'circles' ? 'Remove last circle' : 'Undo last line';
    renderQ(s);

    $('next').hidden = s.type === 'done';
    $('next').textContent = cur === screens.length - 2 ? 'Finish' : 'Next';
    $('jump').value = s.id;
    if (s.type === 'done' && !R.finished) R.finished = new Date().toISOString();
    window.scrollTo(0, 0);
  }
  $('next').onclick = () => show(cur + 1);

  /* Save the results as 54284_<participant code>_<date and time>.json on this computer. */
  function download() {
    leave();
    shownAt = now();
    R.participant = $('pcode').value.trim() || R.participant;
    const stamp = new Date().toISOString().slice(0, 16).replace(/[-:T]/g, '');
    const name = `54284_${R.participant || 'nocode'}_${stamp}.json`;
    const blob = new Blob([JSON.stringify(R, null, 1)], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    saved = true;
  }

  // Ask before closing the page if answers were given and not saved yet.
  window.addEventListener('beforeunload', e => {
    if (!saved && Object.keys(R.responses).length > 2 && !params.has('screen')) {
      e.preventDefault();
      e.returnValue = '';
    }
  });

  /* ---------- zoom (Nghi, 04/12/2026) ---------- */

  /* Zoom changes the size of the map and of its small areas, so answers given while zoomed are not
     comparable. The page blocks the zoom it can block (Ctrl with the mouse wheel, which is also a touchpad
     pinch in Chrome and Edge, Ctrl with + or -, Safari gestures; study.css stops touch-screen pinch).
     Ctrl+0 is left alone, it is how people undo a zoom. Zoom the page cannot block (the browser menu,
     Windows Magnifier) is noticed: the page is covered until the zoom is back to normal, and the results
     file notes it. "Normal" is the zoom when the page was opened, or when the researcher pressed
     "Use this zoom as normal", because the page cannot tell browser zoom from Windows display scaling. */
  let baseDpr = window.devicePixelRatio || 1;
  let zoomed = false;
  let lastBlock = { kind: null, t: -1e9 };
  R.zoom = { baseDpr, events: [] };

  // Note a zoom event with the screen on show.
  const zoomNote = (kind, extra) => {
    const s = screens[cur];
    R.zoom.events.push({ t: now(), screen: s ? s.id : null, kind, ...extra });
  };
  // Note a blocked zoom, once for a run of the same kind within half a second.
  const noteBlock = kind => {
    const t = now();
    const repeat = lastBlock.kind === kind && t - lastBlock.t < 500;
    lastBlock = { kind, t };
    if (!repeat) zoomNote(kind, {});
  };

  window.addEventListener('wheel', ev => {
    if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); noteBlock('blocked-wheel'); }
  }, { passive: false, capture: true });
  const ZOOM_KEYS = new Set(['+', '=', '-', '_', 'Add', 'Subtract']);
  const ZOOM_CODES = new Set(['Equal', 'Minus', 'NumpadAdd', 'NumpadSubtract']);
  window.addEventListener('keydown', ev => {
    if ((ev.ctrlKey || ev.metaKey) && (ZOOM_KEYS.has(ev.key) || ZOOM_CODES.has(ev.code))) {
      ev.preventDefault();
      noteBlock('blocked-key');
    }
  }, { capture: true });
  ['gesturestart', 'gesturechange'].forEach(type => document.addEventListener(type, ev => {
    ev.preventDefault();
    noteBlock('blocked-gesture');
  }, { passive: false }));

  // The zoom now, compared with normal. scale is the touch or touchpad pinch, which leaves devicePixelRatio alone.
  function zoomState() {
    const ratio = (window.devicePixelRatio || 1) / baseDpr;
    const scale = window.visualViewport ? window.visualViewport.scale : 1;
    return { ratio: +ratio.toFixed(3), scale: +scale.toFixed(3), off: Math.abs(ratio - 1) > 0.02 || scale > 1.02 };
  }

  // Cover the page when the zoom is off, uncover it when it is back, and note both.
  function checkZoom() {
    const z = zoomState();
    $('zoomInfo').textContent = `Zoom: ${Math.round(z.ratio * 100)}% of normal` + (z.scale > 1.02 ? `, pinch ${z.scale}x` : '');
    if (z.off === zoomed) return;
    zoomed = z.off;
    $('zoomCover').hidden = !zoomed;
    zoomNote(zoomed ? 'changed' : 'restored', { ratio: z.ratio, scale: z.scale });
    const s = screens[cur];
    if (zoomed && s) rec(s).zoomed = true;
  }
  window.addEventListener('resize', checkZoom);
  if (window.visualViewport) window.visualViewport.addEventListener('resize', checkZoom);
  setInterval(checkZoom, 500);

  // Researcher: take the zoom now as normal, for example when the study computer uses display scaling.
  $('zoomReset').onclick = () => {
    baseDpr = window.devicePixelRatio || 1;
    R.zoom.baseDpr = baseDpr;
    zoomNote('reset-normal', { dpr: baseDpr });
    checkZoom();
  };

  /* ---------- researcher bar (?researcher=1) ---------- */

  const jump = $('jump');
  screens.forEach((s, i) => {
    const option = document.createElement('option');
    option.value = s.id;
    option.textContent = `${i + 1}. ${s.id}`;
    jump.appendChild(option);
  });
  jump.onchange = () => show(screens.findIndex(s => s.id === jump.value));
  $('pcode').oninput = () => { R.participant = $('pcode').value.trim(); };
  $('hideBar').onclick = () => { $('researcher').hidden = true; };
  // Changing the group reloads the page with the new order, so do it before the participant starts.
  const groupSel = $('group');
  for (let g = 1; g <= 8; g++) groupSel.add(new Option('Group ' + g, String(g), false, g === GROUP));
  groupSel.onchange = () => {
    params.set('group', groupSel.value);
    location.search = params.toString();
  };
  if (params.get('researcher') === '1') $('researcher').hidden = false;

  /* ---------- start ---------- */

  // Used by tools/e2e_check.mjs and tools/shots.mjs to read the screens and jump to one.
  window.study = {
    screens,
    results: R,
    show: id => show(screens.findIndex(s => s.id === id)),
    current: () => screens[cur] && screens[cur].id
  };
  const start = params.get('screen');
  const startIndex = start ? screens.findIndex(s => s.id === start) : 0;
  show(startIndex >= 0 ? startIndex : 0);
})();
