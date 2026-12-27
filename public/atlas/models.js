/*! Adapted from Autonomous Lab Instruments, (c) 2026 Di Hu, MIT License (see LICENSE.txt). Changes by Os' LAB: unused model types and maker names removed. Drawings, not simulations. */
/* ---- kit ---- */
/* kit.js - TW, the instrument model kit.
   Drawn 3D models of lab instruments for a report page: boxes, cylinders and extrusions with hairline edges,
   muted colours, translucent covers, moving parts. These models are VISUALS. They do not compute anything
   about the instrument and must never be described as more than a drawing.

   three.js r128 (global THREE), plain browser JavaScript, no modules, no build step.
   Units: metres in the scene, millimetres in specs.
   Axes: x = width (left to right), y = up, z = depth, the front faces +z.
   Origin: the centre of the instrument's footprint, on the floor.

   Performance contract: a builder never creates a mesh per primitive. Primitives are appended to the buffers of
   a "part". When the builder calls k.done(), each part is baked into at most 3 draw calls (1 opaque mesh with
   vertex colours, 1 translucent mesh, 1 LineSegments for the edges). All instruments share the 3 materials in TW.mat. */
(function (global) {
  'use strict';
  var THREE = global.THREE;
  var TW = global.TW = global.TW || {};
  TW.version = '1.1';
  TW.arch = TW.arch || {};
  TW.doc = TW.doc || {};

  /* ------------------------------------------------------------------ constants */
  TW.PERIOD = 12;                                   /* seconds: the length of the 1 loop every instrument shares */
  TW.SBS = { w: 0.12776, d: 0.08548, h: 0.0144 };   /* SBS / SLAS microplate footprint and a standard plate height */
  TW.MAX_TRIS = 6000;
  TW.GLASS_ALPHA = 0.24;
  TW.SMOOTH_DEG = 35;                               /* ext(): joints sharper than this keep their edge line */

  /* Default colours. A spec overrides any key through spec.colors. Keep them light and muted. */
  TW.palette = {
    body: '#eceef0',      /* main enclosure */
    body2: '#dde0e4',     /* secondary panels, hoods, modules */
    base: '#c9cdd2',      /* plinths and recessed bases: a quiet mid grey, never dark */
    inside: '#cfd3d8',    /* inner faces of a cavity, a little darker so an open door reads as open */
    accent: '#7f9bb6',    /* the 1 quiet accent of the instrument */
    dark: '#4b5158',      /* dark trim, bezels, bands */
    glass: '#b7ccd6',     /* translucent covers and windows */
    metal: '#bcc1c7',     /* rails, carriers, shafts */
    deck: '#cdd1d5',      /* work surfaces */
    plate: '#fafaf8',     /* microplates */
    tip: '#d3dce2',       /* tip racks */
    liquid: '#a9c0d6',    /* liquid in troughs and bottles */
    rubber: '#5d636a',    /* feet, seals */
    screen: '#2e343b',    /* displays */
    edge: '#57616b',      /* hairline edges */
    soft: '#a7afb7'       /* quieter edges: glass, labware, details */
  };

  /* ------------------------------------------------------------------ small math, shared by every animation */
  function clamp(x, a, b) { return x < a ? a : (x > b ? b : x); }
  function lerp(a, b, u) { return a + (b - a) * u; }
  TW.clamp = clamp;
  TW.lerp = lerp;
  /* clamp ramp: 0 before a, 1 after b, linear between */
  TW.seg = function (t, a, b) { return b > a ? clamp((t - a) / (b - a), 0, 1) : (t >= b ? 1 : 0); };
  /* smoothstep easing of a 0..1 value */
  TW.smooth = function (u) { u = clamp(u, 0, 1); return u * u * (3 - 2 * u); };
  /* phase 0..1 of the shared 12 s loop. A sub-loop may pass a period that divides 12 (6, 4, 3, 2, 1.5, 1):
     any other value does not close at t = 12 and the check will say so. */
  TW.loop = function (t, period) { period = period || TW.PERIOD; var u = (t / period) % 1; return u < 0 ? u + 1 : u; };
  /* smooth 0..1..0 once per period. hold = seconds held fully open; the same time is held closed, half of it
     at the start of the loop and half at the end, so t = 0 is the closed pose. */
  TW.pingpong = function (t, period, hold) {
    period = period || TW.PERIOD;
    if (hold === undefined) hold = period * 0.15;
    hold = clamp(hold, 0, period * 0.49);
    var s = TW.loop(t, period) * period, move = (period - 2 * hold) / 2, a = hold / 2;
    if (s < a) return 0;
    if (s < a + move) return TW.smooth((s - a) / move);
    if (s < a + move + hold) return 1;
    if (s < a + 2 * move + hold) return 1 - TW.smooth((s - a - move - hold) / move);
    return 0;
  };
  /* window inside a loop: u is a phase 0..1; rises a..b, stays 1, falls c..d; smooth. */
  TW.win = function (u, a, b, c, d) { return TW.smooth(TW.seg(u, a, b)) * (1 - TW.smooth(TW.seg(u, c, d))); };
  /* the standard open-hold-close curve, shared so the whole hall opens and closes together:
     0 at rest, opening from 6 to 20 percent of the loop, fully open until 50 percent, closed again by 64 percent.
     With the default 12 s loop that is fully open from t = 2.4 s to t = 6 s. */
  TW.open = function (t, period) { return TW.win(TW.loop(t, period), 0.06, 0.20, 0.50, 0.64); };
  /* keyframes: keys = [[u0, v0], [u1, v1], ...] with rising u; smooth between keys, clamped outside.
     For a clean loop the first and last values must be equal. */
  TW.key = function (u, keys) {
    var i, n = keys.length;
    if (u <= keys[0][0]) return keys[0][1];
    for (i = 1; i < n; i++) {
      if (u <= keys[i][0]) return lerp(keys[i - 1][1], keys[i][1], TW.smooth(TW.seg(u, keys[i - 1][0], keys[i][0])));
    }
    return keys[n - 1][1];
  };
  /* move a part group from its rest position (the pivot given to k.part) by an offset in metres, measured along
     the PARENT's axes */
  TW.slide = function (g, dx, dy, dz) {
    var h = g.userData.home;
    g.position.set(h.x + (dx || 0), h.y + (dy || 0), h.z + (dz || 0));
    return g;
  };
  /* rotate a part group about its pivot, radians, starting from its rest rotation. The angles are about the
     part's OWN rest axes (so a link that rests yawed still pitches about its own hinge line), applied in the
     same order as everywhere else in the kit: z, then x, then y. */
  var _tq = new THREE.Quaternion(), _te = new THREE.Euler();
  TW.turn = function (g, rx, ry, rz) {
    _te.set(rx || 0, ry || 0, rz || 0, 'YXZ');
    g.quaternion.copy(g.userData.homeQ).multiply(_tq.setFromEuler(_te));
    return g;
  };

  /* ------------------------------------------------------------------ colours */
  var colorCache = {};
  function parseColor(c) {
    var k, n;
    if (typeof c === 'number') { n = c; k = '#' + n; }
    else {
      k = String(c);
      if (colorCache[k]) return colorCache[k];
      var s = k.charAt(0) === '#' ? k.slice(1) : k;
      if (s.length === 3) s = s.charAt(0) + s.charAt(0) + s.charAt(1) + s.charAt(1) + s.charAt(2) + s.charAt(2);
      n = parseInt(s, 16);
      if (isNaN(n) || s.length !== 6) n = 0xff00ff;      /* loud on purpose: a bad colour string should be seen */
    }
    if (colorCache[k]) return colorCache[k];
    return (colorCache[k] = [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]);
  }
  TW.rgb = parseColor;
  /* mix 2 colours ("#rrggbb") and return "#rrggbb"; u = 0 gives a, u = 1 gives b */
  TW.mix = function (a, b, u) {
    var A = parseColor(a), B = parseColor(b), i, s = '#', v;
    for (i = 0; i < 3; i++) { v = Math.round(lerp(A[i], B[i], u) * 255).toString(16); s += v.length < 2 ? '0' + v : v; }
    return s;
  };

  /* ------------------------------------------------------------------ the 3 shared materials */
  TW.mat = {
    solid: new THREE.MeshLambertMaterial({ vertexColors: true, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    glass: new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }),
    line: new THREE.LineBasicMaterial({ vertexColors: true })
  };

  /* ------------------------------------------------------------------ primitive templates */
  var BOX = (function () {
    /* 6 faces: normal, then 4 corners counter-clockwise seen from outside */
    var F = [
      [[1, 0, 0], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]]],
      [[-1, 0, 0], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]]],
      [[0, 1, 0], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]]],
      [[0, -1, 0], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]],
      [[0, 0, 1], [[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]]],
      [[0, 0, -1], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]]]
    ];
    var P = [], N = [], I = [], E = [], f, j, c;
    for (f = 0; f < 6; f++) {
      for (j = 0; j < 4; j++) { c = F[f][1][j]; P.push(c[0] / 2, c[1] / 2, c[2] / 2); N.push(F[f][0][0], F[f][0][1], F[f][0][2]); }
      I.push(f * 4, f * 4 + 1, f * 4 + 2, f * 4, f * 4 + 2, f * 4 + 3);
    }
    var C = [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1], [-1, 1, -1], [1, 1, -1], [1, 1, 1], [-1, 1, 1]];
    var L = [[0, 1], [1, 2], [2, 3], [3, 0], [4, 5], [5, 6], [6, 7], [7, 4], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (j = 0; j < 12; j++) {
      E.push(C[L[j][0]][0] / 2, C[L[j][0]][1] / 2, C[L[j][0]][2] / 2, C[L[j][1]][0] / 2, C[L[j][1]][1] / 2, C[L[j][1]][2] / 2);
    }
    return { P: P, N: N, I: I, E: E };
  })();

  var _m1 = new THREE.Matrix4(), _m2 = new THREE.Matrix4(), _e1 = new THREE.Euler(), _v1 = new THREE.Vector3();
  var _q1 = new THREE.Quaternion(), _s1 = new THREE.Vector3(1, 1, 1);

  function rotMatrix(rot, x, y, z) {
    /* rot = ry (number) or [rx, ry, rz]; applied in the order z, x, y */
    var rx = 0, ry = 0, rz = 0;
    if (typeof rot === 'number') ry = rot;
    else if (rot) { rx = rot[0] || 0; ry = rot[1] || 0; rz = rot[2] || 0; }
    _e1.set(rx, ry, rz, 'YXZ');
    _q1.setFromEuler(_e1);
    return new THREE.Matrix4().compose(_v1.set(x || 0, y || 0, z || 0), _q1, _s1);
  }

  /* ------------------------------------------------------------------ Part */
  function Buf(alpha) { this.p = []; this.n = []; this.c = []; this.i = []; this.alpha = alpha; }

  function Part(kit, name, pivot, opts) {
    opts = opts || {};
    this.kit = kit || this;
    this.name = name;
    this.children = [];
    this._m = null;
    this._solid = new Buf(false);
    this._glass = new Buf(true);
    this._lp = [];
    this._lc = [];
    var g = this.group = new THREE.Group();
    g.name = name;
    pivot = pivot || [0, 0, 0];
    g.position.set(pivot[0] || 0, pivot[1] || 0, pivot[2] || 0);
    var r = opts.rot || [0, 0, 0];
    if (typeof r === 'number') r = [0, r, 0];
    g.rotation.order = 'YXZ';                        /* the 1 rotation order of the kit: z, then x, then y */
    g.rotation.set(r[0] || 0, r[1] || 0, r[2] || 0);
    g.userData.twPart = name;
    g.userData.home = g.position.clone();
    g.userData.homeQ = g.quaternion.clone();
    if (opts.accessory) g.userData.accessory = true;
  }

  Part.prototype.color = function (c) {
    var kc = this.kit.c;
    if (c === undefined || c === null) return parseColor(kc.body);
    if (typeof c === 'string' && kc[c] !== undefined) return parseColor(kc[c]);
    return parseColor(c);
  };

  /* append one primitive. P, N: flat arrays in the primitive's own frame; I: triangle indices; E: flat line
     end points (2 points per segment); M: Matrix4 from that frame to the part frame, or null. */
  Part.prototype._add = function (P, N, I, E, M, color, o) {
    o = o || {};
    var T = this._m, m = null, i, n, x, y, z, e, base, buf, col, a, ec;
    if (T && M) m = _m2.multiplyMatrices(T, M); else m = T || M || null;
    e = m ? m.elements : null;
    if (!o.wire && I && I.length) {
      buf = o.glass ? this._glass : this._solid;
      col = this.color(color !== undefined && color !== null ? color : (o.glass ? 'glass' : 'body'));
      a = o.glass ? (typeof o.glass === 'number' ? o.glass : TW.GLASS_ALPHA) : 1;
      base = buf.p.length / 3;
      for (i = 0, n = P.length; i < n; i += 3) {
        x = P[i]; y = P[i + 1]; z = P[i + 2];
        if (e) buf.p.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
        else buf.p.push(x, y, z);
        x = N[i]; y = N[i + 1]; z = N[i + 2];
        if (e) buf.n.push(e[0] * x + e[4] * y + e[8] * z, e[1] * x + e[5] * y + e[9] * z, e[2] * x + e[6] * y + e[10] * z);
        else buf.n.push(x, y, z);
        if (buf.alpha) buf.c.push(col[0], col[1], col[2], a); else buf.c.push(col[0], col[1], col[2]);
      }
      for (i = 0, n = I.length; i < n; i++) buf.i.push(base + I[i]);
    }
    if (E && E.length && o.edge !== false) {
      if (o.edge === undefined || o.edge === true) ec = this.color(o.glass ? 'soft' : 'edge');
      else ec = this.color(o.edge);
      for (i = 0, n = E.length; i < n; i += 3) {
        x = E[i]; y = E[i + 1]; z = E[i + 2];
        if (e) this._lp.push(e[0] * x + e[4] * y + e[8] * z + e[12], e[1] * x + e[5] * y + e[9] * z + e[13], e[2] * x + e[6] * y + e[10] * z + e[14]);
        else this._lp.push(x, y, z);
        this._lc.push(ec[0], ec[1], ec[2]);
      }
    }
    return this;
  };

  /* box with its BOTTOM at y, centred on x and z.
     opts: glass (true or an opacity 0..1), edge (true, false, 'soft' or a colour), wire (edges only),
           ry, rx, rz (radians, about the box centre; applied z, then x, then y) */
  Part.prototype.box = function (w, h, d, x, y, z, color, opts) {
    opts = opts || {};
    x = x || 0; y = y || 0; z = z || 0;
    var P = [], E = [], i, n, cy = y + h / 2, R = null, bp = BOX.P, be = BOX.E;
    if (opts.ry || opts.rx || opts.rz) {
      for (i = 0, n = bp.length; i < n; i += 3) P.push(bp[i] * w, bp[i + 1] * h, bp[i + 2] * d);
      for (i = 0, n = be.length; i < n; i += 3) E.push(be[i] * w, be[i + 1] * h, be[i + 2] * d);
      _e1.set(opts.rx || 0, opts.ry || 0, opts.rz || 0, 'YXZ');
      R = _m1.makeRotationFromEuler(_e1).setPosition(x, cy, z);
    } else {
      for (i = 0, n = bp.length; i < n; i += 3) P.push(bp[i] * w + x, bp[i + 1] * h + cy, bp[i + 2] * d + z);
      for (i = 0, n = be.length; i < n; i += 3) E.push(be[i] * w + x, be[i + 1] * h + cy, be[i + 2] * d + z);
    }
    return this._add(P, BOX.N, BOX.I, E, R, color, opts);
  };

  /* cylinder starting at (x, y, z) and extending h along opts.axis ('y' default, 'x' or 'z').
     opts: r2 (far end radius; 0 gives a cone), seg, glass, edge, caps (false leaves both ends open),
           outline (true: 4 hairlines along the sides, placed where the outline of a lying or standing cylinder
           falls in the usual 3/4 view; a number gives that many. Without it a cylinder only has its 2 rim lines) */
  Part.prototype.cyl = function (r, h, x, y, z, color, opts) {
    opts = opts || {};
    var r2 = opts.r2 === undefined ? r : opts.r2, axis = opts.axis || 'y', t;
    x = x || 0; y = y || 0; z = z || 0;
    if (h < 0) { h = -h; if (axis === 'x') x -= h; else if (axis === 'z') z -= h; else y -= h; t = r; r = r2; r2 = t; }
    var rm = Math.max(r, r2);
    var n = opts.seg || (rm < 0.006 ? 6 : rm < 0.02 ? 10 : rm < 0.08 ? 16 : rm < 0.25 ? 24 : 32);
    var P = [], N = [], I = [], E = [], i, a, c, s, sl = (r - r2) / (h || 1), nl = 1 / Math.sqrt(1 + sl * sl), b;
    function put(arr, lx, ly, lz) {                 /* local frame: the cylinder runs along +y */
      if (axis === 'x') arr.push(ly, lz, lx); else if (axis === 'z') arr.push(lz, lx, ly); else arr.push(lx, ly, lz);
    }
    for (i = 0; i <= n; i++) {
      a = i / n * Math.PI * 2; c = Math.cos(a); s = Math.sin(a);
      put(P, r * c, 0, r * s); put(N, c * nl, sl * nl, s * nl);
      put(P, r2 * c, h, r2 * s); put(N, c * nl, sl * nl, s * nl);
    }
    for (i = 0; i < n; i++) { b = i * 2; I.push(b, b + 1, b + 3, b, b + 3, b + 2); }
    if (opts.caps !== false) {
      [[0, r, -1], [h, r2, 1]].forEach(function (cap) {
        if (cap[1] <= 0) return;
        var base = P.length / 3, j;
        put(P, 0, cap[0], 0); put(N, 0, cap[2], 0);
        for (j = 0; j < n; j++) { a = j / n * Math.PI * 2; put(P, cap[1] * Math.cos(a), cap[0], cap[1] * Math.sin(a)); put(N, 0, cap[2], 0); }
        for (j = 0; j < n; j++) {
          if (cap[2] > 0) I.push(base, base + 1 + (j + 1) % n, base + 1 + j); else I.push(base, base + 1 + j, base + 1 + (j + 1) % n);
        }
      });
    }
    [[0, r], [h, r2]].forEach(function (ring) {
      if (ring[1] <= 0) return;
      for (var j = 0; j < n; j++) {
        var a0 = j / n * Math.PI * 2, a1 = (j + 1) / n * Math.PI * 2;
        put(E, ring[1] * Math.cos(a0), ring[0], ring[1] * Math.sin(a0)); put(E, ring[1] * Math.cos(a1), ring[0], ring[1] * Math.sin(a1));
      }
    });
    if (opts.outline && h > 0) {
      var m = opts.outline === true ? 4 : Math.max(1, opts.outline | 0), q, vi;
      for (q = 0; q < m; q++) {
        vi = Math.round(((q + 0.5) / m) * n) % n; a = vi / n * Math.PI * 2;      /* snapped to a vertex of the polygon */
        if (r > 0 || r2 > 0) { put(E, r * Math.cos(a), 0, r * Math.sin(a)); put(E, r2 * Math.cos(a), h, r2 * Math.sin(a)); }
      }
    }
    return this._add(P, N, I, E, _m1.makeTranslation(x, y, z), color, opts);
  };

  /* extrude a 2D polygon profile [[u, v], ...] along opts.axis (a repeated point is dropped):
       'x' (default): u = z, v = y, centred on x, length len
       'z':           u = x, v = y, centred on z, length len
       'y':           u = x, v = z, bottom at y, height len
     The profile is offset by (x, y, z). opts: glass, edge, smooth (joints flatter than TW.SMOOTH_DEG are shaded
     smooth and get no lateral edge line; sharper joints keep theirs), caps (false leaves the ends open) */
  Part.prototype.ext = function (profile, len, x, y, z, color, opts) {
    opts = opts || {};
    x = x || 0; y = y || 0; z = z || 0;
    var axis = opts.axis || 'x', n, pts = [], i, j, area = 0, clean = [];
    /* a repeated point (often the first point given again at the end) would make an edge of length 0 */
    for (i = 0; i < profile.length; i++) {
      j = clean.length ? clean[clean.length - 1] : null;
      if (!j || Math.abs(j[0] - profile[i][0]) + Math.abs(j[1] - profile[i][1]) > 1e-7) clean.push(profile[i]);
    }
    while (clean.length > 1 && Math.abs(clean[0][0] - clean[clean.length - 1][0]) + Math.abs(clean[0][1] - clean[clean.length - 1][1]) <= 1e-7) clean.pop();
    profile = clean; n = profile.length;
    if (n < 3) return this;
    for (i = 0; i < n; i++) { j = (i + 1) % n; area += profile[i][0] * profile[j][1] - profile[j][0] * profile[i][1]; }
    for (i = 0; i < n; i++) pts.push(area >= 0 ? profile[i] : profile[n - 1 - i]);
    var w0 = axis === 'y' ? 0 : -len / 2, w1 = axis === 'y' ? len : len / 2;
    var flip = axis !== 'z';                          /* these 2 mappings mirror, so the winding is swapped */
    var P = [], N = [], I = [], E = [];
    function put(arr, u, v, w) {
      if (axis === 'x') arr.push(w, v, u); else if (axis === 'z') arr.push(u, v, w); else arr.push(u, w, v);
    }
    function tri(a, b, c) { if (flip) I.push(a, c, b); else I.push(a, b, c); }
    var en = [], sharp = [], cosT = Math.cos(TW.SMOOTH_DEG * Math.PI / 180), du, dv, l, k, na, nb, base, p, q, a, b;
    for (i = 0; i < n; i++) {
      p = pts[i]; q = pts[(i + 1) % n]; du = q[0] - p[0]; dv = q[1] - p[1]; l = Math.sqrt(du * du + dv * dv) || 1;
      en.push([dv / l, -du / l]);
    }
    for (i = 0; i < n; i++) {
      k = (i + n - 1) % n;
      sharp.push(!opts.smooth || (en[k][0] * en[i][0] + en[k][1] * en[i][1]) < cosT);
    }
    function vn(i) {                                  /* the 2 normals used at vertex i: for the edge before and after */
      var k = (i + n - 1) % n, sx, sy, sl;
      if (sharp[i]) return [en[k], en[i]];
      sx = en[k][0] + en[i][0]; sy = en[k][1] + en[i][1]; sl = Math.sqrt(sx * sx + sy * sy) || 1;
      return [[sx / sl, sy / sl], [sx / sl, sy / sl]];
    }
    for (i = 0; i < n; i++) {
      j = (i + 1) % n; p = pts[i]; q = pts[j]; na = vn(i)[1]; nb = vn(j)[0]; base = P.length / 3;
      put(P, p[0], p[1], w0); put(N, na[0], na[1], 0);
      put(P, q[0], q[1], w0); put(N, nb[0], nb[1], 0);
      put(P, q[0], q[1], w1); put(N, nb[0], nb[1], 0);
      put(P, p[0], p[1], w1); put(N, na[0], na[1], 0);
      tri(base, base + 1, base + 2); tri(base, base + 2, base + 3);
      put(E, p[0], p[1], w0); put(E, q[0], q[1], w0);
      put(E, p[0], p[1], w1); put(E, q[0], q[1], w1);
      if (sharp[i]) { put(E, p[0], p[1], w0); put(E, p[0], p[1], w1); }
    }
    if (opts.caps !== false) {
      var contour = pts.map(function (p) { return new THREE.Vector2(p[0], p[1]); });
      var faces = THREE.ShapeUtils.triangulateShape(contour, []);
      [[w0, -1], [w1, 1]].forEach(function (cap) {
        base = P.length / 3;
        for (i = 0; i < n; i++) { put(P, pts[i][0], pts[i][1], cap[0]); put(N, 0, 0, cap[1]); }
        faces.forEach(function (f) {
          a = pts[f[0]]; b = pts[f[1]]; var c = pts[f[2]];
          var ccw = ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])) > 0;
          if (ccw === (cap[1] > 0)) tri(base + f[0], base + f[1], base + f[2]); else tri(base + f[0], base + f[2], base + f[1]);
        });
      });
    }
    return this._add(P, N, I, E, _m1.makeTranslation(x, y, z), color, opts);
  };

  /* hairlines only: a polyline through points [[x, y, z], ...]. opts: closed, color handled by the 2nd argument */
  Part.prototype.line = function (points, color, opts) {
    opts = opts || {};
    var E = [], i, n = points.length, a, b, last = opts.closed ? n : n - 1;
    for (i = 0; i < last; i++) { a = points[i]; b = points[(i + 1) % n]; E.push(a[0], a[1], a[2], b[0], b[1], b[2]); }
    return this._add(null, null, null, E, null, null, { edge: color === undefined || color === null ? 'soft' : color });
  };

  /* draw a sub-assembly in a moved and turned frame. pos = [x, y, z]; rot = ry (radians) or [rx, ry, rz].
     Everything emitted inside fn (on this part) is placed in that frame. Calls nest. */
  Part.prototype.at = function (pos, rot, fn) {
    var prev = this._m, m = rotMatrix(rot, pos[0], pos[1], pos[2]);
    this._m = prev ? prev.clone().multiply(m) : m;
    try { fn.call(this, this); } finally { this._m = prev; }
    return this;
  };

  /* child part. pivot = [px, py, pz] in this part's coordinates: the point the child slides from or turns about.
     The child's primitives use coordinates relative to that pivot. Called inside at(), the pivot and the rest
     rotation are placed in that frame (6 doors around a carousel: at() in a loop, 1 part per turn).
     opts: rot ([rx, ry, rz] rest rotation), accessory (true: a separately sold module that stands outside the
     published envelope, for example a stacker; left out of the size check) */
  Part.prototype.part = function (name, pivot, opts) {
    var kit = this.kit;
    if (!name || kit.partsByName[name]) throw new Error('TW: part name "' + name + '" is missing or used twice in ' + kit.id);
    var p = new Part(kit, name, pivot, opts), g = p.group;
    if (this._m) {
      /* made inside at(): the pivot and the rest rotation live in that frame, like everything else drawn there */
      g.position.applyMatrix4(this._m);
      g.quaternion.premultiply(_q1.setFromRotationMatrix(this._m));
      g.userData.home.copy(g.position);
      g.userData.homeQ.copy(g.quaternion);
    }
    if (this.group.userData.accessory) p.group.userData.accessory = true;
    kit.partsByName[name] = p;
    this.children.push(p);
    this.group.add(p.group);
    return p;
  };

  function bakePart(part, stats) {
    var g = part.group, geo, mesh, b;
    [['_solid', 'solid'], ['_glass', 'glass']].forEach(function (kind) {
      b = part[kind[0]];
      if (!b.i.length) return;
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(b.p), 3));
      geo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(b.n), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(b.c), b.alpha ? 4 : 3));
      geo.setIndex(new THREE.BufferAttribute(b.p.length / 3 > 65535 ? new Uint32Array(b.i) : new Uint16Array(b.i), 1));
      geo.computeBoundingBox(); geo.computeBoundingSphere();
      mesh = new THREE.Mesh(geo, TW.mat[kind[1]]);
      mesh.userData.tw = kind[1];
      if (kind[1] === 'glass') mesh.renderOrder = 2;
      mesh.matrixAutoUpdate = false;
      g.add(mesh);
      stats.tris += b.i.length / 3;
    });
    if (part._lp.length) {
      geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(part._lp), 3));
      geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(part._lc), 3));
      geo.computeBoundingBox(); geo.computeBoundingSphere();
      mesh = new THREE.LineSegments(geo, TW.mat.line);
      mesh.userData.tw = 'line';
      mesh.renderOrder = 1;
      mesh.matrixAutoUpdate = false;
      g.add(mesh);
      stats.segs += part._lp.length / 6;
    }
    part._solid = part._glass = part._lp = part._lc = null;
    part.children.forEach(function (c) { bakePart(c, stats); });
  }

  /* ------------------------------------------------------------------ measuring */
  var _box = new THREE.Box3(), _mat = new THREE.Matrix4(), _inv = new THREE.Matrix4(), _vv = new THREE.Vector3();
  function isAccessory(o, root) {
    while (o && o !== root) { if (o.userData && o.userData.accessory) return true; o = o.parent; }
    return false;
  }
  /* bounding box of a built instrument in its own coordinates, in the pose it is in now.
     core = true leaves out accessory parts. Returns a THREE.Box3 (empty if there is no geometry). */
  TW.bounds = function (root, core) {
    var out = new THREE.Box3(), pos, i, n, e, rotated;
    root.updateMatrixWorld(true);
    _inv.copy(root.matrixWorld).invert();
    root.traverse(function (o) {
      if (!o.userData || !o.userData.tw || !o.geometry) return;
      if (core && isAccessory(o, root)) return;
      _mat.multiplyMatrices(_inv, o.matrixWorld);
      e = _mat.elements;
      rotated = Math.abs(e[1]) + Math.abs(e[2]) + Math.abs(e[4]) + Math.abs(e[6]) + Math.abs(e[8]) + Math.abs(e[9]) > 1e-9;
      if (!rotated) { _box.copy(o.geometry.boundingBox).applyMatrix4(_mat); out.union(_box); return; }
      pos = o.geometry.attributes.position;
      for (i = 0, n = pos.count; i < n; i++) { _vv.fromBufferAttribute(pos, i).applyMatrix4(_mat); out.expandByPoint(_vv); }
    });
    return out;
  };
  function boxInfo(b) {
    if (b.isEmpty()) return { w: 0, d: 0, h: 0, min: [0, 0, 0], max: [0, 0, 0] };
    return { w: b.max.x - b.min.x, d: b.max.z - b.min.z, h: b.max.y - b.min.y,
      min: [b.min.x, b.min.y, b.min.z], max: [b.max.x, b.max.y, b.max.z] };
  }
  /* the space the instrument sweeps over 1 loop (doors open, drawers out), for layout and framing.
     Cached in root.userData.reach = { w, d, h, min, max }. */
  TW.envelope = function (root, samples) {
    var ud = root.userData, out, i, n = samples || 24, t0 = ud.t || 0;
    if (ud.reach) return ud.reach;
    if (!ud.animate) { ud.reach = boxInfo(TW.bounds(root)); return ud.reach; }
    out = new THREE.Box3();
    for (i = 0; i < n && ud.animate; i++) { ud.animate(TW.PERIOD * i / n); out.union(TW.bounds(root)); }
    if (ud.animate) ud.animate(t0);
    ud.reach = boxInfo(out.isEmpty() ? TW.bounds(root) : out);
    return ud.reach;
  };

  /* free the GPU buffers of a built instrument that will not be drawn again. The 3 shared materials are never
     freed. The viewer calls this from viewer.remove(root). */
  TW.dispose = function (root) {
    if (!root || !root.userData || root.userData.disposed) return;
    root.traverse(function (o) { if (o.userData && o.userData.tw && o.geometry) o.geometry.dispose(); });
    root.userData.disposed = true;
    root.userData.animate = null;
  };

  /* ------------------------------------------------------------------ begin / done / build */
  function fillDefaults(spec, arch) {
    var f = {}, doc = TW.doc[arch], k, src = spec.features || {};
    if (doc && doc.features) for (k in doc.features) if (doc.features[k] && doc.features[k]['default'] !== undefined) f[k] = doc.features[k]['default'];
    for (k in src) if (src[k] !== undefined && src[k] !== null) f[k] = src[k];
    return f;
  }

  /* start an instrument. Returns the root part k with:
     k.w, k.d, k.h (metres, from spec.dims_mm), k.c (colours with defaults filled), k.f (features with the
     archetype's documented defaults filled), k.spec, k.mm(v) = v / 1000. */
  TW.begin = function (spec, archName) {
    spec = spec || {};
    var name = archName || TW._current || spec.archetype || 'generic_box';
    var k = new Part(null, 'root', [0, 0, 0]);
    var dm = spec.dims_mm || {}, key;
    k.kit = k;
    k.id = spec.twin_id || '(no twin_id)';
    k.spec = spec;
    k.archetype = name;
    k.partsByName = {};
    k.problems = [];
    if (!(dm.w > 0 && dm.d > 0 && dm.h > 0)) k.problems.push('dims_mm is missing or not positive; drew 500 x 500 x 500 mm');
    k.w = (dm.w > 0 ? dm.w : 500) / 1000;
    k.d = (dm.d > 0 ? dm.d : 500) / 1000;
    k.h = (dm.h > 0 ? dm.h : 500) / 1000;
    k.c = {};
    for (key in TW.palette) k.c[key] = TW.palette[key];
    if (spec.colors) for (key in spec.colors) if (spec.colors[key]) k.c[key] = spec.colors[key];
    k.f = fillDefaults(spec, name);
    k.group.name = k.id;
    k.done = done;
    return k;
  };
  TW.mm = function (v) { return v / 1000; };

  /* finish an instrument: bake every part, measure it, return the root THREE.Group.
     o.animate = function (t, parts, k): t in seconds; parts = { name: THREE.Group }. Before every call the kit puts
     all parts back in their rest pose, so the function only has to say what is different at time t.
     Every instrument shares the 1 loop of TW.PERIOD = 12 s, so the hall opens and closes together: there is no
     per-instrument period. If animate throws, the instrument goes back to its rest pose, stops moving and
     records the message in root.userData.error; the rest of the hall keeps playing. */
  function done(o) {
    o = o || {};
    var k = this, root = k.group, stats = { tris: 0, segs: 0 }, parts = {}, name, list = [], fn = o.animate || null;
    bakePart(k, stats);
    for (name in k.partsByName) { parts[name] = k.partsByName[name].group; list.push(parts[name]); }
    function rest() {
      for (var i = 0; i < list.length; i++) {
        var g = list[i], h = g.userData.home;
        g.position.set(h.x, h.y, h.z); g.quaternion.copy(g.userData.homeQ); g.scale.set(1, 1, 1); g.visible = true;
      }
    }
    if (o.period && o.period !== TW.PERIOD) k.problems.push('done({period: ' + o.period + '}) is not supported: every instrument shares the ' + TW.PERIOD + ' s loop');
    var ud = root.userData = {
      spec: k.spec, twin_id: k.id, archetype: k.archetype, parts: parts,
      period: TW.PERIOD, t: 0, tris: stats.tris, segs: stats.segs, problems: k.problems,
      animate: fn ? function (t) {
        rest();
        try { fn(t, parts, k); }
        catch (e) {
          ud.error = ud.error || ('animate threw at t = ' + t + ' s: ' + String(e && e.message || e));
          ud.animate = null;
          rest();
        }
        ud.t = t;
      } : null
    };
    if (ud.animate) ud.animate(0);
    var all = boxInfo(TW.bounds(root)), core = boxInfo(TW.bounds(root, true));
    ud.size = { w: all.w, d: all.d, h: all.h };
    ud.bounds = { min: all.min, max: all.max };
    ud.core = core;
    k.children = null;
    return root;
  }

  /* build one instrument from its spec. Unknown archetypes, and archetypes that throw, fall back to generic_box;
     root.userData.fallback and root.userData.error record that. */
  TW.build = function (spec) {
    spec = spec || {};
    var want = spec.archetype, name = (want && TW.arch[want]) ? want : 'generic_box', root, err = null;
    if (!TW.arch[name]) throw new Error('TW: no archetype "' + name + '" and no generic_box loaded');
    try { TW._current = name; root = TW.arch[name](spec); }
    catch (e) {
      err = String(e && e.message || e);
      if (name === 'generic_box') { TW._current = null; throw e; }
      TW._current = 'generic_box'; root = TW.arch.generic_box(spec); name = 'generic_box';
    }
    TW._current = null;
    if (!root || !root.userData || !root.userData.parts) throw new Error('TW: archetype "' + name + '" did not return k.done()');
    root.userData.archetype = name;
    if (name !== want) root.userData.fallback = true;
    if (err) root.userData.error = err;
    return root;
  };

  /* ------------------------------------------------------------------ check */
  function r4(v) { return Math.round(v * 10000) / 10000; }
  function mm1(v) { return Math.round(v * 10000) / 10; }
  /* compare a built instrument with its spec */
  TW.check = function (root) {
    var ud = root.userData, spec = ud.spec || {}, dm = spec.dims_mm || {}, problems = (ud.problems || []).slice(), notes = [];
    var t0 = ud.t || 0, period = TW.PERIOD, name, g, i, b, moved = false, low = 0, lowAt = 0, hadAnimate = !!ud.animate;
    if (ud.animate) ud.animate(0);
    var core = boxInfo(TW.bounds(root, true)), all = boxInfo(TW.bounds(root));
    var want = { w: dm.w || 0, d: dm.d || 0, h: dm.h || 0 };
    var got = { w: mm1(core.w), d: mm1(core.d), h: mm1(core.h) };
    var maxErr = 0;
    ['w', 'd', 'h'].forEach(function (a) {
      if (!(want[a] > 0)) return;
      var e = Math.abs(got[a] - want[a]) / want[a];
      if (e > maxErr) maxErr = e;
      if (e > 0.02) problems.push('size ' + a + ': built ' + got[a] + ' mm, spec ' + want[a] + ' mm (' + (e * 100).toFixed(1) + ' percent off)');
    });
    if (ud.fallback) notes.push('archetype "' + spec.archetype + '" is not loaded: drawn as generic_box');
    /* notes on the spec itself: where the dimensions come from, and loud colours */
    if (spec.dims_status !== 'published' && spec.dims_status !== 'estimated') notes.push('dims_status should be "published" or "estimated"');
    else if (spec.dims_status === 'published' && !spec.dims_source_url) notes.push('dims_status is "published" but dims_source_url is missing');
    if (spec.colors) Object.keys(spec.colors).forEach(function (key) {
      var c = parseColor(spec.colors[key]), mx = Math.max(c[0], c[1], c[2]), mn = Math.min(c[0], c[1], c[2]);
      if (mx > 0 && (mx - mn) / mx > 0.55) notes.push('colour "' + key + '" (' + spec.colors[key] + ') is saturated; use a muted tone');
    });
    if (ud.error && ud.fallback) problems.push('archetype "' + spec.archetype + '" threw: ' + ud.error);
    if (Math.abs(core.min[1]) > 0.001) problems.push('lowest point is at y = ' + mm1(core.min[1]) + ' mm, not on the floor');
    if (Math.abs(core.min[0] + core.max[0]) / 2 > Math.max(0.002, core.w * 0.01) || Math.abs(core.min[2] + core.max[2]) / 2 > Math.max(0.002, core.d * 0.01)) {
      problems.push('footprint is not centred on the origin: centre x ' + mm1((core.min[0] + core.max[0]) / 2) + ' mm, z ' + mm1((core.min[2] + core.max[2]) / 2) + ' mm');
    }
    if (ud.tris > TW.MAX_TRIS) problems.push('too many triangles: ' + ud.tris + ' (limit ' + TW.MAX_TRIS + ')');
    root.traverse(function (o) {
      if (!o.userData || !o.userData.tw) return;
      var a = o.geometry.attributes.position.array;
      for (var j = 0; j < a.length; j++) if (a[j] !== a[j]) { problems.push('geometry contains NaN in part "' + (o.parent && o.parent.name) + '"'); return; }
    });
    /* animation: must return to the rest pose after 1 period, must move something, must stay above the floor */
    if (ud.animate) {
      var restPose = {}, samples = 48, reach = new THREE.Box3(), badPart = {};
      var pose = function (g) { return [g.position.x, g.position.y, g.position.z, g.quaternion.x, g.quaternion.y, g.quaternion.z, g.quaternion.w, g.scale.x, g.scale.y, g.scale.z]; };
      var differs = function (a, c, tol) { var s = 0, j; for (j = 0; j < 7; j++) s += Math.abs(a[j] - c[j]); return s > tol; };
      for (name in ud.parts) restPose[name] = pose(ud.parts[name]);
      for (i = 1; i < samples && ud.animate; i++) {
        ud.animate(period * i / samples);
        for (name in ud.parts) {
          b = pose(ud.parts[name]);
          if (differs(b, restPose[name], 1e-5)) moved = true;
          if (!badPart[name] && !b.every(isFinite)) {
            badPart[name] = 1;
            problems.push('part "' + name + '" has a NaN or infinite position, rotation or scale at t = ' + r4(period * i / samples) + ' s');
          }
        }
        b = TW.bounds(root); reach.union(b);
        if (b.min.y < low) { low = b.min.y; lowAt = period * i / samples; }
      }
      if (low < -0.002) problems.push('a moving part goes below the floor (y = ' + mm1(low) + ' mm at t = ' + r4(lowAt) + ' s)');
      if (ud.animate) ud.animate(period);
      if (ud.animate) {
        for (name in ud.parts) {
          if (!badPart[name] && differs(pose(ud.parts[name]), restPose[name], 1e-4)) {
            problems.push('animation does not loop: part "' + name + '" is not back at rest at t = ' + period + ' s');
          }
        }
        if (!moved) notes.push('animate() never moves a part');
        ud.animate(t0);
        ud.reach = boxInfo(reach.union(TW.bounds(root)));
      }
    }
    if (ud.error && !ud.fallback) problems.push(ud.error + ' (the instrument now stands still)');
    if (!hadAnimate && !ud.error) notes.push('no animation');
    var reachInfo = ud.reach || all;
    return {
      twin_id: ud.twin_id, archetype: ud.archetype,
      want: want, got: got, max_rel_error: r4(maxErr),
      with_accessories: { w: mm1(all.w), d: mm1(all.d), h: mm1(all.h) },
      reach: { w: mm1(reachInfo.w), d: mm1(reachInfo.d), h: mm1(reachInfo.h) },
      tris: ud.tris, segs: ud.segs,
      parts: Object.keys(ud.parts), problems: problems, notes: notes
    };
  };

  /* ------------------------------------------------------------------ profiles for ext() */
  /* rounded rectangle, w wide (centred on u = 0), h tall (v from 0 to h).
     r = one radius or [top-left, top-right, bottom-right, bottom-left] where "right" is +u. n = points per corner. */
  TW.rrect = function (w, h, r, n) {
    var R = typeof r === 'number' ? [r, r, r, r] : (r || [0, 0, 0, 0]), pts = [], i, a, m = Math.min(w, h) / 2;
    n = n || 4;
    function corner(cx, cy, rad, a0) {
      if (rad <= 0) { pts.push([cx, cy]); return; }
      for (i = 0; i <= n; i++) { a = a0 + (i / n) * Math.PI / 2; pts.push([cx + rad * Math.cos(a), cy + rad * Math.sin(a)]); }
    }
    R = R.map(function (v) { return Math.min(v || 0, m); });
    /* counter-clockwise from the bottom-right corner */
    if (R[2] > 0) corner(w / 2 - R[2], R[2], R[2], -Math.PI / 2); else pts.push([w / 2, 0]);
    if (R[1] > 0) corner(w / 2 - R[1], h - R[1], R[1], 0); else pts.push([w / 2, h]);
    if (R[0] > 0) corner(-w / 2 + R[0], h - R[0], R[0], Math.PI / 2); else pts.push([-w / 2, h]);
    if (R[3] > 0) corner(-w / 2 + R[3], R[3], R[3], Math.PI); else pts.push([-w / 2, 0]);
    return pts;
  };
  /* side profile of an enclosure d deep and h tall (u = z from -d/2 at the back to +d/2 at the front, v = y from
     0 to h) whose top front corner is cut by a slope: the front wall is `front_h` tall, then the face leans
     back by `run` to the full height. */
  TW.hood = function (d, h, front_h, run) {
    front_h = clamp(front_h, 0, h); run = clamp(run, 0, d);
    var p = [[-d / 2, 0], [d / 2, 0], [d / 2, front_h]];
    if (run > 0 && front_h < h) p.push([d / 2 - run, h]); else if (front_h < h) p.push([d / 2, h]);
    p.push([-d / 2, h]);
    return p;
  };

  /* ------------------------------------------------------------------ labware and fittings */
  var FACE = { front: [0, 0, 0], back: [0, Math.PI, 0], right: [0, Math.PI / 2, 0], left: [0, -Math.PI / 2, 0], top: [-Math.PI / 2, 0, 0] };
  function faceRot(o) {
    var f = FACE[(o && o.face) || 'front'] || FACE.front;
    return [f[0] - ((o && o.tilt) || 0), f[1], f[2]];
  }

  /* hairline grid on a horizontal rectangle w x d centred on (x, z) at height y: nx by nz cells */
  TW.grid = function (p, w, d, x, y, z, nx, nz, color) {
    var i, u;
    for (i = 0; i <= nx; i++) { u = x - w / 2 + w * i / nx; p.line([[u, y, z - d / 2], [u, y, z + d / 2]], color); }
    for (i = 0; i <= nz; i++) { u = z - d / 2 + d * i / nz; p.line([[x - w / 2, y, u], [x + w / 2, y, u]], color); }
    return p;
  };

  /* SBS microplate, 127.76 x 85.48 mm, long side along x, bottom centre at (x, y, z). Returns its height.
     opts: tall (deep-well, 44 mm), h (metres), lid, color, ry, wells (96 default, 384, 1536, 0 = no grid) */
  TW.plate = function (p, x, y, z, o) {
    o = o || {};
    var S = TW.SBS, h = o.h || (o.tall ? 0.044 : S.h), wells = o.wells === undefined ? 96 : o.wells;
    var nx = wells >= 1536 ? 24 : wells >= 384 ? 24 : 12, nz = wells >= 1536 ? 16 : wells >= 384 ? 16 : 8;
    p.at([x, y, z], o.ry || 0, function () {
      p.box(S.w, h, S.d, 0, 0, 0, o.color || 'plate', { edge: o.edge === undefined ? 'soft' : o.edge });
      if (wells) TW.grid(p, 0.108, 0.072, 0, h, 0, nx, nz, 'soft');
      if (o.lid) p.box(S.w + 0.002, 0.006, S.d + 0.002, 0, h - 0.003, 0, 'glass', { glass: 0.35 });
    });
    return h + (o.lid ? 0.003 : 0);
  };

  /* a stack of n plates drawn as 1 box with a hairline per plate. Returns the stack height.
     opts: pitch (metres per plate, default 0.0144), color, ry */
  TW.stack = function (p, x, y, z, n, o) {
    o = o || {};
    var S = TW.SBS, pitch = o.pitch || S.h, h = n * pitch, i, yy;
    if (n <= 0) return 0;
    p.at([x, y, z], o.ry || 0, function () {
      p.box(S.w, h, S.d, 0, 0, 0, o.color || 'plate', { edge: 'soft' });
      for (i = 1; i < n; i++) {
        yy = i * pitch;
        p.line([[-S.w / 2, yy, -S.d / 2], [-S.w / 2, yy, S.d / 2], [S.w / 2, yy, S.d / 2], [S.w / 2, yy, -S.d / 2]], 'soft', { closed: true });
      }
    });
    return h;
  };

  /* tip rack on the SBS footprint: a base, a translucent body with the tips as hairlines, and a top plate.
     Returns its height. opts: h (default 0.065), color, ry */
  TW.tiprack = function (p, x, y, z, o) {
    o = o || {};
    var S = TW.SBS, h = o.h || 0.065, col = o.color || 'tip', i, j, tx, tz, hb = Math.min(0.012, h * 0.2);
    p.at([x, y, z], o.ry || 0, function () {
      p.box(S.w, hb, S.d, 0, 0, 0, col, { edge: 'soft' });
      p.box(S.w - 0.004, h - hb - 0.004, S.d - 0.004, 0, hb, 0, col, { glass: 0.3, edge: false });
      p.box(S.w, 0.004, S.d, 0, h - 0.004, 0, col, { edge: 'soft' });
      for (i = 0; i < 12; i++) for (j = 0; j < 8; j++) {
        tx = (i - 5.5) * 0.009; tz = (j - 3.5) * 0.009;
        p.line([[tx, hb + 0.004, tz], [tx, h + 0.003, tz]], 'soft');
      }
    });
    return h;
  };

  /* reagent trough or reservoir: a translucent tub with liquid in it. Returns its height.
     opts: w, d, h (default SBS footprint, 0.040 tall), fill (0..1, default 0.6), color (liquid), n (channels along x), ry */
  TW.trough = function (p, x, y, z, o) {
    o = o || {};
    var w = o.w || TW.SBS.w, d = o.d || TW.SBS.d, h = o.h || 0.040, fill = o.fill === undefined ? 0.6 : o.fill, n = o.n || 1, i, u;
    p.at([x, y, z], o.ry || 0, function () {
      p.box(w, 0.003, d, 0, 0, 0, 'plate', { edge: false });
      if (fill > 0) p.box(w - 0.006, (h - 0.004) * fill, d - 0.006, 0, 0.003, 0, o.color || 'liquid', { glass: 0.55, edge: false });
      p.box(w, h, d, 0, 0, 0, 'glass', { glass: 0.2 });
      for (i = 1; i < n; i++) { u = -w / 2 + w * i / n; p.line([[u, h, -d / 2], [u, h, d / 2]], 'soft'); p.line([[u, 0, d / 2], [u, h, d / 2]], 'soft'); }
    });
    return h;
  };

  /* tube rack: a low block with a grid of tubes standing in it. Returns the height to the tube tops.
     opts: w, d (default SBS footprint), h (rack block, default 0.03), nx, nz (default 6 x 4), tube_r, tube_h
     (height above the block, default 0.03), color, cap (colour of the tube tops), ry */
  TW.tuberack = function (p, x, y, z, o) {
    o = o || {};
    var w = o.w || TW.SBS.w, d = o.d || TW.SBS.d, h = o.h || 0.03, nx = o.nx || 6, nz = o.nz || 4, i, j, tx, tz;
    var r = o.tube_r || Math.min(w / nx, d / nz) * 0.32, th = o.tube_h === undefined ? 0.03 : o.tube_h;
    p.at([x, y, z], o.ry || 0, function () {
      p.box(w, h, d, 0, 0, 0, o.color || 'body2', { edge: 'soft' });
      for (i = 0; i < nx; i++) for (j = 0; j < nz; j++) {
        tx = (i - (nx - 1) / 2) * (w / nx); tz = (j - (nz - 1) / 2) * (d / nz);
        p.cyl(r, th, tx, h, tz, o.cap || 'plate', { seg: 6, edge: 'soft' });
      }
    });
    return h + th;
  };

  /* 4 feet under a w x d footprint. Returns the foot height: start the body at that y.
     opts: h (default 0.012), r (default 0.018), inset (default 0.05), color */
  TW.feet = function (p, w, d, o) {
    o = o || {};
    var h = o.h || 0.012, r = o.r || 0.018, ins = o.inset === undefined ? 0.05 : o.inset;
    var fx = Math.max(r, w / 2 - ins), fz = Math.max(r, d / 2 - ins);
    [-1, 1].forEach(function (a) { [-1, 1].forEach(function (b) {
      p.cyl(r, h, a * fx, 0, b * fz, o.color || 'rubber', { seg: 10, edge: false });
    }); });
    return h;
  };

  /* dark flat display panel, w x h, on a face. (x, y, z) = the centre of the panel's bottom edge, on the surface.
     opts: face ('front' default, 'back', 'left', 'right', 'top'), tilt (radians, leaning back), t (thickness,
     default 0.003), color, bezel (a colour: a frame 4 mm wider all round behind the panel; default none) */
  TW.screen = function (p, w, h, x, y, z, o) {
    o = o || {};
    var t = o.t || 0.003, m = Math.min(w, h) * 0.07, bz = 0.004;
    p.at([x, y, z], faceRot(o), function () {
      if (o.bezel) p.box(w + 2 * bz, h + 2 * bz, t * 0.6, 0, -bz, t * 0.3, o.bezel, { edge: 'soft' });
      p.box(w, h, t, 0, 0, t / 2, o.color || 'screen', { edge: 'soft' });
      p.line([[-w / 2 + m, m, t], [w / 2 - m, m, t], [w / 2 - m, h - m, t], [-w / 2 + m, h - m, t]], 'edge', { closed: true });
    });
    return p;
  };

  /* a few hairline slots filling a w x h rectangle on a face. (x, y, z) = centre of the rectangle's bottom edge.
     opts: face, n (number of slots, default 5), vertical (true: upright slots), color */
  TW.vent = function (p, w, h, x, y, z, o) {
    o = o || {};
    var n = o.n || 5, i, u, e = 0;
    p.at([x, y, z], faceRot(o), function () {
      for (i = 0; i < n; i++) {
        if (o.vertical) { u = -w / 2 + w * (i + 0.5) / n; p.line([[u, 0, e], [u, h, e]], o.color || 'soft'); }
        else { u = h * (i + 0.5) / n; p.line([[-w / 2, u, e], [w / 2, u, e]], o.color || 'soft'); }
      }
    });
    return p;
  };

  /* thin accent light strip, w long, on a face. (x, y, z) = centre of its bottom edge, on the surface.
     opts: face, h (default 0.004), t (default 0.0015), vertical, color (default accent) */
  TW.statusbar = function (p, w, x, y, z, o) {
    o = o || {};
    var h = o.h || 0.004, t = o.t || 0.0015;
    p.at([x, y, z], faceRot(o), function () {
      if (o.vertical) p.box(h, w, t, 0, 0, t / 2, o.color || 'accent', { edge: false });
      else p.box(w, h, t, 0, 0, t / 2, o.color || 'accent', { edge: false });
    });
    return p;
  };

  /* bar handle, len long, standing off a face. (x, y, z) = centre of the bar's foot line on the surface.
     opts: face, vertical, off (stand-off, default 0.03), r (bar thickness, default 0.012), color */
  TW.handle = function (p, len, x, y, z, o) {
    o = o || {};
    var off = o.off || 0.03, r = o.r || 0.012, col = o.color || 'metal';
    p.at([x, y, z], faceRot(o), function () {
      if (o.vertical) {
        p.box(r, len, r, 0, 0, off - r / 2, col, { edge: 'soft' });
        p.box(r, r, off - r, 0, r, (off - r) / 2, col, { edge: false });
        p.box(r, r, off - r, 0, len - 2 * r, (off - r) / 2, col, { edge: false });
      } else {
        p.box(len, r, r, 0, 0, off - r / 2, col, { edge: 'soft' });
        p.box(r, r, off - r, -len / 2 + 1.5 * r, 0, (off - r) / 2, col, { edge: false });
        p.box(r, r, off - r, len / 2 - 1.5 * r, 0, (off - r) / 2, col, { edge: false });
      }
    });
    return p;
  };

  /* bottle: a translucent cylinder with liquid, a neck and a cap. Bottom centre at (x, y, z). Returns its height.
     opts: fill (0..1), color (liquid), cap (colour) */
  TW.bottle = function (p, r, h, x, y, z, o) {
    o = o || {};
    var fill = o.fill === undefined ? 0.6 : o.fill, hb = h * 0.78;
    if (fill > 0) p.cyl(r * 0.9, hb * fill, x, y + 0.002, z, o.color || 'liquid', { glass: 0.55, edge: false, seg: 12 });
    p.cyl(r, hb, x, y, z, 'glass', { glass: 0.22, seg: 12 });
    p.cyl(r * 0.45, h * 0.1, x, y + hb, z, 'glass', { glass: 0.22, seg: 10, edge: false });
    p.cyl(r * 0.52, h * 0.12, x, y + hb + h * 0.1, z, o.cap || 'dark', { seg: 10, edge: 'soft' });
    return h;
  };

  /* OSLAB: the loader for the author's harness pages (TW.loadSpecs, TW.loadArch, TW.fileUrl, TW.loadScripts, TW.boot
     and TW.query) was removed here. The report never calls it, and it could load scripts and files named in the
     page address. See docs/security/SECURITY_REMEDIATION_LOG.md, R-1. */
  /* "450 x 510 x 470 mm" from a spec */
  TW.dimsText = function (spec) {
    var m = (spec && spec.dims_mm) || {};
    return (m.w || '?') + ' x ' + (m.d || '?') + ' x ' + (m.h || '?') + ' mm';
  };
})(this);

/* ---- view ---- */
/* view.js - TW.Viewer: a white room for the drawn instrument models built by kit.js.
   White background, a hemisphere light plus 1 directional light, a faint contact shadow under each instrument
   (a soft gradient patch, no shadow maps; all of them are drawn in 1 call), an optional hairline floor grid, and
   orbit controls written here: drag = rotate, wheel or pinch = zoom, shift drag or right drag = pan, all damped.
   Load after three.min.js and kit.js. */
(function (global) {
  'use strict';
  var THREE = global.THREE, TW = global.TW;
  var DEG = Math.PI / 180;

  /* named camera directions: az = angle around the instrument (0 = straight at the front, positive = toward
     its right side), el = height above the horizon */
  TW.VIEWS = {
    iso: { az: 34 * DEG, el: 24 * DEG },
    iso_left: { az: -34 * DEG, el: 24 * DEG },
    front: { az: 0, el: 0 },
    side: { az: 90 * DEG, el: 0 },
    back: { az: 180 * DEG, el: 0 },
    top: { az: 0, el: 90 * DEG }
  };

  /* shared by every viewer on the page; never disposed */
  var shadowMat = null, shadowGeo = null;
  function contactShadow() {
    if (shadowMat) return;
    var n = 128, c = document.createElement('canvas'), ctx, img, x, y, u, v, r, a, i;
    c.width = c.height = n;
    ctx = c.getContext('2d'); img = ctx.createImageData(n, n);
    for (y = 0; y < n; y++) for (x = 0; x < n; x++) {
      u = Math.abs((x + 0.5) / n * 2 - 1); v = Math.abs((y + 0.5) / n * 2 - 1);
      r = Math.pow(Math.pow(u, 3.2) + Math.pow(v, 3.2), 1 / 3.2);      /* a radial gradient with squared shoulders */
      a = 1 - Math.min(1, Math.max(0, (r - 0.50) / 0.50)); a = a * a * (3 - 2 * a);
      i = (y * n + x) * 4; img.data[i] = 34; img.data[i + 1] = 44; img.data[i + 2] = 56; img.data[i + 3] = Math.round(a * 255 * 0.15);
    }
    ctx.putImageData(img, 0, 0);
    shadowMat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
    shadowGeo = new THREE.PlaneGeometry(1, 1); shadowGeo.rotateX(-Math.PI / 2);
  }

  /* opts: grid (false, true = 0.5 m, or a pitch in metres), fov (26), background ('#ffffff'), shadows (true),
     controls (true), pixelRatio (device ratio, at most 2), preserve (keep the drawing buffer),
     width and height (CSS pixels, only for a canvas that has no layout size of its own),
     scrollSafe (true: for a viewer inside a page that scrolls; see _bind),
     batchStatic (true: for a hall; everything that is not moving is merged into 3 meshes for the whole room,
     so only the instruments that are playing cost draw calls; see _buildBatch) */
  function Viewer(canvas, opts) {
    if (!(this instanceof Viewer)) return new Viewer(canvas, opts);
    opts = opts || {};
    var self = this;
    this.canvas = canvas;
    this.opts = opts;
    this.roots = [];
    this.active = [];                 /* roots the animation loop moves; everything else stays in its pose */
    this.time = 0;
    this.playing = false;
    this.dirty = true;
    this.disposed = false;
    this.renderer = new THREE.WebGLRenderer({ canvas: canvas, antialias: true, alpha: false, preserveDrawingBuffer: !!opts.preserve });
    this.renderer.setPixelRatio(opts.pixelRatio || Math.min(global.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(new THREE.Color(opts.background || '#ffffff'), 1);
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(opts.fov || 26, 1, 0.05, 200);
    /* tuned so a top face shows its colour as written, a front face about 5 percent darker, a side about 13 */
    this.hemi = new THREE.HemisphereLight(0xffffff, 0xf0f1f3, 0.88);
    this.sun = new THREE.DirectionalLight(0xffffff, 0.17);
    this.sun.position.set(-4.2, 7.4, 5.6);
    this.scene.add(this.hemi, this.sun, this.sun.target);
    this.gridPitch = opts.grid === true ? 0.5 : (opts.grid || 0);
    this.grid = null;
    this._gridMat = null;
    this.shadowMesh = null;
    this.batch = null;
    /* camera state: cur chases goal, which is what gives the damping */
    this.goal = { az: TW.VIEWS.iso.az, el: TW.VIEWS.iso.el, dist: 4, target: new THREE.Vector3(0, 0.4, 0) };
    this.cur = { az: this.goal.az, el: this.goal.el, dist: this.goal.dist, target: this.goal.target.clone() };
    this._w = 0; this._h = 0; this._raf = 0; this._last = 0;
    this._ray = new THREE.Raycaster();
    this._listeners = [];
    if (opts.controls !== false) this._bind();
    this.resize();
    this._tick = function (now) { self._frame(now); };
  }

  /* follow the canvas's layout size. Returns false while the canvas has none (display: none, a collapsed
     section, a hidden tab): nothing is resized or drawn then. Only the CSS size is ever read: the drawing-buffer
     size already includes the pixel ratio, so reading it back would multiply it again on every call. */
  Viewer.prototype.resize = function () {
    var c = this.canvas, w = c.clientWidth || this.opts.width || 0, h = c.clientHeight || this.opts.height || 0;
    if (!w || !h) return false;
    if (w === this._w && h === this._h) return true;
    this._w = w; this._h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
    return true;
  };

  /* place a built instrument on the floor at (x, z), turned by ry radians. Call it again to move one. */
  Viewer.prototype.add = function (root, x, z, ry) {
    root.position.set(x || 0, 0, z || 0);
    root.rotation.y = ry || 0;
    this.scene.add(root);
    if (this.roots.indexOf(root) < 0) this.roots.push(root);
    this._touch();
    return root;
  };
  /* take an instrument out. Its GPU buffers are freed (TW.dispose) unless opts.dispose is false: pass that
     when the same root will be shown again. */
  Viewer.prototype.remove = function (root, opts) {
    var i = this.roots.indexOf(root);
    if (i >= 0) this.roots.splice(i, 1);
    i = this.active.indexOf(root);
    if (i >= 0) this.active.splice(i, 1);
    this.scene.remove(root);
    root.traverse(function (o) { if (o.userData.tw) o.visible = true; });     /* undo batchStatic hiding */
    if (!opts || opts.dispose !== false) TW.dispose(root);
    this._touch();
  };
  /* show only one root (or all of them again with solo(null)) */
  Viewer.prototype.solo = function (root) {
    this.roots.forEach(function (r) { r.visible = !root || r === root; });
    this._touch();
  };
  Viewer.prototype._touch = function () { this._gridDirty = this._shadowDirty = this._batchDirty = true; this.dirty = true; };

  /* fit = 'rest' (the closed pose), 'reach' (everything the animation sweeps) or 'now' (the pose it is in) */
  function worldBox(roots, fit) {
    var out = new THREE.Box3(), b = new THREE.Box3();
    roots.forEach(function (r) {
      var info = fit === 'rest' ? r.userData.bounds : (fit === 'now' ? null : TW.envelope(r));
      r.updateMatrixWorld(true);
      if (fit === 'now') b.copy(TW.bounds(r));
      else if (info) { b.min.set(info.min[0], info.min[1], info.min[2]); b.max.set(info.max[0], info.max[1], info.max[2]); }
      else return;
      if (b.isEmpty()) return;
      b.applyMatrix4(r.matrixWorld); out.union(b);
    });
    return out;
  }

  Viewer.prototype._buildGrid = function () {
    this._gridDirty = false;
    if (this.grid) { this.scene.remove(this.grid); this.grid.geometry.dispose(); this.grid = null; }
    if (!this.gridPitch || !this.roots.length) return;
    var b = worldBox(this.roots, 'rest'), p = this.gridPitch, pts = [], x, z;
    if (b.isEmpty()) return;
    var x0 = Math.floor((b.min.x - 0.5) / p) * p, x1 = Math.ceil((b.max.x + 0.5) / p) * p;
    var z0 = Math.floor((b.min.z - 0.5) / p) * p, z1 = Math.ceil((b.max.z + 0.5) / p) * p;
    for (x = x0; x <= x1 + 1e-6; x += p) pts.push(x, 0, z0, x, 0, z1);
    for (z = z0; z <= z1 + 1e-6; z += p) pts.push(x0, 0, z, x1, 0, z);
    var g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(pts), 3));
    if (!this._gridMat) this._gridMat = new THREE.LineBasicMaterial({ color: 0xe4e7ea });     /* 1 per viewer, reused */
    this.grid = new THREE.LineSegments(g, this._gridMat);
    this.grid.renderOrder = -2;
    this.scene.add(this.grid);
  };

  /* every contact shadow in 1 draw call: an instanced quad per visible instrument */
  var _sm = new THREE.Matrix4(), _sp = new THREE.Vector3(), _sq = new THREE.Quaternion(), _ss = new THREE.Vector3();
  Viewer.prototype._buildShadows = function () {
    this._shadowDirty = false;
    if (this.opts.shadows === false) return;
    var list = this.roots.filter(function (r) { return r.visible && r.userData.bounds; }), n = list.length, m = this.shadowMesh, i, r, s, b;
    if (m && m.userData.cap < n) { this.scene.remove(m); m.dispose(); m = this.shadowMesh = null; }
    if (!m) {
      if (!n) return;
      contactShadow();
      m = this.shadowMesh = new THREE.InstancedMesh(shadowGeo, shadowMat, Math.max(16, Math.ceil(n * 1.5)));
      m.userData.cap = m.count; m.userData.twShadow = true;
      m.frustumCulled = false; m.renderOrder = -1;
      this.scene.add(m);
    }
    for (i = 0; i < n; i++) {
      r = list[i]; s = r.userData.size; b = r.userData.bounds;
      r.updateMatrixWorld(true);
      _sp.set((b.min[0] + b.max[0]) / 2, 0.0015, (b.min[2] + b.max[2]) / 2).applyMatrix4(r.matrixWorld);
      _sq.setFromRotationMatrix(r.matrixWorld);
      _ss.set(s.w * 1.34 + 0.06, 1, s.d * 1.42 + 0.06);
      m.setMatrixAt(i, _sm.compose(_sp, _sq, _ss));
    }
    m.count = n;
    m.instanceMatrix.needsUpdate = true;
  };

  /* batchStatic: copies of everything that does not move, already placed in the room, are merged into 3 meshes
     for the whole hall (opaque, translucent, edges) and the originals are hidden (they still answer pick()).
     - an instrument that is NOT in viewer.active stands still, so all of its parts are merged, in the pose
       they are in;
     - an instrument in viewer.active keeps its moving parts as they are; only its fixed body is merged.
     Rebuilt after add, remove, solo, setTime and whenever viewer.active changes. With batchStatic on, move an
     instrument with viewer.add(root, x, z, ry) and pose an idle one with viewer.setTime(t, [root]): changing
     root.position or calling root.userData.animate(t) yourself leaves the merged copy where it was. */
  function sameList(a, b) {
    if (!b || a.length !== b.length) return false;
    for (var i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
    return true;
  }
  Viewer.prototype._buildBatch = function () {
    this._batchDirty = false;
    var self = this, kinds = { solid: [], glass: [], line: [] };
    if (this.batch) { this.batch.forEach(function (m) { self.scene.remove(m); m.geometry.dispose(); }); this.batch = null; }
    if (this._hidden) this._hidden.forEach(function (m) { m.visible = true; });
    this._hidden = [];
    if (!this.opts.batchStatic) return;
    this._activeSnap = this.active.slice();
    function take(o) { if (o.userData.tw && kinds[o.userData.tw]) { kinds[o.userData.tw].push(o); o.visible = false; self._hidden.push(o); } }
    function takeAll(o) { if (!o.visible) return; take(o); for (var i = 0; i < o.children.length; i++) takeAll(o.children[i]); }
    this.roots.forEach(function (root) {
      if (!root.visible || root.userData.disposed) return;
      root.updateMatrixWorld(true);
      if (self.active.indexOf(root) < 0) takeAll(root); else root.children.slice().forEach(take);
    });
    this.batch = [];
    Object.keys(kinds).forEach(function (kind) {
      var list = kinds[kind], nv = 0, ni = 0, line = kind === 'line', cs = kind === 'glass' ? 4 : 3;
      if (!list.length) return;
      list.forEach(function (m) { nv += m.geometry.attributes.position.count; if (!line) ni += m.geometry.index.count; });
      var P = new Float32Array(nv * 3), C = new Float32Array(nv * cs), N = line ? null : new Float32Array(nv * 3);
      var I = line ? null : (nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni)), vo = 0, io = 0;
      list.forEach(function (m) {
        var g = m.geometry, p = g.attributes.position.array, e = m.matrixWorld.elements, n = g.attributes.position.count, j, x, y, z, a, idx;
        for (j = 0; j < n; j++) {
          x = p[j * 3]; y = p[j * 3 + 1]; z = p[j * 3 + 2]; a = (vo + j) * 3;
          P[a] = e[0] * x + e[4] * y + e[8] * z + e[12]; P[a + 1] = e[1] * x + e[5] * y + e[9] * z + e[13]; P[a + 2] = e[2] * x + e[6] * y + e[10] * z + e[14];
        }
        C.set(g.attributes.color.array, vo * cs);
        if (!line) {
          p = g.attributes.normal.array;
          for (j = 0; j < n; j++) {
            x = p[j * 3]; y = p[j * 3 + 1]; z = p[j * 3 + 2]; a = (vo + j) * 3;
            N[a] = e[0] * x + e[4] * y + e[8] * z; N[a + 1] = e[1] * x + e[5] * y + e[9] * z; N[a + 2] = e[2] * x + e[6] * y + e[10] * z;
          }
          idx = g.index.array;
          for (j = 0; j < idx.length; j++) I[io + j] = idx[j] + vo;
          io += idx.length;
        }
        vo += n;
      });
      var geo = new THREE.BufferGeometry(), mesh;
      geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
      geo.setAttribute('color', new THREE.BufferAttribute(C, cs));
      if (!line) { geo.setAttribute('normal', new THREE.BufferAttribute(N, 3)); geo.setIndex(new THREE.BufferAttribute(I, 1)); }
      mesh = line ? new THREE.LineSegments(geo, TW.mat.line) : new THREE.Mesh(geo, TW.mat[kind]);
      mesh.renderOrder = kind === 'glass' ? 2 : (line ? 1 : 0);
      mesh.frustumCulled = false; mesh.matrixAutoUpdate = false; mesh.userData.twBatch = kind;
      self.scene.add(mesh);
      self.batch.push(mesh);
    });
  };

  function basis(az, el) {
    var ce = Math.cos(el), d = new THREE.Vector3(Math.sin(az) * ce, Math.sin(el), Math.cos(az) * ce);   /* target -> camera */
    var right = new THREE.Vector3(Math.cos(az), 0, -Math.sin(az));
    var up = new THREE.Vector3().crossVectors(d, right).normalize();
    return { d: d, right: right, up: up };
  }

  /* point the camera so the given roots fill the view.
     objects: a root or an array of roots (default: every root).
     opts: view ('iso', 'iso_left', 'front', 'side', 'back', 'top') or az and el in radians; pad (default 1.1);
           fit: 'reach' (default: the space swept by the whole animation, so the picture keeps its scale and
           place at every t), 'rest' (the closed pose) or 'now' (the pose it is in: tight, but it jumps with t);
           align: 'bottom' (the lowest point of the fitted box sits on a fixed line near the bottom of the
           canvas whatever the shape; contact sheets use it so every caption is the same distance below its
           model); glide (true: move there smoothly instead of jumping) */
  Viewer.prototype.frame = function (objects, opts) {
    opts = opts || {};
    var roots = !objects ? this.roots : (Array.isArray(objects) ? objects : [objects]);
    var v = TW.VIEWS[opts.view || 'iso'] || TW.VIEWS.iso;
    var az = opts.az === undefined ? v.az : opts.az, el = opts.el === undefined ? v.el : opts.el;
    var box = worldBox(roots, opts.fit || 'reach'), pad = opts.pad || 1.1;
    if (box.isEmpty()) return this;
    this.resize();
    var B = basis(az, el), tanV = Math.tan(this.camera.fov * DEG / 2), tanH = tanV * this.camera.aspect;
    var target = box.getCenter(new THREE.Vector3()), dist = 1, i, k, q = new THREE.Vector3(), x, y, zf, need;
    var corners = [], minx, maxx, miny, maxy;
    for (i = 0; i < 8; i++) corners.push(new THREE.Vector3(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z));
    function extent(dd) {
      minx = 1e9; maxx = -1e9; miny = 1e9; maxy = -1e9;
      for (i = 0; i < 8; i++) {
        q.subVectors(corners[i], target); x = q.dot(B.right); y = q.dot(B.up); zf = -q.dot(B.d);
        x = x / ((dd + zf) * tanH); y = y / ((dd + zf) * tanV);
        if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
      }
    }
    for (k = 0; k < 4; k++) {
      dist = 0.01;
      for (i = 0; i < 8; i++) {
        q.subVectors(corners[i], target); x = q.dot(B.right); y = q.dot(B.up); zf = -q.dot(B.d);
        need = Math.max(Math.abs(x) / tanH, Math.abs(y) / tanV) - zf;
        if (need > dist) dist = need;
      }
      extent(dist);
      target.addScaledVector(B.right, (minx + maxx) / 2 * tanH * dist).addScaledVector(B.up, (miny + maxy) / 2 * tanV * dist);
    }
    dist *= pad;
    if (opts.align === 'bottom') {
      for (k = 0; k < 3; k++) { extent(dist); target.addScaledVector(B.up, (miny + 1 / pad) * tanV * dist); }
    }
    this.goal.az = az; this.goal.el = el; this.goal.dist = dist; this.goal.target.copy(target);
    if (!opts.glide) { this.cur.az = az; this.cur.el = el; this.cur.dist = dist; this.cur.target.copy(target); }
    this.dirty = true;
    return this;
  };

  /* put the given roots (default: every root) in their pose at time t, in seconds */
  Viewer.prototype.setTime = function (t, roots) {
    this.time = t;
    var self = this;
    (roots || this.roots).forEach(function (r) {
      if (!r.userData.animate) return;
      r.userData.animate(t);
      if (self.opts.batchStatic && self.active.indexOf(r) < 0) self._batchDirty = true;      /* its merged copy must follow */
    });
    this.dirty = true;
    return this;
  };

  Viewer.prototype._applyCamera = function () {
    var c = this.cur, B = basis(c.az, c.el), cam = this.camera;
    cam.position.copy(c.target).addScaledVector(B.d, c.dist);
    cam.up.copy(B.up);
    cam.lookAt(c.target);
    cam.near = Math.max(0.005, c.dist * 0.02); cam.far = c.dist * 30 + 50;
    cam.updateProjectionMatrix();
  };
  /* returns true while the camera is still gliding toward its goal */
  Viewer.prototype._chase = function (dt) {
    var c = this.cur, g = this.goal, k = dt <= 0 ? 1 : 1 - Math.exp(-dt * 11), moving;
    c.az += (g.az - c.az) * k; c.el += (g.el - c.el) * k; c.dist += (g.dist - c.dist) * k; c.target.lerp(g.target, k);
    moving = Math.abs(g.az - c.az) + Math.abs(g.el - c.el) > 1e-4 || Math.abs(g.dist - c.dist) > g.dist * 1e-4 || c.target.distanceTo(g.target) > g.dist * 1e-4;
    if (!moving) { c.az = g.az; c.el = g.el; c.dist = g.dist; c.target.copy(g.target); }
    return moving;
  };

  /* draw 1 frame now (nothing is drawn while the canvas has no layout size) */
  Viewer.prototype.render = function () {
    if (this.disposed || !this.resize()) return this;
    if (this._gridDirty) this._buildGrid();
    if (this._shadowDirty) this._buildShadows();
    if (this.opts.batchStatic && !sameList(this.active, this._activeSnap)) this._batchDirty = true;
    if (this._batchDirty) this._buildBatch();
    this._applyCamera();
    this.renderer.render(this.scene, this.camera);
    this.dirty = false;
    return this;
  };

  Viewer.prototype._frame = function (now) {
    if (!this.playing) return;
    /* ask for the next frame first: whatever goes wrong below, the loop lives */
    this._raf = global.requestAnimationFrame(this._tick);
    var dt = this._last ? Math.min(0.1, (now - this._last) / 1000) : 0, i, r, moving;
    this._last = now;
    if (!this.resize()) return;                       /* hidden: wait */
    if (this.active.length) {
      this.time += dt;
      for (i = 0; i < this.active.length; i++) {
        r = this.active[i];
        if (!r.userData.animate) continue;
        try { r.userData.animate(this.time); }
        catch (e) { r.userData.error = r.userData.error || String(e); r.userData.animate = null; }
      }
      this.dirty = true;
    }
    moving = this._chase(dt);
    if (moving || this.dirty) this.render();
  };
  /* run the loop: animates only the roots listed in viewer.active, and redraws only when something changed */
  Viewer.prototype.start = function () {
    if (this.playing || this.disposed) return this;
    this.playing = true; this._last = 0;
    this._raf = global.requestAnimationFrame(this._tick);
    return this;
  };
  Viewer.prototype.stop = function () {
    this.playing = false;
    if (this._raf) global.cancelAnimationFrame(this._raf);
    this._raf = 0;
    return this;
  };

  /* which instrument is under this screen point? Casts a ray at the real surfaces (opaque and glass) of every
     visible instrument in the pose it is in now, so an open drawer or door picks, and the empty corner of an
     L-shaped instrument does not. Returns the root of the nearest hit, or null. Meant for clicks, not for
     every pointer move. */
  Viewer.prototype.pick = function (clientX, clientY) {
    var rect = this.canvas.getBoundingClientRect(), best = null, bestD = Infinity, ray = this._ray, hits = [];
    if (!rect.width || !rect.height) return null;
    var ndc = new THREE.Vector2((clientX - rect.left) / rect.width * 2 - 1, -((clientY - rect.top) / rect.height * 2 - 1));
    this._applyCamera(); this.camera.updateMatrixWorld(true);
    this.scene.updateMatrixWorld(true);
    ray.setFromCamera(ndc, this.camera);
    this.roots.forEach(function (r) {
      if (!r.visible || r.userData.disposed) return;
      hits.length = 0;
      r.traverse(function (o) { if (o.isMesh && (o.userData.tw === 'solid' || o.userData.tw === 'glass')) o.raycast(ray, hits); });
      for (var i = 0; i < hits.length; i++) if (hits[i].distance < bestD) { bestD = hits[i].distance; best = r; }
    });
    return best;
  };

  /* free everything this viewer holds: the loop, every instrument still in it (unless opts.keepRoots), the
     grid, the shadows, the WebGL context and the event listeners. The viewer cannot be used afterwards. */
  Viewer.prototype.dispose = function (opts) {
    var self = this;
    if (this.disposed) return;
    this.stop();
    this.roots.slice().forEach(function (r) { self.remove(r, { dispose: !(opts && opts.keepRoots) }); });
    if (this.grid) { this.scene.remove(this.grid); this.grid.geometry.dispose(); this.grid = null; }
    if (this._gridMat) { this._gridMat.dispose(); this._gridMat = null; }
    if (this.shadowMesh) { this.scene.remove(this.shadowMesh); this.shadowMesh.dispose(); this.shadowMesh = null; }
    if (this.batch) { this.batch.forEach(function (m) { self.scene.remove(m); m.geometry.dispose(); }); this.batch = null; }
    this._hidden = null;
    this._listeners.forEach(function (l) { l[0].removeEventListener(l[1], l[2], l[3]); });
    this._listeners = [];
    this.renderer.dispose();
    if (this.renderer.forceContextLoss) this.renderer.forceContextLoss();
    this.disposed = true;
  };

  /* ---------- orbit controls: pointer events only, no other library ----------
     Default: the canvas takes every gesture (drag = rotate, wheel or pinch = zoom, shift or right drag = pan).
     opts.scrollSafe = true, for a viewer inside a page that scrolls: the page keeps its scroll. The wheel only
     zooms with ctrl or cmd held, or after the viewer has been clicked (until the pointer leaves it); on a touch
     screen 1 finger moving up or down scrolls the page and 1 finger moving sideways turns the model; 2 fingers
     pinch and pan as usual. */
  Viewer.prototype._bind = function () {
    var self = this, c = this.canvas, ptr = {}, count = 0, pinch = 0, mode = null, moved = 0, armed = false, safe = !!this.opts.scrollSafe;
    c.style.touchAction = safe ? 'pan-y' : 'none';
    function on(type, fn, o) { c.addEventListener(type, fn, o); self._listeners.push([c, type, fn, o]); }
    function panBy(dx, dy) {
      var g = self.goal, B = basis(g.az, g.el), k = 2 * g.dist * Math.tan(self.camera.fov * DEG / 2) / Math.max(1, self._h);
      g.target.addScaledVector(B.right, -dx * k).addScaledVector(B.up, dy * k);
    }
    function span() {
      var ids = Object.keys(ptr);
      return ids.length < 2 ? 0 : Math.hypot(ptr[ids[0]].x - ptr[ids[1]].x, ptr[ids[0]].y - ptr[ids[1]].y);
    }
    function redraw() { self.dirty = true; if (!self.playing) { self._chase(0); self.render(); } }
    on('contextmenu', function (e) { e.preventDefault(); });
    on('pointerdown', function (e) {
      ptr[e.pointerId] = { x: e.clientX, y: e.clientY }; count = Object.keys(ptr).length; moved = 0; armed = true;
      mode = (e.button === 2 || e.shiftKey) ? 'pan' : 'rotate';
      if (count === 2) pinch = span();
      if (c.setPointerCapture) { try { c.setPointerCapture(e.pointerId); } catch (err) { /* not fatal */ } }
    });
    on('pointermove', function (e) {
      var p = ptr[e.pointerId], dx, dy, s, g = self.goal;
      if (!p) return;
      dx = e.clientX - p.x; dy = e.clientY - p.y; p.x = e.clientX; p.y = e.clientY; moved += Math.abs(dx) + Math.abs(dy);
      if (count >= 2) {
        s = span();
        if (pinch > 0 && s > 0) g.dist = TW.clamp(g.dist * pinch / s, 0.08, 400);
        pinch = s; panBy(dx / 2, dy / 2);
      } else if (mode === 'pan') panBy(dx, dy);
      else {
        g.az -= dx * 0.0065;
        if (!(safe && e.pointerType === 'touch')) g.el = TW.clamp(g.el + dy * 0.0065, -0.2, 89.5 * DEG);
      }
      redraw();
    });
    function up(e) {
      delete ptr[e.pointerId]; count = Object.keys(ptr).length; pinch = 0;
      self.lastDragDistance = moved;            /* a page can treat a pointerup with a small value as a click */
    }
    on('pointerup', up);
    on('pointercancel', up);
    on('pointerleave', function () { if (!count) armed = false; });
    on('wheel', function (e) {
      if (safe && !(e.ctrlKey || e.metaKey || armed)) return;          /* let the page scroll */
      e.preventDefault();
      var g = self.goal;
      g.dist = TW.clamp(g.dist * Math.exp((e.deltaMode === 1 ? e.deltaY * 30 : e.deltaY) * 0.0012), 0.08, 400);
      redraw();
    }, { passive: false });
  };

  TW.Viewer = Viewer;
})(this);

/* ---- generic_box ---- */
try {
/* arch/generic_box.js - the fallback archetype: a plain enclosure with a front door that hinges or slides,
   a cavity behind it, and a status light. Options: a glass inner door, a small automatic plate gate on a side.
   TW.build() uses it for every spec whose archetype is not loaded. A drawing only. */
(function (TW) {
  'use strict';

  TW.doc.generic_box = {
    title: 'Plain enclosure with a front door',
    describes: 'Fallback for any instrument without its own archetype, and a fair drawing of cabinets with 1 front door: ' +
      'CO2 incubators, fridges and freezers, ovens, and automated incubators and stores with a small plate gate.',
    features: {
      door: { 'default': 'hinge', values: ['hinge', 'slide', 'none'], meaning: 'how the front door opens' },
      door_hinge: { 'default': 'left', values: ['left', 'right', 'top', 'bottom'], meaning: 'hinged edge, seen from the front (door = hinge)' },
      door_slide: { 'default': 'up', values: ['up', 'down', 'left', 'right'], meaning: 'direction the door slides, behind the front face (door = slide)' },
      door_w: { 'default': 0.9, range: [0.1, 1], meaning: 'door width as a fraction of the front face' },
      door_h: { 'default': 0.86, range: [0.1, 1], meaning: 'door height as a fraction of the front face above the plinth' },
      door_x: { 'default': 0, range: [-1, 1], meaning: 'door position across the face: -1 = far left, 0 = centred, 1 = far right' },
      door_y: { 'default': 0.5, range: [0, 1], meaning: 'door position up the face: 0 = at the bottom, 0.5 = centred, 1 = at the top' },
      door_opens: { 'default': true, values: [true, false], meaning: 'false = the door stays shut in the loop (an automated cabinet whose gate does the work)' },
      window: { 'default': false, values: [true, false], meaning: 'glass pane in the door, so the inside shows' },
      inner_door: { 'default': 'none', values: ['none', 'glass'], meaning: 'glass = a second, glass door just inside a side-hinged door (CO2 incubators); it opens after the outer door' },
      handle: { 'default': true, values: [true, false], meaning: 'bar handle on a hinged door (kept inside the published depth)' },
      shelves: { 'default': 3, range: [0, 12], meaning: 'number of shelves inside the cavity' },
      plinth_mm: { 'default': 40, range: [0, 200], meaning: 'height of the recessed base' },
      light: { 'default': 'bar', values: ['bar', 'none'], meaning: 'small status light: beside the screen, else on the gate, else on the frame above the door' },
      screen: { 'default': false, values: [true, false], meaning: 'small display on the frame above the door (needs door_h and door_y that leave room)' },
      vents: { 'default': true, values: [true, false], meaning: 'hairline vent slots low on the right side' },
      gate: { 'default': 'none', values: ['none', 'left', 'right'], meaning: 'small automatic plate gate on a side wall: a shutter that slides up into its housing' },
      gate_y_mm: { 'default': 350, range: [40, 2500], meaning: 'height of the bottom of the gate opening above the floor' },
      gate_z: { 'default': 0.3, range: [-1, 1], meaning: 'gate position along the side: -1 = at the back, 1 = at the front' }
    },
    parts: ['door', 'inner_door', 'gate'],
    colors: ['body', 'body2', 'base', 'inside', 'accent', 'glass', 'metal', 'screen']
  };

  TW.arch.generic_box = function (spec) {
    var k = TW.begin(spec, 'generic_box'), f = k.f, w = k.w, d = k.d, h = k.h;
    var ph = Math.min(f.plinth_mm / 1000, h * 0.2);                 /* plinth height */
    var H = h - ph;                                                 /* body height */
    var wt = Math.min(0.025, Math.min(w, d, H) * 0.08);             /* wall thickness */
    var hinge = f.door === 'hinge', slide = f.door === 'slide';
    var ho = (hinge && f.handle) ? Math.min(0.03, d * 0.05) : 0;    /* handle stand-off, inside the envelope */
    var gate = (f.gate === 'left' || f.gate === 'right') ? f.gate : null;
    var gp = gate ? 0.006 : 0;                                      /* the gate housing stands 6 mm off its wall, inside the envelope */
    var xl = -w / 2 + (gate === 'left' ? gp : 0), xr = w / 2 - (gate === 'right' ? gp : 0);
    var W = xr - xl, xc = (xl + xr) / 2;                            /* the body between its side walls */
    var dw = TW.clamp(f.door_w, 0.1, 1) * W, dh = TW.clamp(f.door_h, 0.1, 1) * H;
    var dx = xc + TW.clamp(f.door_x, -1, 1) * (W - dw) / 2;
    var dy = ph + TW.clamp(f.door_y, 0, 1) * (H - dh);              /* bottom of the door */
    var x0 = dx - dw / 2, x1 = dx + dw / 2, y0 = dy, y1 = dy + dh, i, door, inner = null, gatePart = null;
    var sideHinge = hinge && (f.door_hinge === 'left' || f.door_hinge === 'right');
    var hasInner = sideHinge && f.inner_door === 'glass';
    /* which fittings sit on the front, and how far they stand off it: the faces behind them are pulled in by
       that much, so the published depth still ends at the front-most surface */
    var above = h - y1, wantLight = f.light === 'bar' && !gate;
    var hasScreen = f.screen && above >= 0.06;
    var lightOnFrame = wantLight && (hasScreen || above >= 0.014);
    var lightOnDoor = wantLight && !lightOnFrame && hinge;
    var ft = slide ? 0.006 : 0;                                     /* face plate in front of a sliding door */
    var td = Math.min(slide ? 0.008 : 0.03, d * 0.1);               /* door thickness */
    var zdoor = d / 2 - Math.max(ho, lightOnDoor ? 0.0015 : 0);     /* front of a hinged door */
    var zf = Math.min(zdoor, d / 2 - (hasScreen ? 0.002 : (lightOnFrame ? 0.0015 : 0)));   /* front plane of the body */
    var zd = slide ? zf - ft : zdoor;                               /* front of the door */
    var zb = zd - td;                                               /* back of the door = mouth of the cavity */
    var back = -d / 2, D = zb - back;

    /* plinth: a quiet mid grey, set back a little so the body seems to float */
    if (ph > 0) k.box(W - 0.03, ph, (zf - back) - 0.03, xc, 0, (zf + back) / 2, 'base', { edge: 'soft' });

    /* shell: 5 walls without edges, then 1 clean outline of the hull. The top is 1 slab over everything and the
       walls run a little way into their neighbours: butt joints between coplanar faces show hairline gaps. */
    var zw = slide ? zd : Math.min(zb, zf - 0.004);                  /* a sliding door runs in the gap behind the face plate */
    var lap = Math.min(0.003, (zf - zw) / 2);
    k.box(W, H - wt / 2, wt, xc, ph, back + wt / 2, 'body', { edge: false });
    [xl + wt / 2, xr - wt / 2].forEach(function (x) { k.box(wt, H - wt / 2, zw + lap - back - wt / 2, x, ph, (back + wt / 2 + zw + lap) / 2, 'body', { edge: false }); });
    k.box(W - 2 * wt, wt, zw - back - wt, xc, ph, (back + wt + zw) / 2, 'body2', { edge: false });
    k.box(W, wt, zf - back, xc, h - wt, (zf + back) / 2, 'body', { edge: false });
    k.box(W, H, zf - back, xc, ph, (zf + back) / 2, null, { wire: true });

    /* front frame around the door opening */
    var fz = (zw + zf) / 2, fd = zf - zw;
    if (f.door === 'none') {
      k.box(W, H - wt / 2, fd, xc, ph, fz, 'body', { edge: false });
    } else {
      if (x0 > xl + 0.001) k.box(x0 - xl, H - wt / 2, fd, (x0 + xl) / 2, ph, fz, 'body', { edge: false });
      if (x1 < xr - 0.001) k.box(xr - x1, H - wt / 2, fd, (x1 + xr) / 2, ph, fz, 'body', { edge: false });
      if (y0 > ph + 0.001) k.box(dw + 0.004, y0 - ph, fd, dx, ph, fz, 'body', { edge: false });
      if (y1 < h - wt - 0.001) k.box(dw + 0.004, h - wt / 2 - y1, fd, dx, y1, fz, 'body', { edge: false });
      k.line([[x0, y0, zf], [x1, y0, zf], [x1, y1, zf], [x0, y1, zf]], 'edge', { closed: true });
    }

    /* inside: a slightly darker liner, so the open door shows a cavity, then the shelves */
    var cz = (back + wt + zb) / 2, cd = D - wt, lt = 0.002;
    k.box(W - 2 * wt, H - 2 * wt, lt, xc, ph + wt, back + wt + lt / 2, 'inside', { edge: false });
    [xl + wt + lt / 2, xr - wt - lt / 2].forEach(function (x) { k.box(lt, H - 2 * wt, cd, x, ph + wt, cz, 'inside', { edge: false }); });
    k.box(W - 2 * wt, lt, cd, xc, ph + wt, cz, 'inside', { edge: false });
    k.box(W - 2 * wt, lt, cd, xc, h - wt - lt, cz, 'inside', { edge: false });
    k.line([[xl + wt, ph + wt, back + wt], [xr - wt, ph + wt, back + wt], [xr - wt, h - wt, back + wt], [xl + wt, h - wt, back + wt]], 'soft', { closed: true });
    for (i = 0; i < f.shelves; i++) {
      k.box(W - 2 * wt - 0.02, 0.004, D - wt - 0.04, xc, ph + wt + (H - 2 * wt) * (i + 1) / (f.shelves + 1), cz - 0.005, 'metal', { edge: 'soft' });
    }
    /* a small sliding door is a hatch: behind it the eye must find a dark hole, not the whole pale cavity.
       A dark panel a little way in, larger than the hatch so it also fills the view from the side. */
    if (slide && dw * dh < 0.3 * W * H) {
      var rec = Math.min(0.05, D * 0.25);
      var hx0 = Math.max(xl + wt + lt, x0 - rec), hx1 = Math.min(xr - wt - lt, x1 + rec);
      var hy0 = Math.max(ph + wt + lt, y0 - rec), hy1 = Math.min(h - wt - lt, y1 + rec);
      k.box(hx1 - hx0, hy1 - hy0, 0.002, (hx0 + hx1) / 2, hy0, zb - rec, 'screen', { edge: false });
    }

    /* fixed fittings on the frame above the door. The light is a short strip beside the screen, so it reads as
       an indicator and not as a stray line. */
    var sw = Math.min(0.14, W * 0.3), sh = above * 0.6, lw = 0.034;
    if (hasScreen) {
      TW.screen(k, sw, sh, xl + sw / 2 + 0.04, y1 + above * 0.2, zf, { t: 0.002 });
      if (lightOnFrame) TW.statusbar(k, lw, xl + sw + 0.04 + 0.022 + lw / 2, y1 + above * 0.5 - 0.0025, zf, { h: 0.005 });
    } else if (lightOnFrame) TW.statusbar(k, lw, dx, y1 + above / 2 - 0.0025, zf, { h: 0.005 });
    if (f.vents) TW.vent(k, Math.min(0.22, d * 0.4), Math.min(0.09, H * 0.18), xr, ph + H * 0.08, back + d * 0.3, { face: 'right', n: 6 });

    /* the door: its pivot is the hinged edge, or its own bottom left corner when it slides */
    if (f.door !== 'none') {
      var pv = [x0, y0, zd], bx = dw / 2, by = 0;
      if (hinge && f.door_hinge === 'right') { pv = [x1, y0, zd]; bx = -dw / 2; }
      if (hinge && f.door_hinge === 'top') { pv = [x0, y1, zd]; by = -dh; }
      door = k.part('door', pv);
      if (f.window) {
        var m = Math.min(dw, dh) * 0.14;
        door.box(dw, m, td, bx, by, -td / 2, 'body', { edge: false });
        door.box(dw, m, td, bx, by + dh - m, -td / 2, 'body', { edge: false });
        door.box(m, dh - 2 * m, td, bx - dw / 2 + m / 2, by + m, -td / 2, 'body', { edge: false });
        door.box(m, dh - 2 * m, td, bx + dw / 2 - m / 2, by + m, -td / 2, 'body', { edge: false });
        door.box(dw - 2 * m, dh - 2 * m, td * 0.4, bx, by + m, -td / 2, 'glass', { glass: true });
        door.box(dw, dh, td, bx, by, -td / 2, null, { wire: true });
      } else {
        door.box(dw, dh, td, bx, by, -td / 2, slide ? 'body2' : 'body');
      }
      if (hinge && f.handle) {
        if (sideHinge) {
          TW.handle(door, Math.min(0.3, dh * 0.4), bx + (f.door_hinge === 'left' ? 1 : -1) * (dw / 2 - 0.05), by + dh * 0.5 - Math.min(0.3, dh * 0.4) / 2, 0, { vertical: true, off: ho });
        } else {
          TW.handle(door, Math.min(0.3, dw * 0.5), bx, by + (f.door_hinge === 'top' ? 0.05 : dh - 0.06), 0, { off: ho });
        }
      }
      if (lightOnDoor) TW.statusbar(door, lw, bx + (f.door_hinge === 'right' ? -1 : 1) * (dw / 2 - 0.05), by + dh - 0.04, 0, { h: 0.005 });
    }

    /* glass inner door: a pane in a thin frame just inside the opening, hinged on the same side */
    if (hasInner) {
      var g = 0.006, iw = dw - 2 * g, ih = dh - 2 * g, right = f.door_hinge === 'right', s = right ? -1 : 1, fr = Math.min(0.018, iw * 0.06);
      inner = k.part('inner_door', [right ? x1 - g : x0 + g, y0 + g, zb - 0.001]);
      inner.box(iw, ih, 0.005, s * iw / 2, 0, -0.0025, 'glass', { glass: true, edge: false });
      inner.box(iw, fr, 0.008, s * iw / 2, 0, -0.004, 'metal', { edge: false });
      inner.box(iw, fr, 0.008, s * iw / 2, ih - fr, -0.004, 'metal', { edge: false });
      inner.box(fr, ih - 2 * fr, 0.008, s * fr / 2, fr, -0.004, 'metal', { edge: false });
      inner.box(fr, ih - 2 * fr, 0.008, s * (iw - fr / 2), fr, -0.004, 'metal', { edge: false });
      inner.box(iw, ih, 0.008, s * iw / 2, 0, -0.004, null, { wire: true, edge: 'soft' });
    }

    /* plate gate on a side wall. Drawn in a frame that looks out of that wall: x runs along the wall, z points
       outward. The shutter is a part made inside at(), so its pivot lands in the same frame. */
    var S = TW.SBS, gw = Math.min(S.w + 0.03, d * 0.5), gh = 0.046, bar = 0.012, gateLight = f.light === 'bar', gt = gp - (gateLight ? 0.0015 : 0);
    if (gate) {
      var gy = TW.clamp(f.gate_y_mm / 1000, ph + bar + 0.005, Math.max(ph + bar + 0.005, h - 2 * gh - 3 * bar));
      var gz = TW.clamp(f.gate_z, -1, 1) * Math.max(0, (zf - back) / 2 - gw / 2 - bar - 0.03) + (zf + back) / 2;
      k.at([gate === 'right' ? xr : xl, gy, gz], gate === 'right' ? Math.PI / 2 : -Math.PI / 2, function () {
        /* the hole: dark; around it 3 bars; above it a solid pocket the shutter slides up into */
        k.box(gw, gh, 0.0006, 0, 0, 0.0003, 'screen', { edge: false });
        k.box(gw + 2 * bar, bar, gt, 0, -bar, gt / 2, 'body2', { edge: false });
        [-1, 1].forEach(function (a) { k.box(bar, gh, gt, a * (gw / 2 + bar / 2), 0, gt / 2, 'body2', { edge: false }); });
        k.box(gw + 2 * bar, gh + bar, gt, 0, gh, gt / 2, 'body2', { edge: false });
        k.box(gw + 2 * bar, 2 * gh + 2 * bar, gt, 0, -bar, gt / 2, null, { wire: true });
        k.line([[-gw / 2, 0, gt], [gw / 2, 0, gt], [gw / 2, gh, gt], [-gw / 2, gh, gt]], 'edge', { closed: true });
        if (gateLight) TW.statusbar(k, lw, 0, gh + (gh + bar) / 2 - 0.0025, gt, { h: 0.005 });
        gatePart = k.part('gate', [0, 0, 0]);
        gatePart.box(gw - 0.002, gh - 0.001, 0.002, 0, 0, 0.0018, 'metal', { edge: 'soft' });
      });
    }

    /* a door hinged at the bottom stops before its handle reaches the floor */
    var dropMax = (ho > 0 && y0 < ho + 0.005) ? Math.asin(TW.clamp(y0 / (ho + 0.005), 0, 1)) * 0.9 : 1.5;

    return k.done({
      animate: function (t, parts) {
        var o = TW.open(t), od = hasInner ? TW.smooth(TW.seg(o, 0, 0.6)) : o, sgn;
        if (parts.gate) TW.slide(parts.gate, 0, TW.smooth(TW.seg(o, 0, 0.5)) * (gh + 0.002), 0);
        if (!parts.door || !f.door_opens) return;
        if (hinge) {
          if (f.door_hinge === 'left') TW.turn(parts.door, 0, -od * 1.75, 0);
          else if (f.door_hinge === 'right') TW.turn(parts.door, 0, od * 1.75, 0);
          else if (f.door_hinge === 'top') TW.turn(parts.door, -o * 1.4, 0, 0);
          else TW.turn(parts.door, o * dropMax, 0, 0);
          if (parts.inner_door) {
            sgn = f.door_hinge === 'left' ? -1 : 1;
            TW.turn(parts.inner_door, 0, sgn * TW.smooth(TW.seg(o, 0.45, 1)) * 0.95, 0);
          }
        } else if (slide) {
          if (f.door_slide === 'up') TW.slide(parts.door, 0, o * Math.min(dh * 0.96, h - y1 - 0.004), 0);
          else if (f.door_slide === 'down') TW.slide(parts.door, 0, -o * Math.min(dh * 0.96, y0 - ph), 0);
          else if (f.door_slide === 'left') TW.slide(parts.door, -o * Math.min(dw * 0.96, x0 - xl), 0, 0);
          else TW.slide(parts.door, o * Math.min(dw * 0.96, xr - x1), 0, 0);
        }
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('generic_box'); } }

/* ---- acoustic_dispenser ---- */
try {
/* arch/acoustic_dispenser.js - archetype: an acoustic liquid handler.
   A wide closed box with 2 plate ports in the front: the source plate and the destination plate each ride out on
   their own drawer behind a small door. Inside, the destination plate is held upside down above the source plate
   (the drawing turns it upright before its drawer comes out). Options: a rounded front seen from above (the newer
   chassis), rounded top edges, a sloped hood, a dark face panel, ports side by side or stacked, a screen.
   A drawing only: it shows what the instrument looks like and how it opens. */
(function (TW) {
  'use strict';
  var S = TW.SBS;

  TW.doc.acoustic_dispenser = {
    title: 'Acoustic liquid handler',
    describes: 'Acoustic droplet ejection liquid handlers: a closed benchtop box with a source plate drawer and a ' +
      'destination plate drawer in the front; the destination plate is turned upside down inside. Beckman Coulter ' +
      '(formerly Labcyte) Echo 520, 525, 550, 555, 650, 655 and 655T; EDC Biosystems ATS.',
    features: {
      shape: { 'default': 'plan', values: ['plan', 'round', 'slope', 'box'], meaning: 'plan = front corners rounded seen from above (the Echo 650 series); round = rounded top front and top back edges; slope = the upper front leans back like a hood; box = square' },
      round_mm: { 'default': 60, range: [0, 200], meaning: 'plan: radius of the 2 front corners seen from above; round: radius of the top edges' },
      front_h: { 'default': 0.62, range: [0.3, 1], meaning: 'slope only: height of the upright part of the front, as a fraction of the body height' },
      slope_run_mm: { 'default': 90, range: [0, 300], meaning: 'slope only: how far the top edge is set back from the front' },
      base_mm: { 'default': 28, range: [0, 120], meaning: 'height of the recessed base, feet included' },
      face: { 'default': 'dark', values: ['none', 'dark', 'accent', 'body2'], meaning: 'colour key of the face panel on the front that holds the 2 ports' },
      face_h_mm: { 'default': 130, range: [40, 400], meaning: 'height of the face panel' },
      face_w: { 'default': 1, range: [0.3, 1], meaning: 'width of the face panel as a fraction of the flat part of the front' },
      layout: { 'default': 'side', values: ['side', 'stacked'], meaning: 'side = source and destination ports side by side; stacked = destination port above the source port' },
      src_x: { 'default': -0.5, range: [-1, 1], meaning: 'layout = side: source port position across the front (-1 = far left, 1 = far right)' },
      dst_x: { 'default': 0.5, range: [-1, 1], meaning: 'layout = side: destination port position; stacked: both ports' },
      port_y: { 'default': 0.6, range: [0.15, 0.9], meaning: 'height of the ports (the lower one when stacked) as a fraction of the body height' },
      door: { 'default': 'slide', values: ['slide', 'flap', 'none'], meaning: 'door over each port: slides up, drops forward on a bottom hinge, or an open slot' },
      src_wells: { 'default': 384, values: [96, 384, 1536], meaning: 'well grid of the source plate' },
      dst_wells: { 'default': 1536, values: [96, 384, 1536], meaning: 'well grid of the destination plate' },
      invert: { 'default': true, values: [true, false], meaning: 'the destination plate rests upside down inside and turns upright before its drawer comes out' },
      screen: { 'default': 'none', values: ['none', 'front', 'top'], meaning: 'display: on the front above the face panel (on the slope for shape = slope) or lying on the top' },
      screen_x: { 'default': 0.6, range: [-1, 1], meaning: 'screen position across the width' },
      screen_mm: { 'default': [170, 105], meaning: 'screen width and height in mm' },
      light: { 'default': 'bar', values: ['bar', 'wide', 'none'], meaning: 'status light: a short bar on the face, a wide strip along the top of the face, or none' },
      seam: { 'default': false, values: [true, false], meaning: 'hairline outline of a removable service top on the top (only where the real top has that seam)' },
      vents: { 'default': true, values: [true, false], meaning: 'hairline vent slots on both sides' },
      feet: { 'default': true, values: [true, false], meaning: 'small feet under the base' }
    },
    parts: ['src_door', 'src_drawer', 'dst_door', 'dst_drawer', 'dst_flip'],
    colors: ['body', 'body2', 'base', 'dark', 'accent', 'metal', 'plate', 'screen', 'rubber']
  };

  function arc(pts, cx, cy, r, a0, a1, n) {
    for (var i = 0; i <= n; i++) { var a = a0 + (a1 - a0) * i / n; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  }

  TW.arch.acoustic_dispenser = function (spec) {
    var k = TW.begin(spec, 'acoustic_dispenser'), f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, cl = TW.clamp;
    var hb = cl(mm(f.base_mm), 0, h * 0.2), fh = (f.feet && hb > 0.014) ? 0.01 : 0;
    var Hb = h - hb, skin = 0.004, zb = d / 2 - skin, D = d - skin, zc = -skin / 2;
    var shape = ['plan', 'round', 'slope', 'box'].indexOf(f.shape) >= 0 ? f.shape : 'plan';
    var rp = shape === 'plan' ? Math.min(mm(f.round_mm), w * 0.25, D * 0.3) : 0;
    var r = shape === 'round' ? Math.min(mm(f.round_mm), Hb * 0.25, D * 0.2) : 0;
    var up = shape === 'slope' ? cl(f.front_h, 0.3, 1) * Hb : Hb;
    var run = shape === 'slope' ? Math.min(mm(f.slope_run_mm), D * 0.5) : 0;
    var fw = w - 2 * rp;                                        /* the flat part of the front */

    /* ---- base and body ---- */
    if (fh) TW.feet(k, w - 2 * rp * 0.4, D, { h: fh, r: 0.016, inset: 0.05 });
    if (hb > 0) {
      if (rp > 0) k.ext(TW.rrect(w - 0.03, D - 0.03, [rp * 0.9, rp * 0.9, 0, 0], 4), hb - fh, 0, fh, zc - (D - 0.03) / 2, 'base', { axis: 'y', edge: 'soft' });
      else k.box(w - 0.03, hb - fh, D - 0.03, 0, fh, zc, 'base', { edge: 'soft' });
    }
    if (rp > 0) {
      /* seen from above: a rectangle with its 2 front corners rounded */
      k.ext(TW.rrect(w, D, [rp, rp, 0, 0], 6), Hb, 0, hb, zc - D / 2, 'body', { axis: 'y', smooth: true });
    } else if (shape === 'slope') {
      k.ext(TW.hood(D, Hb, up, run), w, 0, hb, zc, 'body');
    } else {
      var prof = [[-D / 2, 0], [D / 2, 0]];
      if (r > 0) { arc(prof, D / 2 - r, Hb - r, r, 0, Math.PI / 2, 5); arc(prof, -D / 2 + r, Hb - r, r, Math.PI / 2, Math.PI, 5); }
      else { prof.push([D / 2, Hb]); prof.push([-D / 2, Hb]); }
      k.ext(prof, w, 0, hb, zc, 'body', { smooth: true });
    }

    /* ---- ports: sizes follow the plates ---- */
    var pw = S.w + 0.034, ph = 0.034;                                 /* port opening */
    var stacked = f.layout === 'stacked';
    var topFront = hb + up - r - 0.012;                               /* the highest a thing on the upright front may reach */
    var py0 = cl(hb + cl(f.port_y, 0.15, 0.9) * Hb - ph / 2, hb + 0.02, topFront - ph * (stacked ? 2.6 : 1));
    var xmax = Math.max(0, fw / 2 - pw / 2 - 0.03);
    var ports = stacked ?
      [{ n: 'src', x: cl(f.dst_x, -1, 1) * xmax, y: py0, wells: f.src_wells }, { n: 'dst', x: cl(f.dst_x, -1, 1) * xmax, y: py0 + ph * 1.6, wells: f.dst_wells }] :
      [{ n: 'src', x: cl(f.src_x, -1, 1) * xmax, y: py0, wells: f.src_wells }, { n: 'dst', x: cl(f.dst_x, -1, 1) * xmax, y: py0, wells: f.dst_wells }];
    if (!stacked && Math.abs(ports[0].x - ports[1].x) < pw + 0.03) {
      var mid = (ports[0].x + ports[1].x) / 2, half = (pw + 0.03) / 2;
      ports[0].x = cl(mid - half, -xmax, xmax - pw - 0.03); ports[1].x = ports[0].x + pw + 0.03;
    }

    /* face panel, 2 mm proud of the body */
    var faceOn = f.face !== 'none', zf = zb, fy0 = 0, fhh = 0, fww = 0;
    var lo = Math.min(ports[0].y, ports[1].y), hi = Math.max(ports[0].y, ports[1].y) + ph;
    if (faceOn) {
      fhh = Math.max(mm(f.face_h_mm), hi - lo + 0.04);
      fy0 = cl((lo + hi) / 2 - fhh / 2, hb + 0.006, Math.max(hb + 0.006, topFront - fhh));
      fhh = Math.min(fhh, topFront + 0.006 - fy0);
      fww = Math.max(cl(f.face_w, 0.3, 1) * (fw - 0.004), Math.abs(ports[0].x - ports[1].x) + pw + 0.05);
      fww = Math.min(fww, fw - 0.004);
      var fxc = cl((ports[0].x + ports[1].x) / 2, -(fw - fww) / 2, (fw - fww) / 2);
      k.box(fww, fhh, 0.002, fxc, fy0, zb + 0.001, f.face, { edge: 'soft' });
      zf = zb + 0.002;
    }
    var doorCol = faceOn ? TW.mix(k.c[f.face] || k.c.dark, '#ffffff', 0.2) : 'body2';
    var tw = S.w + 0.016, td = S.d + 0.02, travel = td + 0.016 + skin;
    var flipLift = 0.03;
    ports.forEach(function (p) {
      k.box(pw - 0.006, ph - 0.006, 0.0005, p.x, p.y + 0.003, zf + 0.00025, 'screen', { edge: false });
      if (f.door !== 'none') {
        var dp = k.part(p.n + '_door', [p.x, p.y, d / 2]);
        dp.box(pw, ph, 0.004, 0, 0, -0.002, doorCol);
      }
      var ty = p.y + 0.01;
      var dr = k.part(p.n + '_drawer', [p.x, ty, zb - 0.006]);
      dr.box(tw, 0.005, td, 0, -0.005, -td / 2, 'metal', { edge: 'soft' });
      dr.box(tw, 0.01, 0.004, 0, -0.005, -0.002, 'metal', { edge: false });
      [-1, 1].forEach(function (s) { dr.box(0.008, 0.006, travel + 0.03, s * (tw / 2 - 0.014), -0.011, -td - (travel + 0.03) / 2 + 0.01, 'metal', { edge: false }); });
      if (p.n === 'dst' && f.invert) {
        /* held upside down above the tray at rest; the flip turns it upright and lowers it onto the tray */
        var fl = dr.part('dst_flip', [0, S.h / 2 + flipLift, -td / 2], { rot: [Math.PI, 0, 0] });
        TW.plate(fl, 0, -S.h / 2, 0, { wells: p.wells });
      } else {
        TW.plate(dr, 0, 0, -td / 2, { wells: p.wells });
      }
    });

    /* ---- light ---- */
    var lightZ = faceOn ? zf : zb;
    if (f.light === 'wide' && faceOn) {
      TW.statusbar(k, fww * 0.6, (ports[0].x + ports[1].x) / 2, fy0 + fhh - 0.012, lightZ, { t: 0.001 });
    } else if (f.light !== 'none') {
      var lx = Math.max(ports[0].x, ports[1].x) + pw / 2 + 0.035;
      if (lx > fw / 2 - 0.02) lx = Math.min(ports[0].x, ports[1].x) - pw / 2 - 0.035;
      if (lx > -fw / 2 + 0.02) TW.statusbar(k, 0.03, lx, lo + ph / 2 - 0.002, lightZ);
    }

    /* ---- screen ---- */
    var sm = f.screen_mm || [170, 105], sw = Math.min(mm(sm[0]), fw - 0.06), sh = mm(sm[1]);
    var sx = cl(f.screen_x, -1, 1) * Math.max(0, fw / 2 - sw / 2 - 0.03);
    if (f.screen === 'front' && shape === 'slope' && run > 0 && Hb - up > 0.04) {
      var rise = Hb - up, len = Math.sqrt(run * run + rise * rise), tilt = Math.atan2(run, rise);
      sh = Math.min(sh, len - 0.02);
      var off = (len - sh) / 2;
      TW.screen(k, sw, sh, sx, hb + up + off * Math.cos(tilt), zb - off * Math.sin(tilt), { tilt: tilt });
    } else if (f.screen === 'front') {
      var sy0 = (faceOn ? fy0 + fhh : hi) + 0.02;
      sh = Math.min(sh, topFront - sy0);
      if (sh > 0.03) TW.screen(k, sw, sh, sx, sy0, zb);
    } else if (f.screen === 'top') {
      sh = Math.min(sh, D * 0.4);
      TW.screen(k, sw, sh, sx, h, zb - Math.max(rp * 0.6, r, run) - 0.03, { face: 'top', t: 0.001 });
    }

    /* ---- top seam and vents ---- */
    if (f.seam) {
      var sxx = w / 2 - 0.035 - (rp > 0 ? 0 : 0), z0 = zc - D / 2 + 0.035, z1 = zb - Math.max(rp, r, run) - 0.03;
      if (z1 - z0 > 0.1) k.line([[-sxx, h, z0], [sxx, h, z0], [sxx, h, z1], [-sxx, h, z1]], 'soft', { closed: true });
    }
    if (f.vents) {
      TW.vent(k, D * 0.22, Hb * 0.2, w / 2, hb + Hb * 0.2, zc - D * 0.25, { face: 'right', n: 6 });
      TW.vent(k, D * 0.22, Hb * 0.2, -w / 2, hb + Hb * 0.2, zc - D * 0.25, { face: 'left', n: 6 });
    }

    /* ---- motion: the destination plate turns upright inside, the doors open, the drawers come out (source a
       little ahead of destination), then all of it in reverse ---- */
    return k.done({
      animate: function (t, parts) {
        var o = TW.open(t), sm2 = TW.smooth;
        var flip = sm2(TW.seg(o, 0, 0.22)), lower = sm2(TW.seg(o, 0.16, 0.3));
        var da = sm2(TW.seg(o, 0.05, 0.32)), dd = sm2(TW.seg(o, 0.2, 0.45));
        var sa = sm2(TW.seg(o, 0.28, 0.9)), sd = sm2(TW.seg(o, 0.42, 1));
        [['src', da, sa], ['dst', dd, sd]].forEach(function (q) {
          var door = parts[q[0] + '_door'];
          if (door) {
            if (f.door === 'flap') TW.turn(door, q[1] * 1.52, 0, 0);
            /* slide: the shutter steps 12 mm back into the body (deep enough that its hairlines do not show through the face), then rises inside it (never across the skin) */
            else TW.slide(door, 0, sm2(TW.seg(q[1], 0.3, 1)) * (ph + 0.004), -sm2(TW.seg(q[1], 0, 0.3)) * 0.012);
          }
          TW.slide(parts[q[0] + '_drawer'], 0, 0, q[2] * travel);
        });
        if (parts.dst_flip) {
          TW.turn(parts.dst_flip, -flip * Math.PI, 0, 0);
          TW.slide(parts.dst_flip, 0, -lower * flipLift, 0);
        }
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('acoustic_dispenser'); } }

/* ---- centrifuge ---- */
try {
/* arch/centrifuge.js - archetype: centrifuges for plates, benchtop and floor standing.
   3 styles. benchtop_door: a low box loaded through a small door in the front (plate centrifuges for robots,
   optionally with a loader that carries the plate in). top_hatch: a benchtop centrifuge opened from the top
   (a hinged lid, or a fixed lid with a small motorised hatch). floor_tub: a tall floor cabinet with a lid on top.
   Inside: a round bowl and a swing-bucket rotor with 2 or 4 plate buckets.
   The body is drawn in horizontal layers, each 1 piece (the layers that hold the bowl are keyhole outlines), so
   no seam shows on a face. The plate stays in its bucket: only the Access2 shuttle carries it.
   A drawing only: the rotor turns and the buckets swing out to show how the machine works; nothing is computed. */
(function (TW) {
  'use strict';
  var S = TW.SBS, PI = Math.PI;

  TW.doc.centrifuge = {
    title: 'Centrifuge',
    describes: 'Plate centrifuges for automation and swing-bucket benchtop and floor centrifuges: Agilent VSpin ' +
      '(Microplate Centrifuge) with or without the Access2 loader, BioNex HiG4, Hettich Rotanta 460 Robotic, Sigma ' +
      '4-5KRL, Eppendorf 5810 R and 5920 R, Thermo Sorvall Legend, Beckman Allegra, Kubota and similar boxes with a ' +
      'swing-bucket plate rotor.',
    features: {
      style: { 'default': 'benchtop_door', values: ['benchtop_door', 'top_hatch', 'floor_tub'], meaning: 'benchtop_door = low box loaded through a door in the front; top_hatch = benchtop centrifuge opened from the top; floor_tub = tall floor cabinet opened from the top' },
      lid: { 'default': 'auto', values: ['auto', 'hinge', 'hatch', 'round'], meaning: 'top styles: hinge = rectangular lid hinged at the back; hatch = fixed lid with a small motorised hatch that slides back over the presented bucket; round = round lid hinged at the back; auto = hinge for top_hatch, round for floor_tub' },
      door: { 'default': 'slide_up', values: ['slide_up', 'slide_side', 'flap'], meaning: 'benchtop_door: how the front door opens: slide_up and slide_side step back behind the face and slide inside the wall (slide_side parts in 2 leaves when there is no room beside the opening for 1); flap drops on a bottom hinge' },
      buckets: { 'default': 2, values: [2, 4], meaning: 'number of swing buckets on the rotor' },
      rotor_mm: { 'default': 0, range: [0, 400], meaning: 'radius from the rotor axis to the bucket centre (0 = the smallest that fits the buckets)' },
      labware: { 'default': 'plate', values: ['plate', 'deepwell', 'none'], meaning: 'what sits in the buckets' },
      loader: { 'default': false, values: [true, false], meaning: 'benchtop_door: accessory loader in front of the door (Access2 style) whose shuttle carries the plate in and out' },
      base_mm: { 'default': 20, range: [0, 150], meaning: 'height of the recessed base (feet included)' },
      round_mm: { 'default': 12, range: [0, 60], meaning: 'benchtop_door: radius of the top front and top back edges' },
      front_h: { 'default': 0.72, range: [0.3, 1], meaning: 'top styles: height of the upright front as a fraction of the body height; above it the control panel slopes back' },
      slope_run_mm: { 'default': 110, range: [0, 300], meaning: 'top styles: how far the sloped control panel runs back' },
      lid_mm: { 'default': 55, range: [20, 200], meaning: 'top styles: lid thickness (it is part of the height)' },
      window: { 'default': false, values: [true, false], meaning: 'round glass port over the rotor: see-through in the lid (top styles), a smoked round window on the top (benchtop_door)' },
      band: { 'default': 'none', values: ['none', 'dark', 'accent', 'body2'], meaning: 'benchtop_door: colour key of a horizontal band across the front that holds the door' },
      band_h_mm: { 'default': 70, range: [30, 250], meaning: 'height of that band' },
      screen: { 'default': 'panel', values: ['none', 'panel', 'front'], meaning: 'display: on the sloped control panel (top styles), or on the upright front' },
      screen_x: { 'default': 0.45, range: [-1, 1], meaning: 'display position across the width' },
      screen_mm: { 'default': [110, 60], meaning: 'display width and height in mm' },
      light: { 'default': true, values: [true, false], meaning: 'status light strip on the front' },
      vents: { 'default': true, values: [true, false], meaning: 'hairline vent slots on the sides (and the lower front of a floor cabinet)' }
    },
    parts: ['door (door2: the 2nd leaf of a parting door) or lid or hatch', 'rotor', 'bucket0 .. bucket3', 'plate (in bucket 0)', 'loader (accessory)', 'shuttle', 'loader_plate'],
    colors: ['body', 'body2', 'base', 'inside', 'dark', 'accent', 'glass', 'metal', 'plate', 'screen', 'rubber']
  };

  /* ---------------------------------------------------------------- helpers (shared by this group's files) */
  /* clip a 2D polygon to one side of a line: coordinate i (0 = u, 1 = v) >= v0 (keep = 1) or <= v0 (keep = -1) */
  function clip(poly, i, v0, keep) {
    var out = [], n = poly.length, a, P, Q, pin, qin, s;
    for (a = 0; a < n; a++) {
      P = poly[a]; Q = poly[(a + 1) % n];
      pin = keep > 0 ? P[i] >= v0 - 1e-9 : P[i] <= v0 + 1e-9;
      qin = keep > 0 ? Q[i] >= v0 - 1e-9 : Q[i] <= v0 + 1e-9;
      if (pin) out.push(P);
      if (pin !== qin) { s = (v0 - P[i]) / (Q[i] - P[i]); out.push([P[0] + (Q[0] - P[0]) * s, P[1] + (Q[1] - P[1]) * s]); }
    }
    return out;
  }
  function area(poly) {
    var s = 0, i, j, n = poly.length;
    for (i = 0; i < n; i++) { j = (i + 1) % n; s += poly[i][0] * poly[j][1] - poly[j][0] * poly[i][1]; }
    return s / 2;
  }
  /* a side-profile prism (u = z, v = y) len wide centred on x; skipped when empty */
  function prism(p, poly, len, x, color, opts) {
    if (poly.length >= 3 && Math.abs(area(poly)) > 1e-7 && len > 1e-4) p.ext(poly, len, x, 0, 0, color, opts || { edge: false, smooth: true });
  }
  /* the silhouette of a side profile extruded from x0 to x1: both side outlines and the sharp lateral edges */
  function outline(p, prof, x0, x1, color) {
    var n = prof.length, i, a, b, c, l1, l2, cs;
    p.line(prof.map(function (q) { return [x0, q[1], q[0]]; }), color, { closed: true });
    p.line(prof.map(function (q) { return [x1, q[1], q[0]]; }), color, { closed: true });
    for (i = 0; i < n; i++) {
      a = prof[(i + n - 1) % n]; b = prof[i]; c = prof[(i + 1) % n];
      l1 = Math.hypot(b[0] - a[0], b[1] - a[1]); l2 = Math.hypot(c[0] - b[0], c[1] - b[1]);
      cs = l1 && l2 ? ((b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1])) / (l1 * l2) : 1;
      if (cs < 0.82) p.line([[x0, b[1], b[0]], [x1, b[1], b[0]]], color);
    }
  }
  /* top view (u = x, v = z) of a ring sector: outer arc a0..a1 at r1, inner arc back at r0 */
  function annulus(cx, cz, r0, r1, a0, a1, n) {
    var pts = [], i, a;
    for (i = 0; i <= n; i++) { a = a0 + (a1 - a0) * i / n; pts.push([cx + r1 * Math.cos(a), cz + r1 * Math.sin(a)]); }
    for (i = n; i >= 0; i--) { a = a0 + (a1 - a0) * i / n; pts.push([cx + r0 * Math.cos(a), cz + r0 * Math.sin(a)]); }
    return pts;
  }
  /* Seam-free slabs with a hole. A body built from pieces that butt on a visible face shows a faint light line
     where an inner face of one piece meets that face (the polygon offset lets the inner face through). So a slab
     with a hole is 1 polygon: the outer outline, a zero-width slit, the hole traversed the other way, and back
     out the slit. The slit runs toward the back left, edge-on to the usual 3/4 view, so its 2 faces never show. */
  var SLIT = (function () { var x = -0.56, z = -0.83, l = Math.sqrt(x * x + z * z); return [x / l, z / l]; })();
  var NC = 28;                                                       /* sides of every round hole and ring */
  /* where a ray from p along d first leaves the polygon outer: {i: edge index, q: point} */
  function rayHit(outer, p, d) {
    var best = null, n = outer.length, i, a, b, ex, ez, den, s, u;
    for (i = 0; i < n; i++) {
      a = outer[i]; b = outer[(i + 1) % n]; ex = b[0] - a[0]; ez = b[1] - a[1];
      den = d[0] * ez - d[1] * ex;
      if (Math.abs(den) < 1e-12) continue;
      s = ((a[0] - p[0]) * ez - (a[1] - p[1]) * ex) / den;
      u = ((a[0] - p[0]) * d[1] - (a[1] - p[1]) * d[0]) / den;
      if (s > 1e-7 && u >= -1e-6 && u <= 1 + 1e-6 && (!best || s < best.s)) best = { i: i, s: s, q: [p[0] + d[0] * s, p[1] + d[1] * s] };
    }
    return best;
  }
  /* outer: counter-clockwise top view [[x, z], ...]; hole: clockwise, starting at the vertex the slit leaves from */
  function keyhole(outer, hole) {
    var hit = rayHit(outer, hole[0], SLIT), out = [], i;
    if (!hit) return outer;
    for (i = 0; i < outer.length; i++) {
      out.push(outer[i]);
      if (i === hit.i) { out.push(hit.q); hole.forEach(function (h) { out.push(h); }); out.push(hole[0], hit.q); }
    }
    return out;
  }
  /* clockwise circle starting at the slit vertex; reverse = counter-clockwise */
  function circlePts(cx, cz, r, reverse) {
    var a0 = Math.atan2(SLIT[1], SLIT[0]), pts = [], i;
    for (i = 0; i < NC; i++) { var a = a0 + (reverse ? 1 : -1) * i * 2 * PI / NC; pts.push([cx + r * Math.cos(a), cz + r * Math.sin(a)]); }
    return pts;
  }
  function rectCCW(x0, x1, z0, z1) { return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]; }
  /* slab (top view outer, CCW) with a round hole, from y up by t */
  function slabHole(p, outer, cx, cz, r, y, t, color) {
    p.ext(keyhole(outer, circlePts(cx, cz, r)), t, 0, y, 0, color, { axis: 'y', edge: false, smooth: true });
  }
  /* a ring standing on y, t tall (a bowl wall, a lid rim). With a gap (radians, centred on gapAt) it is a C. */
  function ring(p, cx, y, cz, r0, r1, t, color, gapAt, gap) {
    if (gap > 0) p.ext(annulus(cx, cz, r0, r1, gapAt + gap / 2, gapAt + 2 * PI - gap / 2, NC), t, 0, y, 0, color, { axis: 'y', edge: false, smooth: true });
    else p.ext(keyhole(circlePts(cx, cz, r1, true), circlePts(cx, cz, r0)), t, 0, y, 0, color, { axis: 'y', edge: false, smooth: true });
  }
  function circle(p, cx, y, cz, r, color, n) {
    var pts = [], i; n = n || 28;
    for (i = 0; i < n; i++) pts.push([cx + r * Math.cos(i / n * 2 * PI), y, cz + r * Math.sin(i / n * 2 * PI)]);
    p.line(pts, color, { closed: true });
  }
  function rect(p, x0, x1, y0, y1, z, color) { p.line([[x0, y0, z], [x1, y0, z], [x1, y1, z], [x0, y1, z]], color, { closed: true }); }

  /* ---------------------------------------------------------------- the builder */
  TW.arch.centrifuge = function (spec) {
    var k = TW.begin(spec, 'centrifuge'), f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, clamp = TW.clamp;
    var style = f.style === 'top_hatch' || f.style === 'floor_tub' ? f.style : 'benchtop_door';
    var front = style === 'benchtop_door', floor = style === 'floor_tub';
    var lidKind = f.lid === 'hinge' || f.lid === 'hatch' || f.lid === 'round' ? f.lid : (floor ? 'round' : 'hinge');
    var nb = (f.buckets | 0) === 4 ? 4 : 2;
    var hasPlate = f.labware !== 'none', ph = f.labware === 'deepwell' ? 0.044 : S.h;
    var hb = Math.min(mm(f.base_mm), h * (floor ? 0.12 : 0.15)), fh = hb > 0.012 ? Math.min(0.01, hb * 0.5) : 0;
    var back = -d / 2, i;

    /* bucket and rotor sizes: the buckets carry an SBS plate, long side tangential */
    var bw = S.w + 0.016, bd = S.d + 0.012, ft = 0.004;            /* bucket: tangential width, radial depth, floor */
    var L = ph + 0.03;                                               /* pivot pin above the bucket floor */
    var ext = Math.max(bd / 2, L + ft + 0.006);                      /* radial reach past the pivot, at rest or swung */
    var Rmin = nb === 4 ? bd / 2 + bw / 2 + 0.012 : 0.03 + bd / 2 + 0.008;

    /* ---- the body: a side profile, cut around a cavity that holds the bowl ---- */
    /* depth kept in front of the body for what stands on its face: the door (benchtop_door), or a screen or the
       status light on the upright front (top styles) */
    var upright = !front && (f.screen === 'front' || (f.screen === 'panel' && !(f.front_h < 1 && f.slope_run_mm > 20)));
    var skin = front ? 0.004 : (upright ? 0.002 : (f.light ? 0.0015 : 0)), zf = d / 2 - skin, D = d - skin, zc = -skin / 2;
    var lidH = front ? 0 : clamp(mm(f.lid_mm), 0.02, (h - hb) * 0.3);
    var ydeck = h - lidH;                                            /* top of the body */
    var Hb = ydeck - hb, prof, r = 0, up = Hb, run = 0, zp;
    var winT = front && f.window ? 0.0006 : 0;                       /* a smoked window lies on the top: room for it */
    if (front) {
      r = Math.min(mm(f.round_mm), Hb * 0.2, D * 0.15);
      prof = TW.rrect(D, Hb - winT, [r, r, 0, 0], 5);
      zp = zf;
    } else {
      up = clamp(f.front_h, 0.3, 1) * Hb;
      run = up < Hb ? Math.min(mm(f.slope_run_mm), D * 0.35) : 0;
      prof = TW.hood(D, Hb, up, run);
      zp = zf - run;                                                 /* where the flat top starts */
    }
    prof = prof.map(function (q) { return [q[0] + zc, q[1] + hb]; });

    var wall = 0.014, fw = front ? Math.max(0.02, r) : 0.015;
    var zA = back + Math.max(wall, front ? r : 0), zB = (front ? zf - fw : zp - 0.02);
    var rbMax = Math.min(w / 2 - wall, (zB - zA) / 2) - 0.006;
    var R = f.rotor_mm > 0 ? mm(f.rotor_mm) : Rmin + 0.006;
    R = Math.max(0.04, Math.min(Math.max(R, Rmin), rbMax - 0.01 - ext));
    var rb = Math.max(0.06, Math.min(rbMax, Math.max(R + ext, Math.hypot(R + 0.012, bw / 2 + 0.012)) + 0.01));
    var cz = front ? zB - rb - 0.006 : (zA + zB) / 2;
    var hx = rb + 0.006, cz0 = cz - rb - 0.006, cz1 = cz + rb + 0.006;
    var tt = 0.012, yt = (front ? h : ydeck) - tt;                    /* underside of the top slab or deck */
    var need = Math.max(L + ft + 0.025, bd + 0.025);
    var yb = front ? hb + 0.02 : Math.max(hb + 0.02, yt - need - 0.03);    /* bowl floor */
    var yp = front ? Math.min(yt - 0.02, yb + Math.max(L + ft + 0.014, bd / 2 + 0.012)) : Math.max(yb + bd / 2 + 0.01, yt - 0.024);
    var plateY = yp - L + ft;                                        /* bottom of the plate in a resting bucket */

    /* door opening of the benchtop style, in front of bucket 0 */
    var dw = Math.min(bw + 0.024, 2 * hx - 0.01), dy0 = plateY - 0.012;
    var dy1 = Math.min(yt - 0.006, plateY + ph + 0.024, h - winT - r - 0.004);    /* stays below the rounded top edges */
    var dx0 = -dw / 2, dx1 = dw / 2;

    /* base */
    if (hb > 0) {
      if (fh) TW.feet(k, w, D, { h: fh, r: 0.016, inset: 0.05 });
      k.box(w - 0.03, hb - fh, D - 0.03, 0, fh, zc, 'base', { edge: 'soft' });
    }
    /* ---- body in horizontal layers, each 1 piece, so no seam shows on a face. A layer that holds the bowl is a
       top-view outline extruded upward with the bowl as its hole (a keyhole: see slabHole). ---- */
    var gapA = front ? 2 * Math.asin(Math.min(0.99, (dw / 2) / rb)) : 0;
    var yBowl = front ? dy0 : yb, yRim = front ? dy1 : ydeck;       /* the bowl wall runs between these */
    if (front) {
      /* below the door, solid; at the door, an outline with a channel from the door into the bowl; above, solid */
      prism(k, clip(prof, 1, dy0, -1), w, 0, 'body');
      var arc = annulus(0, cz, rb, rb, gapA / 2 + PI / 2, PI / 2 + 2 * PI - gapA / 2, NC).slice(0, NC + 1).reverse();
      var band = [[-w / 2, back], [w / 2, back], [w / 2, zf], [dx1, zf]].concat(arc).concat([[dx0, zf], [-w / 2, zf]]);
      k.ext(band, dy1 - dy0, 0, dy0, 0, 'body', { axis: 'y', edge: false, smooth: true });
      prism(k, clip(prof, 1, dy1, 1), w, 0, 'body');
      /* the tunnel through the front wall, lined so it reads as an opening */
      var tz = (cz1 + zf) / 2, tl = zf - cz1;
      k.box(dw - 0.002, 0.001, tl, 0, dy0 + 0.001, tz, 'inside', { edge: false });
      [-1, 1].forEach(function (s) { k.box(0.001, dy1 - dy0 - 0.002, tl, s * (dw / 2 - 0.0015), dy0 + 0.001, tz, 'inside', { edge: false }); });
      if (f.window) {
        /* a smoked round window lying on the top over the rotor */
        var wr = Math.min(rb * 0.62, 0.11);
        k.cyl(wr, winT, 0, h - winT, cz, TW.mix(k.c.glass, k.c.screen, 0.5), { seg: NC, edge: 'soft' });
      }
    } else {
      /* below the bowl, solid; then 1 or 2 slabs with the bowl opening; the sloped control panel is a wedge in
         front of the upper slab, with its back edge drawn as the seam it is on the real machine */
      var ys = Math.max(yb, Math.min(hb + up, ydeck));
      prism(k, clip(prof, 1, yb, -1), w, 0, 'body');
      if (ys > yb + 0.002) slabHole(k, rectCCW(-w / 2, w / 2, back, zf), 0, cz, rb, yb, ys - yb, 'body');
      else ys = yb;
      if (ydeck > ys + 0.002) {
        slabHole(k, rectCCW(-w / 2, w / 2, back, zp), 0, cz, rb, ys, ydeck - ys, 'body');
        var wedge = clip(clip(prof, 1, ys, 1), 0, zp, 1);
        if (wedge.length >= 3 && Math.abs(area(wedge)) > 1e-7) {
          prism(k, wedge, w, 0, 'body');
          [-1, 1].forEach(function (s) { k.line([[s * w / 2, ys, zp], [s * w / 2, ydeck, zp]], 'edge'); });
        }
      }
      circle(k, 0, ydeck, cz, rb, 'soft', NC);
    }
    outline(k, prof, -w / 2, w / 2, 'edge');
    if (front) rect(k, dx0, dx1, dy0, dy1, zf, 'edge');

    /* bowl: wall ring, floor, drive shaft */
    ring(k, 0, yBowl, cz, rb - 0.006, rb, yRim - yBowl, 'inside', PI / 2, gapA);
    k.cyl(rb - 0.002, 0.002, 0, yBowl, cz, 'inside', { seg: NC, edge: false });
    circle(k, 0, yb + 0.002, cz, rb - 0.006, 'soft');
    k.cyl(0.014, yp - 0.03 - yb, 0, yb, cz, 'metal', { seg: 10, edge: false });

    /* ---- rotor: hub, yokes, swing buckets ---- */
    var rotor = k.part('rotor', [0, yp, cz]), buckets = [], bplate = null;
    rotor.cyl(0.032, 0.03, 0, -0.03, 0, 'metal', { seg: 18 });
    rotor.cyl(0.014, 0.014, 0, 0, 0, 'metal', { seg: 10, edge: false });
    var yz = bw / 2 + 0.006;                                         /* yoke arms beside the bucket ends */
    for (i = 0; i < nb; i++) {
      rotor.at([0, 0, 0], -PI / 2 + i * 2 * PI / nb, function () {
        [-1, 1].forEach(function (s) {
          rotor.box(R + 0.014 - 0.02, 0.012, 0.008, (R + 0.014 + 0.02) / 2, -0.006, s * yz, 'metal', { edge: 'soft' });
        });
        rotor.box(0.012, 0.012, 2 * yz + 0.008, 0.028, -0.006, 0, 'metal', { edge: false });
        var b = rotor.part('bucket' + i, [R, 0, 0]);
        b.box(bd, ft, bw, 0, -L, 0, 'body2', { edge: 'soft' });
        [-1, 1].forEach(function (s) {
          b.box(bd * 0.42, L + 0.004, 0.005, 0, -L, s * (bw / 2 - 0.0025), 'body2', { edge: 'soft' });
          b.cyl(0.005, 0.006, 0, 0, s * (bw / 2) + (s > 0 ? 0 : -0.006), 'metal', { axis: 'z', seg: 8, edge: false });
        });
        if (hasPlate) {
          if (i === 0) { bplate = b.part('plate', [0, -L + ft, 0]); TW.plate(bplate, 0, 0, 0, { ry: PI / 2, tall: ph > 0.03 }); }
          else TW.plate(b, 0, -L + ft, 0, { ry: PI / 2, tall: ph > 0.03, wells: i % 2 ? 96 : 0 });
        }
        buckets.push(b);
      });
    }

    /* ---- the front of a benchtop_door box: band, door, light, screen ---- */
    var zface = zf, split = false, dxs = 0, dzs = 0, doorKind = 'slide_up';
    if (front) {
      var hasBand = f.band !== 'none' && k.c[f.band];
      if (hasBand) {
        var bh = Math.max(mm(f.band_h_mm), dy1 - dy0 + 0.03), by0 = clamp((dy0 + dy1) / 2 - bh / 2, hb, Math.max(hb, h - r - bh - 0.004));
        bh = Math.min(bh, h - r - by0 - 0.002);
        k.box(dx0 - 0.012 + w / 2, bh, 0.002, (dx0 - 0.012 - w / 2) / 2, by0, zf + 0.001, f.band, { edge: 'soft' });
        k.box(w / 2 - dx1 - 0.012, bh, 0.002, (dx1 + 0.012 + w / 2) / 2, by0, zf + 0.001, f.band, { edge: 'soft' });
        if (dy0 - 0.012 > by0) k.box(dw + 0.024, dy0 - 0.012 - by0, 0.002, 0, by0, zf + 0.001, f.band, { edge: false });
        if (by0 + bh > dy1 + 0.012) k.box(dw + 0.024, by0 + bh - dy1 - 0.012, 0.002, 0, dy1 + 0.012, zf + 0.001, f.band, { edge: false });
        zface = zf + 0.002;
      }
      doorKind = f.door === 'slide_side' || f.door === 'flap' ? f.door : 'slide_up';
      var dcol = hasBand ? TW.mix(k.c[f.band], '#ffffff', 0.25) : 'body2';
      /* the door slides behind the front face into the wall; a sliding door with no room beside the opening
         for 1 leaf parts in 2 leaves */
      var dt = d / 2 - zface, dH = dy1 - dy0 + 0.016;
      split = doorKind === 'slide_side' && w / 2 - dw / 2 - 0.012 < dw + 0.016;
      if (split) {
        [['door', -1], ['door2', 1]].forEach(function (lf) {
          var leaf = k.part(lf[0], [lf[1] * (dw / 4 + 0.004), dy0 - 0.008, zface]);
          leaf.box(dw / 2 + 0.008, dH, dt, 0, 0, dt / 2, dcol);
        });
        dxs = Math.min(dw / 2 + 0.012, w / 2 - dw / 2 - 0.016);
      } else {
        var door = k.part('door', [0, dy0 - 0.008, zface]);
        door.box(dw + 0.016, dH, dt, 0, 0, dt / 2, dcol);
        dxs = Math.max(0.02, Math.min(dw + 0.03, w / 2 - dw / 2 - 0.012));
      }
      dzs = d / 2 - zf + 0.006;                                       /* deep enough that its hairlines do not show through the face */
      if (f.light) TW.statusbar(k, 0.03, clamp(dx1 + 0.05, -w / 2 + 0.04, w / 2 - 0.04), (dy0 + dy1) / 2 - 0.002, zface);
      if (f.screen === 'front' || f.screen === 'panel') {
        var sm = f.screen_mm || [110, 60], sw = Math.min(mm(sm[0]), w * 0.4), sh = Math.min(mm(sm[1]), h - r - dy1 - 0.04);
        if (sh > 0.025) TW.screen(k, sw, sh, clamp(f.screen_x, -1, 1) * (w / 2 - sw / 2 - 0.03), dy1 + 0.024, zf, { t: 0.002 });
      }
    }

    /* ---- the lid of the top styles ---- */
    var lid = null, hatch = null, hatchD = 0, lidAng = 1.2, rl = 0;
    if (!front) {
      var lz0 = back + 0.006, lz1 = zp - 0.004, Ld = lz1 - lz0, lw = w - 0.012;
      if (lidKind === 'round') {
        rl = Math.min(rb + 0.04, w / 2 - 0.012, cz - lz0, lz1 - cz);
        lid = k.part('lid', [0, ydeck, cz - rl]);
        if (f.window) {
          var rw = Math.min(rb * 0.55, rl - 0.04);
          ring(lid, 0, 0, rl, rw, rl, lidH, 'body2', 0, 0);
          lid.cyl(rw, 0.004, 0, lidH - 0.006, rl, 'glass', { glass: 0.3, seg: 28, edge: false });
          circle(lid, 0, lidH, rl, rw, 'soft');
        } else lid.cyl(rl, lidH, 0, 0, rl, 'body2', { seg: 32, edge: false });
        circle(lid, 0, lidH, rl, rl, 'edge', 32); circle(lid, 0, 0.001, rl, rl, 'edge', 32);
        lid.box(0.10, 0.012, 0.025, 0, lidH * 0.4, 2 * rl - 0.01, 'dark', { edge: false });
        k.box(0.12, 0.022, 0.03, 0, ydeck, cz - rl - 0.006, 'body2', { edge: 'soft' });   /* hinge block */
        lidAng = 1.3;
      } else if (lidKind === 'hatch') {
        /* fixed lid with a rectangular hole over bucket 0, and the hatch that closes it */
        var hz = cz + R, hw = S.w + 0.03, hd = Math.min(S.d + 0.03, lz1 - hz - 0.02 + S.d / 2 + 0.015);
        var hz0 = hz - hd / 2, hz1 = hz + hd / 2;
        /* 1 piece with the hole (no seams), its walls lined dark so the open hatch shows a hole */
        k.ext(keyhole(rectCCW(-lw / 2, lw / 2, lz0, lz1), [[-hw / 2, hz0], [-hw / 2, hz1], [hw / 2, hz1], [hw / 2, hz0]]), lidH, 0, ydeck, 0, 'body2', { axis: 'y', edge: false });
        k.box(lw, lidH, Ld, 0, ydeck, (lz0 + lz1) / 2, null, { wire: true });
        k.line([[-hw / 2, h, hz0], [hw / 2, h, hz0], [hw / 2, h, hz1], [-hw / 2, h, hz1]], 'edge', { closed: true });
        var dk = TW.mix(k.c.inside, k.c.screen, 0.6), lh = lidH - 0.010;
        k.box(hw - 0.003, lh, 0.001, 0, ydeck + 0.0005, hz0 + 0.001, dk, { edge: false });
        k.box(hw - 0.003, lh, 0.001, 0, ydeck + 0.0005, hz1 - 0.001, dk, { edge: false });
        [-1, 1].forEach(function (s) { k.box(0.001, lh, hd - 0.003, s * (hw / 2 - 0.001), ydeck + 0.0005, hz, dk, { edge: false }); });
        /* the deck under the hole is the bowl opening, so the hole shows the bucket below. The hatch drops into
           the lid and slides back inside it. */
        hatch = k.part('hatch', [0, h - 0.008, hz1]);
        hatch.box(hw - 0.002, 0.008, hd - 0.002, 0, 0, -hd / 2, 'body', { edge: 'soft' });
        hatch.box(0.05, 0.0012, 0.008, 0, 0.0067, -0.012, 'dark', { edge: false });
        hatchD = Math.min(hd + 0.012, hz0 - lz0 - 0.006);
      } else {
        lid = k.part('lid', [0, ydeck, lz0]);
        if (f.window) {
          var rw2 = Math.min(rb * 0.55, 0.10);
          lid.ext(keyhole(rectCCW(-lw / 2, lw / 2, 0, Ld), circlePts(0, cz - lz0, rw2)), lidH, 0, 0, 0, 'body2', { axis: 'y', edge: false, smooth: true });
          lid.cyl(rw2 + 0.003, 0.004, 0, lidH - 0.006, cz - lz0, 'glass', { glass: 0.3, seg: 28, edge: false });
          circle(lid, 0, lidH, cz - lz0, rw2, 'soft');
          lid.box(lw, lidH, Ld, 0, 0, Ld / 2, null, { wire: true });
        } else {
          var rr = Math.min(0.02, lidH * 0.45);
          lid.ext(TW.rrect(Ld, lidH, [0, rr, 0, 0], 4), lw, 0, 0, Ld / 2, 'body2', { smooth: true });
        }
        lid.box(Math.min(0.2, lw * 0.4), 0.006, 0.004, 0, lidH * 0.3, Ld - 0.002, TW.mix(k.c.dark, k.c.body2, 0.45), { edge: false });     /* grip */
        lid.box(lw - 0.03, 0.002, Ld - 0.03, 0, -0.0005, Ld / 2, 'inside', { edge: false });       /* underside */
        lidAng = 1.2;
      }
      /* control panel on the slope */
      var rise = ydeck - (hb + up), len = Math.sqrt(run * run + rise * rise);
      if (f.screen === 'panel' && run > 0.02 && rise > 0.02) {
        var tilt = Math.atan2(run, rise), sm2 = f.screen_mm || [110, 60];
        var sw2 = Math.min(mm(sm2[0]), w * 0.4), sh2 = Math.min(mm(sm2[1]), len - 0.03), off = (len - sh2) / 2;
        TW.screen(k, sw2, sh2, clamp(f.screen_x, -1, 1) * (w / 2 - sw2 / 2 - 0.04), hb + up + off * Math.cos(tilt), zf - off * Math.sin(tilt), { tilt: tilt, t: 0.002 });
      } else if (f.screen === 'front' || f.screen === 'panel') {
        var sm3 = f.screen_mm || [110, 60], sw3 = Math.min(mm(sm3[0]), w * 0.4), sh3 = Math.min(mm(sm3[1]), up * 0.3);
        TW.screen(k, sw3, sh3, clamp(f.screen_x, -1, 1) * (w / 2 - sw3 / 2 - 0.04), hb + up - sh3 - 0.03, zf, { t: 0.002 });
      }
      if (f.light) TW.statusbar(k, Math.min(0.12, w * 0.2), 0, hb + up - 0.022, zf, { t: 0.0015 });
      if (floor) {
        /* the lower front of a floor cabinet: a service panel outline and a vent grille */
        var py0 = hb + 0.03, py1 = hb + up * 0.62;
        if (py1 - py0 > 0.1) {
          rect(k, -w / 2 + 0.03, w / 2 - 0.03, py0, py1, zf + 0.0005, 'soft');
          TW.vent(k, w * 0.5, 0.06, 0, py0 + 0.03, zf + 0.0005, { n: 6 });
        }
      }
    }
    if (f.vents) {
      var vy = hb + (front ? 0.03 : Math.min(0.06, up * 0.15)), vh = Math.min(0.12, (front ? h - hb : up) * 0.3);
      TW.vent(k, D * 0.3, vh, w / 2, vy, zc - D * 0.22, { face: 'right', n: 6 });
      TW.vent(k, D * 0.3, vh, -w / 2, vy, zc - D * 0.22, { face: 'left', n: 6 });
    }

    /* ---- accessory loader in front of the door: a stage with a shuttle that carries the plate in ---- */
    var useLoader = front && f.loader && hasPlate, travel = 0;
    if (useLoader) {
      var LW = Math.max(0.24, dw + 0.08), LD = Math.max(0.2, S.d + 0.11), lzf = d / 2 + 0.012;
      var ly = plateY - 0.004;                                       /* loader top = under the fork */
      var loader = k.part('loader', [0, 0, lzf + LD / 2], { accessory: true });
      loader.box(LW, ly, LD, 0, 0, 0, 'body2');
      loader.box(LW - 0.02, 0.002, LD - 0.02, 0, ly, 0, 'deck', { edge: 'soft' });
      [-1, 1].forEach(function (s) { loader.line([[s * 0.03, ly + 0.002, -LD / 2 + 0.01], [s * 0.03, ly + 0.002, LD / 2 - 0.01]], 'soft'); });
      TW.statusbar(loader, 0.03, LW / 2 - 0.035, ly - 0.03, LD / 2);
      /* a tunnel fairing from the loader to the door */
      var pz = 0.01;                                                 /* plate centre on the stage, loader frame */
      var shuttle = loader.part('shuttle', [0, ly, pz]);
      shuttle.box(S.w - 0.03, 0.003, S.d - 0.01, 0, 0.001, 0, 'metal', { edge: 'soft' });
      shuttle.box(0.07, 0.012, 0.022, 0, 0, S.d / 2 + 0.006, 'dark', { edge: false });
      var splate = shuttle.part('loader_plate', [0, 0.004, 0]);
      TW.plate(splate, 0, 0, 0, { tall: ph > 0.03 });
      travel = (cz + R) - (lzf + LD / 2 + pz);                       /* negative: into the centrifuge */
    }

    /* ---- motion ---- */
    var dys = dy1 - dy0 + 0.03;
    var useIndex = !useLoader;
    var IX = front ? [0.46, 0.58] : [0.40, 0.49];

    return k.done({
      animate: function (t, parts) {
        var u = TW.loop(t), o = TW.open(t), j;
        /* a sliding door first steps back behind the face, then slides inside the wall */
        var dIn = TW.smooth(TW.seg(o, 0, 0.22)), dGo = TW.smooth(TW.seg(o, 0.2, 1));
        if (parts.door) {
          if (doorKind === 'slide_side') {
            TW.slide(parts.door, -dGo * dxs, 0, -dIn * dzs);
            if (parts.door2) TW.slide(parts.door2, dGo * dxs, 0, -dIn * dzs);
          } else if (doorKind === 'flap') TW.turn(parts.door, o * 1.45, 0, 0);
          else TW.slide(parts.door, 0, dGo * dys, -dIn * dzs);
        }
        if (parts.lid) TW.turn(parts.lid, -o * lidAng, 0, 0);
        /* the hatch drops into the lid, then slides back inside it */
        if (parts.hatch) TW.slide(parts.hatch, 0, -TW.smooth(TW.seg(o, 0, 0.15)) * 0.012, -TW.smooth(TW.seg(o, 0.12, 1)) * hatchD);
        /* the loader shuttle carries the plate in and brings it back out; the plate stays put otherwise */
        if (useLoader && parts.shuttle) {
          var x = TW.key(u, [[0, 0], [0.19, 0], [0.25, 1], [0.26, 1], [0.32, 0], [0.35, 0], [0.41, 1], [0.42, 1], [0.48, 0], [1, 0]]);
          TW.slide(parts.shuttle, 0, 0, x * travel);
          var carrying = u > 0.255 && u < 0.415;
          parts.loader_plate.visible = carrying;
          if (parts.plate) parts.plate.visible = !carrying;
        }
        /* rotor: index by 1 bucket while open, then a spin with the door closed; whole turns in total */
        var idx = useIndex ? TW.smooth(TW.seg(u, IX[0], IX[1])) / nb : 0;
        var turns = idx + (2 - (useIndex ? 1 / nb : 0)) * TW.smooth(TW.seg(u, 0.66, 0.96));
        TW.turn(parts.rotor, 0, -(turns - Math.floor(turns)) * 2 * PI, 0);
        var sw = 1.32 * TW.win(u, 0.70, 0.77, 0.85, 0.92);
        for (j = 0; j < nb; j++) TW.turn(parts['bucket' + j], 0, 0, sw);
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('centrifuge'); } }

/* ---- chem_benchtop ---- */
try {
/* arch/chem_benchtop.js - benchtop chemistry devices, 1 archetype with 7 styles:
   evaporator (centrifugal evaporator: a box with a round lid over a turning rotor), rotovap (rotary evaporator:
   heating bath, a drive on a post that lifts, a tilted flask that turns, condenser and receiving flask),
   reactor (small automated lab reactor: base with a sloped terminal, a thermostat block with glass reactors and
   overhead stirrers), balance (analytical balance: base, glass draft shield with sliding doors, terminal),
   doser (powder dosing: a balance with a tower, a dosing head that lowers, an optional vial carousel),
   titrator (titrator or Karl Fischer: a unit with burettes, a stirrer with a beaker or a KF cell under a
   titration head, an optional sample changer), meter (pH or conductivity meter with an electrode arm).
   A drawing only: it shows what the instrument looks like and how it moves. */
(function (TW) {
  'use strict';
  var mm = TW.mm, clamp = TW.clamp;

  TW.doc.chem_benchtop = {
    title: 'Benchtop chemistry device',
    describes: 'Benchtop chemistry devices: centrifugal evaporators (Genevac EZ-2, HT series, Thermo SpeedVac), ' +
      'rotary evaporators (Buchi Rotavapor R-300 and R-100, Heidolph Hei-VAP, IKA RV 10), small automated reactors ' +
      '(Mettler Toledo EasyMax and OptiMax), analytical balances (Mettler Toledo XPR and XSR, Sartorius Cubis II), ' +
      'powder dosing (Mettler Toledo Quantos, Chemspeed-like dosing heads), titrators and Karl Fischer titrators ' +
      '(Metrohm Titrando and OMNIS, Mettler Toledo Excellence T5/T7 and C30S), pH and conductivity meters ' +
      '(Mettler Toledo SevenExcellence, Thermo Orion).',
    features: {
      style: { 'default': 'balance', values: ['evaporator', 'rotovap', 'reactor', 'balance', 'doser', 'titrator', 'meter'], meaning: 'which kind of device' },
      screen: { 'default': 'auto', values: ['auto', 'slope', 'terminal', 'none'], meaning: 'touchscreen: auto = where the style usually has it; slope = on a sloped front; terminal = a separate tilted terminal in front; none' },
      screen_x: { 'default': 0, range: [-1, 1], meaning: 'screen position across its face' },
      screen_mm: { 'default': [130, 85], meaning: 'screen width and height in mm' },
      front_h: { 'default': 0.55, range: [0.2, 1], meaning: 'evaporator, reactor: upright part of the front as a fraction of the body height (the rest slopes back)' },
      slope_mm: { 'default': 120, range: [0, 300], meaning: 'evaporator, reactor: how far the top of the slope is set back' },
      lid: { 'default': 'round', values: ['round', 'flat'], meaning: 'evaporator: a round lid hinged at its back, or a flat rectangular lid' },
      window: { 'default': 'center', values: ['center', 'full', 'none'], meaning: 'evaporator: window in the lid (center disc, the whole lid clear, or none)' },
      body_h: { 'default': 0.4, range: [0.15, 0.7], meaning: 'reactor: height of the base unit as a fraction of the height' },
      reactors: { 'default': 2, range: [1, 4], meaning: 'reactor: glass reactors in the thermostat block' },
      reactor_mm: { 'default': [60, 150], meaning: 'reactor: glass reactor diameter and visible height in mm' },
      bath_side: { 'default': 'right', values: ['left', 'right'], meaning: 'rotovap: which side the heating bath is on (the drive post is on the other)' },
      condenser: { 'default': 'vertical', values: ['vertical', 'diagonal'], meaning: 'rotovap: condenser upright above the drive, or leaning back along the flask axis' },
      flask_mm: { 'default': 130, range: [60, 240], meaning: 'rotovap: evaporating flask diameter' },
      tilt_deg: { 'default': 28, range: [15, 45], meaning: 'rotovap: angle of the flask axis below level' },
      shield: { 'default': 'glass', values: ['glass', 'none'], meaning: 'balance, doser: glass draft shield with sliding doors, or an open pan (precision balance)' },
      shield_h: { 'default': 0.85, range: [0.3, 1], meaning: 'balance: top of the draft shield as a fraction of the height' },
      terminal_mm: { 'default': 130, range: [0, 250], meaning: 'balance, doser, titrator: depth of the terminal in front of the base (0 = none)' },
      carousel: { 'default': false, values: [true, false], meaning: 'doser: vial carousel under the dosing head; titrator: a sample changer with a ring of beakers' },
      vessel: { 'default': 'beaker', values: ['beaker', 'cell'], meaning: 'titrator: open beaker under a titration head, or a closed Karl Fischer cell' },
      burettes: { 'default': 2, range: [0, 4], meaning: 'titrator: burettes (glass cylinders with drives) on the unit, or dosing units on reagent bottles' },
      burette: { 'default': 'glass', values: ['glass', 'bottle'], meaning: 'titrator: glass burettes standing on the unit, or dosing units sitting on reagent bottles beside it' },
      unit_w: { 'default': 0.5, range: [0.25, 0.8], meaning: 'titrator, meter: width of the main unit as a fraction of the width' },
      side: { 'default': 'right', values: ['left', 'right'], meaning: 'titrator, meter: which side the stand or the electrode arm is on' },
      light: { 'default': true, values: [true, false], meaning: 'status light on the front' }
    },
    parts: ['lid', 'rotor', 'lift', 'flask', 'heads', 'stir1', 'stir2', 'stir3', 'stir4', 'door_l', 'door_r', 'top', 'head', 'carousel', 'stirbar', 'arm'],
    colors: ['body', 'body2', 'base', 'inside', 'dark', 'accent', 'glass', 'metal', 'liquid', 'plate', 'screen', 'rubber']
  };

  /* a sphere of n slices along an axis ('x' or 'y'), centred at (x, y, z). Open slices, rims as latitude lines. */
  function sphere(p, R, x, y, z, col, o) {
    o = o || {};
    var n = o.n || 6, i, s0, s1, r0, r1, ax = o.axis || 'y', a = o.from === undefined ? -R : o.from;
    var mid = Math.min(n - 1, Math.max(0, Math.floor(n * (0 - a) / (R - a))));    /* the slice that holds the equator */
    for (i = 0; i < n; i++) {
      s0 = a + (R - a) * i / n; s1 = a + (R - a) * (i + 1) / n;
      r0 = Math.sqrt(Math.max(0, R * R - s0 * s0)); r1 = Math.sqrt(Math.max(0, R * R - s1 * s1));
      p.cyl(Math.max(r0, 0.0008), s1 - s0, x + (ax === 'x' ? s0 : 0), y + (ax === 'y' ? s0 : 0), z, col,
        { axis: ax, r2: Math.max(r1, 0.0008), seg: o.seg || 12, glass: o.glass, caps: false,
          /* only the slice at the equator draws its rims: every rim would read as a striped lantern */
          edge: i === mid ? (o.edge === undefined ? 'soft' : o.edge) : false, outline: (i === mid && o.outline) ? o.outline : undefined });
    }
    /* 1 meridian through the axis, upright: with the equator rim it reads as a round flask from any side */
    if (o.edge !== false) {
      var pts = [], q, c, sn;
      for (i = 0; i <= 24; i++) {
        q = i / 24 * Math.PI * 2; c = Math.cos(q) * R; sn = Math.sin(q) * R;
        if (c < a) c = a;                                           /* a cut sphere: the flat end */
        pts.push(ax === 'x' ? [x + c, y + sn, z] : [x + sn, y + c, z]);
      }
      p.line(pts, 'soft');
    }
  }

  /* a tilted terminal: a wedge seen from the side with a screen on its sloped face. Front edge at z0, depth td. */
  function terminal(k, tw, td, th, x, y, z0, sw, sh) {
    var lo = Math.min(0.02, th * 0.4);
    k.ext([[z0 - td, 0], [z0, 0], [z0, lo], [z0 - td, th]], tw, x, y, 0, 'body2');
    var len = Math.sqrt(td * td + (th - lo) * (th - lo)), tilt = Math.atan2(td, th - lo);
    sh = Math.min(sh, len - 0.016); sw = Math.min(sw, tw - 0.02);
    if (sh > 0.02) TW.screen(k, sw, sh, x, y + lo + (len - sh) / 2 * Math.cos(tilt), z0 - (len - sh) / 2 * Math.sin(tilt), { tilt: tilt, t: 0.002 });
  }

  /* a framed glass draft shield over x0..x1, z0..z1, y0..y1 with a solid back wall, sliding side doors and top */
  function shield(k, x0, x1, z0, z1, y0, y1, o) {
    var fr = 0.01, W = x1 - x0, D = z1 - z0, H = y1 - y0, xc = (x0 + x1) / 2, zc = (z0 + z1) / 2;
    k.box(W, H, 0.02, xc, y0, z0 + 0.01, 'body', { edge: true });
    k.box(W, fr, fr, xc, y1 - fr, z1 - fr / 2, 'body2', { edge: 'soft' });
    [-1, 1].forEach(function (s) {
      k.box(fr, H - fr, fr, xc + s * (W / 2 - fr / 2), y0, z1 - fr / 2, 'body2', { edge: 'soft' });
      k.box(fr, fr, D - 0.02 - fr, xc + s * (W / 2 - fr / 2), y0, zc + 0.01 - fr / 2, 'body2', { edge: false });
      k.box(fr, fr, D - 0.02 - fr, xc + s * (W / 2 - fr / 2), y1 - fr, zc + 0.01 - fr / 2, 'body2', { edge: 'soft' });
    });
    k.box(W - 2 * fr, H - fr - fr, 0.004, xc, y0 + fr, z1 - 0.002, 'glass', { glass: true });
    k.box(W - 2 * fr, 0.003, 0.004, xc, y0, z1 - 0.004, 'body2', { edge: false });
    var parts = {};
    [['door_l', -1], ['door_r', 1]].forEach(function (e) {
      var g = k.part(e[0], [xc + e[1] * (W / 2 - 0.004), y0 + fr, zc + 0.01]);
      g.box(0.004, H - 2 * fr - 0.002, D - 0.02 - fr, 0, 0, -fr / 2, 'glass', { glass: true });
      g.box(0.006, H - 2 * fr - 0.002, 0.012, 0, 0, (D - 0.02 - fr) / 2 - fr / 2 - 0.006, 'body2', { edge: 'soft' });
      parts[e[0]] = g;
    });
    if (!o || o.top !== false) {
      var tp = k.part('top', [xc, y1 - 0.004, zc + 0.01]);
      tp.box(W - 2 * fr - 0.004, 0.004, D - 0.02 - fr, 0, 0, -fr / 2, 'glass', { glass: true });
      tp.box(W * 0.3, 0.004, 0.012, 0, 0, (D - 0.02 - fr) / 2 - fr - 0.006, 'body2', { edge: 'soft' });
    }
    return D - 0.02;
  }

  /* a beaker with liquid; returns its height */
  function beaker(p, r, bh, x, y, z, fill) {
    p.cyl(r * 0.94, bh * (fill || 0.5), x, y + 0.002, z, 'liquid', { glass: 0.45, seg: 14, edge: false });
    p.cyl(r, bh, x, y, z, 'glass', { glass: 0.22, seg: 14, caps: true });
    return bh;
  }

  var B = {};

  /* ======================================================================== evaporator */
  B.evaporator = function (k, f, w, d, h) {
    var fy = 0.012, back = -d / 2, lt = 0.03, Hb = h - lt, skin = f.light ? 0.0015 : 0, zf = d / 2 - skin;
    TW.feet(k, w, d - skin, { h: fy, r: 0.016, inset: 0.05 });
    var run = Math.min(mm(f.slope_mm), d * 0.35), fh = fy + (Hb - fy) * clamp(f.front_h, 0.3, 1);
    k.ext(TW.hood(d - skin, Hb - fy, fh - fy, run), w, 0, fy, -skin / 2, 'body');
    if (f.light) TW.statusbar(k, 0.04, w / 2 - 0.06, fy + 0.03, zf, { h: 0.005 });
    var sm = f.screen_mm || [130, 85];
    if (f.screen !== 'none' && run > 0.03 && Hb > fh + 0.03) {
      var rise = Hb - fh, len = Math.sqrt(run * run + rise * rise), tilt = Math.atan2(run, rise), sw = Math.min(mm(sm[0]), w - 0.08);
      var sh = Math.min(mm(sm[1]), len - 0.02), sx = clamp(f.screen_x, -1, 1) * (w / 2 - sw / 2 - 0.04);
      TW.screen(k, sw, sh, sx, fh + (len - sh) / 2 * Math.cos(tilt), zf - (len - sh) / 2 * Math.sin(tilt), { tilt: tilt });
    }
    TW.vent(k, d * 0.3, Hb * 0.25, w / 2, fy + Hb * 0.15, back + d * 0.25, { face: 'right', n: 6 });
    /* the chamber, the rotor with 2 plates in swing buckets, the lid */
    var L = (zf - run - 0.02) - (back + 0.02), zl = (zf - run - 0.02 + back + 0.02) / 2;
    var rl = Math.min(w / 2 - 0.03, L / 2), round = f.lid !== 'flat';
    k.cyl(rl * 0.92, 0.001, 0, Hb, zl, 'screen', { seg: 32, edge: false });
    var rot = k.part('rotor', [0, Hb + 0.001, zl]);
    var ra = rl * 0.86;
    rot.cyl(0.03, 0.02, 0, 0, 0, 'metal', { seg: 12 });
    rot.box(2 * ra, 0.006, 0.03, 0, 0.004, 0, 'metal', { edge: 'soft' });
    rot.box(0.03, 0.006, 2 * ra, 0, 0.004, 0, 'metal', { edge: 'soft' });
    var pl = Math.min(TW.SBS.w, ra - 0.04);
    [-1, 1].forEach(function (s) {
      rot.box(pl + 0.01, 0.006, TW.SBS.d * 0.9, s * (0.035 + pl / 2), 0.004, 0, 'body2', { edge: 'soft' });
      rot.box(pl, 0.01, TW.SBS.d * 0.8, s * (0.035 + pl / 2), 0.01, 0, 'plate', { edge: 'soft' });
      /* bucket pivots at the arm ends, kept inside the lid circle so nothing shows round a closed lid */
      rot.box(0.016, 0.016, 0.024, s * (ra - 0.008), 0.004, 0, 'dark', { edge: false });
    });
    var lid = k.part('lid', [0, Hb, round ? zl - rl : back + 0.02]);
    if (round) {
      if (f.window === 'full') {
        lid.cyl(rl, lt, 0, 0, rl, 'glass', { glass: 0.32, seg: 32 });
        lid.cyl(rl, 0.006, 0, 0, rl, 'body2', { seg: 32, edge: false });
      } else {
        lid.cyl(rl, lt - 0.005, 0, 0, rl, 'body2', { seg: 32 });
        if (f.window === 'center') lid.cyl(rl * 0.6, 0.005, 0, lt - 0.005, rl, 'glass', { glass: 0.4, seg: 24 });
        else lid.cyl(rl * 0.8, 0.005, 0, lt - 0.005, rl, 'body', { seg: 24, edge: 'soft' });
      }
      lid.box(0.07, 0.014, 0.02, 0, lt - 0.018, 2 * rl - 0.012, 'dark', { edge: false });
      k.box(0.12, 0.016, 0.03, 0, Hb, Math.max(zl - rl, back + 0.015), 'body2', { edge: 'soft' });
    } else {
      var lw2 = w - 0.06, ld = L;
      lid.box(lw2, lt, ld, 0, 0, ld / 2, f.window === 'full' ? 'glass' : 'body2', f.window === 'full' ? { glass: 0.32 } : {});
      if (f.window === 'center') lid.box(lw2 * 0.6, 0.002, ld * 0.6, 0, lt - 0.0015, ld / 2, 'glass', { glass: 0.45, edge: 'soft' });
      lid.box(0.1, 0.01, 0.015, 0, lt - 0.015, ld - 0.008, 'dark', { edge: false });
    }
    return function (t, P) {
      var o = TW.open(t), u = TW.loop(t);
      TW.turn(P.lid, -TW.smooth(TW.seg(o, 0, 0.7)) * 1.35, 0, 0);
      TW.turn(P.rotor, 0, TW.smooth(TW.seg(u, 0.68, 0.97)) * Math.PI * 4, 0);
    };
  };

  /* ======================================================================== rotovap */
  B.rotovap = function (k, f, w, d, h) {
    var back = -d / 2, sb = f.bath_side === 'left' ? -1 : 1;
    var dbw = Math.max(0.16, w * 0.36), dbh = Math.min(0.11, h * 0.14);              /* drive base */
    var dbx = -sb * (w / 2 - dbw / 2), bw = w - dbw - 0.01, bx = sb * (w / 2 - bw / 2);
    var skin = f.light ? 0.0015 : 0;
    /* drive base: a low box with a sloped front carrying the controls */
    k.ext(TW.hood(d - skin, dbh, dbh * 0.45, Math.min(0.08, d * 0.2)), dbw, dbx, 0, -skin / 2, 'body');
    if (f.screen !== 'none') {
      var run = Math.min(0.08, d * 0.2), rise = dbh * 0.55, len = Math.sqrt(run * run + rise * rise), tl = Math.atan2(run, rise);
      TW.screen(k, Math.min(dbw - 0.04, 0.12), len - 0.016, dbx, dbh * 0.45 + 0.008 * Math.cos(tl), d / 2 - skin - 0.008 * Math.sin(tl), { tilt: tl, t: 0.002 });
    }
    if (f.light) TW.statusbar(k, 0.03, dbx + sb * (dbw / 2 - 0.03), dbh * 0.18, d / 2 - skin, { h: 0.004 });
    /* heating bath on its own low base: a round tub with water */
    var bbH = 0.02;
    k.box(bw, bbH, d, bx, 0, 0, 'body2', { edge: 'soft' });
    var rb = Math.min(bw / 2 - 0.01, d / 2 - 0.03, 0.17), zb = d / 2 - rb - 0.02, bh = Math.min(0.16, h * 0.2);
    /* an open tub: outer wall, a thin inner wall, a floor, and the water surface */
    k.cyl(rb, bh, bx, bbH, zb, 'body', { seg: 32, caps: false });
    k.cyl(rb - 0.005, bh - 0.004, bx, bbH + 0.004, zb, 'metal', { seg: 32, caps: false, edge: 'soft' });
    k.cyl(rb - 0.005, 0.004, bx, bbH, zb, 'metal', { seg: 32, edge: false });
    k.cyl(rb - 0.006, bh - 0.034, bx, bbH + 0.004, zb, 'liquid', { glass: 0.35, seg: 32, edge: false });
    TW.statusbar(k, 0.03, bx, bbH + 0.03, zb + rb, { h: 0.004 });
    /* the post, and the lift that rides on it */
    var xp = dbx - sb * dbw * 0.1, zp = back + 0.07;
    var R = clamp(mm(f.flask_mm) / 2, 0.03, Math.min(rb * 0.85, 0.12)), th = clamp(f.tilt_deg, 15, 45) * Math.PI / 180;
    var yW = bbH + bh - 0.03;                                     /* water surface */
    var yF = yW + R * 0.25;                                       /* flask centre: a little above the water */
    /* a diagonal condenser leans up and back from the drive: the post stands far enough forward to keep it inside */
    var diag = f.condenser === 'diagonal', cr = 0.042, ca = 60 * Math.PI / 180, cl = 0, s0 = 0.07, Lh, yaw, A, yL, it;
    if (diag) zp = Math.max(back + 0.07, Math.min(zb - 0.06, back + 0.2));
    Lh = Math.sqrt((bx - xp) * (bx - xp) + (zb - zp) * (zb - zp)); yaw = Math.atan2(-(zb - zp), bx - xp);
    A = (Lh - s0) / Math.cos(th); yL = yF + A * Math.sin(th);
    if (diag) {
      /* the cap end touches the top of the envelope and stays inside the back: solve the lean angle */
      var cc = cr * 0.7, Hr = h - yL - 0.03, Br = zp - back - 0.012, L;
      for (it = 0; it < 8; it++) ca = clamp(Math.atan2(Hr - cc * Math.cos(ca), Br - cc * Math.sin(ca)), 40 * Math.PI / 180, 80 * Math.PI / 180);
      L = Math.min((Hr - cc * Math.cos(ca)) / Math.sin(ca), (Br - cc * Math.sin(ca)) / Math.cos(ca));
      cl = Math.max(0.08, L - 0.025);
    }
    var postTop = Math.min(h * 0.72, yL + 0.18);
    k.cyl(0.02, postTop - dbh, xp, dbh, zp, 'metal', { seg: 12 });
    k.cyl(0.03, 0.012, xp, postTop, zp, 'body2', { seg: 12, edge: 'soft' });
    var lift = k.part('lift', [xp, yL, zp], { rot: [0, yaw, 0] });
    lift.box(0.06, 0.07, 0.06, 0, -0.035, 0, 'body2', { edge: 'soft' });               /* the clamp on the post */
    lift.at([s0, 0, 0], [0, 0, -th], function () {
      lift.box(0.16, 0.1, 0.11, 0, -0.05, 0, 'body');
      lift.box(0.02, 0.102, 0.112, 0.0805, -0.051, 0, 'dark', { edge: 'soft' });
    });
    lift.box(0.03, 0.03, 0.06, s0 * 0.5, -0.02, 0, 'body2', { edge: false });
    /* the evaporating flask on its vapour duct: it turns about the axis */
    var fl = lift.part('flask', [s0, 0, 0], { rot: [0, 0, -th] });
    fl.cyl(0.013, A - R * 0.9 - 0.085, 0.085, 0, 0, 'glass', { axis: 'x', glass: 0.3, seg: 10, outline: 2 });
    fl.cyl(0.022, 0.03, 0.085, 0, 0, 'metal', { axis: 'x', seg: 10, edge: 'soft' });
    sphere(fl, R, A, 0, 0, 'glass', { axis: 'x', glass: 0.25, seg: 14, n: 7, outline: 2 });
    fl.cyl(R * 0.7, 0.002, A + R * 0.1, 0, 0, 'liquid', { axis: 'x', r2: R * 0.75, glass: 0.4, seg: 12, edge: false });
    /* condenser: upright above the drive, or leaning back along the axis */
    var ctop = h - yL;
    if (f.condenser === 'diagonal') {
      /* undo the lift's yaw, then point +x up and back */
      lift.at([0, 0.03, 0], [0, -yaw, 0], function () { lift.at([0, 0, 0], [0, Math.PI / 2, ca], function () {
        /* along -x of the axis frame turned by 180 degrees: up and back */
        lift.cyl(cr, cl, 0, 0, 0, 'glass', { axis: 'x', glass: 0.25, seg: 14, outline: 2 });
        var pts = [], i; for (i = 0; i <= 80; i++) pts.push([0.04 + (cl - 0.08) * i / 80, Math.cos(i * 0.5) * cr * 0.6, Math.sin(i * 0.5) * cr * 0.6]);
        lift.line(pts, 'soft');
        lift.cyl(cr * 0.7, 0.025, cl, 0, 0, 'body2', { axis: 'x', seg: 12, edge: 'soft' });
      }); });
    } else {
      var cx0 = s0 - 0.04, cy0 = 0.08, clen = ctop - cy0 - 0.03;
      lift.cyl(0.016, cy0 - 0.03, cx0, 0.03, 0, 'glass', { glass: 0.3, seg: 10, edge: false });
      lift.cyl(cr, clen, cx0, cy0, 0, 'glass', { glass: 0.25, seg: 14, outline: 2 });
      var pts2 = [], j; for (j = 0; j <= 96; j++) pts2.push([cx0 + Math.cos(j * 0.5) * cr * 0.62, cy0 + 0.03 + (clen - 0.06) * j / 96, Math.sin(j * 0.5) * cr * 0.62]);
      lift.line(pts2, 'soft');
      lift.cyl(cr * 0.75, 0.03, cx0, cy0 + clen, 0, 'body2', { seg: 12, edge: 'soft' });
      lift.cyl(0.006, 0.02, cx0 + 0.02, cy0 + clen - 0.06, cr - 0.004, 'glass', { axis: 'z', glass: 0.3, seg: 6, edge: false });
    }
    /* the receiving flask hangs below the drive on a short duct, on the post side */
    var rr = Math.min(0.065, R * 0.8), ry = Math.max(dbh + rr + 0.03, yL - 0.27), rz = 0.11;
    lift.cyl(0.012, (-0.06) - (ry - yL + rr), s0 - 0.07, ry - yL + rr, rz * 0.6, 'glass', { glass: 0.3, seg: 8, outline: 2 });
    lift.box(0.03, 0.02, rz * 0.6 + 0.02, s0 - 0.07, -0.07, rz * 0.3, 'body2', { edge: false });
    sphere(lift, rr, s0 - 0.07, ry - yL, rz * 0.6, 'glass', { glass: 0.25, seg: 12, n: 5 });
    lift.cyl(rr * 0.8, 0.002, s0 - 0.07, ry - yL - rr * 0.4, rz * 0.6, 'liquid', { glass: 0.45, seg: 12, edge: false });
    var up = Math.min(0.12, postTop - yL - 0.02);
    return function (t, P) {
      var o = TW.open(t);
      TW.slide(P.lift, 0, TW.smooth(TW.seg(o, 0, 0.6)) * up, 0);
      TW.turn(P.flask, TW.loop(t, 3) * Math.PI * 2, 0, 0);
    };
  };

  /* ======================================================================== reactor */
  B.reactor = function (k, f, w, d, h) {
    var fy = 0.012, back = -d / 2, skin = f.light ? 0.0015 : 0, zf = d / 2 - skin;
    var n = clamp(f.reactors | 0, 1, 4), rm = f.reactor_mm || [60, 150];
    var Hb = fy + clamp(f.body_h, 0.15, 0.7) * (h - fy);
    var tb = 0.07, headH = 0.03, motH = 0.09;
    var gh = h - Hb - tb - headH - motH;
    if (gh < 0.05) { Hb = Math.max(fy + 0.08, h - tb - headH - motH - 0.05); gh = h - Hb - tb - headH - motH; }
    var run = Math.min(mm(f.slope_mm), d * 0.35), fh = fy + (Hb - fy) * clamp(f.front_h, 0.2, 1);
    TW.feet(k, w, d - skin, { h: fy, r: 0.014, inset: 0.04 });
    k.ext(TW.hood(d - skin, Hb - fy, fh - fy, run), w, 0, fy, -skin / 2, 'body');
    if (f.light) TW.statusbar(k, 0.035, -w / 2 + 0.05, fy + 0.03, zf, { h: 0.005 });
    var sm = f.screen_mm || [130, 85];
    if (f.screen !== 'none' && run > 0.03 && Hb - fh > 0.03) {
      var rise = Hb - fh, len = Math.sqrt(run * run + rise * rise), tilt = Math.atan2(run, rise), sw = Math.min(mm(sm[0]), w - 0.08);
      var sh = Math.min(mm(sm[1]), len - 0.02), sx = clamp(f.screen_x, -1, 1) * (w / 2 - sw / 2 - 0.04);
      TW.screen(k, sw, sh, sx, fh + (len - sh) / 2 * Math.cos(tilt), zf - (len - sh) / 2 * Math.sin(tilt), { tilt: tilt });
    }
    TW.vent(k, d * 0.3, (Hb - fy) * 0.3, w / 2, fy + (Hb - fy) * 0.2, back + d * 0.25, { face: 'right', n: 5 });
    /* the thermostat block on the top rear, with a well per reactor */
    var bz0 = back + 0.01, bz1 = zf - run - 0.01, bd = bz1 - bz0, bwid = w - 0.04;
    var rr = clamp(mm(rm[0]) / 2, 0.015, Math.min(bd / 2 - 0.02, (bwid / n) / 2 - 0.02));
    k.box(bwid, tb, bd, 0, Hb, (bz0 + bz1) / 2, 'body2');
    var heads = k.part('heads', [0, Hb + tb + gh, (bz0 + bz1) / 2]);
    for (var i = 0; i < n; i++) {
      var x = -bwid / 2 + bwid * (i + 0.5) / n, zc = (bz0 + bz1) / 2;
      k.cyl(rr + 0.012, 0.002, x, Hb + tb, zc, 'dark', { seg: 16, edge: false });
      /* the glass reactor and what is in it */
      k.cyl(rr, gh, x, Hb + tb, zc, 'glass', { glass: 0.24, seg: 16, outline: 2 });
      k.cyl(rr * 0.93, gh * 0.45, x, Hb + tb + 0.003, zc, 'liquid', { glass: 0.45, seg: 14, edge: false });
      k.cyl(rr + 0.008, 0.012, x, Hb + tb + gh - 0.012, zc, 'metal', { seg: 16, edge: false });
      /* head, probes, overhead stirrer motor */
      heads.cyl(rr + 0.01, headH, x, 0, 0, 'dark', { seg: 16 });
      heads.cyl(0.004, gh * 0.75 + headH + 0.015, x + rr * 0.55, -gh * 0.75, rr * 0.2, 'metal', { seg: 6, edge: false });
      heads.cyl(0.006, gh * 0.6 + headH + 0.03, x - rr * 0.55, -gh * 0.6, -rr * 0.2, 'body2', { seg: 6, edge: 'soft' });
      heads.cyl(0.024, motH, x, headH, 0, 'body', { seg: 14 });
      heads.cyl(0.018, 0.006, x, headH + motH - 0.006, 0, 'accent', { seg: 12, edge: false });
      var st = heads.part('stir' + (i + 1), [x, 0, 0]);
      st.cyl(0.003, gh * 0.85, 0, -gh * 0.85, 0, 'metal', { seg: 6, edge: false });
      st.box(rr * 1.3, 0.008, 0.012, 0, -gh * 0.85, 0, 'metal', { edge: 'soft', ry: 0.3 });
      st.box(0.012, 0.008, rr * 1.3, 0, -gh * 0.85, 0, 'metal', { edge: 'soft', ry: 0.3 });
    }
    return function (t, P) {
      var o = TW.open(t), a = TW.loop(t, 2) * Math.PI * 2;
      TW.slide(P.heads, 0, TW.smooth(TW.seg(o, 0.1, 0.8)) * Math.min(0.06, gh * 0.4), 0);
      for (var j = 1; j <= n; j++) TW.turn(P['stir' + j], 0, a, 0);
    };
  };

  /* ======================================================================== balance and doser */
  function balanceBase(k, f, w, d, h) {
    var back = -d / 2, fy = 0.008, bb = Math.min(0.075, h * 0.25);
    var td = clamp(mm(f.terminal_mm), 0, d * 0.4);
    var term = td > 0.04 && f.screen !== 'none';
    var zB1 = term ? d / 2 - td - 0.006 : d / 2;                  /* front of the base (the terminal stands in front) */
    k.at([0, 0, (zB1 + back) / 2], 0, function () { TW.feet(k, w, zB1 - back, { h: fy, r: 0.012, inset: 0.03 }); });
    k.ext(TW.rrect(zB1 - back, bb - fy, [0.012, 0.006, 0, 0], 3), w, 0, fy, (zB1 + back) / 2, 'body', { smooth: true });
    if (term) {
      var sm = f.screen_mm || [130, 85];
      terminal(k, w - 0.02, td - 0.0015, Math.min(0.065, h * 0.2), 0, 0, d / 2 - 0.0015, mm(sm[0]), mm(sm[1]));
      if (f.light) TW.statusbar(k, 0.03, w / 2 - 0.04, 0.005, d / 2 - 0.0015, { h: 0.003 });
    }
    return { bb: bb, zB1: zB1 };
  }

  B.balance = function (k, f, w, d, h) {
    var back = -d / 2, s = balanceBase(k, f, w, d, h), bb = s.bb;
    var zs1 = s.zB1 - 0.01, zs0 = back + 0.005;
    var glass = f.shield !== 'none';
    var top = glass ? h : bb + 0.03;
    if (glass) {
      var y1 = bb + clamp(f.shield_h, 0.3, 1) * (h - bb);
      /* a balance whose shield is lower than the published height has a tall back column (XPR-like rear housing) */
      if (y1 < h - 0.005) k.box(w * 0.5, h - bb, 0.05, 0, bb, back + 0.025, 'body', { edge: true });
      var D = shield(k, -w / 2 + 0.006, w / 2 - 0.006, zs0 + (y1 < h - 0.005 ? 0.05 : 0), zs1, bb, y1);
      var pz = (zs0 + zs1) / 2 + 0.01;
      k.cyl(0.006, 0.03, 0, bb, pz, 'metal', { seg: 6, edge: false });
      k.cyl(Math.min(0.045, w * 0.2), 0.003, 0, bb + 0.03, pz, 'metal', { seg: 20 });
      k.box(0.02, 0.012, 0.02, 0, bb + 0.033, pz, 'plate', { edge: 'soft' });
      return function (t, P) {
        var o = TW.open(t);
        TW.slide(P.door_r, 0, 0, -TW.smooth(TW.seg(o, 0, 0.6)) * D * 0.7);
        TW.slide(P.door_l, 0, 0, -TW.smooth(TW.seg(o, 0.3, 0.9)) * D * 0.4);
        TW.slide(P.top, 0, 0, -TW.smooth(TW.seg(o, 0.15, 0.75)) * D * 0.5);
      };
    }
    /* precision balance: an open square pan on a raised stage; the pan carries a weighed bottle */
    var pw = Math.min(w - 0.04, zs1 - zs0 - 0.02, 0.22);
    k.box(pw * 0.5, top - bb - 0.006, pw * 0.5, 0, bb, (zs0 + zs1) / 2, 'body2', { edge: 'soft' });
    var pan = k.part('head', [0, top - 0.006, (zs0 + zs1) / 2]);
    pan.box(pw, 0.006, pw, 0, 0, 0, 'metal');
    beaker(pan, 0.03, h - top, 0, 0.006 - 0.006 + 0.006, 0, 0.5);
    return function (t, P) {
      TW.slide(P.head, 0, -TW.win(TW.loop(t), 0.3, 0.34, 0.5, 0.54) * 0.002, 0);
    };
  };

  B.doser = function (k, f, w, d, h) {
    var back = -d / 2, s = balanceBase(k, f, w, d, h), bb = s.bb;
    var twr = 0.1, zs0 = back + twr, zs1 = s.zB1 - 0.01;
    var yS = bb + Math.min(0.3, (h - bb) * 0.5);                  /* top of the draft shield */
    /* the tower at the back, and its arm over the shield holding the dosing head */
    k.box(w * 0.62, h - bb, twr, 0, bb, back + twr / 2, 'body');
    var armY = h - 0.07, zsc = (zs0 + zs1) / 2 + 0.01;
    var cr = Math.min((w - 0.04) / 2, (zs1 - zs0) / 2 - 0.02), hzc = f.carousel ? zsc + cr - 0.02 : zsc;
    k.box(0.08, 0.07, hzc - back - twr + 0.05, 0, armY, (back + twr + hzc + 0.05) / 2 - 0.025, 'body', { edge: true });
    k.box(0.1, 0.012, 0.1, 0, armY - 0.012, hzc, 'dark', { edge: 'soft' });
    if (f.light) TW.statusbar(k, 0.04, 0, armY + 0.035, hzc + 0.025, { h: 0.004 });
    var D = shield(k, -w / 2 + 0.006, w / 2 - 0.006, zs0, zs1, bb, yS, { top: false });
    k.box(w - 0.032, 0.004, D - 0.02, 0, yS - 0.004, (zs0 + zs1) / 2 + 0.01, 'glass', { glass: true });
    k.cyl(0.04, 0.0005, 0, yS, hzc, 'screen', { seg: 16, edge: false });
    /* the dosing head: a powder container under a drive, hanging from the arm; it lowers into the shield */
    var hh = Math.min(0.16, armY - 0.012 - yS - 0.01), dh = k.part('head', [0, armY - 0.012, hzc]);
    dh.cyl(0.034, hh * 0.45, 0, -hh * 0.45, 0, 'body2', { seg: 14 });
    dh.cyl(0.03, hh * 0.45, 0, -hh * 0.9, 0, 'glass', { glass: 0.3, seg: 14 });
    dh.cyl(0.027, hh * 0.25, 0, -hh * 0.9 + 0.002, 0, '#e7e3d8', { seg: 12, edge: false });
    dh.cyl(0.012, hh * 0.1, 0, -hh, 0, 'metal', { r2: 0.022, seg: 10, edge: 'soft' });
    var hBot = armY - 0.012 - hh, drop;
    if (f.carousel) {
      /* a vial carousel in the shield: the vial under the head is filled */
      var car = k.part('carousel', [0, bb + 0.01, zsc]);
      k.cyl(0.02, 0.01, 0, bb, zsc, 'metal', { seg: 8, edge: false });
      car.cyl(cr, 0.006, 0, 0, 0, 'body2', { seg: 28 });
      var nvi = Math.min(20, Math.floor(2 * Math.PI * (cr - 0.02) / 0.03)), vh = Math.min(0.05, (yS - bb) * 0.3);
      for (var i = 0; i < nvi; i++) {
        var a = i / nvi * Math.PI * 2;
        car.cyl(0.009, vh, Math.sin(a) * (cr - 0.02), 0.006, Math.cos(a) * (cr - 0.02), 'glass', { glass: 0.35, seg: 6, caps: false });
      }
      drop = Math.max(0.01, hBot - (bb + 0.016 + vh) - 0.008);
      var step = Math.PI * 2 / nvi;
      return function (t, P) {
        var o = TW.open(t), u = TW.loop(t);
        TW.slide(P.door_r, 0, 0, -TW.smooth(TW.seg(o, 0, 0.6)) * D * 0.6);
        TW.slide(P.door_l, 0, 0, -TW.smooth(TW.seg(o, 0.2, 0.8)) * D * 0.6);
        TW.slide(P.head, 0, -TW.win(u, 0.70, 0.76, 0.86, 0.92) * drop, 0);
        var sN = u * 12, nI = Math.floor(sN), fr = TW.smooth(TW.seg(sN - nI, 0, 0.4)), m = nI < 6 ? nI + fr : 12 - nI - fr;
        TW.turn(P.carousel, 0, m * step, 0);
      };
    }
    /* without a carousel: 1 vial on the pan */
    k.cyl(0.035, 0.003, 0, bb + 0.02, hzc, 'metal', { seg: 16 });
    k.cyl(0.004, 0.02, 0, bb, hzc, 'metal', { seg: 6, edge: false });
    var vh2 = Math.min(0.06, (yS - bb) * 0.3);
    beaker(k, 0.014, vh2, 0, bb + 0.023, hzc, 0.3);
    drop = Math.max(0.01, hBot - (bb + 0.023 + vh2) - 0.008);
    return function (t, P) {
      var o = TW.open(t), u = TW.loop(t);
      TW.slide(P.door_r, 0, 0, -TW.smooth(TW.seg(o, 0, 0.6)) * D * 0.6);
      TW.slide(P.door_l, 0, 0, -TW.smooth(TW.seg(o, 0.2, 0.8)) * D * 0.6);
      TW.slide(P.head, 0, -TW.win(u, 0.70, 0.76, 0.86, 0.92) * drop, 0);
    };
  };

  /* ======================================================================== titrator */
  B.titrator = function (k, f, w, d, h) {
    var back = -d / 2, sR = f.side === 'left' ? -1 : 1, fy = 0.008;
    var uw = clamp(f.unit_w, 0.25, 0.8) * w, ux = -sR * (w / 2 - uw / 2);
    var sw = w - uw - 0.01, sx = sR * (w / 2 - sw / 2);          /* the stand area */
    var td = clamp(mm(f.terminal_mm), 0, d * 0.4), term = td > 0.04 && f.screen !== 'none';
    var uh = Math.min(0.17, h * 0.35), zU1 = term ? d / 2 - td - 0.005 : d / 2 - (f.light ? 0.0015 : 0);
    TW.feet(k, uw, zU1 - back, { h: fy, r: 0.01, inset: 0.03 });
    k.at([ux, 0, (zU1 + back) / 2], 0, function () { k.ext(TW.rrect(zU1 - back, uh - fy, [0.015, 0.02, 0, 0], 3), uw, 0, fy, 0, 'body', { smooth: true }); });
    if (term) {
      var sm = f.screen_mm || [130, 85];
      terminal(k, Math.min(uw, 0.24), td, Math.min(0.07, h * 0.18), ux, 0, d / 2, mm(sm[0]), mm(sm[1]));
    } else if (f.light) TW.statusbar(k, 0.03, ux + uw / 2 - 0.04, fy + 0.03, zU1, { h: 0.004 });
    if (term && f.light) TW.statusbar(k, 0.03, ux + uw / 2 - 0.04, fy + 0.03, zU1, { h: 0.004, t: 0.001 });
    /* burettes: glass cylinders with a drive on the unit top, or dosing units on reagent bottles behind it */
    var nbu = clamp(f.burettes | 0, 0, 4), i;
    for (i = 0; i < nbu; i++) {
      var bx = ux - uw / 2 + uw * (i + 0.5) / nbu;
      if (f.burette === 'bottle') {
        var br = Math.min(0.04, uw / nbu * 0.4), bz = back + br + 0.02, bh2 = Math.min(0.2, h - uh - 0.12);
        TW.bottle(k, br, bh2, bx, uh, bz, { fill: 0.6, cap: 'body2' });
        k.cyl(0.03, 0.1, bx, uh + bh2, bz, 'body2', { seg: 14 });
        k.cyl(0.02, 0.008, bx, uh + bh2 + 0.1, bz, 'accent', { seg: 12, edge: false });
      } else {
        var gl = Math.min(0.16, h - uh - 0.08), bz2 = back + 0.06;
        k.box(0.05, 0.05, 0.06, bx, uh, bz2, 'body2', { edge: 'soft' });
        k.cyl(0.011, gl, bx, uh + 0.05, bz2, 'glass', { glass: 0.3, seg: 10, outline: 2 });
        k.cyl(0.008, gl * 0.7, bx, uh + 0.052, bz2, 'liquid', { glass: 0.5, seg: 8, edge: false });
        k.cyl(0.014, 0.015, bx, uh + 0.05 + gl, bz2, 'dark', { seg: 10, edge: false });
      }
    }
    /* the stand: a stirrer base, a rod at the back, a titration head on the rod */
    var sbH = 0.05, rodX = sx, rodZ = back + 0.03, cell = f.vessel === 'cell';
    k.box(sw, sbH, d - (term ? 0 : 0), sx, 0, 0, 'body2', { edge: true });
    TW.statusbar(k, 0.025, sx + sw / 2 - 0.03, 0.02, d / 2, { h: 0.004, t: 0.0001 });
    k.cyl(0.008, h - sbH, rodX, sbH, rodZ, 'metal', { seg: 10, outline: 2 });
    var vz = Math.min(d / 2 - 0.08, rodZ + 0.14), vr = Math.min(0.045, sw / 2 - 0.02, (d / 2 - vz) - 0.01), vh = Math.min(0.11, h * 0.25);
    if (f.carousel) {
      /* sample changer: a ring of beakers on a turntable; the head works over the front beaker */
      var cR = Math.min(sw / 2 - 0.01, d / 2 - 0.02), cz = d / 2 - cR - 0.01;
      var car = k.part('carousel', [sx, sbH, cz]);
      car.cyl(cR, 0.012, 0, 0, 0, 'body', { seg: 32 });
      var nb2 = Math.max(6, Math.min(16, Math.floor(2 * Math.PI * (cR - 0.035) / 0.07)));
      for (i = 0; i < nb2; i++) { var a = i / nb2 * Math.PI * 2; beaker(car, 0.025, 0.07, Math.sin(a) * (cR - 0.035), 0.012, Math.cos(a) * (cR - 0.035), 0.35); }
      vz = cz + cR - 0.035; vh = 0.082; vr = 0.025;
      var step = Math.PI * 2 / nb2;
    } else if (cell) {
      /* Karl Fischer cell: a glass vessel narrowing to a ground joint, held in a clamp, electrodes and a drying tube */
      k.cyl(vr, vh * 0.75, sx, sbH, vz, 'glass', { glass: 0.25, seg: 16, outline: 2 });
      k.cyl(vr * 0.93, vh * 0.35, sx, sbH + 0.003, vz, 'liquid', { glass: 0.45, seg: 14, edge: false });
      k.cyl(vr, vh * 0.15, sx, sbH + vh * 0.75, vz, 'glass', { r2: vr * 0.55, glass: 0.25, seg: 16, edge: 'soft', caps: false });
      k.cyl(vr * 0.6, vh * 0.1, sx, sbH + vh * 0.9, vz, 'dark', { seg: 12, edge: 'soft' });
      k.box(0.02, 0.016, vz - rodZ, sx, sbH + vh * 0.55, (vz + rodZ) / 2, 'metal', { edge: 'soft' });
      k.cyl(0.006, 0.1, sx - vr * 0.3, sbH + vh * 0.4, vz, 'metal', { seg: 6, edge: false });
      k.cyl(0.005, 0.09, sx + vr * 0.3, sbH + vh * 0.45, vz, 'body2', { seg: 6, edge: 'soft' });
      k.cyl(0.009, 0.08, sx, sbH + vh, vz - vr * 0.2, 'glass', { glass: 0.35, seg: 8 });
    } else {
      beaker(k, vr, vh, sx, sbH, vz, 0.45);
    }
    /* stir bar in the vessel */
    var sb = k.part('stirbar', [sx, sbH + (f.carousel ? 0.016 : 0.004), vz]);
    sb.box(Math.min(0.03, vr * 1.1), 0.006, 0.007, 0, 0, 0, 'plate', { edge: 'soft' });
    /* titration head on the rod, with electrode and burette tip */
    var headY = sbH + vh + (cell ? 0.12 : 0.04), lift = cell ? 0 : 0.09;
    if (!cell) {
      var hd = k.part('head', [rodX, headY, rodZ]);
      hd.box(0.03, 0.03, 0.04, 0, 0, 0, 'body2', { edge: 'soft' });
      hd.box(0.02, 0.016, vz - rodZ, 0, 0.007, (vz - rodZ) / 2, 'metal', { edge: 'soft' });
      hd.cyl(Math.min(vr * 0.8, 0.03), 0.014, 0, 0.0, vz - rodZ, 'body2', { seg: 14 });
      hd.cyl(0.006, vh * 0.75 + 0.06, -0.012, -vh * 0.75 + 0.02, vz - rodZ, 'glass', { glass: 0.4, seg: 8, edge: 'soft' });
      hd.cyl(0.002, vh * 0.7 + 0.05, 0.012, -vh * 0.7 + 0.02, vz - rodZ, 'metal', { seg: 6, edge: false });
      hd.cyl(0.005, 0.05, -0.012, 0.014, vz - rodZ, 'dark', { seg: 6, edge: false });
    }
    return function (t, P) {
      var o = TW.open(t), u = TW.loop(t);
      if (lift) TW.slide(P.head, 0, TW.smooth(TW.seg(o, 0, 0.5)) * lift, 0);
      TW.turn(P.stirbar, 0, TW.loop(t, 1.5) * Math.PI * 2 * (lift ? (1 - TW.smooth(TW.seg(o, 0, 0.3))) : 1), 0);
      /* the changer moves the next beaker under the head while the head is up */
      if (P.carousel) TW.turn(P.carousel, 0, TW.smooth(TW.seg(o, 0.3, 0.7)) * step * 2, 0);
      u = u;
    };
  };

  /* ======================================================================== meter */
  B.meter = function (k, f, w, d, h) {
    var back = -d / 2, sR = f.side === 'left' ? -1 : 1, fy = 0.006;
    var uw = clamp(f.unit_w, 0.25, 0.8) * w, ux = -sR * (w / 2 - uw / 2);
    var aw = w - uw, ax = sR * (w / 2 - aw / 2);
    var mh = Math.min(0.1, h * 0.3), skin = f.light ? 0.0015 : 0, zf = d / 2 - skin;
    /* the meter: a wedge, low at the front, with the screen on the sloped top */
    var lo = mh * 0.35;
    TW.feet(k, uw, d - skin, { h: fy, r: 0.01, inset: 0.025 });
    k.at([ux, 0, -skin / 2], 0, function () { k.ext([[-(d - skin) / 2, fy], [(d - skin) / 2, fy], [(d - skin) / 2, lo], [-(d - skin) / 2 + 0.03, mh], [-(d - skin) / 2, mh]], uw, 0, 0, 0, 'body'); });
    var run = d - skin - 0.03, rise = mh - lo, len = Math.sqrt(run * run + rise * rise), tl = Math.atan2(run, rise);
    var sm = f.screen_mm || [130, 85], ssh = Math.min(mm(sm[1]), len * 0.55), ssw = Math.min(mm(sm[0]), uw - 0.04);
    if (f.screen !== 'none') TW.screen(k, ssw, ssh, ux, lo + (len * 0.6 - ssh) * Math.cos(tl), zf - (len * 0.6 - ssh) * Math.sin(tl), { tilt: tl, t: 0.002 });
    if (f.light) TW.statusbar(k, 0.025, ux, fy + 0.008, zf, { h: 0.004 });
    /* the electrode arm: a rod on a foot at the back of the side area, an arm over a beaker */
    var rodZ = back + 0.03;
    k.box(aw, 0.012, d, ax, 0, 0, 'body2', { edge: 'soft' });
    k.cyl(0.007, h - 0.012, ax, 0.012, rodZ, 'metal', { seg: 10, outline: 2 });
    var bz = Math.min(d / 2 - 0.045, rodZ + 0.15), bR = Math.min(0.035, aw / 2 - 0.006, d / 2 - bz - 0.004), bH = Math.min(0.08, h * 0.22);
    beaker(k, bR, bH, ax, 0.012, bz, 0.5);
    var armY = 0.012 + bH + 0.06, arm = k.part('arm', [ax, armY, rodZ]);
    arm.box(0.026, 0.03, 0.03, 0, 0, 0, 'body2', { edge: 'soft' });
    arm.box(0.016, 0.014, bz - rodZ, 0, 0.012, (bz - rodZ) / 2, 'body2', { edge: 'soft' });
    arm.box(0.03, 0.02, 0.03, 0, 0.006, bz - rodZ, 'body2', { edge: 'soft' });
    arm.cyl(0.006, bH * 0.8 + 0.05, -0.006, -bH * 0.8 + 0.02 - 0.02, bz - rodZ, 'glass', { glass: 0.45, seg: 8, edge: 'soft' });
    arm.cyl(0.006, 0.03, -0.006, 0.03, bz - rodZ, 'dark', { seg: 8, edge: false });
    arm.cyl(0.004, bH * 0.6 + 0.04, 0.008, -bH * 0.6 + 0.01 - 0.02, bz - rodZ, 'metal', { seg: 6, edge: false });
    var up = Math.min(0.12, h - armY - 0.06);
    return function (t, P) {
      var o = TW.open(t);
      TW.slide(P.arm, 0, TW.smooth(TW.seg(o, 0, 0.45)) * up, 0);
      TW.turn(P.arm, 0, sR * TW.smooth(TW.seg(o, 0.45, 1)) * 0.9, 0);
    };
  };

  TW.arch.chem_benchtop = function (spec) {
    var k = TW.begin(spec, 'chem_benchtop'), f = k.f;
    var style = B[f.style] ? f.style : 'balance';
    var anim = B[style](k, f, k.w, k.d, k.h);
    return k.done({ animate: function (t, P) { anim(t, P); } });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('chem_benchtop'); } }

/* ---- deck_module ---- */
try {
/* arch/deck_module.js - archetype: small devices that sit on a liquid handler deck or on the bench.
   A low housing with a plate stage on top: heater shakers (orbital stage, edge clamps or latch arms), heater
   coolers and cold plates (aluminium adapter, cooling fins, fan), magnetic modules (magnets rise under the
   plate), tilt modules (the stage tilts), vacuum manifolds (a collar with a filter plate lifts off a base with
   a collection plate inside), fan and HEPA modules (a flat box with a grille and turning fans) and plate
   grinders (a clamp frame that holds the plate while it moves).
   The labware on top is drawn as an accessory part, because published module sizes leave it out.
   A drawing only: it shows the shape and the motion; it computes nothing. */
(function (TW) {
  'use strict';
  var S = TW.SBS, PI = Math.PI;

  TW.doc.deck_module = {
    title: 'Deck module',
    describes: 'On-deck and benchtop plate modules: QInstruments BioShake, Inheco Thermoshake and Teleshake, Hamilton ' +
      'Heater Shaker (HHS) and Heater Cooler (HHC), Opentrons Heater-Shaker, Temperature and Magnetic Modules, Inheco ' +
      'CPAC cold plates, Hamilton Tilt Module, vacuum manifolds (Tecan Te-VacS, Hamilton CVS, Qiagen QIAvac), the ' +
      'Opentrons Flex HEPA/UV module and other fan filter units, plate grinders and homogenisers.',
    features: {
      kind: { 'default': 'shaker', values: ['shaker', 'thermal', 'magnet', 'tilt', 'vacuum', 'fan', 'grinder'], meaning: 'what the module does, which sets its top and its motion' },
      plate: { 'default': 'plate', values: ['plate', 'deepwell', 'pcr', 'tubes', 'none'], meaning: 'labware on the stage (true = plate, false = none); drawn as an accessory above the published height' },
      corner_mm: { 'default': 5, range: [0, 40], meaning: 'radius of the vertical corners of the housing, seen from above' },
      stage_mm: { 'default': 12, range: [3, 80], meaning: 'thickness of the top stage or adapter (shaker, thermal, magnet, tilt, vacuum collar)' },
      adapter: { 'default': 'flat', values: ['flat', 'block', 'none'], meaning: 'thermal: flat aluminium plate, a tall well block, or nothing (the plate sits on the housing)' },
      stage_x: { 'default': 0, range: [-1, 1], meaning: 'position of the stage along the width (the rest of the top is housing)' },
      hump: { 'default': 'none', values: ['none', 'left', 'right'], meaning: 'a raised housing at one end, up to the full height, beside the stage' },
      clamp: { 'default': 'none', values: ['none', 'elm', 'latch'], meaning: 'plate lock: elm = 2 edge jaws that close on the short sides; latch = 2 arms that swing over the plate edges' },
      fins: { 'default': 'none', values: ['none', 'sides', 'front_back'], meaning: 'cooling fins on these faces of the housing' },
      fan_face: { 'default': 'none', values: ['none', 'left', 'right', 'front', 'back'], meaning: 'a small cooling fan behind a guard on that face; it turns' },
      cable: { 'default': 'back', values: ['none', 'back', 'left', 'right'], meaning: 'cable connector on that face' },
      tilt_edge: { 'default': 'back', values: ['back', 'front', 'left', 'right'], meaning: 'tilt: the hinged edge of the stage' },
      tilt_deg: { 'default': 12, range: [2, 30], meaning: 'tilt: how far the stage tilts' },
      fans: { 'default': 2, range: [1, 4], meaning: 'fan: number of fans under the grille' },
      grille: { 'default': 0.8, range: [0.2, 0.95], meaning: 'fan: grille size as a fraction of the top' },
      light: { 'default': true, values: [true, false], meaning: 'status light on the front' },
      vents: { 'default': false, values: [true, false], meaning: 'hairline vent slots on both sides' }
    },
    parts: ['stage (shaker, tilt)', 'clamp_a, clamp_b', 'labware (accessory; stays seated, lifts 30 mm only on a thermal module with no fan)', 'magnets', 'collar (vacuum)', 'fan, fan0 .. fan3', 'clamp, holder (grinder)'],
    colors: ['body', 'body2', 'dark', 'accent', 'metal', 'inside', 'glass', 'plate', 'screen', 'rubber']
  };

  /* labware on a stage. Returns its height. */
  function labware(p, kind) {
    if (kind === 'deepwell') return TW.plate(p, 0, 0, 0, { tall: true });
    if (kind === 'pcr') return TW.plate(p, 0, 0, 0, { h: 0.016 });
    if (kind === 'tubes') return TW.tuberack(p, 0, 0, 0, { nx: 6, nz: 4, h: 0.012, tube_h: 0.03 });
    return TW.plate(p, 0, 0, 0);
  }
  /* housing: a block with rounded vertical corners, w x d, from y0 up by hh, centred on (x, z) */
  function housing(p, w, d, hh, x, y0, z, r, color) {
    if (hh <= 0.0005 || w <= 0 || d <= 0) return;
    r = Math.min(r, w / 2 - 0.001, d / 2 - 0.001);
    if (r > 0.001) p.ext(TW.rrect(w, d, r, 3), hh, x, y0, z - d / 2, color || 'body', { axis: 'y', smooth: true });
    else p.box(w, hh, d, x, y0, z, color || 'body');
  }
  var k0 = null;                                                     /* the current kit, for palette mixes in fanRotor */
  function fanRotor(p, r, flat) {
    p.cyl(r * 0.3, flat ? 0.0012 : 0.004, 0, 0, 0, flat ? 'dark' : TW.mix(k0.c.dark, k0.c.body2, 0.4), { seg: 10, edge: false });
    for (var i = 0; i < 5; i++) {
      p.at([0, 0, 0], i * 2 * PI / 5, function () {
        p.box(r * 0.62, flat ? 0.0008 : 0.0025, r * 0.3, r * 0.6, flat ? 0.0002 : 0.001, 0, flat ? 'body2' : TW.mix(k0.c.dark, k0.c.body2, 0.55), { rx: flat ? 0 : 0.35, edge: 'soft' });
      });
    }
  }
  function circle(p, cx, y, cz, r, color, n) {
    var pts = [], i; n = n || 20;
    for (i = 0; i < n; i++) pts.push([cx + r * Math.cos(i / n * 2 * PI), y, cz + r * Math.sin(i / n * 2 * PI)]);
    p.line(pts, color, { closed: true });
  }

  TW.arch.deck_module = function (spec) {
    var k = TW.begin(spec, 'deck_module'); k0 = k;
    var f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, clamp = TW.clamp;
    var kind = ['shaker', 'thermal', 'magnet', 'tilt', 'vacuum', 'fan', 'grinder'].indexOf(f.kind) >= 0 ? f.kind : 'shaker';
    var lw = f.plate === true ? 'plate' : (f.plate === false ? 'none' : f.plate);
    if (['plate', 'deepwell', 'pcr', 'tubes'].indexOf(lw) < 0) lw = 'none';
    var r = mm(f.corner_mm), st = clamp(mm(f.stage_mm), 0.003, h * 0.6), i;
    var finD = f.fins !== 'none' ? Math.min(0.006, w * 0.03) : 0;
    var fx = f.fins === 'sides' ? finD : 0, fz = f.fins === 'front_back' ? finD : 0;
    var W = w - 2 * fx, D = d - 2 * fz - 0.0016;                      /* housing inside the fins; 0.8 mm kept for front and back fittings */
    var pw = Math.min(S.w + 0.008, W - 0.002), pd = Math.min(S.d + 0.008, D - 0.002);   /* stage footprint */
    var stx = clamp(f.stage_x, -1, 1) * Math.max(0, (W - pw) / 2 - 0.004);
    var parts = {}, travelUp = 0.03;

    /* ---- fins, fan guard, cable, light, vents: shared fittings ---- */
    function fins(y0, y1) {
      if (!finD) return;
      var n, j, u;
      if (f.fins === 'sides') {
        n = Math.max(6, Math.round(D / 0.006));
        [-1, 1].forEach(function (s) {
          for (j = 0; j < n; j++) { u = -D / 2 + D * (j + 0.5) / n; k.box(finD + 0.001, y1 - y0, 0.001, s * (W / 2 + finD / 2 - 0.0005), y0, u, TW.mix(k.c.body, k.c.metal, 0.5), { edge: false }); }
          k.line([[s * w / 2, y0, -D / 2], [s * w / 2, y0, D / 2], [s * w / 2, y1, D / 2], [s * w / 2, y1, -D / 2]], 'soft', { closed: true });
        });
      } else {
        n = Math.max(6, Math.round(W / 0.006));
        [-1, 1].forEach(function (s) {
          for (j = 0; j < n; j++) { u = -W / 2 + W * (j + 0.5) / n; k.box(0.001, y1 - y0, finD + 0.001, u, y0, s * (D / 2 + finD / 2 - 0.0005), TW.mix(k.c.body, k.c.metal, 0.5), { edge: false }); }
          k.line([[-W / 2, y0, s * d / 2], [W / 2, y0, s * d / 2], [W / 2, y1, s * d / 2], [-W / 2, y1, s * d / 2]], 'soft', { closed: true });
        });
      }
    }
    function fittings(hh) {
      var c = f.cable, cy = Math.min(0.012, hh * 0.3);
      if (c === 'back') k.box(0.022, 0.012, 0.001, W / 2 - 0.03, cy, -D / 2 - 0.0004, 'dark', { edge: false });
      else if (c === 'left' || c === 'right') k.box(0.001, 0.012, 0.022, (c === 'left' ? -1 : 1) * (W / 2 + 0.0004), cy, -D / 2 + 0.03, 'dark', { edge: false });
      if (f.light) TW.statusbar(k, Math.min(0.03, W * 0.2), -W / 2 + Math.min(0.03, W * 0.2) / 2 + 0.012, Math.min(hh * 0.45, hh - 0.01), D / 2, { t: 0.0008, h: 0.0028 });
      if (f.vents) {
        TW.vent(k, D * 0.5, hh * 0.45, W / 2, hh * 0.2, 0, { face: 'right', n: 5 });
        TW.vent(k, D * 0.5, hh * 0.45, -W / 2, hh * 0.2, 0, { face: 'left', n: 5 });
      }
    }
    var fanPart = null, fanR = 0;
    function fan(hh) {
      var face = f.fan_face, side = face === 'left' || face === 'right', len = side ? D : W;
      if (face === 'none' || !face) return;
      fanR = Math.min(0.025, hh * 0.38, len * 0.3);
      if (fanR < 0.008) return;
      var s = face === 'left' || face === 'back' ? -1 : 1, cyy = hh * 0.5, pos;
      /* a dark disc on the face, a guard ring, and flat blades that turn just in front of it (1.2 mm) */
      if (side) pos = [s * W / 2, cyy, -D * 0.15]; else pos = [W * 0.2, cyy, s * D / 2];
      var rot = side ? [0, 0, -s * PI / 2] : [s * PI / 2, 0, 0];
      k.at(pos, rot, function () {
        k.cyl(fanR + 0.002, 0.0003, 0, 0.0001, 0, 'screen', { seg: 18, edge: false });
        circle(k, 0, 0.0012, 0, fanR + 0.002, 'edge', 18); circle(k, 0, 0.0012, 0, fanR * 0.55, 'soft', 14);
      });
      fanPart = k.part('fan', pos, { rot: rot });
      fanRotor(fanPart, fanR, true);
    }

    /* ---- the kinds ---- */
    var hh, yS, y, stage, lab = null, lh = 0;
    if (kind === 'fan') {
      /* flat box with a grille in the top; fans turn beneath it */
      hh = h;
      var gw = clamp(f.grille, 0.2, 0.95) * W, gd = clamp(f.grille, 0.2, 0.95) * D, tt = Math.min(0.012, h * 0.15);
      var nf = clamp(f.fans | 0, 1, 4), cols = nf > 2 ? 2 : nf, rows = nf > 2 ? 2 : 1;
      var fr = Math.min(gw / cols, gd / rows) * 0.42;
      /* body: floor, 4 walls, a top frame around the grille, so the inside shows through */
      housing(k, W, D, Math.min(0.02, h * 0.2), 0, 0, 0, r, 'body');
      var wt = Math.min(0.02, (W - gw) / 2, (D - gd) / 2);
      k.box(W, h - tt - 0.02, wt, 0, 0.02, -D / 2 + wt / 2, 'body', { edge: false });
      k.box(W, h - tt - 0.02, wt, 0, 0.02, D / 2 - wt / 2, 'body', { edge: false });
      [-1, 1].forEach(function (s) { k.box(wt, h - tt - 0.02, D - 2 * wt, s * (W / 2 - wt / 2), 0.02, 0, 'body', { edge: false }); });
      k.box(W - 2 * wt, 0.001, D - 2 * wt, 0, 0.0205, 0, 'inside', { edge: false });
      /* top frame */
      k.box(W, tt, (D - gd) / 2, 0, h - tt, -(D + gd) / 4, 'body', { edge: false });
      k.box(W, tt, (D - gd) / 2, 0, h - tt, (D + gd) / 4, 'body', { edge: false });
      [-1, 1].forEach(function (s) { k.box((W - gw) / 2, tt, gd, s * (W + gw) / 4, h - tt, 0, 'body', { edge: false }); });
      k.box(W, h, D, 0, 0, 0, null, { wire: true });
      /* grille: a tinted pane with a hairline grid */
      k.box(gw, 0.002, gd, 0, h - 0.004, 0, 'glass', { glass: 0.3, edge: 'edge' });
      TW.grid(k, gw, gd, 0, h - 0.0018, 0, Math.max(4, Math.round(gw / 0.03)), Math.max(3, Math.round(gd / 0.03)), 'soft');
      for (i = 0; i < nf; i++) {
        var cx = -gw / 2 + gw * ((i % cols) + 0.5) / cols, cz = -gd / 2 + gd * (Math.floor(i / cols) + 0.5) / rows;
        k.cyl(fr + 0.006, Math.min(0.03, h * 0.3), cx, Math.max(0.025, h - tt - 0.04), cz, 'body2', { seg: 24, caps: false, edge: 'soft' });
        var fp = k.part('fan' + i, [cx, Math.max(0.03, h - tt - 0.03), cz]);
        fanRotor(fp, fr);
      }
      fittings(h);
    } else if (kind === 'vacuum') {
      /* base box, open at the top, with a collection plate inside; a collar with the filter plate on top */
      var ch = clamp(st, 0.015, h * 0.4); hh = h - ch;
      var wt2 = Math.min(0.012, W * 0.06);
      k.box(W, wt2, D, 0, 0, 0, 'body', { edge: false });
      k.box(W, hh - wt2, wt2, 0, wt2, -D / 2 + wt2 / 2, 'body', { edge: false });
      k.box(W, hh - wt2, wt2, 0, wt2, D / 2 - wt2 / 2, 'body', { edge: false });
      [-1, 1].forEach(function (s) { k.box(wt2, hh - wt2, D - 2 * wt2, s * (W / 2 - wt2 / 2), wt2, 0, 'body', { edge: false }); });
      k.box(W, hh, D, 0, 0, 0, null, { wire: true });
      k.box(W - 2 * wt2 - 0.002, 0.001, D - 2 * wt2 - 0.002, 0, wt2, 0, 'inside', { edge: false });
      k.line([[-W / 2 + wt2, hh, -D / 2 + wt2], [W / 2 - wt2, hh, -D / 2 + wt2], [W / 2 - wt2, hh, D / 2 - wt2], [-W / 2 + wt2, hh, D / 2 - wt2]], 'soft', { closed: true });
      if (hh - wt2 > 0.05) TW.plate(k, stx, wt2 + 0.001, 0, { tall: true, wells: 0 });
      /* port and valve on the right side, a gauge on the front */
      k.cyl(0.009, 0.0008, W / 2 - 0.0006, hh * 0.4, 0, 'dark', { axis: 'x', seg: 12, edge: false });
      k.cyl(0.005, 0.0008, W / 2 - 0.0002, hh * 0.4, 0, 'metal', { axis: 'x', seg: 10, edge: 'soft' });
      k.cyl(Math.min(0.018, hh * 0.25), 0.0012, W / 2 - 0.035, hh * 0.45, D / 2 - 0.0004, 'body2', { axis: 'z', seg: 18 });
      k.line([[W / 2 - 0.035, hh * 0.45, D / 2 + 0.0009], [W / 2 - 0.035 + Math.min(0.012, hh * 0.17), hh * 0.45 + Math.min(0.008, hh * 0.1), D / 2 + 0.0009]], 'edge');
      var collar = k.part('collar', [0, hh, 0]);
      collar.box(W, ch * 0.7, D, 0, 0, 0, 'body2', { edge: false });
      collar.box(W, ch * 0.7, D, 0, 0, 0, null, { wire: true });
      collar.box(W - 0.008, ch * 0.3, D - 0.008, 0, ch * 0.7, 0, 'body2', { edge: 'soft' });
      collar.box(pw, 0.0006, pd, stx, ch, 0, 'dark', { edge: false });
      stage = collar; yS = ch;
      if (lw !== 'none') { lab = collar.part('labware', [stx, ch + 0.0006, 0], { accessory: true }); lh = labware(lab, lw); }
      fittings(hh);
    } else if (kind === 'grinder') {
      /* a base, 2 posts and a top beam; the clamp plate lowers onto the plate holder, which moves */
      hh = Math.min(h * 0.4, Math.max(0.05, h - 0.14));
      housing(k, W, D, hh, 0, 0, 0, r, 'body');
      var pt = Math.min(0.03, W * 0.12), py = h - 0.025;
      [-1, 1].forEach(function (s) { k.box(pt, py - hh, pt, s * (W / 2 - pt / 2 - 0.006), hh, 0, 'metal', { edge: 'soft' }); });
      k.box(W - 0.012, h - py, pt * 1.6, 0, py, 0, 'body2');
      k.cyl(0.008, 0.006, 0, hh - 0.006, 0, 'dark', { seg: 10, edge: false });
      var holder = k.part('holder', [0, hh + 0.004, 0]);
      holder.box(pw + 0.01, 0.012, pd + 0.01, 0, 0, 0, 'metal', { edge: 'soft' });
      if (lw !== 'none') { lab = holder.part('labware', [0, 0.012, 0], { accessory: true }); lh = labware(lab, lw); }
      var clampTop = hh + 0.016 + (lh || 0.015) + 0.002;
      var clampP = k.part('clamp', [0, clampTop, 0]);
      clampP.box(W - 2 * pt - 0.02, 0.01, pd, 0, 0, 0, 'body2');
      clampP.box(0.016, py - clampTop - 0.012, 0.016, 0, 0.01, 0, 'metal', { edge: false });
      parts.clampTravel = Math.min(0.05, py - clampTop - 0.02);
      fittings(hh);
    } else {
      /* shaker, thermal, magnet, tilt: housing plus a top stage */
      var adapterH = kind === 'thermal' ? (f.adapter === 'block' ? Math.min(0.045, h * 0.4) : (f.adapter === 'none' ? 0 : Math.min(st, 0.012))) : st;
      if (kind === 'tilt') adapterH = Math.min(st, h * 0.35);
      hh = h - adapterH;
      var humpOn = f.hump === 'left' || f.hump === 'right', hs = f.hump === 'left' ? -1 : 1;
      var humpW = humpOn ? Math.min(W - pw - 0.004, Math.max(0.02, (W - pw) / 2 - hs * stx - 0.004)) : 0;
      if (humpOn && humpW > 0.015) {
        housing(k, W - humpW, D, hh, -hs * humpW / 2, 0, 0, r, 'body');
        housing(k, humpW + 0.001, D, h, hs * (W / 2 - humpW / 2), 0, 0, r, 'body2');
        if (f.light) TW.statusbar(k, Math.min(0.03, D * 0.3), hs * (W / 2 - humpW / 2), h - 0.0015, D / 2 - Math.min(0.03, D * 0.3) / 2 - 0.01, { face: 'top', t: 0.001 });
      } else housing(k, W, D, hh, 0, 0, 0, r, 'body');
      fins(Math.min(0.01, hh * 0.2), hh - Math.min(0.012, hh * 0.25));

      if (kind === 'shaker') {
        /* the jaws or latch arms reach the published height; the stage top sits below them */
        var jawH = f.clamp === 'elm' ? Math.min(0.007, adapterH * 0.5) : (f.clamp === 'latch' ? Math.min(0.016, h * 0.25) : 0);
        var sTop = Math.max(0.004, adapterH - jawH);
        stage = k.part('stage', [stx, hh, 0]);
        stage.box(pw + 0.004, sTop - 0.002, pd + 0.004, 0, 0.002, 0, 'metal');
        stage.line([[-pw / 2 + 0.005, sTop, -pd / 2 + 0.005], [pw / 2 - 0.005, sTop, -pd / 2 + 0.005], [pw / 2 - 0.005, sTop, pd / 2 - 0.005], [-pw / 2 + 0.005, sTop, pd / 2 - 0.005]], 'soft', { closed: true });
        stage.cyl(0.01, 0.002, 0, 0, 0, 'dark', { seg: 10, edge: false });
        if (f.clamp === 'elm') {
          [['clamp_a', -1], ['clamp_b', 1]].forEach(function (c) {
            var cp = stage.part(c[0], [c[1] * (S.w / 2 + 0.002), sTop, 0]);
            cp.box(0.004, adapterH - sTop, 0.026, c[1] * 0.002, 0, -0.022, 'dark', { edge: 'soft' });
            cp.box(0.004, adapterH - sTop, 0.026, c[1] * 0.002, 0, 0.022, 'dark', { edge: 'soft' });
          });
        } else if (f.clamp === 'latch') {
          [['clamp_a', -1], ['clamp_b', 1]].forEach(function (c) {
            var ah = adapterH - sTop;
            var cp = stage.part(c[0], [c[1] * (S.w / 2 + 0.004), sTop, 0]);
            cp.box(0.004, ah, 0.05, 0, 0, 0, 'dark', { edge: 'soft' });
            cp.box(0.006, Math.min(0.003, ah * 0.3), 0.05, -c[1] * 0.002, ah - Math.min(0.003, ah * 0.3), 0, 'dark', { edge: false });
          });
        }
        yS = sTop;
      } else if (kind === 'thermal') {
        if (f.adapter === 'block') {
          k.box(pw - 0.004, adapterH, pd - 0.004, stx, hh, 0, 'metal');
          TW.grid(k, 0.104, 0.068, stx, h, 0, 12, 8, 'soft');
        } else if (f.adapter !== 'none') {
          k.box(Math.min(pw + 0.006, W), adapterH, Math.min(pd + 0.006, D), stx, hh, 0, 'metal');
          k.line([[stx - pw / 2 + 0.003, h, -pd / 2 + 0.003], [stx + pw / 2 - 0.003, h, -pd / 2 + 0.003], [stx + pw / 2 - 0.003, h, pd / 2 - 0.003], [stx - pw / 2 + 0.003, h, pd / 2 - 0.003]], 'soft', { closed: true });
        }
        stage = k; yS = h;
      } else if (kind === 'magnet') {
        /* a plate frame on the top, a dark slot under it, magnets that rise into the plate */
        k.box(pw - 0.016, 0.0004, pd - 0.02, stx, hh + 0.0002, 0, 'inside', { edge: 'soft' });
        [-1, 1].forEach(function (s) {
          k.box(0.008, adapterH, pd, stx + s * (pw / 2 - 0.004), hh, 0, 'metal', { edge: 'soft' });
          k.box(pw - 0.016, adapterH * 0.4, 0.006, stx, hh, s * (pd / 2 - 0.003), 'metal', { edge: false });
        });
        var mg = k.part('magnets', [stx, hh - 0.023, 0]);
        mg.box(0.106, 0.004, 0.07, 0, 0, 0, 'metal', { edge: 'soft' });
        for (i = 0; i < 12; i++) mg.box(0.004, 0.018, 0.064, -0.0495 + i * 0.009, 0.004, 0, 'dark', { edge: false });
        parts.magTravel = adapterH + 0.012;
        stage = k; yS = h;
      } else {
        /* tilt: a stage plate hinged on one edge, over a low base */
        var te = f.tilt_edge, alongX = te === 'back' || te === 'front', es = te === 'back' || te === 'left' ? -1 : 1;
        var tw = Math.min(W - 0.006, pw + 0.02), td = Math.min(D - 0.006, pd + 0.02);
        var piv = alongX ? [stx, hh + adapterH * 0.35, es * (td / 2 - 0.004)] : [stx + es * (tw / 2 - 0.004), hh + adapterH * 0.35, 0];
        k.box(alongX ? tw * 0.8 : 0.012, adapterH * 0.35, alongX ? 0.012 : td * 0.8, piv[0], hh, piv[2], 'metal', { edge: 'soft' });
        if (alongX) k.cyl(0.004, tw * 0.9, piv[0] - tw * 0.45, piv[1], piv[2], 'metal', { axis: 'x', seg: 8, edge: 'soft' });
        else k.cyl(0.004, td * 0.9, piv[0], piv[1], -td * 0.45, 'metal', { axis: 'z', seg: 8, edge: 'soft' });
        stage = k.part('stage', piv);
        var ox = stx - piv[0], oz = -piv[2];
        stage.box(tw, adapterH * 0.65, td, ox, 0, oz, 'body2');
        TW.grid(stage, pw - 0.01, pd - 0.01, ox, adapterH * 0.65, oz, 1, 1, 'soft');
        parts.tilt = { alongX: alongX, es: es, ox: ox, oz: oz };
        yS = adapterH * 0.65;
      }
      if (lw !== 'none') {
        var lpos = kind === 'tilt' ? [parts.tilt.ox, yS, parts.tilt.oz] : (stage === k ? [stx, yS, 0] : [0, yS, 0]);
        lab = stage.part('labware', lpos, { accessory: true });
        lh = labware(lab, lw);
      }
      fan(hh);
      fittings(hh);
    }

    /* ---- motion ---- */
    var hasClamp = !!(stage && stage.kit && k.partsByName.clamp_a);
    var tiltA = clamp(f.tilt_deg, 2, 30) * PI / 180, T = parts.tilt, clampTravel = parts.clampTravel || 0, magTravel = parts.magTravel || 0;
    return k.done({
      animate: function (t, P) {
        var u = TW.loop(t), o = TW.open(t), j;
        var cOpen = hasClamp ? TW.smooth(TW.seg(o, 0, 0.35)) : 0, up = hasClamp ? TW.smooth(TW.seg(o, 0.3, 1)) : o;
        var work = TW.win(u, 0.66, 0.71, 0.89, 0.94);
        /* the plate stays seated: shakers open their clamps and shake, magnets rise, stages tilt, fans turn.
           Only a module with no moving part of its own (thermal, no fan) lifts its plate a little, as a handoff cue. */
        var liftOnly = kind === 'thermal' && !P.fan;
        if (P.clamp_a) {
          if (f.clamp === 'latch') { TW.turn(P.clamp_a, 0, 0, cOpen * 0.9); TW.turn(P.clamp_b, 0, 0, -cOpen * 0.9); }
          else { TW.slide(P.clamp_a, -cOpen * 0.005, 0, 0); TW.slide(P.clamp_b, cOpen * 0.005, 0, 0); }
        }
        if (kind === 'vacuum') TW.slide(P.collar, 0, o * Math.max(0.05, lh + 0.02), 0);
        else if (kind === 'grinder') {
          TW.slide(P.clamp, 0, o * clampTravel, 0);
          if (P.labware) TW.slide(P.labware, 0, TW.smooth(TW.seg(o, 0.4, 1)) * Math.max(0, Math.min(travelUp, clampTravel - 0.006)), 0);
          TW.slide(P.holder, 0, work * 0.003 * Math.sin(2 * PI * 2 * t), 0);
        } else if (P.labware && liftOnly) TW.slide(P.labware, 0, up * travelUp, 0);
        if (kind === 'shaker' && P.stage) {
          var a = 2 * PI * 1.5 * t, amp = 0.0035 * work;
          TW.slide(P.stage, amp * Math.cos(a), 0, amp * Math.sin(a));
        }
        if (P.magnets) TW.slide(P.magnets, 0, o * magTravel, 0);
        if (kind === 'tilt' && P.stage) {
          var ta = o * tiltA;
          if (T.alongX) TW.turn(P.stage, T.es * ta, 0, 0); else TW.turn(P.stage, 0, 0, -T.es * ta);
        }
        var spin = 2 * PI * 4 * u;
        if (P.fan) TW.turn(P.fan, 0, spin, 0);
        for (j = 0; j < 4; j++) if (P['fan' + j]) TW.turn(P['fan' + j], 0, spin * (j % 2 ? -1 : 1), 0);
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('deck_module'); } }

/* ---- gantry_liquid_handler ---- */
try {
/* arch/gantry_liquid_handler.js - EXEMPLAR archetype: a deck liquid handler with a gantry.
   A base with a deck, a frame around it, a translucent front cover that opens, labware laid out from features,
   and a gantry that carries a pipetting head (and optionally a gripper) over the deck.
   Extended (exemplars_extended): an optional base cabinet, a front loading tray with an autoload carriage that
   pulls a carrier out and back, a 2nd pipetting arm (a 96 or 384 head on its own arm), 384 and tube gripper
   heads, tube racks, light bars on the front posts, a glass roof, a rounded hood, and a colour for the frame.
   A drawing only: the gantry follows a fixed loop to show how the machine moves. */
(function (TW) {
  'use strict';
  var S = TW.SBS;

  TW.doc.gantry_liquid_handler = {
    title: 'Deck liquid handler with a gantry',
    describes: 'Liquid handling workstations with a flat deck and an overhead gantry: Hamilton Microlab STAR, STARlet, ' +
      'VANTAGE, NIMBUS and Prep, Tecan Fluent and Freedom EVO, Beckman Biomek i-Series and FX, Opentrons Flex and OT-2, ' +
      'Agilent Bravo-like open decks (with cover = none), Revvity JANUS, Eppendorf epMotion, Dynamic Devices Lynx, ' +
      'Formulatrix NT8, tube handlers such as the BioMicroLab XL20 (head = tube_gripper).',
    features: {
      base_mm: { 'default': 130, range: [40, 400], meaning: 'height of the deck surface above the bench, or above the cabinet (the chassis under the deck)' },
      cabinet_mm: { 'default': 0, range: [0, 1200], meaning: 'height of a base cabinet the instrument stands on, inside dims_mm (0 = benchtop). The cabinet has a recessed plinth and front doors' },
      cabinet_doors: { 'default': 3, range: [1, 6], meaning: 'number of doors across the front of the base cabinet' },
      top: { 'default': 'hood', values: ['hood', 'frame'], meaning: 'hood = a solid roof housing over the gantry; frame = open beams around the top' },
      top_mm: { 'default': 150, range: [30, 400], meaning: 'height of the hood, or thickness of the top beams' },
      hood_round_mm: { 'default': 0, range: [0, 120], meaning: 'top = hood: radius of the top front edge of the hood (0 = square)' },
      roof: { 'default': 'none', values: ['none', 'glass'], meaning: 'top = frame: a clear roof pane between the top beams' },
      post_mm: { 'default': 50, range: [20, 200], meaning: 'thickness of the corner posts and side walls' },
      posts: { 'default': 'body', values: ['body', 'body2', 'metal', 'dark'], meaning: 'colour key of the posts and top beams (metal for a bare aluminium frame)' },
      light_posts: { 'default': false, values: [true, false], meaning: 'vertical status light bars on the front posts (Biomek i-Series)' },
      back: { 'default': 'wall', values: ['wall', 'glass', 'open'], meaning: 'what closes the back' },
      sides: { 'default': 'glass', values: ['closed', 'glass', 'open'], meaning: 'what closes the left and right sides' },
      cover: { 'default': 'sloped', values: ['sloped', 'flat', 'none'], meaning: 'translucent front cover: sloped (top edge set back), flat (upright) or none' },
      cover_open: { 'default': 'lift', values: ['lift', 'slide', 'swing'], meaning: 'lift = hinged along its top edge; slide = slides up; swing = side hinged like a door (flat covers only)' },
      cover_hinge: { 'default': 'right', values: ['left', 'right'], meaning: 'hinged side for cover_open = swing' },
      cover_lift_deg: { 'default': 140, range: [30, 170], meaning: 'cover_open = lift: where the open cover points, in degrees from hanging straight down (90 = level like an awning, 140 = tipped well up, 170 = almost back against the hood). Avoid 100 to 125: the usual camera then sees the pane edge-on' },
      slope_mm: { 'default': 150, range: [0, 500], meaning: 'sloped covers: how far the top edge of the cover sits behind the front of the frame' },
      front_panel_mm: { 'default': 0, range: [0, 400], meaning: 'width of a fixed opaque full-height panel at the right of the front; the cover gets narrower. Only for instruments that really have one: it hides the deck behind it' },
      load_tray_mm: { 'default': 0, range: [0, 400], meaning: 'depth of a loading tray in front of the frame at deck height (Hamilton autoload): the frame and cover stand that far back, and the cover stops above the labware so carriers can pass under it' },
      autoload: { 'default': false, values: [true, false], meaning: 'with a loading tray: an autoload carriage runs along the front of the tray and pulls 1 carrier out onto the tray and back' },
      screen: { 'default': false, values: [true, false], meaning: 'touchscreen' },
      screen_mount: { 'default': 'frame', values: ['frame', 'panel'], meaning: 'frame = on the front of the hood or top beam, at its right end (size follows top_mm); panel = near the top of the front panel (needs front_panel_mm)' },
      light: { 'default': true, values: [true, false], meaning: 'status light strip along the top front' },
      fascia: { 'default': 'dark', values: ['none', 'dark', 'accent', 'body2'], meaning: 'colour key of the band along the front of the hood' },
      deck: { 'default': 'carriers', values: ['carriers', 'slots'], meaning: 'carriers = labware stands on long carriers that run front to back; slots = labware sits in marked slots on the deck' },
      layout: { 'default': ['TTTTT', 'TTTTT', 'R.R.R', 'PPPPP', 'DDPPP', 'PPPPP'], meaning: 'labware, 1 string per column from left to right; in a string the characters run from the BACK row to the FRONT row. T tip rack, P plate, L lidded plate, D deep-well plate, R trough, U tube rack, X rack of 96 small tubes, M module with a plate, W waste bin, . empty position' },
      deck_w_mm: { 'default': 0, range: [0, 5000], meaning: 'width of the area the columns share (0 = automatic)' },
      deck_d_mm: { 'default': 0, range: [0, 2000], meaning: 'depth of the area the rows share (0 = automatic)' },
      deck_x_mm: { 'default': 0, range: [-1000, 1000], meaning: 'shift of that area to the right' },
      rails: { 'default': true, values: [true, false], meaning: 'hairline track lines on the deck (carriers)' },
      gantry: { 'default': 'x_arm', values: ['x_arm', 'z_bridge'], meaning: 'x_arm = an arm that spans front to back and travels left to right (Hamilton, Tecan, Beckman); z_bridge = a bridge that spans left to right and travels front to back (Opentrons, XL20)' },
      head: { 'default': 'channels', values: ['channels', 'block96', 'block384', 'single', 'tube_gripper'], meaning: 'pipetting head on the main arm: a row of independent channels, a 96 or 384 tip block, 1 or 2 chunky single pipettes, or a tube gripper (3 fingers on a Z rod) for tube handlers' },
      channels: { 'default': 8, range: [1, 16], meaning: 'number of channels (head = channels)' },
      head2: { 'default': 'none', values: ['none', 'block96', 'block384', 'channels'], meaning: 'x_arm only: a 2nd pipetting arm on the same rail, right of the main arm (Hamilton CO-RE 96 head, Tecan MCA, Biomek 2nd pod)' },
      gripper: { 'default': 'none', values: ['none', 'head', 'arm'], meaning: 'plate gripper: on the pipetting head, or on its own arm at the right end of the rail (x_arm only)' },
      feet: { 'default': true, values: [true, false], meaning: 'levelling feet under the base (not drawn when there is a cabinet)' }
    },
    parts: ['cover', 'gantry', 'head', 'channels', 'gripper', 'gantry2', 'head2', 'gantryB (2nd pipetting arm)', 'channelsB', 'autoload', 'carrier (pulled onto the loading tray)'],
    colors: ['body', 'body2', 'base', 'dark', 'accent', 'glass', 'metal', 'deck', 'plate', 'tip', 'liquid', 'screen', 'rubber']
  };

  /* 1 piece of labware on a surface at height y. Returns the height of its top above y. */
  function labware(p, ch, x, y, z) {
    if (ch === 'T') return TW.tiprack(p, x, y, z, { h: 0.06 });
    if (ch === 'P') return TW.plate(p, x, y, z);
    if (ch === 'L') return TW.plate(p, x, y, z, { lid: true });
    if (ch === 'D') return TW.plate(p, x, y, z, { tall: true });
    if (ch === 'R') return TW.trough(p, x, y, z);
    if (ch === 'U') return TW.tuberack(p, x, y, z);
    if (ch === 'X') return tubes96(p, x, y, z);
    if (ch === 'M') { p.box(S.w + 0.012, 0.05, S.d + 0.012, x, y, z, 'body2', { edge: 'soft' }); return 0.05 + TW.plate(p, x, y + 0.05, z); }
    if (ch === 'W') { p.box(S.w, 0.07, S.d, x, y, z, 'body2', { edge: 'soft' }); p.box(S.w - 0.016, 0.001, S.d - 0.016, x, y + 0.07, z, 'screen', { edge: false }); return 0.07; }
    return 0;
  }
  /* SBS rack of 96 small screw-cap tubes: a low frame, the tube bodies as 1 translucent block, and the caps
     as 2 hairlines along each column and each row: the squares show where they cross, with a narrow street
     between neighbours (40 segments instead of 96 outlines). Returns its height. */
  function tubes96(p, x, y, z) {
    var hb = 0.012, ht = 0.034, i, tx, tz, q = 0.0034, yc = y + hb + ht, x0 = x - 5.5 * 0.009 - q, x1 = x + 5.5 * 0.009 + q;
    var z0 = z - 3.5 * 0.009 - q, z1 = z + 3.5 * 0.009 + q;
    p.box(S.w, hb, S.d, x, y, z, 'body2', { edge: 'soft' });
    p.box(S.w - 0.012, ht, S.d - 0.010, x, y + hb, z, 'plate', { glass: 0.45, edge: 'soft' });
    for (i = 0; i < 12; i++) { tx = x + (i - 5.5) * 0.009; p.line([[tx - q, yc, z0], [tx - q, yc, z1]], 'soft'); p.line([[tx + q, yc, z0], [tx + q, yc, z1]], 'soft'); }
    for (i = 0; i < 8; i++) { tz = z + (i - 3.5) * 0.009; p.line([[x0, yc, tz - q], [x1, yc, tz - q]], 'soft'); p.line([[x0, yc, tz + q], [x1, yc, tz + q]], 'soft'); }
    return hb + ht;
  }

  /* the instrument above the cabinet: w x d x h, standing on y = 0 of the frame it is drawn in.
     Returns the animate function. */
  function upper(k, f, w, d, h, onCabinet) {
    var mm = TW.mm;
    var fy = (f.feet && !onCabinet) ? 0.018 : 0;
    var yd = Math.max(fy + 0.03, Math.min(mm(f.base_mm), h * 0.45));      /* deck surface */
    var ht = Math.min(mm(f.top_mm), (h - yd) * 0.4);                      /* hood or beam height */
    var yt = h - ht;                                                      /* underside of the hood */
    var pt = Math.min(mm(f.post_mm), w * 0.12, d * 0.2);                  /* post thickness */
    var hood = f.top === 'hood';
    var tray = TW.clamp(mm(f.load_tray_mm), 0, d * 0.3);                  /* loading tray in front of the frame */
    if (tray < 0.04) tray = 0;
    var zf = d / 2 - tray;                                                /* front of the frame */
    var sloped = f.cover === 'sloped', hasCover = f.cover !== 'none';
    var slope = sloped ? Math.min(mm(f.slope_mm), d * 0.45, (zf + d / 2) * 0.5) : 0;
    var zTop = zf - slope;                                                /* front edge of the hood and top of the cover */
    var fpw = Math.min(mm(f.front_panel_mm), w * 0.4);                    /* fixed front panel at the right */
    var back = -d / 2, bt = 0.03, i, c, r;
    var pc = f.posts || 'body';                                           /* colour of posts and beams */
    /* a cover that slides up passes in front of the hood or the top beam: their front stands back 10 mm */
    var sr = (hasCover && f.cover_open === 'slide') ? 0.010 : 0, zH = zTop - sr;

    /* ---- base and deck ---- */
    if (fy) TW.feet(k, w, d, { h: fy, r: 0.022, inset: 0.06 });
    k.box(w, yd - fy - 0.006, d, 0, fy, 0, 'body');
    k.box(w - 2 * pt + 0.02, 0.006, d - bt - 0.03, 0, yd - 0.006, (back + bt + d / 2 - 0.03) / 2, 'deck', { edge: 'soft' });
    k.box(w, 0.006, 0.03, 0, yd - 0.006, d / 2 - 0.015, 'body', { edge: false });
    k.box(w, 0.006, bt, 0, yd - 0.006, back + bt / 2, 'body', { edge: false });
    [-1, 1].forEach(function (s) { k.box(pt - 0.01, 0.006, d - bt - 0.03, s * (w / 2 - (pt - 0.01) / 2), yd - 0.006, (back + bt + d / 2 - 0.03) / 2, 'body', { edge: false }); });
    if (tray) {
      /* the loading tray: a slightly raised plate in front of the frame with carrier guide lines */
      k.box(w - 2 * pt, 0.003, tray - 0.012, 0, yd, zf + (tray - 0.012) / 2 - 0.002, TW.mix(k.c.deck, '#ffffff', 0.25), { edge: 'soft' });
    }

    /* ---- frame: back, sides, posts, top ---- */
    var wallH = yt - yd;
    if (f.back === 'wall') k.box(w, wallH, bt, 0, yd, back + bt / 2, 'body2', { edge: 'soft' });
    else if (f.back === 'glass') k.box(w - 2 * pt, wallH, 0.006, 0, yd, back + 0.01, 'glass', { glass: true });
    /* side profile: upright at the back, leaning with the cover at the front */
    var sideProfile = [[back + (f.back === 'wall' ? bt : 0), yd], [zf, yd], [zTop, yt], [back + (f.back === 'wall' ? bt : 0), yt]];
    var lp = f.light_posts && !sloped, lpz = lp ? 0.002 : 0;              /* light bars need 2 mm in front of the post */
    [-1, 1].forEach(function (s) {
      var x = s * (w / 2 - pt / 2);
      /* back post, and a front post that follows the cover line */
      k.box(pt, wallH, pt, x, yd, back + pt / 2, pc, { edge: 'soft' });
      if (f.sides === 'closed') {
        k.ext(sideProfile, pt, x, 0, 0, 'body');
        TW.vent(k, d * 0.28, wallH * 0.16, s * w / 2, yd + wallH * 0.12, back + d * 0.34, { face: s > 0 ? 'right' : 'left', n: 5 });
      } else {
        k.ext([[zf - pt, yd], [zf - lpz, yd], [zTop - lpz, yt], [zTop - pt, yt]], pt, x, 0, 0, pc, { edge: 'soft' });
        if (f.sides === 'glass') k.ext([[back + pt, yd], [zf - pt, yd], [zTop - pt, yt], [back + pt, yt]], 0.006, s * (w / 2 - 0.008), 0, 0, 'glass', { glass: true });
      }
      if (lp) TW.statusbar(k, wallH * 0.62, x, yd + wallH * 0.2, zf - lpz, { vertical: true, h: Math.min(0.012, pt * 0.3), t: 0.0015 });
    });
    /* touchscreen on the top front: its size follows the height of the hood or beam */
    var scrOnTop = f.screen && f.screen_mount !== 'panel', scrH = Math.min(0.095, ht - 0.024), scrW = Math.min(0.155, scrH * 1.65, w * 0.3);
    if (scrH < 0.03) scrOnTop = false;
    var scrX = w / 2 - Math.max(pt, 0.03) - scrW / 2, lw;
    if (hood) {
      /* layers at the front of the hood: body face, then a 2 mm fascia band, then the 1 mm light strip.
         A screen (3 mm) sits straight on the body face, so the fascia stops short of it. */
      var fw = w - 0.05 - (scrOnTop ? scrW + 0.03 : 0), fx = -(scrOnTop ? scrW + 0.03 : 0) / 2;
      var hr = Math.min(mm(f.hood_round_mm), ht * 0.28, (zTop - back) * 0.3);
      if (hr > 0.002) k.ext(TW.rrect(zH - 0.003 - back, ht, [0, hr, 0, 0], 5), w, 0, yt, (zH - 0.003 + back) / 2, 'body', { smooth: true });
      else k.box(w, ht, zH - 0.003 - back, 0, yt, (zH - 0.003 + back) / 2, 'body');
      if (f.fascia !== 'none') k.box(fw, ht * 0.44, 0.002, fx, yt + ht * 0.28, zH - 0.002, f.fascia, { edge: 'soft' });
      lw = Math.min(0.24, w * 0.2);
      if (f.light) TW.statusbar(k, lw, fx + fw / 2 - lw / 2 - 0.035, yt + ht * 0.5 - 0.002, zH - (f.fascia !== 'none' ? 0.001 : 0.003), { t: f.fascia !== 'none' ? 0.001 : 0.002 });
      if (scrOnTop) TW.screen(k, scrW, scrH, scrX, yt + (ht - scrH) / 2, zH - 0.003);
    } else {
      /* open top: 4 beams */
      k.box(w, ht, pt, 0, yt, back + pt / 2, pc, { edge: 'soft' });
      k.box(w, ht, pt - 0.002 - sr, 0, yt, zH - 0.002 - (pt - 0.002 - sr) / 2, pc, { edge: 'soft' });
      [-1, 1].forEach(function (s) { k.box(pt, ht, zTop - back - 2 * pt, s * (w / 2 - pt / 2), yt, (zTop + back) / 2, pc, { edge: 'soft' }); });
      if (f.roof === 'glass') k.box(w - 2 * pt, 0.004, zTop - back - 2 * pt, 0, h - 0.004, (zTop + back) / 2 - 0.001, 'glass', { glass: 0.2 });
      /* a short light near the right end of the front beam (beside the screen when there is one): a strip
         across the whole beam reads as a scratch */
      lw = Math.min(0.24, w * 0.2, w - 2 * pt - fpw - 0.06 - (scrOnTop ? scrW + 0.02 : 0));
      if (f.light && lw > 0.03) TW.statusbar(k, lw, w / 2 - pt - fpw - 0.03 - (scrOnTop ? scrW + 0.02 : 0) - lw / 2, yt + ht / 2 - 0.002, zH - 0.002, { t: 0.002 });
      if (scrOnTop) TW.screen(k, scrW, scrH, scrX, yt + (ht - scrH) / 2, zH - 0.002, { t: 0.002 });
    }
    /* fixed full-height front panel (only where the real instrument has one) */
    var cx0 = -w / 2 + pt, cx1 = w / 2 - pt - fpw;                       /* the cover spans cx0 .. cx1 */
    if (fpw > 0) {
      k.box(fpw, wallH, 0.012, w / 2 - pt - fpw / 2, yd, zf - 0.006 - 0.003, 'body');
      if (f.screen && f.screen_mount === 'panel') TW.screen(k, Math.min(0.155, fpw - 0.02), Math.min(0.095, wallH * 0.3), w / 2 - pt - fpw / 2, yt - Math.min(0.095, wallH * 0.3) - 0.05, zf - 0.003);
    }

    /* ---- deck layout ---- */
    var layout = (f.layout && f.layout.length) ? f.layout : ['.'];
    var cols = layout.length, rows = 0;
    for (i = 0; i < cols; i++) rows = Math.max(rows, layout[i].length);
    var carriers = f.deck === 'carriers';
    var dW = f.deck_w_mm > 0 ? mm(f.deck_w_mm) : w - 2 * pt - 0.06;
    var dD = f.deck_d_mm > 0 ? mm(f.deck_d_mm) : (zf - back) - bt - 0.20 - slope * 0.25;
    var px = Math.max(dW / cols, S.w + 0.006), pz = Math.max(dD / rows, S.d + 0.008);
    while (cols > 1 && px * cols > w - 2 * pt) cols--;                   /* never draw labware through the posts */
    while (rows > 1 && pz * rows > (zf - back) - bt - 0.06) rows--;
    var dx = mm(f.deck_x_mm), dz = (back + bt + zf) / 2 - 0.02 + (carriers ? 0 : 0.01);
    function colX(c) { return dx + (c - (cols - 1) / 2) * px; }
    function rowZ(r) { return dz + (r - (rows - 1) / 2) * pz; }
    var ch = carriers ? 0.05 : 0, tops = [];                              /* carrier height; labware tops per column */
    var armGrip = f.gripper === 'arm' && f.gantry !== 'z_bridge';
    var twoArm = f.head2 !== 'none' && f.head2 && f.gantry !== 'z_bridge';
    /* columns kept free for the extra arms at the right end of the rail */
    var lastCol = cols - 1;
    if (armGrip && cols >= 4) lastCol = cols - 3;
    var colB = -1;
    if (twoArm && lastCol >= 3) { colB = lastCol - (armGrip ? 0 : 1); lastCol = colB - 2; }
    /* the carrier the autoload pulls onto the tray: the first column with labware that the head does not visit */
    var autoload = !!(f.autoload && tray && carriers), colL = -1, carrierPart = null;
    if (autoload) {
      for (c = 0; c < cols && colL < 0; c++) if (/[^. ]/.test(layout[c]) && c > Math.min(lastCol, 1) && c !== colB && c < cols - 1) colL = c;
      if (colL < 0) autoload = false;
    }
    if (carriers && f.rails) {
      var nr = Math.floor((px * cols) / 0.0225), rz1 = tray ? d / 2 - 0.02 : rowZ(rows - 1) + pz * 0.62;
      for (i = 0; i <= nr; i += 2) k.line([[dx - px * cols / 2 + i * 0.0225, yd + (tray ? 0.003 : 0), rowZ(0) - pz * 0.55], [dx - px * cols / 2 + i * 0.0225, yd + (tray ? 0.003 : 0), rz1]], 'soft');
    }
    if (autoload) carrierPart = k.part('carrier', [0, 0, 0]);
    for (c = 0; c < cols; c++) {
      var col = layout[c], top = 0, any = /[^. ]/.test(col), cp = (c === colL && carrierPart) ? carrierPart : k;
      if (carriers && any) {
        cp.box(Math.min(px - 0.006, S.w + 0.008), ch, pz * rows + 0.01, colX(c), yd, dz, 'metal', { edge: 'soft' });
        cp.box(Math.min(px - 0.03, 0.09), 0.02, 0.03, colX(c), yd, dz + pz * rows / 2 + 0.02, 'dark', { edge: false });
      }
      for (r = 0; r < rows; r++) {
        var cell = col.charAt(r) || '.';
        if (!carriers) k.box(S.w + 0.004, 0.002, S.d + 0.004, colX(c), yd, rowZ(r), null, { wire: true, edge: 'soft' });
        if (cell !== '.' && cell !== ' ') top = Math.max(top, labware(cp, cell, colX(c), yd + ch, rowZ(r)));
      }
      tops.push(top);
    }
    var maxTop = 0;
    for (c = 0; c < cols; c++) maxTop = Math.max(maxTop, tops[c]);

    /* ---- gantry ---- */
    var xArm = f.gantry !== 'z_bridge';
    var yg = hood ? yt - 0.085 : yt - 0.078;                              /* underside of the travelling beam */
    var zSpan0 = back + (f.back === 'wall' ? bt : 0.01) + 0.015, zSpan1 = zTop - 0.035;
    var xSpan0 = -w / 2 + pt + 0.01, xSpan1 = w / 2 - pt - 0.01;
    var tipY = Math.min(yd + ch + 0.11, yg - 0.14);                       /* tip ends at rest: clear of the tallest labware */
    var rodTop = yg - 0.035;                                              /* top of whatever slides out of the head */
    var hbot = Math.max(Math.min(tipY + 0.19, yg - 0.08), tipY + 0.06);   /* underside of the head's Z housing */
    var maxDip = Math.max(0.02, rodTop - hbot - 0.005);                   /* so nothing ever leaves the housing */
    var gantry, head, chan, grip = null, gantry2 = null, head2 = null, n = Math.max(1, Math.min(16, f.channels | 0));
    if (xArm) {
      /* fixed X rail along the back, then the arm that rides on it */
      k.box(xSpan1 - xSpan0, 0.055, 0.06, (xSpan0 + xSpan1) / 2, yg + 0.01, zSpan0 + 0.03, 'metal', { edge: 'soft' });
      gantry = k.part('gantry', [xSpan0 + 0.11, yg, 0]);
      gantry.box(0.085, 0.07, zSpan1 - zSpan0, 0, 0, (zSpan0 + zSpan1) / 2, 'body', { edge: 'soft' });
      gantry.box(0.14, 0.10, 0.10, 0, -0.012, zSpan0 + 0.05, 'body');
      head = gantry.part('head', [0, 0, 0]);
      head.box(0.125, 0.105, 0.115, 0, -0.018, 0, 'body');
    } else {
      /* 2 fixed side rails, then the bridge that rides on them */
      [-1, 1].forEach(function (s) { k.box(0.04, 0.04, zSpan1 - zSpan0, s * (w / 2 - pt - 0.02), yg, (zSpan0 + zSpan1) / 2, 'metal', { edge: 'soft' }); });
      gantry = k.part('gantry', [0, yg, zSpan0 + 0.09]);
      gantry.box(xSpan1 - xSpan0, 0.06, 0.075, 0, 0, 0, 'body', { edge: 'soft' });
      head = gantry.part('head', [0, 0, 0.04]);
      head.box(0.15, 0.095, 0.07, 0, -0.022, 0.025, 'body');
    }
    /* the head's Z housing and what dips out of it */
    var hz = xArm ? 0 : 0.025, housingH = (yg - 0.03) - hbot;
    /* a 96 or 384 tip block in a dark housing on head p; the block itself on the moving part q */
    function block(p, q, z, dense) {
      var nx = dense ? 24 : 12, nz = dense ? 16 : 8, pitch = dense ? 0.0045 : 0.009, a, b;
      p.box(0.11, housingH, 0.10, 0, -0.03 - housingH, z, 'dark', { edge: 'soft' });
      q.box(0.05, rodTop - (tipY + 0.10), 0.05, 0, tipY - yg + 0.10, 0, 'metal', { edge: false });
      q.box(0.125, 0.05, 0.095, 0, tipY - yg + 0.05, 0, 'body2');
      for (a = 0; a < nx; a++) for (b = 0; b < nz; b++) q.line([[(a - (nx - 1) / 2) * pitch, tipY - yg + 0.05, (b - (nz - 1) / 2) * pitch], [(a - (nx - 1) / 2) * pitch, tipY - yg, (b - (nz - 1) / 2) * pitch]], 'soft');
    }
    /* a row of m thin channels in a dark housing; spread front to back (along z) or left to right */
    function channelRow(p, q, z, m, alongZ) {
      p.box(alongZ ? 0.10 : m * 0.012 + 0.03, housingH, alongZ ? m * 0.012 + 0.03 : 0.07, 0, -0.03 - housingH, z, 'dark', { edge: 'soft' });
      for (var a = 0; a < m; a++) {
        var o = (a - (m - 1) / 2) * 0.012, cxx = alongZ ? 0 : o, czz = alongZ ? o : 0;
        q.box(0.008, rodTop - (tipY + 0.05), 0.008, cxx, tipY - yg + 0.05, czz, 'metal', { edge: false });
        q.cyl(0.0008, 0.05, cxx, tipY - yg, czz, 'plate', { r2: 0.0032, seg: 6, edge: 'soft' });
      }
      q.box(alongZ ? 0.008 : m * 0.012, 0.004, alongZ ? m * 0.012 : 0.008, 0, tipY - yg + 0.05, 0, null, { wire: true, edge: 'soft' });
    }
    chan = head.part('channels', [0, 0, hz]);
    if (f.head === 'block96' || f.head === 'block384') {
      block(head, chan, hz, f.head === 'block384');
    } else if (f.head === 'single') {
      /* a mount plate on the head; the 2 pipettes slide down in front of it */
      var railBot = tipY + 0.10, pipH = Math.min(0.22, rodTop - (tipY + 0.07));
      head.box(0.13, yg - 0.02 - railBot, 0.02, 0, railBot - yg, hz - 0.012, 'body2', { edge: 'soft' });
      [-1, 1].forEach(function (s) {
        chan.box(0.036, pipH, 0.04, s * 0.036, tipY - yg + 0.07, 0.018, 'body', { edge: 'soft' });
        chan.cyl(0.006, 0.03, s * 0.036, tipY - yg + 0.04, 0.018, 'metal', { seg: 8, edge: false });
        chan.cyl(0.0012, 0.04, s * 0.036, tipY - yg, 0.018, 'plate', { r2: 0.004, seg: 6, edge: 'soft' });
      });
    } else if (f.head === 'tube_gripper') {
      /* a slim Z column; a rod with a gripper body and 3 fingers slides down out of it */
      head.box(0.05, housingH, 0.05, 0, -0.03 - housingH, hz, 'dark', { edge: 'soft' });
      chan.box(0.014, rodTop - (tipY + 0.06), 0.014, 0, tipY - yg + 0.06, 0, 'metal', { edge: false });
      chan.box(0.036, 0.026, 0.036, 0, tipY - yg + 0.034, 0, 'body2');
      for (i = 0; i < 3; i++) {
        var fa = i * Math.PI * 2 / 3;
        chan.box(0.004, 0.034, 0.004, Math.cos(fa) * 0.0085, tipY - yg, Math.sin(fa) * 0.0085, 'dark', { edge: false });
      }
    } else {
      channelRow(head, chan, hz, n, xArm);
    }
    /* gripper */
    var gripY = yd + ch + 0.16;
    function hand(p, y) {            /* a palm and 2 fingers that close on the short sides of a plate */
      p.box(0.03, yg - 0.03 - y - 0.03, 0.03, 0, y + 0.03 - yg, 0, 'metal', { edge: 'soft' });
      p.box(S.w + 0.03, 0.014, 0.05, 0, y + 0.016 - yg, 0, 'dark', { edge: 'soft' });
      [-1, 1].forEach(function (s) { p.box(0.006, 0.04, 0.04, s * (S.w / 2 + 0.006), y - 0.024 - yg, 0, 'dark', { edge: false }); });
    }
    function arm(p) {                /* the beam of an x arm and its carriage on the back rail */
      p.box(0.085, 0.07, zSpan1 - zSpan0, 0, 0, (zSpan0 + zSpan1) / 2, 'body', { edge: 'soft' });
      p.box(0.14, 0.10, 0.10, 0, -0.012, zSpan0 + 0.05, 'body');
    }
    if (f.gripper === 'head') {
      grip = head.part('gripper', [xArm ? 0 : 0.105, 0, xArm ? 0.10 : 0.025]);
      head.box(0.05, 0.09, 0.05, xArm ? 0 : 0.105, -0.03, xArm ? 0.10 : 0.025, 'body2', { edge: 'soft' });
      hand(grip, gripY);
    } else if (armGrip) {
      gantry2 = k.part('gantry2', [xSpan1 - 0.11, yg, 0]);
      arm(gantry2);
      head2 = gantry2.part('head2', [0, 0, 0]);
      head2.box(0.11, 0.10, 0.10, 0, -0.018, 0, 'body2');
      grip = head2.part('gripper', [0, 0, 0]);
      hand(grip, gripY);
    }
    /* 2nd pipetting arm: parked right of the main arm (left of a gripper arm); its head sits over the row it
       works on, so only the arm travels and the block dips */
    var gantryB = null, homeB = 0, rowB = 0, chanB = null;
    if (twoArm) {
      homeB = xSpan1 - 0.11 - (armGrip ? 0.17 : 0);
      if (colB >= 0) {
        for (r = 0; r < rows; r++) if ('PDL'.indexOf(layout[colB].charAt(r) || '.') >= 0) { rowB = r; break; }
        homeB = Math.max(homeB, colX(colB) + 0.02);
      }
      gantryB = k.part('gantryB', [homeB, yg, 0]);
      arm(gantryB);
      var zB = TW.clamp(rowZ(rowB), zSpan0 + 0.16, zSpan1 - 0.07);
      gantryB.at([0, 0, zB], 0, function () {
        gantryB.box(0.135, 0.105, 0.12, 0, -0.018, 0, 'body2');
        chanB = gantryB.part('channelsB', [0, 0, 0]);
        if (f.head2 === 'channels') channelRow(gantryB, chanB, 0, n, true);
        else block(gantryB, chanB, 0, f.head2 === 'block384');
      });
    }
    /* autoload: a carriage on a rail along the front edge of the loading tray */
    var homeL = 0;
    if (autoload) {
      var zr = d / 2 - 0.022;
      k.box(w - 2 * pt, 0.014, 0.016, 0, yd, zr, 'metal', { edge: 'soft' });
      homeL = -w / 2 + pt + 0.07;
      var al = k.part('autoload', [homeL, yd + 0.014, zr]);
      al.box(0.10, 0.045, 0.034, 0, 0, -0.004, 'body2');
      al.box(0.06, 0.012, 0.002, 0, 0.018, 0.0125, 'dark', { edge: false });
    }

    /* ---- front cover: a glass pane in a slim frame, so the door reads as a door when it is shut ---- */
    var cover = null, cw = cx1 - cx0, cxc = (cx0 + cx1) / 2, yc0 = yd + 0.012, t = 0.006, fb = 0.016;
    if (tray) yc0 = Math.min(yd + ch + maxTop + 0.03, yt - 0.15);         /* carriers pass under the cover */
    var rise = yt - yc0, len = Math.sqrt(slope * slope + rise * rise), ang = Math.atan2(slope, rise);
    var swing = f.cover_open === 'swing' && !sloped;
    var liftTo = TW.clamp(f.cover_lift_deg, 30, 170) * Math.PI / 180;
    if (tray && sloped) { ang = Math.atan2(slope * rise / (yt - yd), rise); len = rise / Math.cos(ang); }
    /* a pane cw x ph standing on y = 0, centred on x, its front face at z = 0, with frame and grip */
    function pane(p, pw, ph, gripX, gripY, gripW, gripH) {
      p.box(pw - 2 * fb, ph - 2 * fb, t * 0.5, 0, fb, -t / 2, 'glass', { glass: true, edge: false });
      p.box(pw, fb, t, 0, 0, -t / 2, 'body2', { edge: false });
      p.box(pw, fb, t, 0, ph - fb, -t / 2, 'body2', { edge: false });
      [-1, 1].forEach(function (s) { p.box(fb, ph - 2 * fb, t, s * (pw / 2 - fb / 2), fb, -t / 2, 'body2', { edge: false }); });
      p.box(pw, ph, t, 0, 0, -t / 2, null, { wire: true });
      p.line([[-pw / 2 + fb, fb, 0], [pw / 2 - fb, fb, 0], [pw / 2 - fb, ph - fb, 0], [-pw / 2 + fb, ph - fb, 0]], 'soft', { closed: true });
      p.box(gripW, gripH, 0.002, gripX, gripY, 0.001, 'metal', { edge: 'soft' });       /* grip: 2 mm proud, on the frame */
    }
    if (hasCover) {
      if (swing) {
        var left = f.cover_hinge === 'left', sg = left ? 1 : -1, gh2 = Math.min(0.2, rise * 0.3);
        cover = k.part('cover', [left ? cx0 : cx1, yc0, zf - 0.002]);
        cover.at([sg * cw / 2, 0, 0], 0, function () { pane(cover, cw, rise, sg * (cw / 2 - fb / 2), rise / 2 - gh2 / 2, fb * 0.6, gh2); });
      } else {
        /* pivot = the top edge. The pane hangs from it, leaning forward by ang. */
        var gw2 = Math.min(0.26, cw * 0.3);
        cover = k.part('cover', [cxc, yt, zTop - 0.002]);
        cover.at([0, 0, 0], [-ang, 0, 0], function () {
          cover.at([0, -len, 0], 0, function () { pane(cover, cw, len, 0, fb * 0.2, gw2, fb * 0.6); });
        });
      }
    }

    /* ---- motion ---- */
    /* 3 stops for the head: tips, a source, a destination; found from the layout */
    function find(chars, fromEnd) {
      var cc, rr, a;
      for (a = 0; a <= lastCol; a++) {
        cc = fromEnd ? lastCol - a : a;
        for (rr = 0; rr < rows; rr++) if (chars.indexOf(layout[cc].charAt(rr) || '.') >= 0) return [cc, rr];
      }
      return null;
    }
    var sA, sB, sC;
    if (f.head === 'tube_gripper') {
      sA = find('XU') || [0, 0]; sC = find('XU', true) || [lastCol, rows - 1];
      sB = [Math.round((sA[0] + sC[0]) / 2), Math.min(rows - 1, sA[1] + 1)];
    } else {
      sA = find('T') || [0, 0]; sB = find('RU') || find('PDLM') || [Math.min(1, cols - 1), 0]; sC = find('PDLM', true) || [lastCol, rows - 1];
    }
    function stopDip(s) { return TW.clamp(tipY - (yd + ch + (tops[s[0]] || 0)) + 0.004, 0.02, maxDip); }
    var home = xArm ? gantry.group.position.x : gantry.group.position.z;
    var KA = [0.18, 0.30], KB = [0.40, 0.52], KC = [0.64, 0.78];          /* dwell windows of the 3 stops */
    var dipB = colB >= 0 ? TW.clamp(tipY - (yd + ch + (tops[colB] || 0)) + 0.004, 0.02, maxDip) : 0.03;
    var xB = colB >= 0 ? colX(colB) : homeB;
    var trayRun = tray - 0.05;

    return function (t, parts) {
      var u = TW.loop(t), o = TW.open(t), x, z, dip, g;
      var xa = colX(sA[0]), xb = colX(sB[0]), xc = colX(sC[0]), za = rowZ(sA[1]), zb = rowZ(sB[1]), zc = rowZ(sC[1]);
      /* gantry and head travel between the stops; the channels dip while it dwells */
      dip = TW.win(u, KA[0] + 0.02, KA[0] + 0.05, KA[1] - 0.05, KA[1] - 0.02) * stopDip(sA) +
            TW.win(u, KB[0] + 0.02, KB[0] + 0.05, KB[1] - 0.05, KB[1] - 0.02) * stopDip(sB) +
            TW.win(u, KC[0] + 0.02, KC[0] + 0.05, KC[1] - 0.05, KC[1] - 0.02) * stopDip(sC);
      if (xArm) {
        x = TW.key(u, [[0, home], [0.04, home], [KA[0], xa], [KA[1], xa], [KB[0], xb], [KB[1], xb], [KC[0], xc], [KC[1], xc], [0.94, home], [1, home]]);
        z = TW.key(u, [[0, 0], [0.04, 0], [KA[0], za], [KA[1], za], [KB[0], zb], [KB[1], zb], [KC[0], zc], [KC[1], zc], [0.94, 0], [1, 0]]);
        parts.gantry.position.x = x;
        parts.head.position.z = z;
      } else {
        z = TW.key(u, [[0, home], [0.04, home], [KA[0], za - 0.065], [KA[1], za - 0.065], [KB[0], zb - 0.065], [KB[1], zb - 0.065], [KC[0], zc - 0.065], [KC[1], zc - 0.065], [0.94, home], [1, home]]);
        x = TW.key(u, [[0, 0], [0.04, 0], [KA[0], xa], [KA[1], xa], [KB[0], xb], [KB[1], xb], [KC[0], xc], [KC[1], xc], [0.94, 0], [1, 0]]);
        parts.gantry.position.z = z;
        parts.head.position.x = x;
      }
      TW.slide(parts.channels, 0, -dip, 0);
      /* the gripper works on its own beat */
      if (parts.gantry2) {
        g = TW.win(u, 0.10, 0.30, 0.58, 0.80);
        parts.gantry2.position.x = TW.lerp(parts.gantry2.userData.home.x, colX(cols - 1), g);
        parts.head2.position.z = TW.lerp(0, rowZ(Math.min(rows - 1, 1)), g);
        TW.slide(parts.gripper, 0, -TW.win(u, 0.34, 0.40, 0.48, 0.54) * (gripY - (yd + ch) - 0.06), 0);
      } else if (parts.gripper) {
        TW.slide(parts.gripper, 0, -TW.win(u, 0.84, 0.87, 0.90, 0.93) * 0.05, 0);
      }
      /* the 2nd pipetting arm: out to its column early in the loop, a dip, and home before the main arm comes right */
      if (parts.gantryB) {
        TW.slide(parts.gantryB, (xB - homeB) * TW.win(u, 0.06, 0.16, 0.30, 0.40), 0, 0);
        TW.slide(parts.channelsB, 0, -TW.win(u, 0.18, 0.21, 0.25, 0.28) * dipB, 0);
      }
      /* autoload: the carriage runs to the carrier, the carrier comes out onto the tray and goes back in */
      if (parts.autoload) {
        TW.slide(parts.autoload, (colX(colL) - homeL) * TW.win(u, 0.70, 0.76, 0.92, 0.98), 0, 0);
        TW.slide(parts.carrier, 0, 0, trayRun * TW.win(u, 0.77, 0.83, 0.86, 0.91));
      }
      if (parts.cover) {
        if (swing) TW.turn(parts.cover, 0, (f.cover_hinge === 'left' ? -1 : 1) * o * 1.9, 0);
        else if (f.cover_open === 'slide') TW.slide(parts.cover, 0, o * len * 0.8 * Math.cos(ang), -o * len * 0.8 * Math.sin(ang));
        else TW.turn(parts.cover, -o * Math.max(0.3, liftTo - ang), 0, 0);
      }
    };
  }

  /* base cabinet: a recessed plinth, a body and a row of doors with slim grips; its top is the bench of the
     instrument above it */
  function cabinet(k, f, w, d, hc) {
    var pl = Math.min(0.08, hc * 0.12), n = TW.clamp(f.cabinet_doors | 0, 1, 6), i, x0, dw, gx;
    k.box(w - 0.05, pl, d - 0.05, 0, 0, 0, 'base', { edge: 'soft' });
    k.box(w, hc - pl, d - 0.003, 0, pl, -0.0015, 'body2');
    dw = (w - 0.03) / n;
    for (i = 0; i < n; i++) {
      x0 = -w / 2 + 0.015 + i * dw;
      k.line([[x0 + 0.003, pl + 0.012, d / 2 - 0.003], [x0 + dw - 0.003, pl + 0.012, d / 2 - 0.003], [x0 + dw - 0.003, hc - 0.015, d / 2 - 0.003], [x0 + 0.003, hc - 0.015, d / 2 - 0.003]], 'edge', { closed: true });
      gx = (i % 2 === 0 && i < n - 1) || (n === 1) ? x0 + dw - 0.03 : x0 + 0.03;   /* grips meet in pairs */
      k.box(0.012, Math.min(0.14, (hc - pl) * 0.3), 0.003, gx, hc - 0.03 - Math.min(0.14, (hc - pl) * 0.3), d / 2 - 0.003, 'metal', { edge: 'soft' });
    }
  }

  TW.arch.gantry_liquid_handler = function (spec) {
    var k = TW.begin(spec, 'gantry_liquid_handler'), f = k.f, w = k.w, d = k.d, h = k.h, anim = null;
    var hc = TW.clamp(TW.mm(f.cabinet_mm), 0, h * 0.6);
    if (hc < 0.1) hc = 0;
    if (hc) {
      cabinet(k, f, w, d, hc);
      k.at([0, hc, 0], 0, function () { anim = upper(k, f, w, d, h - hc, true); });
    } else {
      anim = upper(k, f, w, d, h, false);
    }
    return k.done({ animate: function (t, parts) { anim(t, parts); } });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('gantry_liquid_handler'); } }

/* ---- incubator_store ---- */
try {
/* arch/incubator_store.js - automated incubators and plate stores.
   Three body styles share 1 file:
   - carousel: a cabinet with a user door; inside, plate cassettes stand on a turntable; a lift with a telescopic
     shovel carries plates through a small automatic gate to a transfer station outside (Cytomat, LiCONiC STX,
     HighRes SteriStore and AmbiStore). The gate sits in a slim metal housing; its shutter slides into a pocket of
     that housing, never across the outside of the skin.
   - stackers: the same cabinet with fixed stackers in rows; the lift travels along a lane to them (Cytomat 2
     C-LiN, BioSpa 8).
   - drawers: a compact box with plate drawers stacked on the front (Inheco SCILA, Inheco incubator shakers).
   A drawing only: it shows what the instrument looks like and how it opens. */
(function (TW) {
  'use strict';
  var S = TW.SBS;

  TW.doc.incubator_store = {
    title: 'Automated incubator or plate store',
    describes: 'Automated incubators and plate stores for robot integration: Thermo Fisher Cytomat 2, 5, 10, 24 and ' +
      '6000 (incl. C-LiN), LiCONiC StoreX STX44, STX110, STX220, STX500 and LPX, HighRes Biosolutions SteriStore, ' +
      'AmbiStore and TundraStore, Agilent BioTek BioSpa 8, Inheco SCILA (drawers) and Inheco single plate ' +
      'incubators and incubator shakers.',
    features: {
      style: { 'default': 'carousel', values: ['carousel', 'stackers', 'drawers'], meaning: 'carousel = cassettes on a turntable inside a cabinet; stackers = fixed stackers in rows inside a cabinet; drawers = a box with plate drawers on its front' },
      stackers: { 'default': 4, range: [1, 12], meaning: 'number of plate cassettes or stackers inside (carousel, stackers); fewer are drawn when they do not fit' },
      slots: { 'default': 0, range: [0, 60], meaning: 'plate positions per cassette; 0 = as many as fit the cavity height at pitch_mm' },
      pitch_mm: { 'default': 23, range: [15, 120], meaning: 'vertical spacing of the plate positions in a cassette' },
      fill: { 'default': 0.75, range: [0, 1], meaning: 'fraction of the plate positions that hold a plate' },
      gate_side: { 'default': 'right', values: ['left', 'right', 'front'], meaning: 'face that carries the automatic plate gate and the transfer station, seen from the front' },
      gate_pos: { 'default': 0, range: [-1, 1], meaning: 'gate position along its face: side gates -1 = back, 1 = front; front gates -1 = left, 1 = right' },
      gate_y: { 'default': 0.4, range: [0.05, 0.95], meaning: 'height of the gate centre as a fraction of the cabinet body (kept high enough that the housing pocket under the gate stays on the body)' },
      gate_open: { 'default': 'down', values: ['down', 'up'], meaning: 'which way the gate shutter slides to open' },
      station_mm: { 'default': 90, range: [0, 250], meaning: 'how far the transfer station shelf stands out of the gate face (0 = flush gate, the plate is handed straight out); kept inside the published size' },
      door: { 'default': 'hinge', values: ['hinge', 'none'], meaning: 'user door on the front (carousel, stackers)' },
      door_hinge: { 'default': 'left', values: ['left', 'right'], meaning: 'hinged edge of the user door, seen from the front' },
      door_w: { 'default': 0.94, range: [0.2, 1], meaning: 'door width as a fraction of the cabinet front' },
      door_h: { 'default': 0.94, range: [0.2, 1], meaning: 'door height as a fraction of the cabinet body' },
      door_x: { 'default': 0, range: [-1, 1], meaning: 'door position across the front: -1 = far left, 1 = far right' },
      door_y: { 'default': 0.5, range: [0, 1], meaning: 'door position up the front: 0 = bottom, 1 = top' },
      door_mm: { 'default': 45, range: [10, 120], meaning: 'door thickness (insulated doors are thick)' },
      handle: { 'default': 'pull', values: ['pull', 'bar', 'none'], meaning: 'door handle: a flat vertical pull, a bar on stand-offs, or none' },
      window: { 'default': false, values: [true, false], meaning: 'glass window in the user door, so the cassettes show' },
      window_w: { 'default': 0.66, range: [0.2, 0.9], meaning: 'window width as a fraction of the door' },
      window_h: { 'default': 0.6, range: [0.2, 0.9], meaning: 'window height as a fraction of the door' },
      inner_door: { 'default': false, values: [true, false], meaning: 'a fixed inner glass door behind the user door' },
      shell: { 'default': 'opaque', values: ['opaque', 'glass'], meaning: 'glass = clear side and back panels in a light frame (ambient stores)' },
      panel: { 'default': 'body', values: ['body', 'body2', 'dark', 'accent'], meaning: 'colour key of the fixed front frame around the door' },
      screen: { 'default': 'none', values: ['none', 'door', 'panel'], meaning: 'small display: near the top of the door, or on the fixed front frame' },
      screen_mm: { 'default': [110, 66], meaning: 'display width and height in mm' },
      light: { 'default': true, values: [true, false], meaning: 'status light strip on the front' },
      plinth_mm: { 'default': 30, range: [0, 200], meaning: 'height of the recessed base under the body' },
      stand_mm: { 'default': 0, range: [0, 1200], meaning: 'height of an open stand with legs under the cabinet (included in the published height)' },
      vents: { 'default': true, values: [true, false], meaning: 'hairline vent slots low on a side' },
      drawers: { 'default': 4, range: [1, 8], meaning: 'drawers style: number of plate drawers stacked on the front' },
      drawer_open: { 'default': 1, range: [1, 8], meaning: 'drawers style: which drawer opens first, counted from the top (a second one opens later when there are 3 or more)' },
      drawer_face: { 'default': 'body2', values: ['body', 'body2', 'dark', 'accent'], meaning: 'drawers style: colour key of the drawer fronts' },
      stacker_rows: { 'default': 'lane', values: ['lane', 'across'], meaning: 'stackers style: lane = stackers in a row along the lift lane first, then more rows behind; across = 1 stacker per row, spread across the cabinet away from the lane (so the door shows them side by side)' },
      plate: { 'default': 'plate', values: ['plate', 'lidded', 'deepwell', 'none'], meaning: 'what the shovel or the drawers carry' }
    },
    parts: ['door', 'carousel', 'gate', 'carriage', 'lift', 'slide', 'shovel', 'drawer', 'drawer2'],
    colors: ['body', 'body2', 'base', 'inside', 'dark', 'accent', 'glass', 'metal', 'deck', 'plate', 'screen', 'rubber']
  };

  function plateH(f) { return (f.plate === 'deepwell' ? 0.044 : S.h) + (f.plate === 'lidded' ? 0.003 : 0); }
  function putPlate(p, f, x, y, z, ry, hmax) {
    if (f.plate === 'none') return 0;
    var o = { tall: f.plate === 'deepwell', lid: f.plate === 'lidded', ry: ry || 0 };
    if (hmax && plateH(f) > hmax) { o.h = Math.max(0.004, hmax - (o.lid ? 0.003 : 0)); o.tall = false; }   /* a low drawer: the plate never pokes out */
    return TW.plate(p, x, y, z, o);
  }

  /* 1 cassette or stacker in a local frame: an open rack of 4 posts; its open side faces +x; plates lie with their
     long side across it (along z). y0 = bottom, hc = height, cr = depth along x, ct = width along z.
     Plates with visible gaps are drawn 1 by 1, tight stacks as 1 stack. */
  function cassette(p, y0, hc, pitch, count, cr, ct, solid) {
    var i, ph = S.h;
    [-1, 1].forEach(function (a) { [-1, 1].forEach(function (b) {
      p.box(0.006, hc, 0.006, a * (cr / 2 - 0.003), y0, b * (ct / 2 - 0.003), 'metal', { edge: false });
    }); });
    p.box(cr, 0.006, ct, 0, y0, 0, 'metal', { edge: 'soft' });
    p.box(cr, 0.006, ct, 0, y0 + hc - 0.006, 0, 'metal', { edge: 'soft' });
    p.line([[-cr / 2, y0 + 0.006, -ct / 2], [-cr / 2, y0 + hc - 0.006, -ct / 2]], 'soft');
    p.line([[-cr / 2, y0 + 0.006, ct / 2], [-cr / 2, y0 + hc - 0.006, ct / 2]], 'soft');
    if (count <= 0) return;
    if (!solid && pitch >= ph + 0.004) {
      for (i = 0; i < count; i++) p.box(S.d, ph, S.w, 0, y0 + 0.008 + i * pitch, 0, 'plate', { edge: 'soft' });
    } else TW.stack(p, 0, y0 + 0.006, 0, count, { pitch: pitch, ry: Math.PI / 2 });
  }

  /* ------------------------------------------------------------------ cabinet (carousel and stackers) */
  function cabinet(k) {
    var f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, clamp = TW.clamp, i, j;
    var side = (f.gate_side === 'left' || f.gate_side === 'right') ? f.gate_side : 'front';
    var st = Math.min(mm(clamp(f.station_mm, 0, 250)), (side === 'front' ? d : w) * 0.28);
    var sr = Math.max(st, 0.007);                               /* room kept outside the gate face: station, or the shutter */
    var sy = Math.min(mm(clamp(f.stand_mm, 0, 1200)), h * 0.6);
    var pl = Math.min(mm(clamp(f.plinth_mm, 0, 200)), (h - sy) * 0.12);
    var yb = sy + pl, H = h - yb;
    var W = side === 'front' ? w : w - sr;
    var bx = side === 'left' ? sr / 2 : (side === 'right' ? -sr / 2 : 0);
    var x0b = bx - W / 2, x1b = bx + W / 2;
    var bodyFront = side === 'front' ? d / 2 - sr : d / 2, back = -d / 2;
    var hasDoor = f.door !== 'none';
    var ho = !hasDoor || f.handle === 'none' ? 0 : (f.handle === 'bar' ? Math.min(0.028, d * 0.05) : Math.min(0.012, d * 0.03));
    var td = hasDoor ? clamp(mm(f.door_mm), 0.01, (bodyFront - back) * 0.15) : 0.02;
    var zf = bodyFront - ho, zm = zf - td;
    var wt = clamp(Math.min(W, H, zm - back) * 0.05, 0.012, 0.03);
    var glassShell = f.shell === 'glass';
    var ph = plateH(f), gh = Math.max(ph, S.h) + 0.03, gw = S.w + 0.026;
    var panel = f.panel || 'body';

    /* ---- stand, plinth ---- */
    if (sy > 0) {
      var lg = Math.min(0.035, W * 0.08), sd0 = zf - back;
      [[x0b + lg / 2 + 0.01, back + lg / 2 + 0.01], [x1b - lg / 2 - 0.01, back + lg / 2 + 0.01],
       [x0b + lg / 2 + 0.01, zf - lg / 2 - 0.01], [x1b - lg / 2 - 0.01, zf - lg / 2 - 0.01]].forEach(function (q) {
        k.box(lg, sy - 0.03, lg, q[0], 0, q[1], 'metal', { edge: 'soft' });
      });
      k.box(W, 0.03, sd0, bx, sy - 0.03, (zf + back) / 2, 'metal');
      k.box(W - 0.05, 0.012, sd0 - 0.05, bx, sy * 0.22, (zf + back) / 2, 'metal', { edge: 'soft' });
    }
    if (pl > 0) k.box(W - 0.03, pl, zf - back - 0.03, bx, sy, (zf + back) / 2 - 0.004, 'base', { edge: 'soft' });

    /* ---- shell: walls without edges, then 1 clean outline ---- */
    var D = zm - back;
    if (glassShell) {
      var pw = Math.max(wt, 0.03);
      [[x0b + pw / 2, back + pw / 2], [x1b - pw / 2, back + pw / 2], [x0b + pw / 2, zm - pw / 2], [x1b - pw / 2, zm - pw / 2]].forEach(function (q) {
        k.box(pw, H, pw, q[0], yb, q[1], 'body', { edge: false });
      });
      k.box(W, wt, D, bx, yb, (zm + back) / 2, 'body', { edge: false });
      k.box(W, wt * 1.6, D, bx, h - wt * 1.6, (zm + back) / 2, 'body', { edge: false });
      k.box(0.005, H - 2.6 * wt, D - 2 * pw, x0b + 0.004, yb + wt, (zm + back) / 2, 'glass', { glass: 0.18 });
      k.box(0.005, H - 2.6 * wt, D - 2 * pw, x1b - 0.004, yb + wt, (zm + back) / 2, 'glass', { glass: 0.18 });
      k.box(W - 2 * pw, H - 2.6 * wt, 0.005, bx, yb + wt, back + 0.004, 'glass', { glass: 0.18 });
    } else {
      k.box(W, H, wt, bx, yb, back + wt / 2, 'body', { edge: false });
      [-1, 1].forEach(function (s) { k.box(wt, H, D - wt, bx + s * (W / 2 - wt / 2), yb, (back + wt + zm) / 2, 'body', { edge: false }); });
      k.box(W - 2 * wt, wt, D - wt, bx, yb, (back + wt + zm) / 2, 'body', { edge: false });
      k.box(W - 2 * wt, wt, D - wt, bx, h - wt, (back + wt + zm) / 2, 'body', { edge: false });
      /* liner so an open door shows a cavity */
      var lt = 0.002, cdz = (back + wt + zm) / 2, cdd = D - wt;
      k.box(W - 2 * wt, H - 2 * wt, lt, bx, yb + wt, back + wt + lt / 2, 'inside', { edge: false });
      [-1, 1].forEach(function (s) { k.box(lt, H - 2 * wt, cdd, bx + s * (W / 2 - wt - lt / 2), yb + wt, cdz, 'inside', { edge: false }); });
      k.box(W - 2 * wt, lt, cdd, bx, yb + wt, cdz, 'inside', { edge: false });
      k.box(W - 2 * wt, lt, cdd, bx, h - wt - lt, cdz, 'inside', { edge: false });
    }
    k.box(W, H, zf - back, bx, yb, (zf + back) / 2, null, { wire: true });

    /* ---- the cavity, in instrument coordinates ---- */
    var cx0 = x0b + wt, cx1 = x1b - wt, cz0 = back + wt, cz1 = zm - 0.006, cy0 = yb + wt, cy1 = h - (glassShell ? wt * 1.6 : wt);

    /* ---- gate: position on its face. The shutter slides into a pocket of the gate housing (below the opening, or
       above it for gate_open = up), so the housing must stay on the body face ---- */
    var gPocket = gh + 0.03, gm = 0.012;
    var gyLo = Math.max(cy0 + gh / 2 + 0.04, f.gate_open === 'up' ? 0 : yb + gh / 2 + gPocket + 0.015);
    var gyHi = Math.min(cy1 - gh / 2 - 0.10, f.gate_open === 'up' ? h - gh / 2 - gPocket - 0.015 : h);
    var gyc = clamp(yb + clamp(f.gate_y, 0.05, 0.95) * H, gyLo, Math.max(gyLo, gyHi));
    var gp = clamp(f.gate_pos, -1, 1), gx = 0, gzw = 0;
    /* local frame: X' points out through the gate, Z' runs along the lane */
    var rot = side === 'right' ? 0 : (side === 'left' ? Math.PI : -Math.PI / 2);
    var X0, X1, Z0, Z1, Xo;
    if (side === 'right') { X0 = cx0; X1 = cx1; Z0 = cz0; Z1 = cz1; Xo = x1b; }
    else if (side === 'left') { X0 = -cx1; X1 = -cx0; Z0 = -cz1; Z1 = -cz0; Xo = -x0b; }
    else { X0 = cz0; X1 = cz1; Z0 = -cx1; Z1 = -cx0; Xo = zf; }
    var co = S.w / 2 + 0.03;                                   /* lift column offset along Z' */
    var zLo = Z0 + S.w / 2 + 0.025, zHi = Math.max(zLo, Z1 - co - 0.025);
    var gzL;
    if (side === 'front') { gzL = clamp(-(bx + gp * (W / 2 - wt - gw / 2 - 0.04)), zLo, zHi); gx = -gzL; }
    else { gzw = (back + wt + zm) / 2 + gp * ((zm - back - wt) / 2 - gw / 2 - 0.04); gzL = clamp(side === 'right' ? gzw : -gzw, zLo, zHi); gzw = side === 'right' ? gzL : -gzL; }
    var openUp = f.gate_open === 'up', gtrav = gh + 0.016;
    var hxF = Xo + 0.0068;                                     /* front face of the gate housing, inside the room kept (7 mm) */

    /* ---- door rectangle; a front gate keeps clear of it ---- */
    var dw = clamp(f.door_w, 0.2, 1) * W, dh = clamp(f.door_h, 0.2, 1) * H;
    var dxc = bx + clamp(f.door_x, -1, 1) * (W - dw) / 2;
    var y0 = yb + clamp(f.door_y, 0, 1) * (H - dh), y1 = y0 + dh, x0 = dxc - dw / 2, x1 = dxc + dw / 2;
    if (side === 'front' && hasDoor) {
      var ga = gx - gw / 2 - gm - 0.012, gb = gx + gw / 2 + gm + 0.012;
      var gyl = gyc - gh / 2 - 0.012 - (openUp ? gm : gPocket), gyh = gyc + gh / 2 + 0.012 + (openUp ? gPocket : gm);
      if (ga < x1 && gb > x0 && gyl < y1 && gyh > y0) {
        if (gx >= dxc && ga - x0 > 0.2 * W) x1 = ga;
        else if (gx < dxc && x1 - gb > 0.2 * W) x0 = gb;
        else if (h - gyh > 0.25 * H) y0 = gyh;
        else y1 = gyl;
      }
      dw = x1 - x0; dh = y1 - y0; dxc = (x0 + x1) / 2;
    }

    /* ---- fixed front frame around the door ---- */
    var fzc = (zm + zf) / 2, ft = zf - zm;
    if (!hasDoor) k.box(W, H, ft, bx, yb, fzc, panel, { edge: false });
    else {
      if (x0 > x0b + 0.001) k.box(x0 - x0b, H, ft, (x0 + x0b) / 2, yb, fzc, panel, { edge: false });
      if (x1 < x1b - 0.001) k.box(x1b - x1, H, ft, (x1 + x1b) / 2, yb, fzc, panel, { edge: false });
      if (y0 > yb + 0.001) k.box(dw, y0 - yb, ft, dxc, yb, fzc, panel, { edge: false });
      if (y1 < h - 0.001) k.box(dw, h - y1, ft, dxc, y1, fzc, panel, { edge: false });
      k.line([[x0, y0, zf], [x1, y0, zf], [x1, y1, zf], [x0, y1, zf]], 'edge', { closed: true });
      if (f.inner_door) k.box(dw - 0.03, dh - 0.03, 0.006, dxc, y0 + 0.015, zm - 0.004, 'glass', { glass: 0.2 });
    }

    /* ---- user door ---- */
    var sm = f.screen_mm || [110, 66], sw = mm(sm[0]), sh = mm(sm[1]);
    if (hasDoor) {
      var left = f.door_hinge !== 'right', sgn = left ? 1 : -1;
      var door = k.part('door', [left ? x0 : x1, y0, zf]);
      var cxd = sgn * dw / 2;                                   /* door centre, door coordinates */
      var free = sgn * (dw - 0.045);                             /* x of the free edge region */
      var scrOn = f.screen === 'door' && dw > sw + 0.06 && dh > sh + 0.2;
      if (f.window) {
        var ww = clamp(f.window_w, 0.2, 0.9) * dw, wtop = dh - (scrOn ? sh + 0.07 : 0.05);
        var wh = Math.min(clamp(f.window_h, 0.2, 0.9) * dh, wtop - 0.05), wy = Math.max(0.05, Math.min(dh * 0.5 - wh / 2 + dh * 0.04, wtop - wh));
        var side_w = (dw - ww) / 2;
        door.box(side_w, dh, td, sgn * side_w / 2, 0, -td / 2, 'body', { edge: false });
        door.box(side_w, dh, td, sgn * (dw - side_w / 2), 0, -td / 2, 'body', { edge: false });
        door.box(ww, wy, td, cxd, 0, -td / 2, 'body', { edge: false });
        door.box(ww, dh - wy - wh, td, cxd, wy + wh, -td / 2, 'body', { edge: false });
        door.box(ww, wh, 0.006, cxd, wy, -td * 0.35, 'glass', { glass: 0.22 });
        door.line([[cxd - ww / 2, wy, 0], [cxd + ww / 2, wy, 0], [cxd + ww / 2, wy + wh, 0], [cxd - ww / 2, wy + wh, 0]], 'soft', { closed: true });
        door.box(dw, dh, td, cxd, 0, -td / 2, null, { wire: true });
      } else {
        door.box(dw, dh, td, cxd, 0, -td / 2, 'body');
      }
      /* gasket line on the inner face, seen when the door is open */
      door.line([[sgn * 0.02, 0.02, -td - 0.0005], [sgn * (dw - 0.02), 0.02, -td - 0.0005], [sgn * (dw - 0.02), dh - 0.02, -td - 0.0005], [sgn * 0.02, dh - 0.02, -td - 0.0005]], 'soft', { closed: true });
      var hl = Math.min(0.32, dh * 0.3), hy = Math.min(dh * 0.45, dh - hl - 0.04);
      if (f.handle === 'pull') door.box(0.016, hl, ho, free, hy, ho / 2, 'metal', { edge: 'soft' });
      else if (f.handle === 'bar') TW.handle(door, hl, free, hy, 0, { vertical: true, off: ho, r: 0.012 });
      if (scrOn) TW.screen(door, sw, sh, cxd, dh - sh - 0.05, 0);
      if (f.light) TW.statusbar(door, Math.min(0.06, dw * 0.12), sgn * (dw - 0.075), dh - 0.03, 0);
    }
    /* display on the fixed frame */
    if (f.screen === 'panel') {
      if (side === 'front' && (gx < x0 - sw / 2 || gx > x1 + sw / 2 || !hasDoor)) {
        var sw2 = Math.min(sw, hasDoor ? Math.max(gx > dxc ? x1b - x1 : x0 - x0b, 0.05) - 0.03 : sw);
        var syS = gyc + gh / 2 + (openUp ? gPocket : gm) + 0.04;
        if (syS + sh < h - 0.03 && sw2 > 0.04) TW.screen(k, sw2, sh, gx, Math.min(syS, h - sh - 0.04), zf);
      } else if (h - y1 > sh + 0.03) TW.screen(k, Math.min(sw, W - 0.06), sh, dxc, y1 + (h - y1 - sh) / 2, zf);
      else if (y0 - yb > sh + 0.03) TW.screen(k, Math.min(sw, W - 0.06), sh, dxc, yb + (y0 - yb - sh) / 2, zf);
    }
    if (!hasDoor && f.light) TW.statusbar(k, 0.06, x1b - 0.06, h - 0.04, zf);
    if (f.vents) {
      var vface = side === 'left' ? 'right' : 'left', vx = side === 'left' ? x1b : x0b;
      if (side === 'front') { vface = 'right'; vx = x1b; }
      if (!glassShell) TW.vent(k, D * 0.3, Math.min(0.08, H * 0.12), vx, yb + 0.04, back + D * 0.3, { face: vface, n: 5 });
    }

    /* ---- interior and gate, drawn in the gate frame ---- */
    var laneW = Math.min(S.d + 0.035, (X1 - X0) * 0.5), XL = X1 - laneW / 2, XR1 = X1 - laneW - 0.004;
    var carousel = f.style !== 'stackers';
    var n = clamp(Math.round(f.stackers), 1, 12), cr = S.d + 0.014, ct = S.w + 0.014;
    var hcMax = cy1 - cy0 - 0.035, yc0 = cy0 + 0.018, count0 = 0, Xpick = XL - 0.1, Zpick = gzL;
    var fill = clamp(f.fill, 0, 1), pitch = TW.clamp(mm(f.pitch_mm), 0.015, 0.12), ns, hc;
    ns = Math.max(1, Math.floor((hcMax - 0.014) / pitch));
    if (f.slots > 0) ns = Math.min(ns, clamp(Math.round(f.slots), 1, 60));
    hc = Math.min(hcMax, ns * pitch + 0.014);
    var solid = clamp(Math.round(f.stackers), 1, 12) * ns * fill > 240;     /* many plates: draw each column as 1 stack, inside the triangle budget */
    function countFor(idx) { return Math.max(0, Math.min(ns, Math.round(ns * fill * (0.72 + 0.28 * (((idx * 7) % 5) / 4))))); }
    var plateYrest = gyc - gh / 2 + 0.014;
    var stEnd = side === 'front' ? d / 2 : Xo + sr;
    var Tout = (st > 0.03 ? (hxF + stEnd) / 2 : Xo + S.d / 2 + 0.012) - XL;
    var Ls = Math.min(laneW - 0.01, Math.max(0.1, Tout / 2 + 0.03));
    var carouselDraw = null, Rc = 0, Rout = 0, Xc = 0, Zc = 0;

    k.at([0, 0, 0], rot, function () {
      /* gate mouth and the transfer station on the outer face */
      k.box(0.001, gh, gw, Xo + 0.0005, gyc - gh / 2, gzL, 'screen', { edge: false });
      /* gate housing: a slim metal frame round the opening with a pocket that hides the open shutter */
      var gt = 0.0012, gxc = hxF - gt / 2, gyb = gyc - gh / 2 - (openUp ? gm : gPocket), gyt = gyc + gh / 2 + (openUp ? gPocket : gm);
      [-1, 1].forEach(function (s) { k.box(gt, gyt - gyb, gm, gxc, gyb, gzL + s * (gw / 2 + gm / 2), 'metal', { edge: false }); });
      k.box(gt, gyc - gh / 2 - gyb, gw + 0.0004, gxc, gyb, gzL, 'metal', { edge: false });
      k.box(gt, gyt - gyc - gh / 2, gw + 0.0004, gxc, gyc + gh / 2, gzL, 'metal', { edge: false });
      k.box(gt, gyt - gyb, gw + 2 * gm, gxc, gyb, gzL, null, { wire: true, edge: 'soft' });
      k.line([[hxF, gyc - gh / 2, gzL - gw / 2], [hxF, gyc - gh / 2, gzL + gw / 2], [hxF, gyc + gh / 2, gzL + gw / 2], [hxF, gyc + gh / 2, gzL - gw / 2]], 'edge', { closed: true });
      if (st > 0.03) {
        var sx0 = hxF, sl = (side === 'front' ? d / 2 : Xo + sr) - sx0, syy = plateYrest - 0.026;
        var nd = Math.min(S.d, sl - 0.006), ncx = sx0 + sl / 2;
        k.box(sl, 0.012, S.w + 0.03, ncx, syy, gzL, 'metal');
        k.box(Math.min(sl, 0.03), 0.05, 0.012, sx0 + Math.min(sl, 0.03) / 2, syy - 0.05, gzL, 'metal', { edge: 'soft' });
        k.line([[ncx - nd / 2, syy + 0.012, gzL - S.w / 2], [ncx + nd / 2, syy + 0.012, gzL - S.w / 2],
                [ncx + nd / 2, syy + 0.012, gzL + S.w / 2], [ncx - nd / 2, syy + 0.012, gzL + S.w / 2]], 'soft', { closed: true });
        [-1, 1].forEach(function (a) { k.box(0.006, 0.008, 0.006, ncx + nd / 2 - 0.004, syy + 0.012, gzL + a * (S.w / 2 - 0.006), 'dark', { edge: false }); });
      }
      /* the shutter, between the body face and the housing: it shows through the opening when shut */
      var gate = k.part('gate', [Xo + 0.0018, gyc - gh / 2 - 0.006, gzL]);
      gate.box(0.003, gh + 0.012, gw + 0.012, 0.0015, 0, 0, 'body2', { edge: 'soft' });

      /* rails of the lift along the lane */
      k.box(0.034, 0.01, Z1 - Z0 - 0.02, XL, cy0, (Z0 + Z1) / 2 + 0.01, 'metal', { edge: 'soft' });
      k.box(0.034, 0.01, Z1 - Z0 - 0.02, XL, cy1 - 0.01, (Z0 + Z1) / 2 + 0.01, 'metal', { edge: 'soft' });

      if (carousel) {
        Rout = Math.max(0.01, Math.min((XR1 - X0) / 2, (Z1 - Z0) / 2) - 0.006);
        if (Rout < cr / 2 + 0.004 || Z1 - Z0 < ct) n = 0;              /* no room for a cassette: an empty cavity */
        /* centred behind the door opening where there is room, so an open door shows the cassettes */
        Xc = XR1 - Rout; Zc = clamp(side === 'front' && hasDoor && !glassShell ? -dxc : (Z0 + Z1) / 2, Math.min(Z0 + Rout, (Z0 + Z1) / 2), Math.max(Z1 - Rout, (Z0 + Z1) / 2));
        Zc = clamp(Zc, zLo, zHi);
        Rc = Math.max(0, Rout - cr / 2);
        var Ri = Rc - cr / 2, nmax = Ri <= 0.006 ? (Rc > ct ? 2 : 1) : Math.max(2, Math.floor(Math.PI / Math.atan((ct / 2 + 0.004) / Ri)));
        n = Math.min(n, nmax);
        Zpick = Zc;
        if (n === 0) { Zpick = gzL; Xpick = XL; } else {
        var car = k.part('carousel', [Xc, 0, Zc]);
        car.cyl(Rout, 0.008, 0, cy0 + 0.006, 0, 'metal', { seg: 32 });
        /* top ring on the cassettes and the hub column up to it: short cassettes make a short carousel */
        var yRing = Math.min(cy1 - 0.014, yc0 + hc);
        car.cyl(Rout * 0.92, 0.006, 0, yRing, 0, 'metal', { seg: 32, edge: 'soft' });
        if (Ri > 0.03) car.cyl(Math.min(0.035, Ri - 0.01), yRing - cy0 - 0.01, 0, cy0 + 0.01, 0, 'metal', { seg: 12, edge: 'soft' });
        for (i = 0; i < n; i++) {
          var th = i * 2 * Math.PI / n, c = i === 0 ? Math.min(countFor(0), ns - 1) : countFor(i);
          car.at([Rc * Math.cos(th), 0, -Rc * Math.sin(th)], th, function () { cassette(car, yc0, hc, pitch, c, cr, ct, solid); });
          if (i === 0) count0 = c;
        }
        Xpick = Xc + Rc;
        carouselDraw = car;
        }
      } else {
        /* fixed stackers: rank 0 stands next to the lane, more ranks behind it */
        var pz = ct + 0.022, nz = Math.floor((Z1 - Z0 - 0.01 + 0.022) / pz), dxr = cr + 0.025;
        var nr = Math.floor((XR1 - X0 + 0.025) / dxr), placed = 0, far = -1, best = -1;
        if (f.stacker_rows === 'across') {
          /* 1 stacker per rank, spread across the cavity from the lane to the far wall */
          nz = Math.min(nz, 1);
          if (Math.min(n, nr) > 1) dxr = Math.max(dxr, (XR1 - X0 - cr - 0.01) / (Math.min(n, nr) - 1));
        }
        n = Math.max(0, Math.min(n, nz * nr));
        for (j = 0; j < nr && placed < n; j++) {
          var inRank = Math.min(nz, n - placed);
          for (i = 0; i < inRank; i++) {
            var zz = (Z0 + Z1) / 2 + (i - (inRank - 1) / 2) * pz, xx = XR1 - cr / 2 - j * dxr;
            var isPick = false;
            if (j === 0) { var dist = Math.abs(clamp(zz, zLo, zHi) - gzL); if (dist > far) { far = dist; best = i; } }
            placed++;
            if (j === 0) { /* draw rank 0 after choosing the pick stacker */ continue; }
            k.at([xx, 0, zz], 0, function () { cassette(k, yc0, hc, pitch, countFor(placed), cr, ct, solid); });
          }
          if (j === 0) {
            for (i = 0; i < inRank; i++) {
              var z0r = (Z0 + Z1) / 2 + (i - (inRank - 1) / 2) * pz, cc = i === best ? Math.min(countFor(i), ns - 1) : countFor(i + 3);
              k.at([XR1 - cr / 2, 0, z0r], 0, function () { cassette(k, yc0, hc, pitch, cc, cr, ct, solid); });
              if (i === best) { count0 = cc; Zpick = clamp(z0r, zLo, zHi); Xpick = XR1 - cr / 2; }
            }
          }
        }
      }

      /* lift: a carriage with a column runs along the lane; the lift rides the column; 2 telescopic stages */
      var carr = k.part('carriage', [XL, 0, gzL]);
      carr.box(0.026, cy1 - cy0 - 0.02, 0.03, 0, cy0 + 0.01, co, 'metal', { edge: 'soft' });
      carr.box(0.05, 0.02, 0.05, 0, cy0 + 0.01, co, 'body2', { edge: 'soft' });
      var lift = carr.part('lift', [0, plateYrest, 0]);
      lift.box(0.07, 0.036, 0.034, 0, -0.04, co - 0.022, 'body2');
      lift.box(0.07, 0.01, co - 0.04, 0, -0.034, (co - 0.04) / 2, 'body2', { edge: 'soft' });
      var sl1 = lift.part('slide', [0, 0, 0]);
      [-1, 1].forEach(function (s) { sl1.box(Ls, 0.008, 0.01, 0, -0.022, s * (S.w / 2 - 0.02), 'metal', { edge: 'soft' }); });
      var sh2 = sl1.part('shovel', [0, 0, 0]);
      [-1, 1].forEach(function (s) { sh2.box(S.d * 0.9, 0.004, 0.016, 0, -0.008, s * S.w * 0.3, 'metal', { edge: 'soft' }); });
      sh2.box(0.012, 0.006, S.w * 0.66, -S.d * 0.45 + 0.006, -0.01, 0, 'metal', { edge: false });
      putPlate(sh2, f, 0, -0.004, 0, Math.PI / 2);
    });

    var pickDy = TW.clamp((yc0 + 0.008 + count0 * pitch + 0.002) - plateYrest, cy0 + 0.05 - plateYrest, cy1 - 0.03 - ph - plateYrest);
    var Tin = Math.max(0, XL - Xpick) * 0.8;
    var lane = side === 'right' ? [0, 1] : (side === 'left' ? [0, -1] : [-1, 0]);
    var nn = n, pstep = nn <= 4 ? 2 * Math.PI / nn : 4 * Math.PI / nn;
    if (nn === 1) pstep = Math.PI / 3;

    return {
      animate: function (t, parts) {
        var u = TW.loop(t), o = TW.open(t);
        if (parts.door) TW.turn(parts.door, 0, (f.door_hinge !== 'right' ? -1 : 1) * TW.smooth(o) * 1.75, 0);
        if (parts.carousel) TW.turn(parts.carousel, 0, pstep * TW.win(u, 0.05, 0.17, 0.55, 0.67), 0);
        var g = TW.win(u, 0.11, 0.16, 0.47, 0.53);
        TW.slide(parts.gate, 0, (openUp ? 1 : -1) * g * gtrav, 0);
        var s = TW.win(u, 0.16, 0.25, 0.38, 0.47) * Tout - TW.win(u, 0.76, 0.79, 0.82, 0.85) * Tin;
        TW.slide(parts.slide, s / 2, 0, 0);
        TW.slide(parts.shovel, s / 2, 0, 0);
        var c = TW.win(u, 0.66, 0.72, 0.89, 0.95) * (Zpick - gzL);
        TW.slide(parts.carriage, lane[0] * c, 0, lane[1] * c);
        TW.slide(parts.lift, 0, TW.win(u, 0.69, 0.76, 0.85, 0.92) * pickDy, 0);
      }
    };
  }

  /* ------------------------------------------------------------------ drawers (SCILA, single plate units) */
  function drawerBox(k) {
    var f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, clamp = TW.clamp, i;
    var n = clamp(Math.round(f.drawers), 1, 8);
    var pl = Math.min(mm(clamp(f.plinth_mm, 0, 200)), h * 0.1);
    var fy = pl > 0.012 ? Math.min(0.006, pl * 0.4) : 0;
    var skin = 0.004, zb = d / 2 - skin;
    if (fy) TW.feet(k, w, d - skin, { h: fy, r: Math.min(0.012, w * 0.06), inset: Math.min(0.03, w * 0.15) });
    if (pl > 0) k.box(w - Math.min(0.02, w * 0.1), pl - fy, d - skin - 0.02, 0, fy, -skin / 2, 'base', { edge: 'soft' });
    k.ext(TW.rrect(d - skin, h - pl, [Math.min(0.01, h * 0.05), Math.min(0.01, h * 0.05), 0, 0], 3), w, 0, pl, -skin / 2, 'body', { smooth: true });
    var m = Math.min(0.012, w * 0.05), mt = Math.min(h * 0.2, Math.max(m, f.light ? 0.02 : m));
    var Hf = h - pl - m - mt, pitch = Hf / n, gap = Math.min(0.004, pitch * 0.06), fw = w - 2 * m;
    var ph = plateH(f), a = clamp(Math.round(f.drawer_open), 1, n) - 1, b = n >= 3 ? (a + Math.floor(n / 2)) % n : -1;
    var trW = Math.min(S.w + 0.012, fw - 0.004), trD = Math.min(S.d + 0.02, d - skin - 0.022), travel = trD + 0.014 + skin;
    var faceCol = f.drawer_face || 'body2';
    /* motorized drawers have no handle: a slim finger recess near the top edge, a little darker than the front */
    var gripW = Math.min(fw * 0.36, 0.07), gripH = Math.min(0.004, (pitch - gap) * 0.08), gripCol = TW.mix(k.c[faceCol] || k.c.body2, k.c.dark, 0.3);
    function gripY(fh) { return Math.min(0.014, fh * 0.28); }
    function drawer(p, fh) {
      p.box(fw, fh, skin - 0.001, 0, 0, -(skin - 0.001) / 2 - 0.0005, faceCol);
      p.box(gripW, gripH, 0.0005, 0, fh - gripY(fh), -0.00025, gripCol, { edge: false });
      var ty = Math.max(0.006, (fh - ph) / 2 - 0.004), tz = -skin - 0.002 - trD / 2;   /* tray 2 mm behind the face */
      p.box(trW, 0.004, trD, 0, ty - 0.004, tz, 'metal', { edge: 'soft' });
      [-1, 1].forEach(function (s) { p.box(0.004, Math.min(0.016, fh * 0.4), trD, s * (trW / 2 - 0.002), ty - 0.004, tz, 'metal', { edge: false }); });
      putPlate(p, f, 0, ty, tz, 0, fh - ty - 0.003);
    }
    for (i = 0; i < n; i++) {
      var yTop = h - mt - i * pitch, fh = pitch - gap, yy = yTop - pitch + gap / 2;
      if (i === a || i === b) {
        k.box(fw - 0.01, fh - 0.01, 0.0005, 0, yy + 0.005, zb + 0.00025, 'screen', { edge: false });
        drawer(k.part(i === a ? 'drawer' : 'drawer2', [0, yy, d / 2]), fh);
      } else {
        k.box(fw, fh, skin - 0.0005, 0, yy, zb + (skin - 0.0005) / 2, faceCol);
        k.box(gripW, gripH, 0.0005, 0, yy + fh - gripY(fh), d / 2 - 0.00025, gripCol, { edge: false });
      }
    }
    if (f.light) TW.statusbar(k, Math.min(0.05, w * 0.25), w / 2 - m - Math.min(0.05, w * 0.25) / 2, h - mt / 2 - 0.002, zb, { t: 0.001 });
    if (f.vents) {
      TW.vent(k, (d - skin) * 0.35, (h - pl) * 0.4, w / 2, pl + (h - pl) * 0.25, -d * 0.12, { face: 'right', n: 4 });
      TW.vent(k, (d - skin) * 0.35, (h - pl) * 0.4, -w / 2, pl + (h - pl) * 0.25, -d * 0.12, { face: 'left', n: 4 });
    }
    return {
      animate: function (t, parts) {
        var u = TW.loop(t);
        TW.slide(parts.drawer, 0, 0, TW.smooth(TW.open(t)) * travel);
        if (parts.drawer2) TW.slide(parts.drawer2, 0, 0, TW.win(u, 0.68, 0.78, 0.86, 0.96) * travel);
      }
    };
  }

  TW.arch.incubator_store = function (spec) {
    var k = TW.begin(spec, 'incubator_store');
    var res = k.f.style === 'drawers' ? drawerBox(k) : cabinet(k);
    return k.done({ animate: res.animate });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('incubator_store'); } }

/* ---- lc_stack ---- */
try {
/* arch/lc_stack.js - archetype: an HPLC, UHPLC or SFC system drawn as a stack of modules of equal width.
   1 or 2 towers of modules (bottom to top): system base, pumps, autosampler, column oven, detector, fraction
   collector, blank modules, and a solvent tray with bottles on top. The autosampler and the fraction collector
   have a door (with a window or not), plate or vial drawers or a carousel, and a needle arm that travels; the
   column oven has a hinged door with columns inside.
   A drawing only: it shows what the system looks like and how it opens. */
(function (TW) {
  'use strict';
  var S = TW.SBS;
  /* default height of each module type in mm (the list is scaled to the published height) */
  var HMM = { solvent_tray: 250, pump: 180, autosampler: 320, column_oven: 150, detector: 160, fraction: 320, base: 130, blank: 110 };

  TW.doc.lc_stack = {
    title: 'LC stack',
    describes: 'HPLC, UHPLC and SFC systems built as stacked modules of equal width with a solvent tray and ' +
      'bottles on top: Agilent 1260 and 1290 Infinity II and III, Thermo Vanquish (Horizon, Flex, Core, Neo), ' +
      'Waters ACQUITY (I-Class, H-Class, Premier, UPC2), Arc and Alliance, Shimadzu Nexera and Prominence, ' +
      'analytical and prep LC purification systems with stacked fraction collectors.',
    features: {
      modules: { 'default': ['pump', 'autosampler', 'column_oven', 'detector', 'solvent_tray'],
        meaning: 'modules of the first (left) tower from the bottom up. Each entry is "type", "type:height_mm" or ' +
          '"type:height_mm:depth_mm". Types: solvent_tray, pump, autosampler, column_oven, detector, fraction, base, blank. ' +
          'Heights are relative: the taller tower is scaled to the published height. Depth is measured from the front' },
      towers: { 'default': 1, values: [1, 2], meaning: '1 tower, or 2 towers side by side (the second is listed in modules2)' },
      modules2: { 'default': ['autosampler', 'column_oven'], meaning: 'towers = 2: modules of the right tower from the bottom up, as in modules' },
      tower_split: { 'default': 0.5, range: [0.25, 0.75], meaning: 'towers = 2: share of the width taken by the left tower' },
      tower_gap_mm: { 'default': 6, range: [0, 100], meaning: 'towers = 2: gap between the towers' },
      feet: { 'default': true, values: [true, false], meaning: 'small feet under the bottom module of each tower' },
      feet_mm: { 'default': 10, range: [3, 40], meaning: 'height of those feet' },
      round_mm: { 'default': 4, range: [0, 30], meaning: 'radius of the top and bottom front edges of every module (rounded modules read as separate bars)' },
      frame_mm: { 'default': 8, range: [0, 40], meaning: 'width of the housing frame that shows around each front panel (0 = the front panel covers the whole face)' },
      housing: { 'default': 'body2', values: ['body', 'body2', 'base', 'dark'], meaning: 'colour key of the module housings (sides, top, frame, solvent tray)' },
      front: { 'default': 'body', values: ['body', 'body2', 'base', 'dark', 'accent'], meaning: 'colour key of the front panels and doors' },
      grip: { 'default': 'slot', values: ['slot', 'bar', 'none'], meaning: 'what sits at the bottom of each front panel: a dark recessed slot, a light bar, or nothing' },
      light: { 'default': 'left', values: ['left', 'bar', 'dots', 'top', 'none'], meaning: 'status light on each module: a short upright bar at the top left, a strip across the bottom, 2 small dots at the top left, a short strip at the top right, or none' },
      bottles: { 'default': 4, range: [1, 6], meaning: 'bottles in each solvent tray (more than 4 stand in 2 rows)' },
      bottle_fill: { 'default': 0.6, range: [0, 1], meaning: 'liquid level in the bottles (they alternate around it)' },
      tubing: { 'default': true, values: [true, false], meaning: 'hairline solvent lines from the bottles down the front right of the tower to the first pump' },
      as_door: { 'default': 'lift', values: ['lift', 'drop', 'left', 'right'], meaning: 'autosampler and fraction collector door: hinged at its top and lifts, hinged at its bottom and drops, or side hinged on the left or right' },
      as_window: { 'default': 0.55, range: [0, 0.9], meaning: 'autosampler and fraction collector: share of the door height that is a window (0 = opaque door)' },
      as_tint: { 'default': 'clear', values: ['clear', 'dark'], meaning: 'colour of those windows: clear, or a dark tinted pane' },
      as_tray: { 'default': 'plates', values: ['plates', 'vials', 'carousel'], meaning: 'autosampler: plates or vial trays on drawers, or a turning carousel of vials' },
      as_drawers: { 'default': 2, range: [0, 2], meaning: 'autosampler and fraction collector: drawers side by side on the floor of the compartment (fewer when the module is narrow)' },
      needle: { 'default': true, values: [true, false], meaning: 'needle arm on a rail across the top of the autosampler or fraction compartment' },
      oven_hinge: { 'default': 'left', values: ['left', 'right', 'drop'], meaning: 'column oven door hinge' },
      oven_columns: { 'default': 2, range: [1, 4], meaning: 'columns inside the oven (they stand upright when the compartment is taller than wide)' },
      oven_window: { 'default': 0, range: [0, 0.8], meaning: 'share of the oven door height that is a window' },
      screen_module: { 'default': -1, range: [-1, 9], meaning: 'module that carries a small display: its index from 0 at the bottom of the left tower, or "T:I" for index I of tower T (for example "2:0"); -1 = none' },
      vents: { 'default': true, values: [true, false], meaning: 'hairline vent slots on the outer sides of the pumps' }
    },
    parts: ['door_T_I (autosampler, fraction collector and column oven doors; T = tower 1 or 2, I = module counted from 1 at the bottom)',
      'drawer_T_Ia, drawer_T_Ib', 'carousel_T_I', 'needle_T_I (carriage)', 'needlez_T_I (the needle that dips)'],
    colors: ['body', 'body2', 'base', 'inside', 'accent', 'dark', 'glass', 'metal', 'plate', 'liquid', 'screen', 'rubber']
  };

  function parse(list) {
    var out = [], i, s, t, a, b;
    if (typeof list === 'string') list = list.split(',');
    if (!list || !list.length) list = ['pump'];
    for (i = 0; i < list.length && out.length < 10; i++) {
      s = String(list[i]).split(':');
      t = s[0].replace(/\s/g, '');
      if (!HMM[t]) t = 'blank';
      a = parseFloat(s[1]); b = parseFloat(s[2]);
      out.push({ type: t, hmm: a > 0 ? TW.clamp(a, 30, 2000) : HMM[t], dmm: b > 0 ? b : 0 });
    }
    return out;
  }

  /* side profiles (u = z, v = y) of the top and bottom slabs of a module D deep and H tall whose front corners are
     rounded by r (r is never more than the slab) */
  function topSlab(D, H, r, tt) {
    var p = [[-D / 2, H - tt], [D / 2, H - tt]], i, a;
    if (r > 0) for (i = 0; i <= 3; i++) { a = i / 3 * Math.PI / 2; p.push([D / 2 - r + r * Math.cos(a), H - r + r * Math.sin(a)]); }
    else p.push([D / 2, H]);
    p.push([-D / 2, H]);
    return p;
  }
  function botSlab(D, r, bt) {
    var p = [[-D / 2, 0]], i, a;
    if (r > 0) for (i = 0; i <= 3; i++) { a = -Math.PI / 2 + i / 3 * Math.PI / 2; p.push([D / 2 - r + r * Math.cos(a), r + r * Math.sin(a)]); }
    else p.push([D / 2, 0]);
    p.push([D / 2, bt], [-D / 2, bt]);
    return p;
  }

  /* a rack of open tubes or capped vials on a low block, bottom centre (x, y, z); returns the height. Cheaper than
     TW.tuberack: the tubes are open cylinders with 6 sides */
  function rack(p, x, y, z, rw, rd, nx, nz, tr, th, block) {
    var bh = 0.012, i, j;
    p.box(rw, bh, rd, x, y, z, block, { edge: 'soft' });
    for (i = 0; i < nx; i++) for (j = 0; j < nz; j++) {
      p.cyl(tr, th, x + (i - (nx - 1) / 2) * (rw / nx), y + bh, z + (j - (nz - 1) / 2) * (rd / nz), 'plate', { seg: 6, caps: false, edge: 'soft' });
    }
    return bh + th;
  }

  TW.arch.lc_stack = function (spec) {
    var k = TW.begin(spec, 'lc_stack'), f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, clamp = TW.clamp;
    var skin = 0.0045, zf = d / 2 - skin;                 /* module front face; panels (3 mm) and lights (1.5 mm) come out to d/2 */
    var PT = 0.003;                                        /* panel and door thickness */
    var fy = f.feet ? clamp(mm(f.feet_mm), 0.003, Math.min(0.04, h * 0.05)) : 0;
    var nT = (f.towers | 0) === 2 ? 2 : 1;
    var gap = nT === 2 ? clamp(mm(f.tower_gap_mm), 0, w * 0.1) : 0;
    var split = clamp(+f.tower_split || 0.5, 0.25, 0.75);
    var Ws = nT === 2 ? [(w - gap) * split, (w - gap) * (1 - split)] : [w];
    var X0 = nT === 2 ? [-w / 2, -w / 2 + Ws[0] + gap] : [-w / 2];
    var lists = [parse(f.modules)];
    if (nT === 2) lists.push(parse(f.modules2 && f.modules2.length ? f.modules2 : ['autosampler', 'column_oven']));
    var maxSum = 0, maxD = 0;
    lists.forEach(function (L) {
      var s = 0;
      L.forEach(function (m) { s += m.hmm; m.D = m.dmm > 0 ? clamp(mm(m.dmm), d * 0.3, d) : d; maxD = Math.max(maxD, m.D); });
      maxSum = Math.max(maxSum, s);
    });
    var sc = (h - fy) / maxSum;
    lists.forEach(function (L) { L.forEach(function (m) { m.D = m.D * d / maxD; m.H = m.hmm * sc; }); });

    var hc = f.housing, fc = f.front;
    var scr = String(f.screen_module).indexOf(':') > 0 ? String(f.screen_module).split(':').map(function (v) { return parseInt(v, 10) - 0; }) : [1, parseInt(f.screen_module, 10)];
    scr = [scr[0] - 1, scr[1]];
    var tint = f.as_tint === 'dark';
    var anim = [];

    /* status light and grip on a panel whose bottom centre is (cx, by) and front surface is z, on part p */
    function trims(p, cx, by, pw, ph, z) {
      var gw = Math.min(0.08, pw * 0.36);
      if (f.grip === 'slot' && ph > 0.03) p.box(gw, 0.005, 0.001, cx, by + 0.007, z + 0.0003, 'dark', { edge: false });
      else if (f.grip === 'bar' && ph > 0.03) p.box(gw * 1.4, 0.007, 0.0015, cx, by + 0.006, z, 'body2', { edge: 'soft' });
      if (f.light === 'left' && ph > 0.04) TW.statusbar(p, Math.min(0.03, ph * 0.3), cx - pw / 2 + 0.011, by + ph - 0.011 - Math.min(0.03, ph * 0.3), z, { vertical: true });
      else if (f.light === 'bar') TW.statusbar(p, pw - 0.02, cx, by + (f.grip === 'none' ? 0.005 : 0.016), z, { h: 0.003 });
      else if (f.light === 'dots' && ph > 0.04) {
        p.box(0.004, 0.004, 0.0015, cx - pw / 2 + 0.012, by + ph - 0.016, z + 0.00075, 'accent', { edge: false });
        p.box(0.004, 0.004, 0.0015, cx - pw / 2 + 0.012, by + ph - 0.026, z + 0.00075, 'body2', { edge: false });
      } else if (f.light === 'top' && ph > 0.03) TW.statusbar(p, Math.min(0.04, pw * 0.2), cx + pw / 2 - 0.012 - Math.min(0.04, pw * 0.2) / 2, by + ph - 0.012, z, { h: 0.003 });
    }

    /* a door covering a pw x ph panel; returns the part and the offset from its pivot to the panel's bottom centre */
    function door(name, hinge, xc, yp, pw, ph, win) {
      var piv, ox = 0, oy = 0, p, st, wh, wb;
      if (hinge === 'lift') { piv = [xc, yp + ph, zf]; oy = -ph; }
      else if (hinge === 'drop') { piv = [xc, yp, zf]; }
      else if (hinge === 'left') { piv = [xc - pw / 2, yp, zf]; ox = pw / 2; }
      else { piv = [xc + pw / 2, yp, zf]; ox = -pw / 2; }
      p = k.part(name, piv);
      if (win > 0 && ph > 0.06 && pw > 0.06) {
        st = Math.min(0.016, pw * 0.08); wh = Math.min(ph * win, ph - 0.035); wb = (ph - wh) * 0.62;
        p.box(pw, wb, PT, ox, oy, PT / 2, fc, { edge: false });
        p.box(pw, ph - wb - wh, PT, ox, oy + wb + wh, PT / 2, fc, { edge: false });
        p.box(st, wh, PT, ox - pw / 2 + st / 2, oy + wb, PT / 2, fc, { edge: false });
        p.box(st, wh, PT, ox + pw / 2 - st / 2, oy + wb, PT / 2, fc, { edge: false });
        p.box(pw - 2 * st, wh, 0.0015, ox, oy + wb, PT / 2, tint ? '#5d666f' : 'glass', { glass: tint ? 0.42 : 0.26, edge: false });
        p.box(pw, ph, PT, ox, oy, PT / 2, null, { wire: true });
        p.line([[ox - pw / 2 + st, oy + wb, PT], [ox + pw / 2 - st, oy + wb, PT], [ox + pw / 2 - st, oy + wb + wh, PT], [ox - pw / 2 + st, oy + wb + wh, PT]], 'soft', { closed: true });
      } else {
        p.box(pw, ph, PT, ox, oy, PT / 2, fc);
      }
      return { p: p, ox: ox, oy: oy };
    }

    function drawModule(T, i, m, x0, Wt, y, pumpTop) {
      var H = m.H, D = m.D, zb = d / 2 - D, Dp = zf - zb, zc = (zb + zf) / 2, xc = x0 + Wt / 2;
      var fm = clamp(mm(f.frame_mm), 0, Math.min(Wt, H) * 0.2);
      var r = Math.max(0, Math.min(mm(f.round_mm), H * 0.2, 0.03));
      var px = Math.max(fm, 0.0015), py = Math.max(fm, r + 0.0015);
      var pw = Wt - 2 * px, ph = H - 2 * py, yp = y + py;
      var tag = (T + 1) + '_' + (i + 1);
      var hasScreen = scr[0] === T && scr[1] === i;
      var j, rec;

      /* ---- solvent tray with bottles ---- */
      if (m.type === 'solvent_tray') {
        var tf = 0.012, th = clamp(H * 0.3, 0.03, 0.09), wl = 0.006;
        k.box(Wt, tf, Dp, xc, y, zc, hc, { edge: false });
        k.box(Wt, th - tf, wl, xc, y + tf, zf - wl / 2, hc, { edge: false });
        k.box(Wt, th - tf, wl, xc, y + tf, zb + wl / 2, hc, { edge: false });
        [-1, 1].forEach(function (s) { k.box(wl, th - tf, Dp - 2 * wl, xc + s * (Wt / 2 - wl / 2), y + tf, zc, hc, { edge: false }); });
        k.box(Wt, th, Dp, xc, y, zc, null, { wire: true });
        k.line([[xc - Wt / 2 + wl, y + th, zb + wl], [xc + Wt / 2 - wl, y + th, zb + wl], [xc + Wt / 2 - wl, y + th, zf - wl], [xc - Wt / 2 + wl, y + th, zf - wl]], 'soft', { closed: true });
        var n = clamp(f.bottles | 0, 1, 6), rows = n > 4 ? 2 : 1, cols = Math.ceil(n / rows);
        var br = Math.min((Wt - 0.03) / cols * 0.42, (Dp - 0.03) / rows * 0.36, 0.055), hb = H - tf;
        if (hb > 0.05 && br > 0.008) {
          var fill = clamp(+f.bottle_fill, 0, 1), xr = xc + Wt / 2 - Math.max(px * 0.5, 0.004);
          for (j = 0; j < n; j++) {
            var row = Math.floor(j / cols), col = j % cols, inRow = row === rows - 1 ? n - cols * (rows - 1) : cols;
            var bx = xc + (col - (inRow - 1) / 2) * (Wt - 0.03) / cols;
            var bz = rows === 1 ? zc + Dp * 0.05 : zc + (row === 0 ? -1 : 1) * Dp * 0.2;
            TW.bottle(k, br, hb, bx, y + tf, bz, { fill: clamp(fill + (j % 2 ? -0.18 : 0.08) - (j % 3 === 2 ? 0.1 : 0), 0.05, 0.92) });
            /* each line leaves its cap toward the front, drapes over the front rim of the tray and runs along it
               to the right corner; from there 1 bundled line runs down the front (4 lines 1.6 mm apart read as a
               grey bar, and lines fanning across the bottles read as a tent) */
            if (f.tubing && pumpTop !== null) {
              k.line([[bx, y + H - 0.003, bz], [bx, y + H + 0.006, bz + br * 0.9], [bx, y + th + 0.004, zf - 0.004], [xr, y + th + 0.004, zf - 0.004]], 'soft');
            }
          }
          if (f.tubing && pumpTop !== null) k.line([[xr, y + th + 0.004, zf - 0.004], [xr, y + th * 0.5, d / 2 - 0.001], [xr, pumpTop, d / 2 - 0.001]], 'soft');
        }
        return;
      }

      var cav = m.type === 'autosampler' || m.type === 'fraction' || m.type === 'column_oven';
      var prof = TW.rrect(Dp, H, [0, r, r, 0], 3);
      if (!cav) {
        k.ext(prof, Wt, xc, y, zc, hc, { smooth: true });
        k.box(pw, ph, PT, xc, yp, zf + PT / 2, fc, { edge: 'soft' });
        trims(k, xc, yp, pw, ph, zf + PT);
        if (m.type === 'base' && ph > 0.05) k.line([[xc - pw / 2 + 0.01, yp + ph * 0.5, zf + PT], [xc + pw / 2 - 0.01, yp + ph * 0.5, zf + PT]], 'soft');
        if (hasScreen) {
          var sw0 = Math.min(0.1, pw * 0.35), sh0 = Math.min(0.065, ph * 0.5);
          TW.screen(k, sw0, sh0, xc + pw / 2 - sw0 / 2 - 0.014, yp + ph - sh0 - 0.012, zf + PT, { t: 0.0015 });
        }
        if (f.vents && m.type === 'pump' && H > 0.06) {
          if (T === 0) TW.vent(k, Dp * 0.3, H * 0.4, x0, y + H * 0.3, zb + Dp * 0.32, { face: 'left', n: 5 });
          if (T === nT - 1) TW.vent(k, Dp * 0.3, H * 0.4, x0 + Wt, y + H * 0.3, zb + Dp * 0.32, { face: 'right', n: 5 });
        }
        return;
      }

      /* ---- a module with a compartment behind a door: walls, slabs, back block, inner liners ---- */
      var oven = m.type === 'column_oven';
      var e = 0.008, wt = px + e, bt = py + e, tt = py + e;
      var cd = oven ? clamp(Dp * 0.35, 0.06, 0.15) : Math.min(Dp * 0.62, 0.34, Math.max(0.08, Dp - 0.05));
      var ox0 = x0 + wt, ox1 = x0 + Wt - wt, oy0 = y + bt, oy1 = y + H - tt, oW = ox1 - ox0, oH = oy1 - oy0;
      [-1, 1].forEach(function (s) { k.ext(prof, wt, xc + s * (Wt / 2 - wt / 2), y, zc, hc, { smooth: true, edge: false }); });
      k.ext(topSlab(Dp, H, r, tt), oW, xc, y, zc, hc, { smooth: true, edge: false });
      k.ext(botSlab(Dp, r, bt), oW, xc, y, zc, hc, { smooth: true, edge: false });
      k.box(oW, oH, Dp - cd, xc, oy0, zb + (Dp - cd) / 2, 'inside', { edge: false });
      k.box(0.001, oH, cd, ox0 + 0.0005, oy0, zf - cd / 2, 'inside', { edge: false });
      k.box(0.001, oH, cd, ox1 - 0.0005, oy0, zf - cd / 2, 'inside', { edge: false });
      k.box(oW, 0.001, cd, xc, oy0, zf - cd / 2, 'inside', { edge: false });
      k.box(oW, 0.001, cd, xc, oy1 - 0.001, zf - cd / 2, 'inside', { edge: false });
      [-1, 1].forEach(function (s) { k.line(prof.map(function (q) { return [xc + s * Wt / 2, y + q[1], zc + q[0]]; }), 'edge', { closed: true }); });
      k.line([[x0, y + H, zb], [x0 + Wt, y + H, zb]], 'edge');
      k.line([[x0, y, zb], [x0 + Wt, y, zb]], 'edge');
      if (r === 0) { k.line([[x0, y + H, zf], [x0 + Wt, y + H, zf]], 'edge'); k.line([[x0, y, zf], [x0 + Wt, y, zf]], 'edge'); }
      k.line([[ox0, oy0, zf], [ox1, oy0, zf], [ox1, oy1, zf], [ox0, oy1, zf]], 'soft', { closed: true });

      rec = { kind: oven ? 'oven' : 'sampler', door: 'door_' + tag, hinge: oven ? f.oven_hinge : f.as_door };
      if (['lift', 'drop', 'left', 'right'].indexOf(rec.hinge) < 0) rec.hinge = oven ? 'left' : 'lift';
      var dr = door(rec.door, rec.hinge, xc, yp, pw, ph, clamp(+(oven ? f.oven_window : f.as_window) || 0, 0, 0.9));
      trims(dr.p, dr.ox, dr.oy, pw, ph, PT);
      if (hasScreen) {
        var sw1 = Math.min(0.1, pw * 0.3), sh1 = Math.min(0.06, ph * 0.18);
        TW.screen(dr.p, sw1, sh1, dr.ox + pw / 2 - sw1 / 2 - 0.016, dr.oy + ph - sh1 - 0.01, PT, { t: 0.0015 });
      }
      anim.push(rec);

      if (oven) {
        /* heat block on the back wall and the columns in front of it */
        k.box(oW * 0.84, oH * 0.8, 0.008, xc, oy0 + oH * 0.1, zf - cd + 0.005, 'metal', { edge: 'soft' });
        var nc = clamp(f.oven_columns | 0, 1, 4), up = oH > oW * 1.1, L, cr, zcol = zf - cd + 0.024, c, pos;
        if (up) {
          L = Math.min(oH * 0.72, 0.30); cr = Math.min(0.0055, oW / (nc * 6));
          for (c = 0; c < nc; c++) {
            pos = ox0 + oW * (c + 1) / (nc + 1);
            k.cyl(cr, L, pos, oy0 + (oH - L) / 2, zcol, 'metal', { seg: 10, outline: 2 });
            k.cyl(cr * 1.5, 0.012, pos, oy0 + (oH - L) / 2 - 0.006, zcol, 'body2', { seg: 8, edge: false });
            k.cyl(cr * 1.5, 0.012, pos, oy0 + (oH + L) / 2 - 0.006, zcol, 'body2', { seg: 8, edge: false });
            k.line([[pos, oy0 + (oH + L) / 2 + 0.006, zcol], [pos, oy1 - 0.008, zcol], [ox1 - 0.01, oy1 - 0.012, zcol + 0.01]], 'soft');
          }
        } else {
          L = Math.min(oW * 0.66, 0.25); cr = Math.min(0.0055, oH / (nc * 6));
          for (c = 0; c < nc; c++) {
            pos = oy0 + oH * (c + 1) / (nc + 1) - cr;
            k.cyl(cr, L, xc - L / 2, pos + cr, zcol, 'metal', { axis: 'x', seg: 10, outline: 2 });
            k.cyl(cr * 1.5, 0.012, xc - L / 2 - 0.006, pos + cr, zcol, 'body2', { axis: 'x', seg: 8, edge: false });
            k.cyl(cr * 1.5, 0.012, xc + L / 2 - 0.006, pos + cr, zcol, 'body2', { axis: 'x', seg: 8, edge: false });
            k.line([[xc + L / 2 + 0.006, pos + cr, zcol], [ox1 - 0.012, pos + cr, zcol], [ox1 - 0.006, oy1 - 0.006, zcol + 0.008]], 'soft');
            k.line([[xc - L / 2 - 0.006, pos + cr, zcol], [ox0 + 0.012, pos + cr, zcol], [ox0 + 0.006, oy0 + 0.006, zcol + 0.008]], 'soft');
          }
        }
        return;
      }

      /* ---- sampler or fraction collector: drawers or carousel, and a needle arm ---- */
      var frac = m.type === 'fraction', tray = frac ? 'tubes' : f.as_tray, labH = 0.016, zp = zf - cd / 2, xs = [];
      if (tray === 'carousel') {
        var R = Math.max(0.03, Math.min(oW, cd) * 0.44), car = k.part('carousel_' + tag, [xc, oy0 + 0.002, zf - 0.012 - R]);
        car.cyl(R, 0.008, 0, 0, 0, 'metal', { seg: 24 });
        car.cyl(0.012, 0.03, 0, 0.008, 0, 'body2', { seg: 8, edge: false });
        [[R * 0.8, 16], [R * 0.52, 10]].forEach(function (ring) {
          if (ring[0] < 0.03) return;
          for (var q = 0; q < ring[1]; q++) {
            var aa = q / ring[1] * Math.PI * 2;
            car.cyl(0.0055, 0.032, Math.cos(aa) * ring[0], 0.008, Math.sin(aa) * ring[0], 'plate', { seg: 6, caps: false, edge: 'soft' });
          }
        });
        rec.carousel = 'carousel_' + tag;
        labH = 0.04; zp = zf - 0.012 - R * 0.2; xs = [xc];
      } else {
        var nd = clamp(f.as_drawers | 0, 0, 2), slotW, rot, lw2, ld, td, tw;
        while (nd > 0) {
          slotW = oW / nd; rot = slotW < S.w + 0.02;
          if (!rot || slotW >= S.d + 0.012) break;
          nd--;
        }
        if (nd > 0) {
          lw2 = rot ? S.d : S.w; ld = rot ? S.w : S.d;
          td = Math.min(ld + 0.02, cd - 0.014); tw = Math.min(lw2 + 0.012, slotW - 0.008);
          zp = zf - 0.008 - td / 2;
          for (j = 0; j < nd; j++) {
            var dx = ox0 + slotW * (j + 0.5), nm = 'drawer_' + tag + (j ? 'b' : 'a');
            var dwr = k.part(nm, [dx, oy0 + 0.006, zf - 0.008]);
            dwr.box(tw, 0.004, td, 0, -0.004, -td / 2, 'metal', { edge: 'soft' });
            dwr.box(tw, Math.min(0.022, oH * 0.25), 0.005, 0, -0.004, -0.0025, fc, { edge: 'soft' });
            if (tray === 'tubes') labH = rack(dwr, 0, 0, -td / 2, lw2, Math.min(ld, td - 0.006), rot ? 4 : 6, rot ? 6 : 4, 0.0055, Math.min(0.05, oH * 0.3), 'body2');
            else if (tray === 'vials') labH = rack(dwr, 0, 0, -td / 2, lw2, Math.min(ld, td - 0.006), rot ? 4 : 6, rot ? 6 : 4, 0.0048, 0.024, 'body2');
            else labH = TW.plate(dwr, 0, 0, -td / 2, { ry: rot ? Math.PI / 2 : 0 });
            xs.push(dx);
            if (j === 0) { rec.drawer = nm; rec.travel = td * 0.8 + 0.012; }
          }
        }
      }
      if (f.needle && oH > 0.09 && oW > 0.1) {
        var ry = oy1 - 0.012, home = ox0 + 0.024;
        k.box(oW - 0.01, 0.01, 0.012, xc, ry, zp, 'metal', { edge: 'soft' });
        var nd2 = k.part('needle_' + tag, [home, ry, zp]);
        nd2.box(0.03, 0.034, 0.026, 0, -0.034, 0.0, frac ? 'body2' : 'body', { edge: 'soft' });
        var nz = nd2.part('needlez_' + tag, [0, -0.034, 0]);
        var top = oy0 + 0.006 + labH, tip0 = ry - 0.034;
        var Ln = clamp(tip0 - (top + 0.02), 0.01, 0.08);
        nz.box(0.01, 0.014, 0.01, 0, -0.014, 0.0, 'metal', { edge: false });
        nz.cyl(frac ? 0.002 : 0.0011, Ln, 0, -Ln, 0, 'metal', { seg: 6, edge: 'soft' });
        nz.cyl(0.0035, 0.03, 0, -0.004, 0, 'metal', { seg: 6, edge: false });
        rec.needle = 'needle_' + tag; rec.needlez = 'needlez_' + tag;
        rec.dip = clamp((tip0 - Ln) - top + 0.004, 0, 0.026);
        var lim0 = ox0 + 0.02, lim1 = ox1 - 0.02;
        var xa = xs.length ? clamp(xs[0], lim0, lim1) : xc, xb = xs.length > 1 ? clamp(xs[1], lim0, lim1) : clamp(xa + Math.min(0.05, oW * 0.25), lim0, lim1);
        rec.xa = xa - home; rec.xb = xb - home;
      }
    }

    /* ---- the towers ---- */
    lists.forEach(function (L, T) {
      var Wt = Ws[T], x0 = X0[T], y = fy, ys = [], pumpTop = null, i;
      for (i = 0; i < L.length; i++) { ys.push(y); if (L[i].type === 'pump' && pumpTop === null) pumpTop = y + L[i].H * 0.6; y += L[i].H; }
      if (pumpTop === null && L.length > 1) pumpTop = fy + L[0].H * 0.6;
      if (fy) k.at([x0 + Wt / 2, 0, d / 2 - L[0].D / 2], 0, function () { TW.feet(k, Wt, L[0].D, { h: fy, r: Math.min(0.012, Wt * 0.05), inset: Math.min(0.03, Wt * 0.12) }); });
      for (i = 0; i < L.length; i++) drawModule(T, i, L[i], x0, Wt, ys[i], ys[i] > (pumpTop || 0) ? pumpTop : null);
    });

    /* ---- motion: doors open, a drawer slides out, the carousel turns; once closed the needle visits 2 places ---- */
    return k.done({
      animate: function (t, parts) {
        var o = TW.open(t), u = TW.loop(t);
        var a = TW.smooth(TW.seg(o, 0, 0.35)), b = TW.smooth(TW.seg(o, 0.3, 1)), c = TW.smooth(TW.seg(o, 0.1, 0.5));
        anim.forEach(function (m) {
          var g = parts[m.door], v = m.kind === 'oven' ? c : a;
          if (g) {
            if (m.hinge === 'lift') TW.turn(g, -v * 1.6, 0, 0);      /* up to level, like an awning: the drawers stay in view */
            else if (m.hinge === 'drop') TW.turn(g, v * 1.45, 0, 0);
            else if (m.hinge === 'left') TW.turn(g, 0, -v * 1.75, 0);
            else TW.turn(g, 0, v * 1.75, 0);
          }
          if (m.drawer) TW.slide(parts[m.drawer], 0, 0, b * m.travel);
          if (m.carousel) TW.turn(parts[m.carousel], 0, b * 0.9, 0);
          if (m.needle) {
            var x = TW.key(u, [[0, 0], [0.66, 0], [0.73, m.xa], [0.80, m.xa], [0.86, m.xb], [0.92, m.xb], [0.98, 0], [1, 0]]);
            TW.slide(parts[m.needle], x, 0, 0);
            TW.slide(parts[m.needlez], 0, -(TW.win(u, 0.735, 0.75, 0.78, 0.795) + TW.win(u, 0.865, 0.88, 0.91, 0.925)) * m.dip, 0);
          }
        });
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('lc_stack'); } }

/* ---- plate_reader ---- */
try {
/* arch/plate_reader.js - EXEMPLAR archetype: a benchtop microplate reader.
   A low box with a drawer that slides out of the front carrying 1 plate, behind a small door. Options: a sloped
   upper front, a touchscreen (front or top), a plate stacker in front of the drawer (its stack comes down to
   the carrier), a reagent injector module with its bottles.
   Extended (exemplars_extended): the drawer on a side face; a coloured panel on the upper front or the slope;
   a hinged service hatch (filters, mirror modules, cartridges); stack tubes on the top or beside the reader;
   lower service doors; a tall glazed pipetting chamber with plate positions and a moving 96 or 384 head
   (kinetic imaging readers such as FLIPR); a monitor on a side arm; and a 2-piece palm-sized reader whose
   upper unit lifts off the base (Byonoy).
   A drawing only: it shows what the instrument looks like and how it opens. */
(function (TW) {
  'use strict';
  var S = TW.SBS;

  TW.doc.plate_reader = {
    title: 'Microplate reader',
    describes: 'Benchtop microplate readers and other plate-in, plate-out boxes with a front drawer: absorbance, ' +
      'fluorescence, luminescence, TR-FRET, AlphaScreen and multimode readers (BMG PHERAstar, CLARIOstar and VANTAstar, ' +
      'Agilent BioTek Synergy, Epoch and Cytation, Molecular Devices SpectraMax, Tecan Spark and Infinite, Revvity ' +
      'EnVision and EnSight, Thermo Varioskan, MSD MESO SECTOR), kinetic imaging readers with an internal pipettor ' +
      '(Molecular Devices FLIPR Penta and Tetra, Hamamatsu FDSS) and palm-sized 2-piece readers (Byonoy).',
    features: {
      access: { 'default': 'drawer', values: ['drawer', 'top_lift', 'none'], meaning: 'how a plate gets in: drawer = a carrier slides out of a face; top_lift = a 2-piece reader whose upper unit lifts off the base that holds the plate (Byonoy); none = no drawer (plates go in through a chamber door or a stacker)' },
      split: { 'default': 0.42, range: [0.2, 0.8], meaning: 'top_lift only: height of the base as a fraction of the total height' },
      shape: { 'default': 'box', values: ['box', 'slope'], meaning: 'box = upright front; slope = the upper front leans back like a hood' },
      front_h: { 'default': 0.6, range: [0.2, 1], meaning: 'slope only: height of the upright part of the front, as a fraction of the body height' },
      slope_run_mm: { 'default': 90, range: [0, 400], meaning: 'slope only: how far the top edge is set back from the front' },
      round_mm: { 'default': 14, range: [0, 80], meaning: 'box only: radius of the top front edge' },
      round_back_mm: { 'default': -1, range: [-1, 80], meaning: 'box only: radius of the top back edge (-1 = the same as round_mm)' },
      base_mm: { 'default': 24, range: [0, 80], meaning: 'height of the recessed base, feet included' },
      band: { 'default': 'dark', values: ['none', 'dark', 'accent', 'body2'], meaning: 'colour key of the horizontal band on the front that holds the drawer door' },
      band_h_mm: { 'default': 64, range: [30, 300], meaning: 'height of that band' },
      stripe: { 'default': 'none', values: ['none', 'accent', 'dark'], meaning: 'colour key of a thin line along the top of the band (the maker\'s accent, kept quiet)' },
      face_panel: { 'default': 'none', values: ['none', 'dark', 'body2', 'accent', 'glass'], meaning: 'a coloured panel on the upper front: on the slope (shape = slope) or on the upright front above the band (box); glass = a smoked window' },
      face_panel_h: { 'default': 0.7, range: [0.1, 1], meaning: 'box only: height of that panel as a fraction of the free front above the band' },
      drawer_face: { 'default': 'front', values: ['front', 'right', 'left'], meaning: 'which face the drawer comes out of (Tecan Infinite: right)' },
      drawer_x: { 'default': 0, range: [-1, 1], meaning: 'drawer position across its face: -1 = far left, 0 = centre, 1 = far right (seen facing that face)' },
      drawer_y_mm: { 'default': 110, range: [30, 500], meaning: 'height of the plate carrier above the bench' },
      door: { 'default': 'flap', values: ['flap', 'slide', 'none'], meaning: 'flap = hinged at its bottom edge and drops outward; slide = slides up; none = open slot' },
      plate: { 'default': 'plate', values: ['plate', 'lidded', 'deepwell', 'none'], meaning: 'what rides on the carrier' },
      wells: { 'default': 96, values: [96, 384, 1536], meaning: 'well grid drawn on the plate' },
      screen: { 'default': 'none', values: ['none', 'front', 'top'], meaning: 'touchscreen: on the front (on the slope when shape = slope) or lying on the top' },
      screen_x: { 'default': -0.5, range: [-1, 1], meaning: 'screen position across the width' },
      screen_mm: { 'default': [150, 95], meaning: 'screen width and height in mm' },
      lid: { 'default': false, values: [true, false], meaning: 'hairline outline of a lid on the top; only for readers that really have a top lid' },
      hatch: { 'default': 'none', values: ['none', 'left', 'right'], meaning: 'a hinged service door on the upright front above the band (filter and mirror modules, detection cartridges), hinged on its outer edge; it opens with the drawer' },
      hatch_mm: { 'default': [170, 120], meaning: 'hatch width and height in mm' },
      lower_doors: { 'default': 0, range: [0, 4], meaning: 'service doors across the lower front, under the band (tall floor-standing readers)' },
      chamber: { 'default': 'none', values: ['none', 'pipettor'], meaning: 'pipettor = the upper body is a glazed chamber with a row of plate positions and a 96 or 384 head that moves between them and dips (FLIPR); box shape only' },
      chamber_h: { 'default': 0.42, range: [0.2, 0.7], meaning: 'height of that chamber as a fraction of the body height' },
      chamber_head: { 'default': 'block96', values: ['block96', 'block384'], meaning: 'the pipetting head in the chamber' },
      chamber_layout: { 'default': 'TPPPP', meaning: 'labware on the chamber positions from left to right: T tip rack, P plate, D deep-well plate, R trough, . empty' },
      light: { 'default': true, values: [true, false], meaning: 'status light beside the drawer door' },
      vents: { 'default': true, values: [true, false], meaning: 'hairline vent slots on both sides' },
      towers: { 'default': 0, range: [0, 4], meaning: 'plate stack tubes (magazines) drawn on the top or beside the reader (MSD MESO SECTOR, Spark-Stack)' },
      towers_at: { 'default': 'top', values: ['top', 'left', 'right'], meaning: 'where the stack tubes stand: on the top (inside dims_mm) or on the bench at a side (an accessory, outside dims_mm)' },
      towers_h_mm: { 'default': 300, range: [80, 900], meaning: 'height of the stack tubes (with their base when beside the reader)' },
      stacker: { 'default': false, values: [true, false], meaning: 'accessory: a plate stacker with 2 magazines standing in front of the drawer, outside dims_mm (front drawer only)' },
      stacker_h_mm: { 'default': 430, range: [200, 900], meaning: 'height of the stacker to the top of its magazines' },
      injector: { 'default': 'none', values: ['none', 'top', 'side'], meaning: 'accessory: reagent injector module with 2 bottles, on top of the reader or on the bench at its right, outside dims_mm' },
      monitor_arm: { 'default': 'none', values: ['none', 'left', 'right'], meaning: 'accessory: a monitor on a swing arm fixed to that side, outside dims_mm' }
    },
    parts: ['door', 'drawer', 'stacker (accessory, fixed)', 'stack (the input stack: comes down to the carrier)', 'injector (accessory, fixed)',
      'hatch', 'cdoor (chamber door)', 'phead (chamber head carriage)', 'pblock (chamber tip block)', 'towers (accessory beside the reader)',
      'tstack (stack in the 1st tube)', 'monitor (accessory)', 'top (top_lift upper unit)'],
    colors: ['body', 'body2', 'base', 'inside', 'dark', 'accent', 'metal', 'plate', 'screen', 'glass', 'liquid', 'rubber', 'tip']
  };

  /* a magazine of plates: 4 slim posts, hairline rings at the top and bottom, and a stack in it.
     (x, y, z) = centre of its foot; returns nothing */
  function magazine(p, x, y, z, hgt, nStack, ry) {
    var px = S.w / 2 + 0.006, pz = S.d / 2 + 0.006;
    p.at([x, y, z], ry || 0, function () {
      [-1, 1].forEach(function (a) { [-1, 1].forEach(function (b) {
        p.box(0.006, hgt, 0.006, a * px, 0, b * pz, 'metal', { edge: false });
        p.line([[a * (px + 0.003), 0, b * (pz + 0.003)], [a * (px + 0.003), hgt, b * (pz + 0.003)]], 'soft');
      }); });
      [0.002, hgt].forEach(function (yy) {
        p.line([[-px - 0.003, yy, -pz - 0.003], [px + 0.003, yy, -pz - 0.003], [px + 0.003, yy, pz + 0.003], [-px - 0.003, yy, pz + 0.003]], 'soft', { closed: true });
      });
      if (nStack > 0) TW.stack(p, 0, 0.004, 0, nStack);
    });
  }

  /* palm-sized 2-piece reader: a base with a plate pocket and an upper unit that lifts off and is set down
     beside it */
  function twoPiece(k, f) {
    var w = k.w, d = k.d, h = k.h, mm = TW.mm;
    var hb = TW.clamp(f.split, 0.2, 0.8) * h, hu = h - hb, r = Math.min(mm(f.round_mm), hu * 0.45, d * 0.2);
    var wx = Math.max(0.0015, (w - S.w) / 2), wz = Math.max(0.0015, (d - S.d) / 2), ph = Math.min(S.h, hb - 0.004);
    /* base: floor, and a rim round the pocket */
    k.box(w, hb - ph, d, 0, 0, 0, 'body2');
    k.box(wx, ph, d, -w / 2 + wx / 2, hb - ph, 0, 'body2', { edge: false });
    k.box(wx, ph, d, w / 2 - wx / 2, hb - ph, 0, 'body2', { edge: false });
    k.box(w - 2 * wx + 0.0004, ph, wz, 0, hb - ph, -d / 2 + wz / 2, 'body2', { edge: false });
    k.box(w - 2 * wx + 0.0004, ph, wz, 0, hb - ph, d / 2 - wz / 2, 'body2', { edge: false });
    k.box(w, hb, d, 0, 0, 0, null, { wire: true });
    if (f.plate !== 'none') {
      k.at([0, hb - ph, 0], 0, function () {
        k.box(Math.min(S.w, w - 2 * wx), ph - 0.0005, Math.min(S.d, d - 2 * wz), 0, 0, 0, 'plate', { edge: 'soft' });
        TW.grid(k, Math.min(0.108, w - 0.02), Math.min(0.072, d - 0.012), 0, ph - 0.0005, 0, f.wells >= 384 ? 24 : 12, f.wells >= 384 ? 16 : 8, 'soft');
      });
    }
    /* upper unit: rounded top edges, a short light bar on its front */
    var top = k.part('top', [0, hb, 0]);
    top.ext(TW.rrect(d - 0.002, hu, [r, r, 0, 0], 4), w, 0, 0, -0.001, 'body', { smooth: true });
    if (f.light) TW.statusbar(top, Math.min(0.06, w * 0.4), 0, hu * 0.38, d / 2 - 0.002, { h: Math.max(0.002, Math.min(0.004, hu * 0.12)), t: 0.0015 });
    var up = Math.max(0.04, hu * 1.2), side = w + 0.03;
    return k.done({
      animate: function (t, parts) {
        var u = TW.loop(t);
        var y = TW.key(u, [[0, 0], [0.06, 0], [0.11, up], [0.15, up], [0.21, -hb], [0.48, -hb], [0.54, up], [0.58, up], [0.64, 0], [1, 0]]);
        var x = TW.key(u, [[0, 0], [0.10, 0], [0.16, side], [0.53, side], [0.59, 0], [1, 0]]);
        TW.slide(parts.top, x, y, 0);
      }
    });
  }

  TW.arch.plate_reader = function (spec) {
    var k = TW.begin(spec, 'plate_reader'), f = k.f, w = k.w, d = k.d, H0 = k.h, mm = TW.mm, i;
    if (f.access === 'top_lift') return twoPiece(k, f);
    var nT = TW.clamp(f.towers | 0, 0, 4), topT = nT > 0 && f.towers_at !== 'left' && f.towers_at !== 'right';
    if (topT) { nT = Math.min(nT, Math.floor((w - 0.01) / (S.w + 0.03))); topT = nT > 0; }   /* only as many as the top holds */
    var hT = topT ? TW.clamp(mm(f.towers_h_mm), 0.06, H0 * 0.6) : 0;  /* stack tubes on the top */
    var h = H0 - hT;                                                       /* top of the body */
    var hb = Math.min(mm(f.base_mm), h * 0.15);          /* top of the recessed base */
    var fh = hb > 0.012 ? 0.008 : 0;                      /* feet */
    var Hb = h - hb;                                      /* body height */
    var skin = 0.004;                                     /* depth kept in front of the body for the band and the door */
    var face = f.access === 'drawer' ? f.drawer_face : 'front';
    var sf = face === 'right' ? 1 : face === 'left' ? -1 : 0;               /* side drawer: keep skin on that side too */
    /* with the drawer on a side, the front keeps only what stands on it: 4 mm for a hatch, 2 mm for a band or a
       panel, nothing for a bare front */
    var skinF = !sf ? skin : (f.hatch === 'left' || f.hatch === 'right') ? skin :
      (f.band !== 'none' || (f.face_panel !== 'none' && f.shape !== 'slope') || (f.lower_doors | 0) > 0) ? 0.002 : 0;
    var zb = d / 2 - skinF, D = d - skinF, zc = -skinF / 2;  /* body front face, depth, centre */
    var W = w - (sf ? skin : 0), xc = -sf * skin / 2;                       /* body width and centre */
    /* a chamber needs room for a head over a plate: about 250 mm of height and a plate and a half of width */
    var cham = f.chamber === 'pipettor' && (h - Math.min(mm(f.base_mm), h * 0.15)) * TW.clamp(f.chamber_h, 0.2, 0.7) >= 0.25 && w >= S.w * 1.6;
    var slope = f.shape === 'slope' && !cham;
    var up = slope ? TW.clamp(f.front_h, 0.2, 1) * Hb : Hb;      /* height of the upright front */
    var run = slope ? Math.min(mm(f.slope_run_mm), D * 0.8) : 0;
    var r = slope ? 0 : Math.min(mm(f.round_mm), Hb * 0.25, D * 0.25);
    var rb = slope ? 0 : (f.round_back_mm < 0 ? r : Math.min(mm(f.round_back_mm), Hb * 0.25, D * 0.25));
    var yCh = cham ? hb + Hb * (1 - TW.clamp(f.chamber_h, 0.2, 0.7)) : h;  /* floor of the chamber */
    var upFree = cham ? yCh - hb : up - r;                                  /* upright front free for band, door, panel */

    /* ---- base and body ---- */
    if (hb > 0) {
      if (fh) TW.feet(k, w, D, { h: fh, r: 0.016, inset: 0.045 });
      k.box(w - 0.03, hb - fh, D - 0.03, 0, fh, zc, 'base', { edge: 'soft' });
    }
    if (cham) {
      /* lower body up to the chamber floor, then the shell of the chamber: top, back, 2 sides */
      var wt = Math.min(0.05, W * 0.06), tt = Math.min(0.06, (h - yCh) * 0.18);
      k.box(W, yCh - hb, D, xc, hb, zc, 'body');
      k.ext(TW.rrect(D, tt, [rb, r, 0, 0], 5), W, xc, h - tt, zc, 'body', { smooth: true });
      k.box(W - 2 * wt, h - tt - yCh, 0.02, xc, yCh, zc - D / 2 + 0.01, 'inside', { edge: 'soft' });
      [-1, 1].forEach(function (s) { k.box(wt, h - tt - yCh, D, xc + s * (W / 2 - wt / 2), yCh, zc, 'body', { edge: 'soft' }); });
    } else if (slope) k.ext(TW.hood(D, Hb, up, run), W, xc, hb, zc, 'body');
    else k.ext(TW.rrect(D, Hb, [rb, r, 0, 0], 5), W, xc, hb, zc, 'body', { smooth: true });

    /* ---- the drawer opening: sizes follow the plate ---- */
    var drawerOn = f.access === 'drawer';
    var ph = f.plate === 'deepwell' ? 0.044 : S.h;
    var dw = S.w + 0.030, dh = Math.min(ph + 0.024, upFree - 0.008);   /* door: never taller than the upright front */
    var y0 = TW.clamp(mm(f.drawer_y_mm) - 0.010, hb + 0.004, Math.max(hb + 0.004, hb + upFree - dh - 0.004));   /* door bottom edge */
    var ty = y0 + 0.010;                                                /* carrier top surface */
    var FW = sf ? D : W;                                                /* width of the drawer's face */
    var dxc = TW.clamp(f.drawer_x, -1, 1) * (FW / 2 - dw / 2 - 0.03);

    /* band across the front, 2 mm proud of the body */
    var hasBand = f.band !== 'none', bh = 0, by0 = 0, zband = zb;
    if (hasBand) {
      bh = Math.max(mm(f.band_h_mm), (sf || !drawerOn) ? 0 : dh + 0.014);
      by0 = (sf || !drawerOn) ? TW.clamp(mm(f.drawer_y_mm) - bh / 2, hb, Math.max(hb, hb + upFree - bh)) :
        TW.clamp(y0 - (bh - dh) / 2, hb, Math.max(hb, hb + upFree - bh));
      bh = Math.min(bh, hb + upFree - by0);
      k.box(W, bh, 0.002, xc, by0, zb + 0.001, f.band, { edge: 'soft' });
      zband = zb + 0.002;
      if (f.stripe !== 'none' && by0 + bh + 0.004 < hb + upFree) k.box(W, 0.004, 0.002, xc, by0 + bh, zb + 0.001, f.stripe, { edge: false });
    }

    /* ---- door, mouth, light and drawer, drawn in the frame of the drawer's face ---- */
    var door = null, doorCol = hasBand && !sf ? TW.mix(k.c[f.band] || k.c.dark, '#ffffff', 0.22) : 'body2';
    var tw = S.w + 0.016, td = S.d + 0.020, travel = td + 0.012 + skin;
    var fz = sf ? 0 : zband, fpos = sf ? [sf * (w / 2 - skin), 0, zc] : [0, 0, 0], frot = sf ? sf * Math.PI / 2 : 0;
    if (drawerOn) {
      k.at(fpos, frot, function () {
        var env = sf ? skin : d / 2;                                    /* the envelope, seen from this face */
        var bodyFace = sf ? 0 : zb;
        /* the mouth behind the door: almost black, so the open door shows a slot */
        k.box(dw - 0.006, dh - 0.006, 0.0005, dxc, y0 + 0.003, fz + 0.00025, 'screen', { edge: false });
        if (f.door !== 'none') {
          door = k.part('door', [dxc, y0, env]);
          door.box(dw, dh, sf ? 0.004 : 0.005, 0, 0, sf ? -0.002 : -0.0025, doorCol);
        }
        if (f.light) {
          var lx = dxc + dw / 2 + 0.035;
          if (lx > FW / 2 - 0.03) lx = dxc - dw / 2 - 0.035;
          if (lx > -FW / 2 + 0.03) TW.statusbar(k, 0.026, lx, y0 + dh / 2 - 0.002, fz);      /* no room on either side: no light */
        }
        /* drawer: tray, rails and the plate. Its pivot is the centre of the tray's front edge. */
        var drawer = k.part('drawer', [dxc, ty, bodyFace - 0.006]);
        drawer.box(tw, 0.005, td, 0, -0.005, -td / 2, 'metal', { edge: 'soft' });
        drawer.box(tw, 0.011, 0.004, 0, -0.005, -0.002, 'metal', { edge: false });
        [-1, 1].forEach(function (s) { drawer.box(0.008, 0.006, travel + 0.03, s * (tw / 2 - 0.014), -0.011, -td - (travel + 0.03) / 2 + 0.01, 'metal', { edge: false }); });
        if (f.plate !== 'none') TW.plate(drawer, 0, 0, -td / 2, { tall: f.plate === 'deepwell', lid: f.plate === 'lidded', wells: f.wells });
      });
    } else if (f.light) {
      TW.statusbar(k, 0.03, xc + W / 2 - 0.06, (hasBand ? by0 + bh / 2 : hb + upFree * 0.5) - 0.002, zband);
    }

    /* ---- lower service doors: seams and slim grips under the band ---- */
    var nld = TW.clamp(f.lower_doors | 0, 0, 4), ldTop = (hasBand ? by0 : (drawerOn ? y0 : hb + upFree)) - 0.012;
    if (nld && ldTop - hb > 0.12) {
      var ldw = (W - 0.04) / nld;
      for (i = 0; i < nld; i++) {
        var lx0 = xc - W / 2 + 0.02 + i * ldw;
        k.line([[lx0 + 0.003, hb + 0.01, zb], [lx0 + ldw - 0.003, hb + 0.01, zb], [lx0 + ldw - 0.003, ldTop, zb], [lx0 + 0.003, ldTop, zb]], 'edge', { closed: true });
        k.box(0.01, Math.min(0.12, (ldTop - hb) * 0.3), 0.002, (i % 2 === 0 && i < nld - 1) || nld === 1 ? lx0 + ldw - 0.025 : lx0 + 0.025, ldTop - 0.03 - Math.min(0.12, (ldTop - hb) * 0.3), zb + 0.001, 'metal', { edge: 'soft' });
      }
    }

    /* ---- top: lid outline, only where the real reader has a top lid ---- */
    if (f.lid) {
      var lz0 = zc - D / 2 + Math.max(rb, 0.035), lz1 = zb - Math.max(run, r) - 0.03, lxx = W / 2 - 0.03;
      if (lz1 - lz0 > 0.08) k.line([[xc - lxx, h, lz0], [xc + lxx, h, lz0], [xc + lxx, h, lz1], [xc - lxx, h, lz1]], 'soft', { closed: true });
    }

    /* ---- coloured panel on the upper front ---- */
    var rise = Hb - up, sTilt = 0, sLen = 0, panT = 0;
    if (slope && run > 0 && rise > 0.03) { sLen = Math.sqrt(run * run + rise * rise); sTilt = Math.atan2(run, rise); }
    var fpCol = f.face_panel === 'dark' ? TW.mix(k.c.dark, '#ffffff', 0.34) : f.face_panel;
    var fpY0 = hasBand ? by0 + bh + 0.012 : (drawerOn && !sf ? y0 + dh + 0.016 : hb + 0.02);
    if (f.face_panel !== 'none' && !cham) {
      if (sLen) {
        /* on the slope: a 1.5 mm plate lying on it, inset 6 mm from its ends and 10 mm from the sides */
        panT = 0.0015;
        k.at([xc, hb + up, zb], [-sTilt, 0, 0], function () {
          k.box(W - 0.02, sLen - 0.012, panT, 0, 0.006, panT / 2, fpCol, f.face_panel === 'glass' ? { glass: 0.5, edge: 'soft' } : { edge: 'soft' });
        });
      } else {
        var fpH = TW.clamp(f.face_panel_h, 0.1, 1) * (hb + upFree - 0.012 - fpY0);
        if (fpH > 0.02) k.box(W - 0.03, fpH, 0.002, xc, fpY0, zb + 0.001, fpCol, f.face_panel === 'glass' ? { glass: 0.5, edge: 'soft' } : { edge: 'soft' });
      }
    }

    /* ---- service hatch on the upright front ---- */
    var hatchSide = f.hatch === 'left' ? -1 : f.hatch === 'right' ? 1 : 0, hatchW = 0, hatchH = 0;
    if (hatchSide && !cham) {
      var hm = f.hatch_mm || [170, 120], hy0 = (hasBand ? by0 + bh : (drawerOn && !sf ? y0 + dh : hb)) + 0.02;
      hatchW = Math.min(mm(hm[0]), W * 0.42); hatchH = Math.min(mm(hm[1]), hb + upFree - 0.015 - hy0);
      if (hatchH > 0.04) {
        var hx = xc + hatchSide * (W / 2 - 0.025);                       /* the hinge line, on the outer edge */
        var hcx = hx - hatchSide * hatchW / 2;
        k.box(hatchW - 0.008, hatchH - 0.008, 0.0005, hcx, hy0 + 0.004, zb + 0.00025, 'screen', { edge: false });
        /* 3 module fronts in the hole: solid and without edge lines, so nothing shows through the shut hatch */
        for (i = 0; i < 3; i++) k.box(hatchW - 0.04, hatchH / 3 - 0.016, 0.0005, hcx, hy0 + 0.012 + i * (hatchH - 0.008) / 3, zb + 0.0006, TW.mix(k.c.inside, k.c.screen, 0.45), { edge: false });
        var hatch = k.part('hatch', [hx, hy0, d / 2]);
        hatch.box(hatchW, hatchH, 0.0025, -hatchSide * hatchW / 2, 0, -0.00125, 'body2');
        hatch.box(0.004, Math.min(0.05, hatchH * 0.4), 0.001, -hatchSide * (hatchW - 0.012), hatchH / 2 - Math.min(0.05, hatchH * 0.4) / 2, 0.0005 - 0.001, 'metal', { edge: false });
      } else hatchSide = 0;
    }

    /* ---- touchscreen ---- */
    var sm = f.screen_mm || [150, 95], sw = Math.min(mm(sm[0]), W - 0.08), sh = mm(sm[1]);
    var sx = xc + TW.clamp(f.screen_x, -1, 1) * (W / 2 - sw / 2 - 0.03);
    if (f.screen === 'front' && slope && run > 0 && rise > 0.03) {
      var len = sLen, tilt = sTilt;
      sh = Math.min(sh, len - 0.02);
      var off = (len - sh) / 2;
      TW.screen(k, sw, sh, sx, hb + up + off * Math.cos(tilt) + panT * Math.sin(tilt), zb - off * Math.sin(tilt) + panT * Math.cos(tilt), { tilt: tilt });
    } else if (f.screen === 'front' && !slope) {
      var sy0 = (hasBand ? by0 + bh : y0 + dh) + 0.018;
      sh = Math.min(sh, hb + upFree - sy0 - 0.012);
      if (sh > 0.03) TW.screen(k, sw, sh, sx, sy0, zb);
    } else if (f.screen === 'top' || (f.screen === 'front' && slope)) {
      /* lying on the top: its near edge sits behind the slope or the rounded edge, and it never passes the back */
      sh = Math.min(sh, D - 0.06);
      TW.screen(k, sw, sh, sx, h, Math.max(zc - D / 2 + sh + 0.02, zb - Math.max(run, r) - 0.03), { face: 'top', t: 0.001 });
    }

    /* ---- vents ---- */
    if (f.vents) {
      TW.vent(k, D * 0.26, Hb * 0.22, xc + W / 2, hb + Hb * 0.16, zc - D * 0.24, { face: 'right', n: 6 });
      TW.vent(k, D * 0.26, Hb * 0.22, xc - W / 2, hb + Hb * 0.16, zc - D * 0.24, { face: 'left', n: 6 });
    }

    /* ---- chamber: plate positions on its floor, a head on a carriage, a glazed door ---- */
    var chPos = [], chTop = [], headY = 0, dipCh = 0, cLay = String(f.chamber_layout || 'TPPPP');
    if (cham) {
      var cW = W - 2 * wt, nPos = TW.clamp(cLay.length, 1, 8), cpx = Math.min(S.w + 0.03, (cW - 0.04) / nPos);
      var cz = zc - 0.01, ycf = yCh;
      k.box(cW, 0.004, D - 0.03, xc, ycf, zc - 0.005, 'inside', { edge: 'soft' });
      for (i = 0; i < nPos; i++) {
        var pxp = xc + (i - (nPos - 1) / 2) * cpx, chc = cLay.charAt(i), top = 0;
        k.box(S.w + 0.008, 0.012, S.d + 0.008, pxp, ycf + 0.004, cz, 'metal', { edge: 'soft' });
        if (chc === 'T') top = TW.tiprack(k, pxp, ycf + 0.016, cz, { h: 0.07 });
        else if (chc === 'P') top = TW.plate(k, pxp, ycf + 0.016, cz, { wells: i === Math.floor(nPos / 2) ? 384 : 96 });
        else if (chc === 'D') top = TW.plate(k, pxp, ycf + 0.016, cz, { tall: true });
        else if (chc === 'R') top = TW.trough(k, pxp, ycf + 0.016, cz);
        chPos.push(pxp); chTop.push(ycf + 0.016 + top);
      }
      /* head: a carriage on a rail under the roof, a dark housing, and the tip block that dips */
      var yRail = h - tt - 0.05, maxT = Math.max.apply(null, chTop.concat([ycf + 0.03]));
      k.box(cW - 0.02, 0.03, 0.04, xc, yRail, cz - S.d / 2 - 0.05, 'metal', { edge: 'soft' });
      var head = k.part('phead', [chPos[0], yRail, cz]);
      var hH = Math.max(0.06, Math.min(0.16, (yRail - maxT) * 0.45));
      head.box(0.12, 0.05, S.d + 0.11, 0, -0.01, -0.03, 'body2');
      head.box(0.13, hH, 0.11, 0, -0.01 - hH, 0, 'dark', { edge: 'soft' });
      var blk = head.part('pblock', [0, -0.01 - hH, 0]);
      var bH = 0.04, tipL = 0.045, dense = f.chamber_head === 'block384';
      blk.box(0.125, bH, 0.095, 0, -bH, 0, 'body2');
      var nx = dense ? 24 : 12, nz = dense ? 16 : 8, pitch = dense ? 0.0045 : 0.009, a, b;
      for (a = 0; a < nx; a++) for (b = 0; b < nz; b++) blk.line([[(a - (nx - 1) / 2) * pitch, -bH, (b - (nz - 1) / 2) * pitch], [(a - (nx - 1) / 2) * pitch, -bH - tipL, (b - (nz - 1) / 2) * pitch]], 'soft');
      headY = yRail - 0.01 - hH - bH - tipL;                               /* tip ends at rest */
      dipCh = Math.max(0, Math.min(hH - 0.01, headY - maxT - 0.004));
      /* glazed door over the chamber, hinged on the left */
      var cdw = W - 0.004, cdh = h - tt - yCh - 0.004, fb = 0.02, t = 0.005;
      var cd = k.part('cdoor', [xc - W / 2 + 0.002, yCh + 0.002, d / 2]);
      cd.at([cdw / 2, 0, 0], 0, function () {
        cd.box(cdw - 2 * fb, cdh - 2 * fb, t * 0.5, 0, fb, -t / 2, 'glass', { glass: true, edge: false });
        cd.box(cdw, fb, t, 0, 0, -t / 2, 'body2', { edge: false });
        cd.box(cdw, fb, t, 0, cdh - fb, -t / 2, 'body2', { edge: false });
        [-1, 1].forEach(function (s) { cd.box(fb, cdh - 2 * fb, t, s * (cdw / 2 - fb / 2), fb, -t / 2, 'body2', { edge: false }); });
        cd.box(cdw, cdh, t, 0, 0, -t / 2, null, { wire: true });
        cd.box(fb * 0.5, Math.min(0.22, cdh * 0.35), 0.002, cdw / 2 - fb / 2, cdh / 2 - Math.min(0.22, cdh * 0.35) / 2, -0.001, 'metal', { edge: 'soft' });
      });
    }

    /* ---- stack tubes: on the top (inside dims_mm) or on a base beside the reader (an accessory) ---- */
    var tDrop = 0;
    if (nT) {
      var tStackN = function (hh) { return Math.max(1, Math.floor(hh * 0.55 / S.h)); };
      if (topT) {
        var tpx = S.w + 0.03, tz = zc - 0.02;
        for (i = 0; i < nT; i++) {
          var tx = xc + (i - (nT - 1) / 2) * tpx;
          k.box(S.w + 0.03, 0.012, S.d + 0.03, tx, h, tz, 'body2', { edge: 'soft' });
          magazine(k, tx, h + 0.012, tz, hT - 0.012, i ? tStackN(hT) : 0);
        }
        var ts = k.part('tstack', [xc - (nT - 1) / 2 * tpx, h + 0.016, tz]);
        TW.stack(ts, 0, 0, 0, tStackN(hT));
        tDrop = 0.012;
      } else {
        /* a slim module of tubes standing front to back on the bench at a side */
        var sd = f.towers_at === 'left' ? -1 : 1, tH = Math.max(mm(f.towers_h_mm), 0.2), bw = S.w + 0.04;
        var tb = Math.min(0.12, tH * 0.3), tzp = S.d + 0.03;
        /* fuller stacks than on the top: the reader body hides the lower half of the tubes in the usual view */
        tStackN = function (hh) { return Math.max(1, Math.floor(hh * 0.8 / S.h)); };
        var tw2 = k.part('towers', [sd * (w / 2 + 0.008 + bw / 2), 0, zc], { accessory: true });
        tw2.box(bw, tb, nT * tzp + 0.02, 0, 0, 0, 'body', { edge: true });
        TW.statusbar(tw2, 0.026, 0, tb - 0.03, (nT * tzp + 0.02) / 2);
        for (i = 0; i < nT; i++) magazine(tw2, 0, tb, (i - (nT - 1) / 2) * tzp, tH - tb, i ? tStackN(tH - tb) : 0);
        var ts2 = tw2.part('tstack', [0, tb + 0.004, -(nT - 1) / 2 * tzp]);
        TW.stack(ts2, 0, 0, 0, tStackN(tH - tb));
        tDrop = 0.03;
      }
    }

    /* ---- accessory: monitor on a swing arm at a side ---- */
    if (f.monitor_arm === 'left' || f.monitor_arm === 'right') {
      var ms = f.monitor_arm === 'left' ? -1 : 1, my = Math.min(h * 0.72, 1.3);
      var mon = k.part('monitor', [ms * w / 2, my, zc + D * 0.25], { accessory: true });
      mon.box(0.04, 0.12, 0.04, ms * 0.02, -0.06, 0, 'body2', { edge: 'soft' });
      mon.box(0.24, 0.03, 0.03, ms * 0.14, 0, 0.01, 'metal', { edge: 'soft' });
      mon.box(0.05, 0.08, 0.03, ms * 0.25, 0.03, 0.03, 'metal', { edge: false });
      TW.screen(mon, 0.44, 0.27, ms * 0.25, 0.05, 0.045, { bezel: 'body2', t: 0.012 });
    }

    /* ---- accessory: stacker in front of the drawer, outside the published size. The carrier slides out under
       magazine 1, and the input stack comes down to it. ---- */
    var stackDrop = 0;
    if (f.stacker && drawerOn && !sf) {
      var st = k.part('stacker', [dxc, 0, d / 2 + 0.004], { accessory: true });
      var zo = 0.002 + td / 2;                               /* where the plate stops, seen from the stacker */
      var sW = 0.31, sD = td + 0.012, sX = 0.082;            /* the base spans both magazines */
      var yb = Math.max(0.006, ty - 0.014), yt = ty + ph + 0.022, top2 = Math.max(mm(f.stacker_h_mm), yt + 0.12);
      var px = S.w / 2 + 0.006, pz = S.d / 2 + 0.006;
      st.box(sW, yb, sD, sX, 0, zo, 'body2', { edge: 'soft' });
      if (yb > 0.04) TW.statusbar(st, 0.03, sX + sW / 2 - 0.035, yb - 0.028, zo + sD / 2);
      [0, 0.164].forEach(function (mx, j) {
        var th = top2 - yb;
        /* magazine: 4 slim posts from the base to the top, a hairline ring at the top and where the stack rests */
        [-1, 1].forEach(function (a) { [-1, 1].forEach(function (b) {
          st.box(0.006, th, 0.006, mx + a * px, yb, zo + b * pz, 'metal', { edge: false });
          st.line([[mx + a * (px + 0.003), yb, zo + b * (pz + 0.003)], [mx + a * (px + 0.003), top2, zo + b * (pz + 0.003)]], 'soft');
        }); });
        [top2, yt].forEach(function (y) {
          st.line([[mx - px - 0.003, y, zo - pz - 0.003], [mx + px + 0.003, y, zo - pz - 0.003], [mx + px + 0.003, y, zo + pz + 0.003], [mx - px - 0.003, y, zo + pz + 0.003]], 'soft', { closed: true });
        });
        if (j) TW.stack(st, mx, yt, zo, Math.max(1, Math.floor((top2 - yt) * 0.3 / S.h)));
      });
      /* the input stack is its own part: it is lowered onto the carrier while the drawer is out */
      var lift = st.part('stack', [0, yt, zo]);
      TW.stack(lift, 0, 0, 0, Math.max(1, Math.floor((top2 - yt) * 0.66 / S.h)));
      stackDrop = Math.max(0, yt - (ty + (f.plate === 'none' ? 0 : ph)) - 0.002);
    }

    /* ---- accessory: injector module with 2 syringes behind a window, and 2 bottles on a tray beside it ---- */
    if (f.injector !== 'none') {
      var onTop = f.injector === 'top', iw = onTop ? Math.min(0.17, W * 0.46) : 0.18, ih = 0.15, id = 0.16, br = 0.027, bg = 0.02;
      var inj = k.part('injector', onTop ? [xc - W / 2 + iw / 2 + 0.03, h, zc - D / 2 + id / 2 + 0.04] : [w / 2 + iw / 2 + 0.03 + (sf > 0 ? travel : 0), 0, d / 2 - id / 2 - 0.06], { accessory: true });
      inj.box(iw, ih, id, 0, 0, 0, 'body2');
      inj.box(iw - 0.03, ih * 0.6, 0.001, 0, ih * 0.2, id / 2 + 0.0005, 'inside', { edge: 'soft' });
      [-1, 1].forEach(function (s) {
        inj.cyl(0.008, ih * 0.40, s * 0.032, ih * 0.32, id / 2 + 0.011, 'glass', { glass: 0.4, seg: 8 });
        inj.cyl(0.010, 0.012, s * 0.032, ih * 0.32 - 0.012, id / 2 + 0.011, 'metal', { seg: 8, edge: false });
      });
      if (onTop) {
        /* bottles on a low tray to the right of the module, clear of it, side by side */
        var tx0 = iw / 2 + bg, tw3 = 4 * br + 3 * 0.008;
        inj.box(tw3, 0.006, 2 * br + 0.016, tx0 + tw3 / 2, 0, 0.01, 'body2', { edge: 'soft' });
        TW.bottle(inj, br, 0.12, tx0 + 0.008 + br, 0.006, 0.01);
        TW.bottle(inj, br, 0.12, tx0 + 0.016 + 3 * br, 0.006, 0.01, { fill: 0.35 });
      } else {
        TW.bottle(inj, br, 0.12, -0.042, ih, -0.02); TW.bottle(inj, br, 0.12, 0.042, ih, -0.02, { fill: 0.35 });
      }
    }

    /* ---- motion: the door opens, then the drawer comes out with the plate; then the reverse ---- */
    var dirX = sf, dirZ = sf ? 0 : 1;
    return k.done({
      animate: function (t, parts) {
        var o = TW.open(t), a = TW.smooth(TW.seg(o, 0, 0.3)), b = TW.smooth(TW.seg(o, 0.22, 1)), u = TW.loop(t);
        if (parts.door) {
          if (f.door === 'slide') TW.slide(parts.door, 0, a * (dh + 0.004), 0);
          else TW.turn(parts.door, a * 1.52, 0, 0);
        }
        if (parts.drawer) TW.slide(parts.drawer, dirX * b * travel, 0, dirZ * b * travel);
        /* with the drawer fully out, the input stack comes down to the carrier and goes back up */
        if (parts.stack) TW.slide(parts.stack, 0, -TW.win(u, 0.27, 0.32, 0.38, 0.43) * stackDrop, 0);
        if (parts.tstack) TW.slide(parts.tstack, 0, -TW.win(u, 0.26, 0.31, 0.40, 0.45) * tDrop, 0);
        /* hinged on its outer edge: a right hatch (panel toward -x) swings out with +a, a left one with -a */
        if (parts.hatch) TW.turn(parts.hatch, 0, hatchSide * TW.smooth(TW.seg(o, 0.1, 0.7)) * 1.62, 0);
        if (parts.cdoor) TW.turn(parts.cdoor, 0, -TW.smooth(TW.seg(o, 0, 0.6)) * 1.75, 0);
        if (parts.phead) {
          /* the head picks tips at position 0, then visits a source and the read plate; it dips at each */
          var n = chPos.length, pB = Math.min(n - 1, 1), pC = Math.min(n - 1, Math.floor(n / 2));
          var x = TW.key(u, [[0, 0], [0.62, 0], [0.68, chPos[pB] - chPos[0]], [0.76, chPos[pB] - chPos[0]], [0.82, chPos[pC] - chPos[0]], [0.90, chPos[pC] - chPos[0]], [0.97, 0], [1, 0]]);
          TW.slide(parts.phead, x, 0, 0);
          var dp = TW.win(u, 0.03, 0.06, 0.10, 0.13) + TW.win(u, 0.69, 0.71, 0.73, 0.75) + TW.win(u, 0.83, 0.85, 0.87, 0.89);
          TW.slide(parts.pblock, 0, -dp * dipCh, 0);
        }
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('plate_reader'); } }

/* ---- plate_station ---- */
try {
/* arch/plate_station.js - archetype: a single-plate station.
   1 plate (or 1 tube rack) comes in, 1 thing is done to it, it goes out: heat sealers, seal peelers, labelers,
   delidders, cappers and decappers, rack barcode readers, plate orienters.
   3 bodies cover them: 'box' (a closed box with a front slot and a drawer, or a nest on its top), 'bay' (a C-shaped
   frame with an open bay under an overhang, the head hanging over the nest) and 'flat' (a low scanner with a glass
   window and a lid). A drawing only: it shows what the station looks like and how it moves. */
(function (TW) {
  'use strict';
  var S = TW.SBS;
  var HEADS = ['seal', 'peel', 'label', 'decap', 'delid', 'scan', 'orient', 'none'];
  var LABS = ['plate', 'deepwell', 'pcr', 'rack', 'none'];

  TW.doc.plate_station = {
    title: 'Single-plate station',
    describes: 'Stations that take 1 plate or 1 tube rack and do 1 thing to it: heat sealers (Agilent PlateLoc, ' +
      'Azenta a4S, Thermo ALPS 3000 and 5000, Porvair Ultra-Seal, Kbiosystems KUBE, Bio-Rad PX1), seal peelers ' +
      '(Azenta XPeel), plate labelers and printers (Agilent Microplate Labeler), delidders (HighRes LidValet), ' +
      'cappers and decappers (Azenta IntelliXcap, Hamilton LabElite DeCapper), rack barcode readers (Ziath DataPaq, ' +
      'Ziath Mirage, Azenta VisionMate) and plate orienters or rotators.',
    features: {
      body: { 'default': 'box', values: ['box', 'bay', 'flat'], meaning: 'box = closed box (front slot with a drawer, or a nest on the top); bay = C-shaped frame with an open bay under an overhang, the head hanging over the nest; flat = low scanner with a glass window on the top. A box with a nest and a seal, peel, decap or scan head is drawn as a bay' },
      shape: { 'default': 'round', values: ['round', 'slope', 'square'], meaning: 'top front edge: rounded, leaning back like a hood (box only), or square' },
      round_mm: { 'default': 12, range: [0, 60], meaning: 'shape = round: radius of the top front and top back edges' },
      front_h: { 'default': 0.55, range: [0.2, 1], meaning: 'shape = slope: height of the upright part of the front, as a fraction of the body height' },
      slope_run_mm: { 'default': 80, range: [0, 300], meaning: 'shape = slope: how far the top edge is set back from the front' },
      base_mm: { 'default': 16, range: [0, 60], meaning: 'height of the recessed base, feet included' },
      feet: { 'default': true, values: [true, false], meaning: 'small feet under the base' },
      head: { 'default': 'seal', values: HEADS, meaning: 'what the station does: seal = heated platen; peel = roller that strips the seal from front to back; label = turntable nest and a label pad that presses on 2 sides; decap = block of 96 spindles that lifts the caps off a tube rack and puts them back; delid = 2 posts that lift the lid; scan = bar that sweeps under a glass window; orient = nest that turns 90 degrees; none = no head' },
      stage: { 'default': 'drawer', values: ['drawer', 'nest'], meaning: 'drawer = a carrier that slides out of the front (box: through a slot; bay: out of the bay); nest = fixed nest (box: on the top; bay: on the bay floor; flat: on the glass)' },
      stage_x: { 'default': 0, range: [-1, 1], meaning: 'position of the drawer or nest across the front: -1 = far left, 0 = centre, 1 = far right' },
      stage_y_mm: { 'default': 70, range: [20, 400], meaning: 'box with a drawer: height of the carrier above the bench' },
      door: { 'default': 'slide', values: ['slide', 'flap', 'none'], meaning: 'box with a drawer: the door over the slot slides up, drops forward on a bottom hinge, or there is an open slot' },
      band: { 'default': 'dark', values: ['none', 'dark', 'accent', 'body2'], meaning: 'colour key of the horizontal band on the front: around the slot (box), on the front of the overhang (bay), along the front (flat)' },
      band_h_mm: { 'default': 50, range: [10, 300], meaning: 'height of that band' },
      labware: { 'default': 'plate', values: LABS, meaning: 'what the station holds: plate, deepwell, pcr (skirted PCR plate), rack (96 tube rack; always used with head = decap), none' },
      wells: { 'default': 96, values: [96, 384, 1536], meaning: 'well grid drawn on plates' },
      roll: { 'default': true, values: [true, false], meaning: 'a roll of foil, tape or labels that turns while the head works' },
      roll_at: { 'default': 'back', values: ['back', 'left', 'right'], meaning: 'back = lying across a pocket at the top rear; left, right = standing on that side face' },
      roll_mm: { 'default': 90, range: [40, 240], meaning: 'roll diameter' },
      roll_w_mm: { 'default': 140, range: [20, 200], meaning: 'roll width along its axle (foil for sealers is a little wider than a plate; tape and labels are narrow)' },
      takeup: { 'default': false, values: [true, false], meaning: 'side rolls: a smaller take-up roll for the spent tape or liner, in front of the supply roll' },
      cover: { 'default': 'none', values: ['none', 'lid', 'shield'], meaning: 'lid = top lid hinged at the back (over the roll pocket of a box or bay, over the whole top of a flat body); shield = translucent front shield over the bay that lifts on its top edge' },
      cover_glass: { 'default': true, values: [true, false], meaning: 'cover = lid: translucent (true) or opaque body2 (false)' },
      floor_mm: { 'default': 90, range: [20, 500], meaning: 'bay: height of the bay floor above the bench' },
      bay_h: { 'default': 0.62, range: [0.25, 0.9], meaning: 'bay: height of the opening as a fraction of the height above the floor' },
      bay_d: { 'default': 0.7, range: [0.3, 0.9], meaning: 'bay: depth of the opening as a fraction of the depth' },
      bay_sides: { 'default': 'glass', values: ['closed', 'glass', 'open'], meaning: 'bay: what closes the left and right of the opening' },
      lever: { 'default': false, values: [true, false], meaning: 'manual press lever on the right side that pulls down while the head works' },
      screen: { 'default': 'none', values: ['none', 'front', 'top'], meaning: 'small display: on the front (on the slope for shape = slope, on the overhang for a bay) or lying on the top' },
      screen_x: { 'default': 0.5, range: [-1, 1], meaning: 'screen position across the width' },
      screen_mm: { 'default': [90, 55], meaning: 'screen width and height in mm' },
      light: { 'default': true, values: [true, false], meaning: 'status light on the front' },
      vents: { 'default': true, values: [true, false], meaning: 'hairline vent slots on the sides' }
    },
    parts: ['drawer', 'door', 'cover', 'roll', 'takeup', 'lever', 'nest', 'head', 'roller', 'foil', 'caps', 'pad'],
    colors: ['body', 'body2', 'base', 'inside', 'dark', 'accent', 'glass', 'metal', 'plate', 'screen', 'rubber']
  };

  function arc(pts, cx, cy, r, a0, a1, n) {
    for (var i = 0; i <= n; i++) { var a = a0 + (a1 - a0) * i / n; pts.push([cx + r * Math.cos(a), cy + r * Math.sin(a)]); }
  }

  /* hairline outline of a side profile extruded from x0 to x1 (for shapes drawn with edge: false): the profile at
     both ends, and a line along x at every sharp joint (the same 35 degree rule as ext with smooth). keep(i) can
     drop the line along x at vertex i. */
  function outline(p, prof, x0, x1, y0, keep) {
    var n = prof.length, i, a, b, c, ux, uy, vx, vy, l1, l2, ends = [x0, x1];
    ends.forEach(function (x) { p.line(prof.map(function (q) { return [x, y0 + q[1], q[0]]; }), 'edge', { closed: true }); });
    for (i = 0; i < n; i++) {
      a = prof[(i + n - 1) % n]; b = prof[i]; c = prof[(i + 1) % n];
      ux = b[0] - a[0]; uy = b[1] - a[1]; vx = c[0] - b[0]; vy = c[1] - b[1];
      l1 = Math.sqrt(ux * ux + uy * uy) || 1; l2 = Math.sqrt(vx * vx + vy * vy) || 1;
      if ((ux * vx + uy * vy) / (l1 * l2) < Math.cos(35 * Math.PI / 180) && (!keep || keep(i))) p.line([[x0, y0 + b[1], b[0]], [x1, y0 + b[1], b[0]]], 'edge');
    }
  }

  /* height of a piece of labware */
  function labHeight(kind) {
    if (kind === 'plate') return S.h;
    if (kind === 'deepwell') return 0.044;
    if (kind === 'pcr') return 0.016;
    if (kind === 'rack') return 0.044;
    return 0;
  }
  /* 1 piece of labware with its bottom centre at (x, y, z). caps = draw the tube caps (racks) */
  function labware(p, kind, x, y, z, o) {
    o = o || {};
    if (kind === 'plate') return TW.plate(p, x, y, z, { wells: o.wells });
    if (kind === 'deepwell') return TW.plate(p, x, y, z, { tall: true, wells: 96 });
    if (kind === 'pcr') {
      p.box(S.w, 0.004, S.d, x, y, z, 'plate', { edge: 'soft' });
      p.box(S.w - 0.012, 0.012, S.d - 0.008, x, y + 0.004, z, 'plate', { edge: 'soft' });
      TW.grid(p, 0.108, 0.072, x, y + 0.016, z, 12, 8, 'soft');
      return 0.016;
    }
    if (kind === 'rack') {
      p.box(S.w, 0.032, S.d, x, y, z, o.rack || 'body2', { edge: 'soft' });
      p.box(S.w - 0.008, 0.012, S.d - 0.008, x, y + 0.032, z, 'glass', { glass: 0.3, edge: 'soft' });
      if (!o.caps) TW.grid(p, 0.108, 0.072, x, y + 0.044, z, 12, 8, 'soft');
      return 0.044;
    }
    return 0;
  }

  /* a roll lying along x, centred on the part pivot. Spoke lines on both end faces show it turning. */
  function roll(p, r, wid, col) {
    p.cyl(r, wid, -wid / 2, 0, 0, col, { axis: 'x', seg: 20, outline: 2 });
    p.cyl(r * 0.32, wid + 0.006, -wid / 2 - 0.003, 0, 0, 'dark', { axis: 'x', seg: 10, edge: false });
    [-1, 1].forEach(function (s) {
      var xx = s * (wid / 2 + 0.0008), i, a;
      for (i = 0; i < 3; i++) {
        a = i * Math.PI * 2 / 3 + 0.4;
        p.line([[xx, Math.sin(a) * r * 0.34, Math.cos(a) * r * 0.34], [xx, Math.sin(a) * r * 0.9, Math.cos(a) * r * 0.9]], 'soft');
      }
    });
  }

  /* a hood over the roll pocket: top, front and 2 sides, hinged along its back bottom edge (the pivot).
     A glass hood gets a slim body2 frame round its front (the bottom rail is the grip), so it does not vanish when
     shut; the panes stop at the frame, so no glass face lies on a frame face. */
  function hood(k, x, y, z, w, h, d, glass) {
    var p = k.part('cover', [x, y, z]), t = 0.003;
    if (!glass) {
      p.box(w, t, d, 0, h - t, d / 2, 'body2');
      p.box(w, h - t, t, 0, 0, d - t / 2, 'body2');
      [-1, 1].forEach(function (s) { p.box(t, h - t, d - t, s * (w / 2 - t / 2), 0, (d - t) / 2, 'body2', { edge: 'soft' }); });
      return p;
    }
    var fb = TW.clamp(h * 0.12, 0.004, 0.007), g = { glass: 0.26 };
    p.box(w, t, d - fb, 0, h - t, (d - fb) / 2, 'glass', g);                                    /* top pane */
    p.box(w - 2 * fb, h - 2 * fb, t, 0, fb, d - t / 2, 'glass', { glass: 0.26, edge: false });  /* front pane */
    [-1, 1].forEach(function (s) { p.box(t, h - t, d - fb, s * (w / 2 - t / 2), 0, (d - fb) / 2, 'glass', { glass: 0.26, edge: 'soft' }); });
    p.box(w, fb, fb, 0, h - fb, d - fb / 2, 'body2', { edge: true });                           /* top rail */
    p.box(w, fb, fb, 0, 0, d - fb / 2, 'body2', { edge: true });                                /* bottom rail: the grip */
    [-1, 1].forEach(function (s) { p.box(fb, h - 2 * fb, fb, s * (w / 2 - fb / 2), fb, d - fb / 2, 'body2', { edge: 'soft' }); });
    return p;
  }

  /* hairline outline of a side profile extruded from x0 to x1 (for shapes drawn with edge: false): the profile at
     both ends, and a line along x at every sharp joint (the same 35 degree rule as ext with smooth). keep(i) can
     drop the line along x at vertex i. */
  function outline(p, prof, x0, x1, y0, keep) {
    var n = prof.length, i, a, b, c, ux, uy, vx, vy, l1, l2, ends = [x0, x1];
    ends.forEach(function (x) { p.line(prof.map(function (q) { return [x, y0 + q[1], q[0]]; }), 'edge', { closed: true }); });
    for (i = 0; i < n; i++) {
      a = prof[(i + n - 1) % n]; b = prof[i]; c = prof[(i + 1) % n];
      ux = b[0] - a[0]; uy = b[1] - a[1]; vx = c[0] - b[0]; vy = c[1] - b[1];
      l1 = Math.sqrt(ux * ux + uy * uy) || 1; l2 = Math.sqrt(vx * vx + vy * vy) || 1;
      if ((ux * vx + uy * vy) / (l1 * l2) < Math.cos(35 * Math.PI / 180) && (!keep || keep(i))) p.line([[x0, y0 + b[1], b[0]], [x1, y0 + b[1], b[0]]], 'edge');
    }
  }

  /* height of a piece of labware */
  function labHeight(kind) {
    if (kind === 'plate') return S.h;
    if (kind === 'deepwell') return 0.044;
    if (kind === 'pcr') return 0.016;
    if (kind === 'rack') return 0.044;
    return 0;
  }
  /* 1 piece of labware with its bottom centre at (x, y, z). caps = draw the tube caps (racks) */
  function labware(p, kind, x, y, z, o) {
    o = o || {};
    if (kind === 'plate') return TW.plate(p, x, y, z, { wells: o.wells });
    if (kind === 'deepwell') return TW.plate(p, x, y, z, { tall: true, wells: 96 });
    if (kind === 'pcr') {
      p.box(S.w, 0.004, S.d, x, y, z, 'plate', { edge: 'soft' });
      p.box(S.w - 0.012, 0.012, S.d - 0.008, x, y + 0.004, z, 'plate', { edge: 'soft' });
      TW.grid(p, 0.108, 0.072, x, y + 0.016, z, 12, 8, 'soft');
      return 0.016;
    }
    if (kind === 'rack') {
      p.box(S.w, 0.032, S.d, x, y, z, o.rack || 'body2', { edge: 'soft' });
      p.box(S.w - 0.008, 0.012, S.d - 0.008, x, y + 0.032, z, 'glass', { glass: 0.3, edge: 'soft' });
      if (!o.caps) TW.grid(p, 0.108, 0.072, x, y + 0.044, z, 12, 8, 'soft');
      return 0.044;
    }
    return 0;
  }

  /* a roll lying along x, centred on the part pivot. Spoke lines on both end faces show it turning. */
  function roll(p, r, wid, col) {
    p.cyl(r, wid, -wid / 2, 0, 0, col, { axis: 'x', seg: 20, outline: 2 });
    p.cyl(r * 0.32, wid + 0.006, -wid / 2 - 0.003, 0, 0, 'dark', { axis: 'x', seg: 10, edge: false });
    [-1, 1].forEach(function (s) {
      var xx = s * (wid / 2 + 0.0008), i, a;
      for (i = 0; i < 3; i++) {
        a = i * Math.PI * 2 / 3 + 0.4;
        p.line([[xx, Math.sin(a) * r * 0.34, Math.cos(a) * r * 0.34], [xx, Math.sin(a) * r * 0.9, Math.cos(a) * r * 0.9]], 'soft');
      }
    });
  }

  /* a hood over the roll pocket: top, front and 2 sides, hinged along its back bottom edge (the pivot).
     A glass hood gets a slim body2 frame along its front edges (the grip), so it does not vanish when shut. */
  function hood(k, x, y, z, w, h, d, glass) {
    var p = k.part('cover', [x, y, z]), o = glass ? { glass: 0.26 } : {}, c = glass ? 'glass' : 'body2', t = 0.003;
    p.box(w, t, d, 0, h - t, d / 2, c, o);
    p.box(w, h - t, t, 0, 0, d - t / 2, c, o);
    [-1, 1].forEach(function (s) { p.box(t, h - t, d - t, s * (w / 2 - t / 2), 0, (d - t) / 2, c, glass ? { glass: 0.26, edge: 'soft' } : { edge: 'soft' }); });
    if (glass) {
      var fb = Math.min(0.007, h * 0.12);
      p.box(w, fb, fb, 0, h - fb, d - fb / 2, 'body2', { edge: true });                 /* top front rail */
      p.box(w, fb, fb, 0, 0, d - fb / 2, 'body2', { edge: true });                      /* bottom front rail: the grip */
      [-1, 1].forEach(function (s) { p.box(fb, h - 2 * fb, fb, s * (w / 2 - fb / 2), fb, d - fb / 2, 'body2', { edge: false }); });
    }
    return p;
  }

  TW.arch.plate_station = function (spec) {
    var k = TW.begin(spec, 'plate_station'), f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, cl = TW.clamp;
    var head = HEADS.indexOf(f.head) >= 0 ? f.head : 'none';
    var body = (f.body === 'bay' || f.body === 'flat') ? f.body : 'box';
    var stage = f.stage === 'nest' ? 'nest' : 'drawer';
    if (body === 'flat') stage = 'nest';
    if (body === 'box' && stage === 'nest' && /^(seal|decap|peel|scan)$/.test(head)) body = 'bay';
    var labk = LABS.indexOf(f.labware) >= 0 ? f.labware : 'plate';
    if (head === 'decap') labk = 'rack';
    var labH = labHeight(labk), capH = head === 'decap' ? 0.008 : 0, lidH = head === 'delid' ? 0.006 : 0;
    var hb = cl(mm(f.base_mm), 0, h * 0.15), fh = (f.feet && hb > 0.012) ? 0.008 : 0;
    /* a footprint that cannot hold a plate, or a bay too low for its head: fall back to something that fits */
    if (w < S.w + 0.04 || d < S.d + 0.06 || h - hb < 0.04 + labH) { head = 'none'; labk = 'none'; labH = 0; capH = 0; lidH = 0; body = 'box'; stage = 'nest'; }
    if (body === 'bay' && h - hb < labH + capH + 0.14) { body = 'box'; stage = 'drawer'; if (head === 'decap') { head = 'none'; labk = 'plate'; labH = S.h; capH = 0; } }
    var cover = (f.cover === 'lid' || f.cover === 'shield') ? f.cover : 'none';
    if (cover === 'shield' && body !== 'bay') cover = 'none';
    var rollOn = !!f.roll, rollAt = (f.roll_at === 'left' || f.roll_at === 'right') ? f.roll_at : 'back';
    var rr = cl(mm(f.roll_mm) / 2, 0.02, 0.12), rwid = cl(mm(f.roll_w_mm), 0.02, 0.2);
    var rollCol = head === 'seal' ? 'metal' : head === 'label' ? 'plate' : 'body2';
    var bandOn = f.band !== 'none';
    var nestCol = TW.mix(k.c.dark, '#ffffff', 0.42);       /* nests: a mid grey, never a big dark slab */

    /* ---- side modules eat into the width: a roll on a side face, a lever on the right ---- */
    var x0 = -w / 2, x1 = w / 2, sideRoll = rollOn && rollAt !== 'back', lever = !!f.lever;
    if (sideRoll) { rwid = Math.min(rwid, 0.08); if (rollAt === 'left') x0 += rwid + 0.007; else x1 -= rwid + 0.007; }
    if (lever) x1 -= 0.024;
    if (x1 - x0 < Math.min(w, S.w + 0.06)) { x0 = -w / 2; x1 = w / 2; sideRoll = false; lever = false; }
    var W = x1 - x0, xc = (x0 + x1) / 2;
    var sx = xc + cl(f.stage_x, -1, 1) * Math.max(0, W / 2 - S.w / 2 - 0.035);

    /* ---- what the bodies hand on to the heads ---- */
    var site = null;          /* {x, y, z}: bottom centre of the labware at rest, world coordinates */
    var ceil = null;          /* underside of the overhang over the site (bay) */
    var drawer = null, travel = 0, door = null, doorH = 0, shield = null, lid = null, nestPart = null;
    var frontZ = d / 2, topY = h, screenSpot = null, lightSpot = null;
    var Hb = h - hb, i, j, colD = 0;

    if (fh) k.at([xc, 0, 0], 0, function () { TW.feet(k, W - 0.01, d - 0.01, { h: fh, r: 0.012, inset: 0.03 }); });
    if (hb > 0) k.box(W - 0.02, hb - fh, d - 0.02, xc, fh, 0, 'base', { edge: 'soft' });

    if (body === 'box') {
      /* -------------------------------------------------------------- box */
      var skin = (stage === 'drawer' || bandOn) ? 0.004 : (f.light ? 0.0015 : 0), zb = d / 2 - skin, D = d - skin, zc = -skin / 2;
      var onTop = (stage === 'nest' && (labk !== 'none' || head !== 'none')) ? 0.008 + labH + lidH + (lidH ? 0.001 : 0) : 0;            /* nest and labware standing on the top */
      var Ht = Hb - onTop;
      var slope = f.shape === 'slope', square = f.shape === 'square';
      var up = slope ? cl(f.front_h, 0.2, 1) * Ht : Ht;
      var run = slope ? Math.min(mm(f.slope_run_mm), D * 0.6) : 0;
      var r = (slope || square) ? 0 : Math.min(mm(f.round_mm), Ht * 0.25, D * 0.2);
      var rd = 0, rh = 0;
      if (rollOn && rollAt === 'back') {
        rr = Math.min(rr, Ht * 0.28, D * 0.16);
        rh = 2 * rr + 0.014; rd = 2 * rr + 0.05;
        if (rd > D - run - r - 0.08) { rd = 0; rh = 0; rollOn = false; }
      }
      var prof = [[-D / 2, 0], [D / 2, 0]];
      if (slope && run > 0 && up < Ht) { prof.push([D / 2, up]); prof.push([D / 2 - run, Ht]); }
      else if (r > 0) arc(prof, D / 2 - r, Ht - r, r, 0, Math.PI / 2, 5);
      else prof.push([D / 2, Ht]);
      if (rd > 0) {
        prof.push([-D / 2 + rd, Ht]); prof.push([-D / 2 + rd, Ht - rh]);
        if (r > 0) arc(prof, -D / 2 + Math.min(r, 0.01), Ht - rh - Math.min(r, 0.01), Math.min(r, 0.01), Math.PI / 2, Math.PI, 3);
        else prof.push([-D / 2, Ht - rh]);
      } else if (r > 0) arc(prof, -D / 2 + r, Ht - r, r, Math.PI / 2, Math.PI, 5);
      else prof.push([-D / 2, Ht]);
      k.ext(prof, W, xc, hb, zc, 'body', { smooth: true });
      frontZ = zb; topY = hb + Ht;

      /* the roll in its pocket at the top rear, and the lid over it */
      if (rd > 0) {
        var pz = zc - D / 2 + rd / 2, py = hb + Ht - rh;
        var rw = Math.min(rwid, W - 0.05);
        k.box(W - 0.02, 0.001, rd - 0.012, xc, py, pz + 0.004, 'inside', { edge: false });
        [-1, 1].forEach(function (s) { k.box(0.01, rr + 0.004, 0.02, xc + s * (rw / 2 + 0.008), py, pz, 'body2', { edge: false }); });
        var rp = k.part('roll', [xc, py + rr + 0.006, pz]);
        roll(rp, rr, rw, rollCol);
        if (cover === 'lid') lid = hood(k, xc, py, zc - D / 2, W - 0.006, rh, rd - 0.003, f.cover_glass);
      }

      if (stage === 'drawer') {
        /* slot, door and drawer on the front: sizes follow the labware */
        var dw = S.w + 0.03, dh = Math.min(labH + 0.026, up - r - 0.01);
        var y0 = cl(mm(f.stage_y_mm) - 0.012, hb + 0.006, Math.max(hb + 0.006, hb + up - r - dh - 0.006));
        var ty = y0 + 0.012, zband = zb, bh = 0, by0 = 0;
        if (bandOn) {
          bh = Math.max(mm(f.band_h_mm), dh + 0.014);
          by0 = cl(y0 - (bh - dh) / 2, hb, Math.max(hb, hb + up - r - bh));
          bh = Math.min(bh, hb + up - r - by0);
          k.box(W, bh, 0.002, xc, by0, zb + 0.001, f.band, { edge: 'soft' });
          zband = zb + 0.002;
        }
        k.box(dw - 0.006, dh - 0.006, 0.0005, sx, y0 + 0.003, zband + 0.00025, 'screen', { edge: false });
        var doorCol = bandOn ? TW.mix(k.c[f.band] || k.c.dark, '#ffffff', 0.22) : 'body2';
        if (f.door !== 'none') {
          door = k.part('door', [sx, y0, d / 2]);
          door.box(dw, dh, 0.004, 0, 0, -0.002, doorCol);
          doorH = dh;
        }
        var tw = S.w + 0.016, td = S.d + 0.02;
        travel = td + 0.012 + skin;
        drawer = k.part('drawer', [sx, ty, zb - 0.006]);
        drawer.box(tw, 0.005, td, 0, -0.005, -td / 2, 'metal', { edge: 'soft' });
        drawer.box(tw, 0.011, 0.004, 0, -0.005, -0.002, 'metal', { edge: false });
        [-1, 1].forEach(function (s) { drawer.box(0.008, 0.006, travel + 0.03, s * (tw / 2 - 0.014), -0.011, -td - (travel + 0.03) / 2 + 0.01, 'metal', { edge: false }); });
        labware(drawer, labk, 0, 0, -td / 2, { wells: f.wells });
        lightSpot = { x: sx + dw / 2 + 0.03, y: y0 + dh / 2 - 0.002, z: zband, alt: sx - dw / 2 - 0.03 };
        screenSpot = { y0: Math.max(bandOn ? by0 + bh : y0 + dh, f.door === 'slide' ? y0 + 2 * dh + 0.006 : 0) + 0.014, y1: hb + up - r - 0.012, z: zb, slope: slope && run > 0 && up < Ht, up: up, run: run, Ht: Ht };
      } else {
        /* nest on the top, behind the rounded edge */
        var ytop = hb + Ht;
        var zn = cl(zb - Math.max(run, r) - S.d / 2 - 0.03, zc - D / 2 + rd + S.d / 2 + 0.02, zb - S.d / 2 - 0.01);
        if (bandOn) k.box(W, Math.min(mm(f.band_h_mm), Ht * 0.3), 0.002, xc, hb + Ht * 0.35, zb + 0.001, f.band, { edge: 'soft' });
        if (head === 'orient' || head === 'label') {
          nestPart = k.part('nest', [sx, ytop, zn]);
          nestPart.cyl(0.05, 0.003, 0, 0, 0, 'metal', { seg: 20, edge: 'soft' });
          nestPart.box(S.w + 0.012, 0.005, S.d + 0.012, 0, 0.003, 0, nestCol, { edge: 'soft' });
          labware(nestPart, labk, 0, 0.008, 0, { wells: f.wells });
        } else if (labk !== 'none' || head !== 'none') {
          k.box(S.w + 0.016, 0.008, S.d + 0.016, sx, ytop, zn, nestCol, { edge: 'soft' });
          labware(k, labk, sx, ytop + 0.008, zn, { wells: f.wells });
        }
        site = { x: sx, y: ytop + 0.008, z: zn };
        lightSpot = { x: xc + W / 2 - 0.05, y: hb + Ht * 0.35 + Math.min(mm(f.band_h_mm), Ht * 0.3) / 2 - 0.002, z: zb + (bandOn ? 0.002 : 0), alt: null };
        screenSpot = { y0: hb + Ht * 0.35 + (bandOn ? Math.min(mm(f.band_h_mm), Ht * 0.3) : 0) + 0.014, y1: hb + up - r - 0.012, z: zb, slope: slope && run > 0 && up < Ht, up: up, run: run, Ht: Ht };
      }
      if (f.vents) {
        TW.vent(k, D * 0.26, Ht * 0.22, x1, hb + Ht * 0.18, zc - D * 0.22, { face: 'right', n: 5 });
        TW.vent(k, D * 0.26, Ht * 0.22, x0, hb + Ht * 0.18, zc - D * 0.22, { face: 'left', n: 5 });
      }
      if (f.screen === 'front' && screenSpot) {
        var sm = f.screen_mm || [90, 55], sw = Math.min(mm(sm[0]), W - 0.04), sh = mm(sm[1]);
        var scx = xc + cl(f.screen_x, -1, 1) * Math.max(0, W / 2 - sw / 2 - 0.02);
        if (screenSpot.slope) {
          var rise = screenSpot.Ht - screenSpot.up, len = Math.sqrt(run * run + rise * rise), tilt = Math.atan2(run, rise);
          sh = Math.min(sh, len - 0.02);
          var off = (len - sh) / 2;
          if (sh > 0.02) TW.screen(k, sw, sh, scx, hb + up + off * Math.cos(tilt), zb - off * Math.sin(tilt), { tilt: tilt });
        } else {
          sh = Math.min(sh, screenSpot.y1 - screenSpot.y0);
          if (sh > 0.025) TW.screen(k, sw, sh, scx, screenSpot.y0, zb);
        }
      } else if (f.screen === 'top') {
        var smt = f.screen_mm || [90, 55], swt = Math.min(mm(smt[0]), W - 0.04), sht = Math.min(mm(smt[1]), D * 0.3);
        var sxt = xc + cl(f.screen_x, -1, 1) * Math.max(0, W / 2 - swt / 2 - 0.02);
        if (stage !== 'nest' || Math.abs(sxt - sx) > S.w / 2 + swt / 2) TW.screen(k, swt, sht, sxt, hb + Ht, zb - Math.max(run, r) - 0.015, { face: 'top', t: 0.001 });
      }
    } else if (body === 'bay') {
      /* -------------------------------------------------------------- bay: base, back column, overhang */
      var Db = d, Hh = Hb;
      var yf = cl(mm(f.floor_mm) - hb, 0.02, Hh * 0.5);
      var bayD = cl(f.bay_d, 0.3, 0.9) * Db, zcol = Db / 2 - bayD;
      colD = Db - bayD;
      var yt = yf + cl(f.bay_h, 0.25, 0.9) * (Hh - yf);
      yt = Math.min(yt, Hh - 0.04);
      var zft = cover === 'shield' ? Db / 2 - 0.008 : Db / 2 - 0.0035;  /* room for the shield, or for the band and the light */
      var rb = f.shape === 'round' ? Math.min(mm(f.round_mm), (Hh - yt) * 0.4, bayD * 0.2) : 0;
      var rdb = 0, rhb = 0;
      if (rollOn && rollAt === 'back') {
        rr = Math.min(rr, (Hh - yt) * 0.4, (Db - bayD) * 0.4);
        rhb = 2 * rr + 0.014; rdb = 2 * rr + 0.05;
        if (rhb > Hh - yt - 0.02 || rdb > Db - 0.1) { rdb = 0; rhb = 0; rollOn = false; }
      }
      var pb = [[-Db / 2, 0], [Db / 2, 0], [Db / 2, yf], [zcol, yf], [zcol, yt], [zft, yt]];
      if (rb > 0) arc(pb, zft - rb, Hh - rb, rb, 0, Math.PI / 2, 5); else pb.push([zft, Hh]);
      if (rdb > 0) { pb.push([-Db / 2 + rdb, Hh]); pb.push([-Db / 2 + rdb, Hh - rhb]); pb.push([-Db / 2, Hh - rhb]); }
      else if (rb > 0) arc(pb, -Db / 2 + rb, Hh - rb, rb, Math.PI / 2, Math.PI, 5);
      else pb.push([-Db / 2, Hh]);
      /* closed side walls: 2 slabs with the OUTER profile form the side faces, and the C body stops 1 mm inside
         them, so none of its bay faces ends on an outer face (that shows as a stray line). Both are drawn without
         edges; the outline of the outer shape is drawn as hairlines. */
      var closedSides = f.bay_sides === 'closed';
      k.ext(pb, closedSides ? W - 0.002 : W, xc, hb, 0, 'body', closedSides ? { smooth: true, edge: false } : { smooth: true });
      var po = [[-Db / 2, 0], [Db / 2, 0], [Db / 2, yf], [zft, yf]].concat(pb.slice(6));      /* the outer shape */
      if (closedSides) outline(k, po, x0, x1, hb, function (i) { return i !== 3; });
      var yF = hb + yf, yT = hb + yt;
      ceil = yT; frontZ = Db / 2; topY = h;

      /* the inside of the bay, a shade darker */
      var st = 0.012;
      k.box(W - 2 * st, 0.001, Db / 2 - zcol - 0.012, xc, yF, (zcol + Db / 2 - 0.012) / 2, 'inside', { edge: false });
      k.box(W - 2 * st, yt - yf - 0.001, 0.001, xc, yF, zcol + 0.0005, 'inside', { edge: false });
      k.box(W - 2 * st, 0.001, zft - zcol, xc, yT - 0.001, (zcol + zft) / 2, 'inside', { edge: false });
      [-1, 1].forEach(function (s) {
        var xs = s < 0 ? x0 : x1, prf = [[zcol, yf], [zft, yf], [zft, yt], [zcol, yt]];
        if (closedSides) {
          var xi = xs - s * st;
          k.ext(po, st, xs - s * st / 2, hb, 0, 'body', { smooth: true, edge: false });
          k.line([[xi, yF, zft], [xi, yT, zft]], 'edge');                                   /* inner front edge of the wall */
          k.line([[xi, yF, zft], [xi, yF, zcol], [xi, yT, zcol], [xi, yT, zft]], 'soft');   /* wall meets floor, back and ceiling */
        }
        else if (f.bay_sides === 'glass') k.ext(prf, 0.004, xs - s * 0.002, hb, 0, 'glass', { glass: true });
      });
      if (closedSides) [[zcol, yF], [zcol, yT], [zft, yT]].forEach(function (c) { k.line([[x0 + st, c[1], c[0]], [x1 - st, c[1], c[0]]], 'edge'); });

      if (rdb > 0) {
        var pzb = -Db / 2 + rdb / 2, pyb = hb + Hh - rhb, rwb = Math.min(rwid, W - 0.05);
        k.box(W - 0.02, 0.001, rdb - 0.012, xc, pyb, pzb, 'inside', { edge: false });
        var rpb = k.part('roll', [xc, pyb + rr + 0.006, pzb]);
        roll(rpb, rr, rwb, rollCol);
        if (cover === 'lid') lid = hood(k, xc, pyb, -Db / 2, W - 0.006, rhb, rdb - 0.003, f.cover_glass);
      }

      /* the site: centre of the bay, a little back */
      var zs = cl((zcol + zft) / 2 - 0.01, zcol + S.d / 2 + 0.02, zft - S.d / 2 - 0.015);
      var floorTop = yF + 0.001;
      if (stage === 'drawer') {
        /* a carrier on 2 rails that slides out of the bay with the labware */
        travel = (Db / 2 - zs) + S.d / 2 + 0.03;
        [-1, 1].forEach(function (s) { k.box(0.006, 0.004, bayD - 0.03, sx + s * (S.w / 2 - 0.01), floorTop, (zcol + Db / 2) / 2, 'metal', { edge: false }); });
        drawer = k.part('drawer', [sx, floorTop + 0.004, zs]);
        drawer.box(S.w + 0.014, 0.006, S.d + 0.014, 0, 0, 0, 'metal', { edge: 'soft' });
        drawer.box(S.w + 0.014, 0.012, 0.004, 0, 0, S.d / 2 + 0.005, 'metal', { edge: false });
        if (head !== 'label' && head !== 'orient') labware(drawer, labk, 0, 0.006, 0, { wells: f.wells, caps: head === 'decap' });
        site = { x: sx, y: floorTop + 0.01, z: zs };
      } else if (head === 'label' || head === 'orient') {
        site = { x: sx, y: floorTop + 0.008, z: zs };
      } else {
        k.box(S.w + 0.016, 0.008, S.d + 0.016, sx, floorTop, zs, nestCol, { edge: 'soft' });
        labware(k, labk, sx, floorTop + 0.008, zs, { wells: f.wells, caps: head === 'decap' });
        site = { x: sx, y: floorTop + 0.008, z: zs };
      }
      if (head === 'label' || head === 'orient') {
        nestPart = (drawer || k).part('nest', drawer ? [0, 0.006, 0] : [sx, floorTop, zs]);
        nestPart.cyl(0.05, 0.003, 0, 0, 0, 'metal', { seg: 20, edge: 'soft' });
        nestPart.box(S.w + 0.012, 0.005, S.d + 0.012, 0, 0.003, 0, nestCol, { edge: 'soft' });
        labware(nestPart, labk, 0, 0.008, 0, { wells: f.wells });
        if (drawer) site = { x: sx, y: floorTop + 0.018, z: zs };
      }

      /* shield over the bay */
      if (cover === 'shield') {
        var shH = yt - yf - 0.002;
        /* a clear pane in a slim body2 frame, hinged on its top edge; the grip is the bottom rail */
        var shW = W - 0.004, shT = 0.005, shF = Math.min(0.014, shH * 0.08);
        shield = k.part('cover', [xc, yT, Db / 2 - shT]);
        shield.box(shW - 2 * shF + 0.002, shH - 2 * shF + 0.002, shT * 0.5, 0, -shH + shF - 0.001, shT / 2, 'glass', { glass: 0.24, edge: false });
        shield.box(shW, shF, shT, 0, -shF, shT / 2, 'body2', { edge: false });
        shield.box(shW, shF * 1.6, shT, 0, -shH, shT / 2, 'body2', { edge: false });
        [-1, 1].forEach(function (s) { shield.box(shF, shH - 2.6 * shF + 0.002, shT, s * (shW / 2 - shF / 2), -shH + shF * 1.6 - 0.001, shT / 2, 'body2', { edge: false }); });
        shield.box(shW, shH, shT, 0, -shH, shT / 2, null, { wire: true });
        shield.line([[-shW / 2 + shF, -shF, shT], [shW / 2 - shF, -shF, shT], [shW / 2 - shF, -shH + 1.6 * shF, shT], [-shW / 2 + shF, -shH + 1.6 * shF, shT]], 'soft', { closed: true });
      }
      /* front of the overhang: band, light, screen */
      var oh = Hh - yt, ozf = zft;
      var bh2 = bandOn ? Math.min(mm(f.band_h_mm), oh - rb - 0.012) : 0, by2 = yT + (oh - rb - bh2) / 2;
      if (bh2 > 0.004) k.box(W - 0.02, bh2, 0.002, xc, by2, ozf + 0.001, f.band, { edge: 'soft' });
      lightSpot = { x: xc + W / 2 - 0.045, y: bh2 > 0.004 ? by2 + bh2 / 2 - 0.002 : yT + oh * 0.4, z: ozf + (bh2 > 0.004 ? 0.002 : 0), alt: null };
      if (f.band === 'accent' && bh2 > 0.004 && bh2 < 0.02) lightSpot = null;     /* a thin accent stripe is the light: no 2nd accent mark on it */
      if (f.screen === 'front') {
        var smb = f.screen_mm || [90, 55], swb = Math.min(mm(smb[0]), W * 0.5), shb = Math.min(mm(smb[1]), oh - rb - 0.02);
        var sxb = xc + cl(f.screen_x, -1, 1) * Math.max(0, W / 2 - swb / 2 - 0.02);
        if (shb > 0.025) TW.screen(k, swb, shb, sxb, yT + (oh - rb - shb) / 2, ozf + (bh2 > 0.004 ? 0.0001 : 0));
      } else if (f.screen === 'top') {
        var smb2 = f.screen_mm || [90, 55], swb2 = Math.min(mm(smb2[0]), W - 0.04), shb2 = Math.min(mm(smb2[1]), bayD * 0.5);
        TW.screen(k, swb2, shb2, xc + cl(f.screen_x, -1, 1) * Math.max(0, W / 2 - swb2 / 2 - 0.02), h, ozf - rb - 0.015, { face: 'top', t: 0.001 });
      }
      if (f.vents) TW.vent(k, (Db - bayD) * 0.5, (Hh - yf) * 0.3, x1, yF + (Hh - yf) * 0.15, zcol - (Db - bayD) * 0.45, { face: 'right', n: 5 });
    } else {
      /* -------------------------------------------------------------- flat scanner */
      var lidOn = cover === 'lid';
      var lh2 = lidOn ? labH + capH + 0.014 : 0;
      var Hf = Hb - lh2 - (lidOn ? 0 : labH);
      Hf = Math.max(Hf, 0.03);
      var wd = Math.min(0.022, Hf * 0.4);
      var ww = Math.min(S.w + 0.05, W - 0.03), wdp = Math.min(S.d + 0.05, d - 0.04);
      var zw = cl(d / 2 - wdp / 2 - 0.035, -d / 2 + wdp / 2 + 0.015, d / 2 - wdp / 2 - 0.015);
      var xw = sx, yH = hb + Hf;
      var xa = xw - ww / 2, xb = xw + ww / 2, za = zw - wdp / 2, zb2 = zw + wdp / 2;
      var dF = d - 0.0035, zF = -0.00175, fz1 = d / 2 - 0.0035;     /* body front 3.5 mm inside, for the band and the light */
      k.box(W, Hf - wd, dF, xc, hb, zF, 'body', { edge: false });
      if (xa > x0 + 0.001) k.box(xa - x0, wd, dF, (x0 + xa) / 2, yH - wd, zF, 'body', { edge: false });
      if (xb < x1 - 0.001) k.box(x1 - xb, wd, dF, (xb + x1) / 2, yH - wd, zF, 'body', { edge: false });
      /* the pieces behind and in front of the window run 1 mm into the side pieces: no hairline cracks at the joints */
      var xl = Math.max(x0, xa - 0.001), xr = Math.min(x1, xb + 0.001);
      k.box(xr - xl, wd, za + d / 2, (xl + xr) / 2, yH - wd, (za - d / 2) / 2, 'body', { edge: false });
      k.box(xr - xl, wd, fz1 - zb2, (xl + xr) / 2, yH - wd, (zb2 + fz1) / 2, 'body', { edge: false });
      k.box(W, Hf, dF, xc, hb, zF, null, { wire: true });
      k.line([[xa, yH, za], [xb, yH, za], [xb, yH, zb2], [xa, yH, zb2]], 'edge', { closed: true });
      k.box(ww - 0.002, 0.001, wdp - 0.002, xw, yH - wd, zw, 'screen', { edge: false });
      k.box(ww, 0.003, wdp, xw, yH - 0.004, zw, 'glass', { glass: 0.22 });
      labware(k, labk, xw, yH, zw, { wells: f.wells, rack: 'body2' });
      site = { x: xw, y: yH, z: zw };
      if (head === 'scan') {
        var bar = k.part('head', [xw, yH - wd + 0.001, za + 0.012]);
        bar.box(ww - 0.012, wd - 0.008, 0.014, 0, 0, 0, 'metal', { edge: 'soft' });
        bar.box(ww - 0.03, 0.002, 0.003, 0, wd - 0.008, 0.002, 'accent', { edge: false });
        bar.userData = { travel: wdp - 0.024 };
        site.scan = wdp - 0.024;
      }
      if (lidOn) {
        lid = k.part('cover', [xc, yH, -d / 2]);
        if (f.cover_glass) lid.box(W, lh2, d - 0.002, 0, 0, d / 2 - 0.001, 'glass', { glass: 0.3 });
        else {
          lid.box(W, lh2, d - 0.002, 0, 0, d / 2 - 0.001, 'body2');
          TW.statusbar(lid, Math.min(0.05, W * 0.2), 0, lh2 * 0.5 - 0.002, d - 0.002, { t: 0.001 });
        }
      }
      frontZ = d / 2; topY = yH;
      var bhf = Math.min(mm(f.band_h_mm), (Hf - wd) * 0.5);
      if (bandOn) k.box(W - 0.01, bhf, 0.002, xc, hb + (Hf - wd) * 0.25, d / 2 - 0.0025, f.band, { edge: 'soft' });
      lightSpot = { x: xc + W / 2 - 0.04, y: bandOn ? hb + (Hf - wd) * 0.25 + bhf / 2 - 0.002 : hb + (Hf - wd) * 0.5, z: bandOn ? d / 2 - 0.0015 : fz1, alt: null };
      if (f.screen === 'top') {
        var smf = f.screen_mm || [90, 55], swf = Math.min(mm(smf[0]), (x1 - xb) - 0.03), shf = Math.min(mm(smf[1]), d * 0.5);
        if (swf > 0.03 && !lidOn) TW.screen(k, swf, shf, (xb + x1) / 2, yH, zw + shf / 2, { face: 'top', t: 0.001 });
      }
      if (f.vents) TW.vent(k, d * 0.3, (Hf - wd) * 0.5, x1, hb + (Hf - wd) * 0.2, -d * 0.15, { face: 'right', n: 3 });
    }

    if (f.light && lightSpot) {
      var lx = lightSpot.x;
      if (lx > x1 - 0.025 && lightSpot.alt !== null) lx = lightSpot.alt;
      if (lx < x1 - 0.02 && lx > x0 + 0.02) TW.statusbar(k, 0.022, lx, lightSpot.y, lightSpot.z);
    }

    /* ---- rolls on a side face ---- */
    var rollPart = null, takePart = null;
    if (rollOn && sideRoll) {
      var sgn = rollAt === 'left' ? -1 : 1, face = rollAt === 'left' ? x0 : x1;
      var rcx = face + sgn * (0.004 + rwid / 2);
      rr = Math.min(rr, (h - hb) * 0.3, d * 0.22);
      var ry = cl(hb + (h - hb) * 0.62, hb + rr + 0.012, h - rr - 0.012);
      var rz = cl(-d * 0.14, -d / 2 + rr + 0.02, d / 2 - rr - 0.02);
      if (body === 'bay' && colD >= 2 * rr + 0.04) rz = -d / 2 + colD / 2;
      k.cyl(0.006, 0.004, face, ry, rz, 'metal', { axis: 'x', seg: 8, edge: false });
      rollPart = k.part('roll', [rcx, ry, rz]);
      roll(rollPart, rr, rwid, rollCol);
      if (f.takeup) {
        var rt = rr * 0.55, tz = Math.min(rz + rr + rt + 0.02, d / 2 - rt - 0.015), ty2 = cl(ry - rr * 0.35, hb + rt + 0.012, h - rt - 0.012);
        takePart = k.part('takeup', [rcx, ty2, tz]);
        roll(takePart, rt, rwid * 0.8, 'body2');
        k.line([[rcx, ry - rr, rz], [rcx, ty2 - rt, tz]], 'soft');
      }
    }

    /* ---- lever on the right side ---- */
    if (lever) {
      var lz = -d / 2 + d * 0.22, ly = hb + (h - hb) * 0.82, la = Math.min(d * 0.62, d / 2 - lz - 0.02);
      k.cyl(0.012, 0.006, x1, ly, lz, 'dark', { axis: 'x', seg: 12, edge: false });
      var lv = k.part('lever', [x1 + 0.012, ly, lz]);
      lv.box(0.01, 0.014, la - 0.012, 0, -0.007, (la - 0.012) / 2, 'metal', { edge: 'soft' });   /* ends inside the knob: no shared face */
      lv.box(0.024, 0.024, 0.04, 0, -0.012, la - 0.02, 'dark', { edge: 'soft' });
    }

    /* ---- heads ---- */
    var hp = {};     /* numbers the animation needs */
    if (site && head !== 'none') {
      var sy = site.y, sz = site.z, sxx = site.x;
      var labTop = sy + labH;
      if (head === 'seal' && ceil !== null) {
        var tv = cl((ceil - 0.038 - labTop) / 2, 0.004, 0.05);
        var pl = labTop + 0.001 + tv;
        var fb = pl + 0.012 + 0.004;
        k.box(S.w * 0.9, ceil - fb, S.d * 0.8, sxx, fb, sz, 'body2', { edge: 'soft' });
        var hs = k.part('head', [sxx, pl, sz]);
        hs.box(S.w + 0.012, 0.012, S.d + 0.012, 0, 0, 0, 'dark', { edge: 'soft' });
        [-1, 1].forEach(function (s) { hs.box(0.008, tv + 0.02, 0.008, s * S.w * 0.3, 0.012, 0, 'metal', { edge: false }); });
        hp.drop = tv;
      } else if (head === 'decap' && ceil !== null) {
        var capTop = labTop + capH;
        var tvd = cl((ceil - capTop - 0.073) / 2, 0.006, 0.06);
        var tip = capTop + 0.001 + tvd, hm = 0.044;
        var fbd = tip + hm + 0.004;
        k.box(S.w + 0.03, ceil - fbd, S.d + 0.02, sxx, fbd, sz, 'body2', { edge: 'soft' });
        var hd = k.part('head', [sxx, tip, sz]);
        hd.box(S.w + 0.008, 0.004, S.d + 0.008, 0, 0.01, 0, 'metal', { edge: 'soft' });
        hd.box(S.w + 0.008, 0.03, S.d + 0.008, 0, 0.014, 0, 'body', { edge: 'soft' });
        [-1, 1].forEach(function (s) { [-1, 1].forEach(function (t2) { hd.box(0.008, tvd + 0.024, 0.008, s * S.w * 0.35, hm, t2 * S.d * 0.3, 'metal', { edge: false }); }); });
        for (i = 0; i < 12; i++) for (j = 0; j < 8; j++) hd.line([[(i - 5.5) * 0.009, 0, (j - 3.5) * 0.009], [(i - 5.5) * 0.009, 0.01, (j - 3.5) * 0.009]], 'edge');
        var capCol = TW.mix(k.c.dark, '#ffffff', 0.38);
        var cp = (drawer || k).part('caps', drawer ? [0, 0.006 + labH, 0] : [sxx, labTop, sz]);
        for (i = 0; i < 12; i++) for (j = 0; j < 8; j++) cp.box(0.0072, capH, 0.0072, (i - 5.5) * 0.009, 0, (j - 3.5) * 0.009, capCol, { edge: false });
        cp.box(0.108, capH, 0.072, 0, 0, 0, null, { wire: true, edge: 'soft' });
        hp.drop = tvd;
      } else if (head === 'peel' && ceil !== null) {
        var dr = cl((ceil - 0.03 - labTop) * 0.45, 0.008, 0.02);
        var car = k.part('head', [sxx, ceil, sz + S.d / 2 - 0.015]);
        car.box(S.w + 0.03, 0.028, 0.05, 0, -0.028, 0, 'body2', { edge: 'soft' });
        car.box(S.w + 0.03, 0.004, 0.05, 0, -0.032, 0, 'dark', { edge: false });
        var rl = car.part('roller', [0, labTop + dr - ceil, 0.006]);
        rl.cyl(0.007, S.w + 0.006, -(S.w + 0.006) / 2, 0.008, 0, 'dark', { axis: 'x', seg: 10, edge: 'soft' });
        var ph2 = Math.max(0.01, ceil - labTop - dr - 0.012);
        [-1, 1].forEach(function (s) { rl.box(0.006, ph2, 0.024, s * (S.w / 2 + 0.006), 0.008, 0, 'metal', { edge: false }); });
        rl.line([[-(S.w / 2), 0.015, 0], [S.w / 2, 0.015, 0]], 'soft');
        var fo = drawer ? drawer.part('foil', [0, 0.006 + labH, -S.d / 2 + 0.002]) : k.part('foil', [sxx, labTop, sz - S.d / 2 + 0.002]);
        fo.box(S.w - 0.006, 0.0012, S.d - 0.004, 0, 0, (S.d - 0.004) / 2, 'metal', { edge: 'soft' });
        hp.drop = dr; hp.run = S.d - 0.03;
      } else if (head === 'label' && (x1 - 0.015) - (sxx + S.w / 2 + 0.018) >= 0.069) {
        /* applicator on the right of the nest: a post with a pad on a short arm */
        var px = sxx + S.w / 2 + 0.018;
        var room = (x1 - 0.015) - px;
        var postW = cl(room - 0.024, 0.045, 0.06);
        var postX = px + 0.024 + postW / 2;
        var py0 = (drawer ? site.y - 0.01 : sy - 0.008), pyT = labTop + 0.035;
        if (ceil !== null) pyT = Math.min(pyT, ceil - 0.005);
        k.box(postW, pyT - py0, 0.05, postX, py0, sz, 'body2', { edge: 'soft' });
        var pad = k.part('pad', [px, sy + 0.002, sz]);
        pad.box(0.006, Math.max(0.012, labH + 0.006), 0.05, 0.003, 0, 0, 'dark', { edge: 'soft' });
        pad.box(0.06, 0.008, 0.012, 0.036, Math.max(0.004, labH * 0.5 - 0.002), 0, 'metal', { edge: false });
        hp.tap1 = 0.0175; hp.tap2 = 0.0175 + (S.w - S.d) / 2;
      } else if (head === 'delid') {
        var lift = cl(ceil !== null ? ceil - labTop - lidH - 0.012 : 0.05, 0.01, 0.06);
        var dl = drawer ? drawer.part('head', [0, 0.006, 0]) : k.part('head', [sxx, sy, sz]);
        dl.box(S.w + 0.002, lidH, S.d + 0.002, 0, labH - 0.002, 0, 'glass', { glass: 0.35 });
        [-1, 1].forEach(function (s) {
          dl.box(0.008, labH + lidH + 0.001 + (drawer ? 0.006 : lift), 0.03, s * (S.w / 2 + 0.008), drawer ? -0.006 : -lift, 0, 'metal', { edge: 'soft' });   /* on a drawer the posts never reach below the tray */
          dl.box(0.012, 0.003, 0.03, s * (S.w / 2 + 0.004), labH - 0.002 + lidH - 0.002, 0, 'dark', { edge: false });
          (drawer || k).box(0.016, 0.006, 0.04, (drawer ? 0 : sxx) + s * (S.w / 2 + 0.008), (drawer ? 0.006 : sy) - 0.006, drawer ? 0 : sz, 'body2', { edge: false });
        });
        hp.lift = lift;
      } else if (head === 'scan' && ceil !== null) {
        var cam = k.part('head', [sxx - S.w / 2 + 0.02, ceil, sz]);
        cam.box(0.04, 0.03, S.d, 0, -0.03, 0, 'body2', { edge: 'soft' });
        cam.box(0.02, 0.003, S.d - 0.02, 0, -0.033, 0, 'screen', { edge: false });
        hp.run = S.w - 0.04;
      } else if (head === 'scan' && site.scan) {
        hp.run = site.scan;
      }
    }

    /* ---- motion ---- */
    var gated = !!drawer || cover === 'shield' || (body === 'flat' && cover === 'lid');
    var P0 = gated ? 0.66 : 0.07, P1 = gated ? 0.97 : 0.56;
    return k.done({
      animate: function (t, parts) {
        var u = TW.loop(t), o = TW.open(t), q = TW.seg(u, P0, P1), a, b, sm = TW.smooth;
        a = sm(TW.seg(o, 0, 0.35)); b = sm(TW.seg(o, 0.25, 1));
        if (parts.cover) {
          if (parts.cover === (shield && shield.group)) TW.turn(parts.cover, -a * 1.45, 0, 0);     /* an awning, its face toward the camera */
          else TW.turn(parts.cover, -a * (body === 'flat' ? 1.2 : 0.9), 0, 0);
        }
        if (parts.door) {
          if (f.door === 'flap') TW.turn(parts.door, a * 1.52, 0, 0);
          /* slide: the shutter steps 12 mm back into the body (deep enough that its hairlines do not show through the face), then rises inside it (never across the skin) */
          else TW.slide(parts.door, 0, sm(TW.seg(a, 0.3, 1)) * (doorH + 0.004), -sm(TW.seg(a, 0, 0.3)) * 0.012);
        }
        if (parts.drawer) TW.slide(parts.drawer, 0, 0, (shield || door || lid ? b : sm(TW.seg(o, 0, 1))) * travel);
        /* the roll feeds while the head works: 2 turns, which is the rest pose again */
        var spin = 4 * Math.PI * sm(TW.seg(q, 0.05, 0.95));
        if (parts.roll) TW.turn(parts.roll, rollAt === 'back' ? -spin : spin, 0, 0);
        if (parts.takeup) TW.turn(parts.takeup, spin, 0, 0);
        if (parts.lever) TW.turn(parts.lever, TW.win(q, 0.15, 0.35, 0.65, 0.85) * 0.55, 0, 0);
        if (head === 'seal' && parts.head) TW.slide(parts.head, 0, -TW.win(q, 0.2, 0.35, 0.65, 0.8) * hp.drop, 0);
        if (head === 'decap' && parts.head) {
          /* down, grip, up with the caps; down again, release, up */
          var hy = TW.key(q, [[0, 0], [0.12, -1], [0.24, -1], [0.4, 0], [0.56, 0], [0.7, -1], [0.82, -1], [0.97, 0], [1, 0]]) * hp.drop;
          TW.slide(parts.head, 0, hy, 0);
          if (q > 0.18 && q < 0.76) TW.slide(parts.caps, 0, hy + hp.drop, 0);
        }
        if (head === 'peel' && parts.head) {
          var down = TW.win(q, 0.04, 0.14, 0.62, 0.7), back = TW.key(q, [[0, 0], [0.14, 0], [0.62, 1], [0.7, 1], [0.86, 0], [1, 0]]);
          TW.slide(parts.head, 0, 0, -back * hp.run);
          TW.slide(parts.roller, 0, -down * hp.drop, 0);
          var left = q < 0.7 ? 1 - TW.key(q, [[0, 0], [0.14, 0], [0.62, 1], [0.7, 1]]) : sm(TW.seg(q, 0.86, 0.99));
          parts.foil.scale.z = Math.max(0.02, left);
        }
        if (head === 'label') {
          var rot = TW.key(q, [[0, 0], [0.28, 0], [0.42, 1], [0.8, 1], [0.94, 0], [1, 0]]);
          if (parts.nest) TW.turn(parts.nest, 0, rot * Math.PI / 2, 0);
          if (parts.pad) TW.slide(parts.pad, -(TW.win(q, 0.06, 0.13, 0.17, 0.24) * hp.tap1 + TW.win(q, 0.48, 0.56, 0.62, 0.7) * hp.tap2), 0, 0);
        }
        if (head === 'orient' && parts.nest) TW.turn(parts.nest, 0, TW.win(q, 0.1, 0.4, 0.6, 0.9) * Math.PI / 2, 0);
        if (head === 'delid' && parts.head) TW.slide(parts.head, 0, TW.win(q, 0.1, 0.3, 0.7, 0.9) * hp.lift, 0);
        if (head === 'scan' && parts.head) {
          var sweep = TW.key(q, [[0, 0], [0.1, 0], [0.55, 1], [0.95, 0], [1, 0]]);
          if (body === 'flat') TW.slide(parts.head, 0, 0, sweep * hp.run);
          else TW.slide(parts.head, sweep * hp.run, 0, 0);
        }
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('plate_station'); } }

/* ---- reagent_dispenser ---- */
try {
/* arch/reagent_dispenser.js - bulk and non-contact reagent dispensers and plate washers.
   A plate carrier travels under a fixed head: a tubing cassette, a row of micro valves, a washer manifold,
   microfluidic chips, or a non-contact (digital) head. 5 builds:
     low    = a low body with a pump block at one side; the nozzle bar reaches over the plate path (Multidrop Combi)
     tunnel = a low front deck and a taller rear housing; the head reaches out of the housing over the carrier
              (washers and washer dispensers: 405 TS, EL406, MultiFlo FX, BlueWasher-like boxes)
     frame  = a base with an open frame and glass panels; a gantry carries a valve head over a fixed plate (Certus Flex)
     hood   = a body with a rear housing and a translucent lid over an x-z stage (I.DOT, D300e)
     arm    = a small base with a rear tower and an arm that holds the head over an x-z stage (Mantis, Tempest)
   A drawing only: it shows what the instrument looks like and how it moves, on a fixed loop. */
(function (TW) {
  'use strict';
  var S = TW.SBS;

  TW.doc.reagent_dispenser = {
    title: 'Reagent dispenser or plate washer',
    describes: 'Bulk, valve and non-contact dispensers and plate washers whose plate carrier moves under a fixed head: ' +
      'Thermo Multidrop Combi, Agilent BioTek MultiFlo FX, EL406 and 405 TS, Formulatrix Mantis and Tempest, ' +
      'Gyger Certus Flex, Dispendix I.DOT, Tecan D300e, BlueCatBio BlueWasher.',
    features: {
      body: { 'default': 'tunnel', values: ['low', 'tunnel', 'frame', 'hood', 'arm'], meaning: 'low = low body with a pump block at one side (Combi); tunnel = low front deck and a taller rear housing the head reaches out of (washers, MultiFlo); frame = open frame with glass panels and a gantry (Certus Flex); hood = rear housing and a translucent lid over the stage (I.DOT, D300e); arm = rear tower with an arm over the stage (Mantis)' },
      head: { 'default': 'washer', values: ['cassette', 'valves', 'washer', 'chips', 'digital'], meaning: 'cassette = a nozzle bar fed by peristaltic tubing; valves = a row of micro valves; washer = a 96-tube manifold that dips; chips = microfluidic chips with reservoirs on top; digital = a non-contact head: a source plate above the target (I.DOT) or a small cassette (D300e), see source' },
      nozzles: { 'default': 8, range: [1, 16], meaning: 'cassette, valves and chips: number of nozzles, valves or chips' },
      source: { 'default': 'plate', values: ['plate', 'cassette'], meaning: 'digital head: plate = a source plate held in a frame above the target plate; cassette = a small dispense cassette in a holder' },
      carrier: { 'default': 'z', values: ['x', 'z', 'xz', 'none'], meaning: 'how the plate carrier travels: x = sideways under the head (Combi); z = in from the front (washers); xz = a stage that moves both ways (Mantis, I.DOT, D300e); none = the plate stands still and the head travels (frame)' },
      base_mm: { 'default': 90, range: [20, 400], meaning: 'height of the surface the carrier runs on' },
      upper: { 'default': 0.45, range: [0.15, 0.75], meaning: 'tunnel, hood and arm: depth of the rear housing as a fraction of the depth' },
      slope_mm: { 'default': 60, range: [0, 300], meaning: 'low and tunnel: how far the top edge of the low front is set back (a sloped front)' },
      head_x: { 'default': 0, range: [-1, 1], meaning: 'position of the plate path across the free width: -1 = left, 1 = right' },
      pump: { 'default': 'none', values: ['none', 'rotor', 'syringe'], meaning: 'pump drawn at the side: rotor = peristaltic rotor(s) with tubing that turn while dispensing; syringe = syringe pumps whose plungers move' },
      pumps: { 'default': 1, range: [1, 4], meaning: 'number of rotors or syringes' },
      pump_side: { 'default': 'left', values: ['left', 'right'], meaning: 'which side the pump block or module stands on' },
      pump_mm: { 'default': 110, range: [50, 300], meaning: 'width of the pump block or module' },
      bottles: { 'default': 1, range: [0, 6], meaning: 'reagent and waste bottles' },
      bottle_place: { 'default': 'side', values: ['side', 'top', 'back'], meaning: 'side = on the bench beside the pump side (accessory); top = on top of the rear housing (accessory); back = inside the frame behind the plate' },
      bottle_mm: { 'default': 200, range: [60, 400], meaning: 'bottle height' },
      stacker: { 'default': false, values: [true, false], meaning: 'accessory: a plate stacker with 2 magazines standing at the right' },
      stacker_h_mm: { 'default': 480, range: [200, 900], meaning: 'height of the stacker magazines' },
      screen: { 'default': 'none', values: ['none', 'keypad', 'touch'], meaning: 'keypad = a small display with a key field; touch = a touchscreen' },
      screen_x: { 'default': 0.6, range: [-1, 1], meaning: 'screen position across the front' },
      plate: { 'default': 'plate', values: ['plate', '384', '1536', 'deepwell', 'lidded'], meaning: 'what rides on the carrier' },
      light: { 'default': true, values: [true, false], meaning: 'status light strip on the front' },
      feet: { 'default': true, values: [true, false], meaning: 'small feet under the body' }
    },
    parts: ['carrier', 'head', 'gantry', 'rotor1..4', 'plungers', 'lid', 'bottles (accessory, fixed)', 'stacker (accessory, fixed)'],
    colors: ['body', 'body2', 'dark', 'accent', 'glass', 'metal', 'plate', 'liquid', 'screen', 'rubber']
  };

  function pick(v, list, def) { v = String(v); return list.indexOf(v) >= 0 ? v : def; }
  function num(v, def) { v = Number(v); return isFinite(v) ? v : def; }

  /* a peristaltic rotor on a front face (axis z), centred on its pivot; 4 rollers so the turn is visible */
  function rotor(p, r, t) {
    p.cyl(r, t, 0, 0, 0, 'metal', { axis: 'z', seg: 16 });
    p.cyl(r * 0.32, t + 0.004, 0, 0, 0, 'body2', { axis: 'z', seg: 8, edge: false });
    for (var i = 0; i < 4; i++) {
      var a = i * Math.PI / 2;
      p.cyl(r * 0.16, t + 0.002, r * 0.78 * Math.cos(a), r * 0.78 * Math.sin(a), 0, 'body', { axis: 'z', seg: 6, edge: 'soft' });
    }
  }
  /* a plate on the carrier */
  function plateOn(p, kind, y) {
    if (kind === 'deepwell') return TW.plate(p, 0, y, 0, { tall: true });
    if (kind === '384') return TW.plate(p, 0, y, 0, { wells: 384 });
    if (kind === '1536') return TW.plate(p, 0, y, 0, { wells: 1536, h: 0.010 });
    if (kind === 'lidded') return TW.plate(p, 0, y, 0, { lid: true });
    return TW.plate(p, 0, y, 0);
  }

  TW.arch.reagent_dispenser = function (spec) {
    var k = TW.begin(spec, 'reagent_dispenser'), f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, clamp = TW.clamp;
    var body = pick(f.body, ['low', 'tunnel', 'frame', 'hood', 'arm'], 'tunnel');
    var head = pick(f.head, ['cassette', 'valves', 'washer', 'chips', 'digital'], 'washer');
    var carrier = pick(f.carrier, ['x', 'z', 'xz', 'none'], 'z');
    var pump = pick(f.pump, ['none', 'rotor', 'syringe'], 'none');
    var nN = clamp(Math.round(num(f.nozzles, 8)), 1, 16), nP = clamp(Math.round(num(f.pumps, 1)), 1, 4);
    var left = f.pump_side !== 'right', sgn = left ? -1 : 1;
    var fy = f.feet ? Math.min(0.008, h * 0.03) : 0;
    var pH0 = f.plate === 'deepwell' ? 0.044 : f.plate === '1536' ? 0.010 : S.h + 0.003;
    var need = { washer: 0.11, cassette: 0.08, valves: 0.09, chips: 0.12, digital: 0.1 }[head];   /* room the head needs over the plate */
    var hb = clamp(mm(num(f.base_mm, 90)), fy + 0.02, Math.max(fy + 0.02, Math.min(h * 0.62, h - 0.008 - pH0 - need)));
    var skin = 0.004, zfront = d / 2 - skin;
    var i, j, x, z;
    if (body === 'frame' && carrier !== 'none' && carrier !== 'z') carrier = 'none';

    /* ---- pump block or module width, and the free width for the plate path ---- */
    var pmw = 0;
    if (body === 'low') pmw = clamp(mm(num(f.pump_mm, 110)), 0.06, w * 0.4);
    else if ((body === 'tunnel' || body === 'hood') && pump !== 'none') pmw = clamp(mm(num(f.pump_mm, 110)), 0.05, w * 0.35);
    if (pmw) pmw = Math.min(pmw, Math.max(0.03, w - S.w - 0.05));
    var xa = left ? -w / 2 + pmw : -w / 2, xb = left ? w / 2 : w / 2 - pmw;           /* free width */
    var cw = S.w + 0.016, cd = S.d + 0.016, ct = 0.008;                             /* carrier tray */

    /* ---- the lower body ---- */
    if (fy) TW.feet(k, w - 0.01, d - skin - 0.01, { h: fy, r: 0.012, inset: 0.035 });
    var Hb = hb - fy, run = clamp(mm(num(f.slope_mm, 60)), 0, (d - skin) * 0.4);
    if ((body === 'low' || body === 'tunnel') && run > 0) k.ext(TW.hood(d - skin, Hb, Hb * 0.55, run), w, 0, fy, -skin / 2, 'body');
    else k.ext(TW.rrect(d - skin, Hb, [0.008, 0.008, 0, 0], 2), w, 0, fy, -skin / 2, 'body', { smooth: true });
    k.box(w - 0.03, Math.min(0.006, Hb * 0.3), skin, 0, fy + 0.002, zfront + skin / 2, 'body2', { edge: 'soft' });   /* toe strip: fills the front skin */
    var deckFront = (body === 'low' || body === 'tunnel') ? zfront - run : zfront;  /* front edge of the flat top */

    /* ---- head point (hx, hz), plate rest point (cx0, cz0), and the build ---- */
    var hx, hz, cx0, cz0, yTop = hb, zf = -d / 2, headTop = h, mountZ = null, mountY = null;
    var yPlate = hb + ct;                                                          /* top of the carrier tray */
    var pH = f.plate === 'deepwell' ? 0.044 : f.plate === '1536' ? 0.010 : S.h + (f.plate === 'lidded' ? 0.003 : 0);
    var yHead = yPlate + pH + (head === 'washer' ? 0.026 : head === 'digital' ? 0.03 : 0.018);   /* lowest point of the head */
    var pathX = function (u) { var lo = xa + cw / 2 + 0.012, hi = xb - cw / 2 - 0.012; return lo > hi ? (xa + xb) / 2 : TW.lerp(lo, hi, (clamp(u, -1, 1) + 1) / 2); };
    var lid = null, gantry = null, gx0 = 0, gz0 = 0, parkX = 0, parkZ = 0, resH = 0, szR = S.d * 0.36;   /* szR: half the front-back raster */

    if (body === 'low') {
      /* pump block at the side, rising to the full height; the nozzle bar reaches from it over the plate path */
      var bx = left ? -w / 2 + pmw / 2 : w / 2 - pmw / 2, bd = d - skin - run - 0.01;
      k.ext(TW.rrect(bd, h - hb, [0.012, 0.012, 0, 0], 3), pmw, bx, hb, -d / 2 + bd / 2, 'body2', { smooth: true });
      mountZ = -d / 2 + bd;
      hx = left ? Math.min(xa + S.w * 0.5 + 0.055, xb - 0.03) : Math.max(xb - S.w * 0.5 - 0.055, xa + 0.03);
      hz = clamp((-d / 2 + 0.03 + deckFront) / 2, -d / 2 + cd / 2 + 0.01, deckFront - cd / 2 - 0.005);
      cx0 = left ? Math.max(hx + cw * 0.9, xb - cw / 2 - 0.012) : Math.min(hx - cw * 0.9, xa + cw / 2 + 0.012);
      if (left && cx0 + cw / 2 > xb) cx0 = xb - cw / 2;
      if (!left && cx0 - cw / 2 < xa) cx0 = xa + cw / 2;
      cz0 = hz;
      [-1, 1].forEach(function (s) { k.line([[xa + 0.01, hb + 0.0005, hz + s * cd * 0.42], [xb - 0.01, hb + 0.0005, hz + s * cd * 0.42]], 'soft'); });
      /* bracket from the block to the nozzle bar */
      var brY = Math.min(yHead + 0.026, h - 0.03), bxe = hx + (left ? 0.012 : -0.012);
      var bxs = left ? xa : xb, bl = Math.abs(bxe - bxs);
      k.box(bl, 0.02, 0.03, (bxs + bxe) / 2, brY, hz, 'body2', { edge: 'soft' });
      mountY = brY;
    } else if (body === 'tunnel') {
      zf = -d / 2 + clamp(num(f.upper, 0.45), 0.15, 0.75) * d;
      var ux0 = xa, ux1 = xb, uw = ux1 - ux0, rr = Math.min(0.03, (h - hb) * 0.2);
      k.ext(TW.rrect(zf + d / 2, h - hb, [0, rr, 0, 0], 4), uw, (ux0 + ux1) / 2, hb, (zf - d / 2) / 2, 'body2', { smooth: true });
      /* a dark recess under the head where the carrier goes in */
      hx = pathX(num(f.head_x, 0));
      k.box(cw + 0.02, Math.min(0.045, (h - hb) * 0.3), 0.0015, hx, hb + 0.003, zf + 0.00075, TW.mix(k.c.inside, k.c.dark, 0.35), { edge: false });
      hz = zf + cd / 2 + 0.006;
      cx0 = hx; cz0 = carrier === 'x' ? hz : Math.max(hz + cd * 0.9, Math.min(deckFront - cd / 2, zfront - cd / 2 - 0.004));
      if (cz0 + cd / 2 > zfront) cz0 = zfront - cd / 2;
      if (carrier === 'x') cx0 = pathX(1);
      k.line([[hx - cw * 0.45, hb + 0.0005, zf], [hx - cw * 0.45, hb + 0.0005, cz0 + cd / 2]], 'soft');
      k.line([[hx + cw * 0.45, hb + 0.0005, zf], [hx + cw * 0.45, hb + 0.0005, cz0 + cd / 2]], 'soft');
      mountZ = zf; mountY = Math.min(yHead + 0.07, h - 0.02);
      TW.vent(k, (zf + d / 2) * 0.5, (h - hb) * 0.4, left ? xb : xa, hb + (h - hb) * 0.25, -d / 2 + (zf + d / 2) * 0.45, { face: left ? 'right' : 'left', n: 5 });
    } else if (body === 'frame') {
      var pt = Math.min(0.03, w * 0.06), ft = 0.04, yF = h - ft;
      [-1, 1].forEach(function (a) { [-1, 1].forEach(function (b) {
        k.box(pt, yF - hb, pt, a * (w / 2 - pt / 2), hb, b < 0 ? -d / 2 + pt / 2 : zfront - pt / 2, 'metal', { edge: 'soft' });
      }); });
      k.box(w, ft, d - skin, 0, yF, -skin / 2, 'body');
      [-1, 1].forEach(function (s) { k.box(0.004, yF - hb, d - skin - 2 * pt, s * (w / 2 - pt / 2), hb, -skin / 2, 'glass', { glass: 0.16 }); });
      k.box(w - 2 * pt, yF - hb, 0.004, 0, hb, -d / 2 + pt / 2, 'glass', { glass: 0.16 });
      /* the plate stands on a nest in the front half; bottles in the back */
      hx = 0; hz = Math.min(zfront - cd / 2 - 0.05, (-d / 2 + zfront) / 2 + d * 0.14);
      cx0 = hx; cz0 = hz;
      if (carrier === 'z') cz0 = Math.min(zfront - cd / 2 - 0.02, hz + cd * 0.9);
      k.box(cw + 0.02, 0.006, cd + 0.02, hx, hb, hz, 'body2', { edge: 'soft' });
      yPlate += 0.006; yHead += 0.006;
      /* gantry: a beam across the width that moves front to back; the head rides along it */
      var yG = Math.min(yHead + 0.11, yF - 0.04);
      [-1, 1].forEach(function (s) { k.box(0.02, 0.02, d - skin - 2 * pt - 0.02, s * (w / 2 - pt - 0.012), yG, -skin / 2, 'metal', { edge: 'soft' }); });
      /* parked: the gantry behind the plate, the head at the left end of the beam */
      parkZ = carrier === 'none' ? -Math.min(0.09, (hz - S.d / 2) - (-d / 2 + pt) - 0.04) : 0;
      parkX = carrier === 'none' ? -(w / 2 - pt - 0.07) - hx : 0;
      gx0 = 0; gz0 = hz - S.d * 0.25 + parkZ;
      gantry = k.part('gantry', [0, yG, gz0]);
      gantry.box(w - 2 * pt - 0.04, 0.03, 0.035, 0, 0, 0, 'body2');
      mountY = yG; mountZ = null;
      lid = k.part('lid', [0, yF, zfront]);
      /* the front door: a glass pane in a slim frame, hinged at the top, with its grip on the bottom rail */
      var dW = w - 2 * pt - 0.004, dH = yF - hb - 0.006, fr = 0.012;
      lid.box(dW - 2 * fr, dH - 2 * fr, 0.003, 0, -dH + fr, -0.002, 'glass', { glass: 0.2 });
      [-1, 1].forEach(function (s) {
        lid.box(dW, fr, 0.005, 0, s < 0 ? -dH : -fr, -0.002, 'metal', { edge: false });
        lid.box(fr, dH - 2 * fr + 0.002, 0.005, s * (dW / 2 - fr / 2), -dH + fr - 0.001, -0.002, 'metal', { edge: false });
      });
      lid.box(dW, dH, 0.005, 0, -dH, -0.002, null, { wire: true });
      lid.box(Math.min(0.18, w * 0.3), 0.01, 0.004, 0, -dH + 0.001, 0.002, 'body2', { edge: 'soft' });
    } else {
      /* hood and arm: a rear housing (with an arm on top for 'arm'), and the stage in front */
      zf = -d / 2 + clamp(num(f.upper, 0.45), 0.15, 0.75) * d;
      var hx0b = (xa + xb) / 2;
      hx = pathX(num(f.head_x, 0));
      hz = Math.min(zf + cd / 2 + 0.01, zfront - cd / 2 - 0.01);
      /* the stage rasters front to back under the head: keep that sweep clear of the rear housing and inside the front */
      var zLo = zf + cd / 2 + 0.004, zHi = zfront - cd / 2;
      szR = Math.max(0, Math.min(szR, (zHi - zLo) / 2));
      if (zHi > zLo) hz = clamp(hz, zLo + szR, zHi - szR);
      cx0 = hx; cz0 = Math.min(Math.max(hz, (zf + zfront) / 2), zfront - cd / 2 - 0.006);
      if (body === 'arm') {
        /* the arm is set down by the height of the reservoirs that stand in it */
        resH = head === 'chips' ? Math.min(0.04, (h - hb) * 0.22) : 0;
        var at = Math.min(0.045, (h - hb) * 0.25), ae = Math.min(hz + 0.03, zfront - 0.01), yA1 = h - resH, yA0 = yA1 - at;
        var rA = Math.min(0.025, (h - hb) * 0.15), aw = clamp(Math.max(nN * 0.016 + 0.07, w * 0.45), 0.05, w - 0.02);
        k.ext(TW.rrect(zf + d / 2, h - hb, [0, rA, 0, 0], 4), w, 0, hb, (zf - d / 2) / 2, 'body2', { smooth: true });
        k.ext(TW.rrect(ae - zf + 0.002, at, [0, at * 0.45, at * 0.45, 0], 3), aw, clamp(hx, -w / 2 + aw / 2, w / 2 - aw / 2), yA0, (zf - 0.002 + ae) / 2, 'body2', { smooth: true });
        mountY = yA0; mountZ = null;
      } else {
        var r2 = Math.min(0.03, (h - hb) * 0.2);
        k.ext(TW.rrect(zf + d / 2, h - hb, [0, r2, 0, 0], 4), xb - xa, (xa + xb) / 2, hb, (zf - d / 2) / 2, 'body2', { smooth: true });
        mountZ = zf; mountY = Math.min(yHead + 0.06, h - 0.02);
        /* the lid over the stage, hinged at the top front of the housing */
        var Lz = zfront - 0.002 - zf, yL = h - r2 * 0.4 - 0.002, H = yL - hb - 0.004, drop = Math.min(H * 0.35, Lz * 0.3), tt = 0.004;
        lid = k.part('lid', [(xa + xb) / 2, yL, zf]);
        lid.ext([[0, 0], [Lz, -drop], [Lz, -H], [Lz - tt, -H], [Lz - tt, -drop - tt], [0, -tt]], xb - xa - 0.006, 0, 0, 0, 'glass', { glass: 0.24 });
        [-1, 1].forEach(function (s) { lid.ext([[0, 0], [Lz, -drop], [Lz, -H], [0, -H]], 0.003, s * ((xb - xa) / 2 - 0.005), 0, 0, 'glass', { glass: 0.14 }); });
        lid.box(Math.min(0.12, (xb - xa) * 0.3), 0.008, 0.006, 0, -H + 0.01, Lz - 0.002, 'body2', { edge: 'soft' });
      }
    }

    /* ---- pump block or module (rotors or syringes on its front face) ---- */
    var rotors = [], syr = null, pumpFace = null;
    if (pump !== 'none') {
      var pfx, pfz, pfy0, pfy1, pfw;
      if (body === 'low') { pfx = left ? -w / 2 + pmw / 2 : w / 2 - pmw / 2; pfz = mountZ; pfy0 = hb + 0.01; pfy1 = h - 0.015; pfw = pmw; }
      else if (body === 'tunnel' || body === 'hood') {
        pfx = left ? -w / 2 + pmw / 2 : w / 2 - pmw / 2; pfw = pmw;
        var mh = (h - fy) * (body === 'hood' ? 0.7 : 0.92);
        var dm = d - skin - 0.026;                                  /* face set back so rotors and syringes stay inside */
        k.ext(TW.rrect(dm, mh, [0.01, 0.01, 0, 0], 2), pmw - 0.004, pfx, fy, -d / 2 + dm / 2, 'body2', { smooth: true });
        pfz = -d / 2 + dm; pfy0 = fy + mh * 0.3; pfy1 = fy + mh - 0.012;
      } else { pfx = left ? -w / 2 + 0.06 : w / 2 - 0.06; pfz = -d / 2 + 0.04; pfy0 = hb + 0.02; pfy1 = h - 0.06; pfw = 0.1; }
      pumpFace = { x: pfx, z: pfz, y0: pfy0, y1: pfy1, w: pfw };
      if (pump === 'rotor') {
        var rr0 = Math.min(0.032, pfw * 0.3, (pfy1 - pfy0) / (2.4 * nP));
        for (i = 0; i < nP; i++) {
          var ry = pfy1 - rr0 * 1.3 - i * rr0 * 2.5;
          var rp = k.part('rotor' + (i + 1), [pfx, ry, pfz]);
          rotor(rp, rr0, 0.014);
          rotors.push(rp);
          /* tubing over the top of the rotor */
          var arc = [];
          for (j = 0; j <= 8; j++) { var a = Math.PI * j / 8; arc.push([pfx + (rr0 + 0.003) * Math.cos(a), ry + (rr0 + 0.003) * Math.sin(a), pfz + 0.016]); }
          k.line(arc, 'edge');
          k.line([[pfx - rr0 - 0.003, ry, pfz + 0.016], [pfx - rr0 - 0.003, ry - rr0 * 1.2, pfz + 0.016]], 'soft');
          k.line([[pfx + rr0 + 0.003, ry, pfz + 0.016], [pfx + rr0 + 0.003, ry - rr0 * 1.2, pfz + 0.016]], 'soft');
        }
      } else {
        var sw = Math.min(0.03, pfw / (nP + 1)), sh = Math.min(0.15, (pfy1 - pfy0) * 0.75);
        syr = k.part('plungers', [pfx, pfy0 + 0.02 + sh, pfz + 0.012]);
        for (i = 0; i < nP; i++) {
          x = pfx + (i - (nP - 1) / 2) * sw * 1.6;
          k.cyl(sw * 0.36, sh, x, pfy0 + 0.02, pfz + 0.012, 'glass', { glass: 0.35, seg: 10 });
          k.cyl(sw * 0.3, sh * 0.6, x, pfy0 + 0.022, pfz + 0.012, 'liquid', { glass: 0.55, seg: 10, edge: false });
          k.box(sw * 0.9, 0.008, 0.012, x, pfy0 + 0.012, pfz + 0.006, 'metal', { edge: 'soft' });
          syr.box(0.004, sh * 0.5, 0.004, x - pfx, -sh * 0.45, 0, 'metal', { edge: false });
          syr.box(sw * 0.8, 0.008, 0.012, x - pfx, sh * 0.05, 0, 'metal', { edge: 'soft' });
        }
        k.box(Math.min(pfw - 0.01, nP * sw * 1.6 + 0.01), 0.012, 0.014, pfx, pfy0 + 0.04 + sh * 1.05, pfz + 0.006, 'dark', { edge: 'soft' });
      }
    }

    /* ---- keep a wide head inside the width (small or odd specs) ---- */
    var halfW = head === 'washer' ? S.w / 2 : head === 'digital' && f.source !== 'cassette' ? (S.w + 0.03) / 2 : 0.03;
    if (!gantry) hx = clamp(hx, -w / 2 + halfW + 0.002, w / 2 - halfW - 0.002);

    /* ---- carrier with the plate ---- */
    var car = k.part('carrier', [cx0, hb, cz0]);
    if (body === 'hood' || body === 'arm') {
      /* an x-z stage: a lower slide and the plate nest */
      k.box(Math.min(xb - xa - 0.02, cw * 1.6), 0.004, 0.03, cx0, hb, cz0, 'metal', { edge: 'soft' });
    }
    car.box(cw, ct, cd, 0, 0, 0, 'metal');
    [-1, 1].forEach(function (s) { car.box(0.006, 0.006, cd * 0.8, s * (cw / 2 - 0.003), ct, 0, 'metal', { edge: false }); });
    plateOn(car, f.plate === 'deepwell' ? 'deepwell' : f.plate, ct);
    if (body === 'frame') { yPlate = hb + 0.006 + ct; }

    /* ---- the head ---- */
    var hp, hpx = hx, hpz = hz, hpY;
    if (gantry) { hp = gantry.part('head', [hx + parkX - gx0, 0, S.d * 0.25 + 0.01]); hpY = yHead - mountY; }
    else { hp = k.part('head', [hx, yHead, hz]); hpY = 0; }
    var y0 = hpY;                                                       /* the head's lowest point, in its own frame */
    var cap = (gantry ? mountY : h - 0.004) - (gantry ? mountY : yHead);  /* nothing of the head rises above this */
    var topY = (mountY !== null ? mountY : yHead + 0.06) - (gantry ? mountY : yHead);   /* the mount, in the head's frame */
    var zM = mountZ !== null ? mountZ - hz : null;                      /* the mount face, in the head's frame */
    if (head === 'washer') {
      var mw = S.w - 0.006, md = S.d - 0.004;
      for (i = 0; i < 12; i++) for (j = 0; j < 8; j++) {
        x = (i - 5.5) * 0.009; z = (j - 3.5) * 0.009;
        hp.line([[x, y0, z], [x, y0 + 0.022, z]], 'soft');
      }
      hp.box(mw, 0.024, md, 0, y0 + 0.022, 0, 'metal');
      var tb = Math.min(0.016, cap - (y0 + 0.046));
      if (tb > 0.004) hp.box(mw * 0.5, tb, md * 0.5, 0, y0 + 0.046, 0, 'body2', { edge: 'soft' });
      if (zM !== null && tb > 0.004) {
        hp.box(0.05, tb, Math.max(0.01, -zM - md * 0.25), 0, y0 + 0.046, (zM - md * 0.25) / 2, 'body2', { edge: 'soft' });
        [-0.03, 0.03].forEach(function (o) { hp.line([[o, y0 + 0.046 + tb, 0], [o, Math.min(y0 + 0.075, cap), zM * 0.6], [o, Math.min(y0 + 0.08, cap), zM]], 'soft'); });
      }
    } else if (head === 'cassette') {
      var nb = S.d - 0.012, np = nb / nN;
      hp.box(0.018, 0.02, nb + 0.01, 0, y0 + 0.006, 0, 'dark', { edge: 'soft' });
      for (i = 0; i < nN; i++) { z = (i - (nN - 1) / 2) * np; hp.line([[0, y0, z], [0, y0 + 0.006, z]], 'edge'); }
      for (i = 0; i < Math.min(nN, 4); i++) {
        z = (i - 1.5) * nb / 4;
        var tEnd = (pumpFace && !gantry) ? [pumpFace.x - hx, pumpFace.y1 - yHead + 0.004, pumpFace.z - hz + 0.016] : [0, Math.min(y0 + 0.08, topY - 0.004), -0.03];
        if (body === 'tunnel' && pumpFace) {
          /* a pump module at the side: the tubes rise, run across to the module, along its inner side, and down onto the rotor */
          var yUp = Math.min(cap - 0.002, tEnd[1] + 0.012 + i * 0.004), xIn = (left ? pumpFace.x + pumpFace.w / 2 + 0.006 : pumpFace.x - pumpFace.w / 2 - 0.006) - hx;
          hp.line([[0, y0 + 0.026, z], [0, yUp, z * 0.5], [xIn, yUp, z * 0.5], [xIn, yUp, tEnd[2] - 0.004], [tEnd[0], Math.min(tEnd[1], cap), tEnd[2]]], 'soft');
        } else hp.line([[0, y0 + 0.026, z], [0, Math.min(y0 + 0.05 + i * 0.004, cap), z * 0.5], [tEnd[0] * 0.5, Math.min(tEnd[1] + 0.02, cap), tEnd[2] * 0.7], [tEnd[0], Math.min(tEnd[1], cap), tEnd[2]]], 'soft');
      }
      if (body === 'tunnel' && zM !== null) hp.box(0.03, 0.016, Math.max(0.01, -zM - nb / 2), 0, y0 + 0.026, (zM - nb / 2) / 2, 'body2', { edge: 'soft' });
    } else if (head === 'valves') {
      var vp = Math.min(0.009, (S.d - 0.01) / nN), vl = nN * vp + 0.012;
      hp.box(0.034, 0.014, vl, 0, y0 + 0.006, 0, 'body2');
      for (i = 0; i < nN; i++) {
        z = (i - (nN - 1) / 2) * vp;
        hp.line([[0, y0, z], [0, y0 + 0.006, z]], 'edge');
        hp.cyl(0.0034, 0.03, 0, y0 + 0.02, z, 'metal', { seg: 6, edge: false });
        hp.line([[0, y0 + 0.05, z], [0, topY - 0.005, z * 0.4]], 'soft');
      }
      hp.box(0.03, 0.006, vl, 0, y0 + 0.05, 0, 'metal', { edge: 'soft' });
      if (gantry) hp.box(0.05, Math.max(0.005, topY - (y0 + 0.056)), 0.03, 0, y0 + 0.056, -vl / 2 + 0.01, 'body2', { edge: 'soft' });
    } else if (head === 'chips') {
      var cp = Math.min(0.016, (Math.min(S.w, w - 0.05) - 0.01) / nN);
      var rtop = h - resH - yHead;                                   /* reservoirs stand in the arm, up to the top */
      for (i = 0; i < nN; i++) {
        x = (i - (nN - 1) / 2) * cp;
        hp.box(0.004, 0.034, 0.026, x, y0, 0, 'plate', { edge: 'soft' });
        hp.box(0.006, 0.006, 0.03, x, y0 + 0.034, 0, 'dark', { edge: false });
        if (body === 'arm' && resH > 0.01) hp.cyl(0.0012, resH - 0.001, x, rtop, 0.004, 'glass', { r2: 0.0045, glass: 0.4, seg: 6 });
        else hp.cyl(0.0012, 0.04, x, y0 + 0.04, 0.004, 'glass', { r2: 0.0045, glass: 0.4, seg: 6 });
      }
      if (body !== 'arm' && zM !== null) hp.box(nN * cp + 0.01, 0.012, Math.max(0.01, -zM - 0.013), 0, y0 + 0.04, (zM - 0.013) / 2, 'body2', { edge: 'soft' });
    } else {
      /* digital */
      if (f.source === 'cassette') {
        hp.box(0.02, 0.05, 0.06, 0, y0 + 0.004, 0, 'plate', { glass: 0.5 });
        hp.box(0.05, 0.02, 0.07, 0, y0 + 0.054, 0, 'dark', { edge: 'soft' });
        hp.box(0.03, 0.004, 0.06, 0, y0, 0, 'metal', { edge: false });
        if (zM !== null) hp.box(0.04, 0.02, Math.max(0.01, -zM - 0.035), 0, y0 + 0.054, (zM - 0.035) / 2, 'body2', { edge: 'soft' });
      } else {
        var fw = S.w + 0.03, fd = S.d + 0.02;
        TW.plate(hp, 0, y0 + 0.002, 0, { h: 0.012, wells: 384 });
        [-1, 1].forEach(function (s) {
          hp.box(0.012, 0.01, fd, s * (fw / 2 - 0.006), y0, 0, 'body2', { edge: 'soft' });
          hp.box(fw - 0.024, 0.01, 0.01, 0, y0, s * (fd / 2 - 0.005), 'body2', { edge: false });
        });
        if (zM !== null) [-1, 1].forEach(function (s) { hp.box(0.012, 0.012, Math.max(0.01, -zM - fd / 2), s * (fw / 2 - 0.006), y0 + 0.01, (zM - fd / 2) / 2, 'body2', { edge: 'soft' }); });
      }
    }
    if (body === 'arm' && !gantry) {
      /* the arm's underside holds the chip bar */
      hp.box(Math.min(Math.max(0.03, nN * Math.min(0.016, (Math.min(S.w, w - 0.05) - 0.01) / nN) + 0.01), w - 0.02), Math.max(0.004, topY - (y0 + 0.04)), 0.032, 0, y0 + 0.04, 0, 'body2', { edge: 'soft' });
    }

    /* ---- screen and light ---- */
    var scx = clamp(num(f.screen_x, 0.6), -1, 1);
    if (f.screen !== 'none') {
      var touch = f.screen === 'touch', sw2 = touch ? Math.min(0.13, w * 0.3) : Math.min(0.08, w * 0.2), sh2 = touch ? 0.075 : 0.03;
      var sX0 = (body === 'low') ? TW.lerp(xa + sw2 / 2 + 0.02, xb - sw2 / 2 - 0.02, (scx + 1) / 2) : TW.lerp(-w / 2 + sw2 / 2 + 0.03, w / 2 - sw2 / 2 - 0.03, (scx + 1) / 2);
      if ((body === 'low' || body === 'tunnel') && run > 0.02) {
        /* on the sloped front */
        var up = Hb * 0.55, rise = Hb - up, len = Math.sqrt(run * run + rise * rise), tilt = Math.atan2(run, rise);
        var shs = Math.min(sh2, len - 0.012), off = (len - shs) / 2;
        TW.screen(k, sw2, shs, sX0, fy + up + off * Math.cos(tilt), zfront - off * Math.sin(tilt), { tilt: tilt, t: 0.002 });
      } else if (body === 'tunnel' || body === 'hood') {
        var yS = hb + (h - hb) * 0.45, zS = zf;
        if (Hb > sh2 + 0.04) { yS = fy + (Hb - sh2) / 2; zS = zfront; }
        TW.screen(k, sw2, Math.min(sh2, (h - hb) * 0.5), sX0, yS, zS, { t: 0.002 });
      } else {
        TW.screen(k, sw2, Math.min(sh2, Hb * 0.6), sX0, fy + Hb * 0.2, zfront, { t: 0.002 });
      }
      if (!touch) {
        /* a small key field beside the display */
        var kx = sX0 + (scx > 0 ? -1 : 1) * (sw2 / 2 + 0.03), ky = (body === 'low' || body === 'tunnel') && run > 0.02 ? null : fy + Hb * 0.3;
        if (ky !== null && ky + 0.03 < hb) for (i = 0; i < 3; i++) k.line([[kx - 0.018, ky + i * 0.01, zfront], [kx + 0.018, ky + i * 0.01, zfront]], 'soft');
      }
    }
    if (f.light && Hb > 0.03) {
      var lx = scx > 0 ? -w / 2 + 0.05 : w / 2 - 0.07;
      if (pmw && ((left && lx < -w / 2 + pmw) || (!left && lx > w / 2 - pmw))) lx = -lx;
      TW.statusbar(k, 0.035, lx, fy + Math.min(Hb * 0.4, Hb * 0.55 - 0.01), zfront);
    }

    /* ---- accessories: bottles, stacker ---- */
    var nb2 = clamp(Math.round(num(f.bottles, 1)), 0, 6);
    if (nb2 > 0) {
      var bh2 = clamp(mm(num(f.bottle_mm, 200)), 0.06, 0.4), br = clamp(bh2 * 0.2, 0.022, 0.06), place = pick(f.bottle_place, ['side', 'top', 'back'], 'side');
      if (place === 'back' && body !== 'frame') place = 'side';
      var tubeTo = pumpFace ? [pumpFace.x, pumpFace.y1, pumpFace.z] : [hx, Math.min(h - 0.02, yHead + 0.08), mountZ !== null ? mountZ : hz];
      /* no pump block: the tubes go into the near side of the rear housing, not across its top */
      if (!pumpFace && place === 'side' && (body === 'tunnel' || body === 'hood')) tubeTo = [left ? xa : xb, hb + (h - hb) * 0.6, -d / 2 + (zf + d / 2) * 0.5];
      /* a pump block on the bottle side: the tubes enter its outer face, not through its top */
      if (pumpFace && place === 'side' && body !== 'frame') tubeTo = [left ? -w / 2 + 0.002 : w / 2 - 0.002, Math.min(pumpFace.y1, h - 0.02), pumpFace.z - 0.03];
      if (place === 'back') {
        var bz = -d / 2 + 0.02 + br, bhh = Math.min(bh2, h - hb - 0.06), bxp = Math.min(br * 2.3, (w - 0.1) / nb2);
        for (i = 0; i < nb2; i++) {
          x = (i - (nb2 - 1) / 2) * bxp;
          TW.bottle(k, Math.min(br, bxp * 0.42), bhh, x, hb, bz, { fill: i % 3 === 2 ? 0.25 : 0.6, cap: 'body2' });
          k.line([[x, hb + bhh, bz], [x * 0.5, h - 0.05, bz + 0.04], [0, h - 0.05, gz0 - 0.02]], 'soft');
        }
      } else {
        var onTop = place === 'top' && (body === 'tunnel' || body === 'hood' || body === 'arm');
        var bp, bxs2 = br * 2.3;
        if (onTop) bp = k.part('bottles', [left ? xa + 0.02 + br : xb - 0.02 - br, h, -d / 2 + br + 0.02], { accessory: true });
        else bp = k.part('bottles', [left ? -w / 2 - 0.02 - br : w / 2 + 0.02 + br, 0, -d / 2 + br + 0.04], { accessory: true });
        for (i = 0; i < nb2; i++) {
          var bxx = onTop ? (left ? 1 : -1) * i * bxs2 : (left ? -1 : 1) * (i % 2) * bxs2, bzz = onTop ? 0 : Math.floor(i / 2) * bxs2;
          TW.bottle(bp, br, bh2, bxx, 0, bzz, { fill: i === nb2 - 1 && nb2 > 1 ? 0.2 : 0.6, cap: i === nb2 - 1 && nb2 > 1 ? 'dark' : 'body2' });
        }
        var bo = bp.group.position;
        bp.line([[0, bh2, 0], [0, bh2 + 0.03, 0], [tubeTo[0] - bo.x, Math.max(tubeTo[1], bh2 + 0.03) - bo.y, tubeTo[2] - bo.z]], 'soft');
      }
    }
    if (f.stacker && body !== 'frame') {
      var sH = clamp(mm(num(f.stacker_h_mm, 480)), 0.2, 0.9), sbx = w / 2 + 0.01 + S.w / 2 + 0.01;
      var stk = k.part('stacker', [sbx, 0, cz0], { accessory: true });
      var yb = hb, px = S.w / 2 + 0.005, pz = S.d / 2 + 0.005;
      stk.box(S.w + 0.03, yb, 2 * S.d + 0.06, 0, 0, -S.d / 2 - 0.015, 'body2');
      [0, -S.d - 0.02].forEach(function (mz, n) {
        [-1, 1].forEach(function (a) { [-1, 1].forEach(function (b) { stk.box(0.005, sH - yb, 0.005, a * px, yb, mz + b * pz, 'metal', { edge: false }); }); });
        stk.line([[-px, sH, mz - pz], [px, sH, mz - pz], [px, sH, mz + pz], [-px, sH, mz + pz]], 'edge', { closed: true });
        TW.stack(stk, 0, yb + 0.01, mz, Math.max(1, Math.floor((sH - yb - 0.02) * (n ? 0.35 : 0.8) / S.h)));
      });
    }

    /* ---- motion ---- */
    var sweep = head === 'washer' ? 'dip' : (head === 'digital' || carrier === 'xz') ? 'raster' : 'x';
    var ax = hx - cx0, az = hz - cz0, sx = S.w * 0.42, sz = szR;
    var KX, KZ;
    if (sweep === 'dip') { KX = [[0, 0], [0.08, 0], [0.22, ax], [0.72, ax], [0.88, 0], [1, 0]]; KZ = [[0, 0], [0.08, 0], [0.22, az], [0.72, az], [0.88, 0], [1, 0]]; }
    else if (sweep === 'x') { KX = [[0, 0], [0.08, 0], [0.22, ax + sx], [0.72, ax - sx], [0.88, 0], [1, 0]]; KZ = [[0, 0], [0.08, 0], [0.22, az], [0.72, az], [0.88, 0], [1, 0]]; }
    else {
      KX = [[0, 0], [0.08, 0], [0.2, ax + sx], [0.32, ax - sx], [0.36, ax - sx], [0.48, ax + sx], [0.52, ax + sx], [0.64, ax - sx], [0.88, 0], [1, 0]];
      KZ = [[0, 0], [0.08, 0], [0.2, az - sz], [0.32, az - sz], [0.36, az - sz * 0.33], [0.48, az - sz * 0.33], [0.52, az + sz * 0.33], [0.64, az + sz * 0.33], [0.68, az + sz], [0.76, az + sz], [0.88, 0], [1, 0]];
    }
    var headMoves = carrier === 'none';
    var dipD = Math.max(0.004, yHead - (yPlate + pH) - 0.004);
    var turns = sweep === 'dip' ? 1 : 2;
    var hasLid = !!lid, isGantry = !!gantry;

    return k.done({
      animate: function (t, parts) {
        var u = TW.loop(t), o = TW.open(t);
        var X = TW.key(u, KX), Z = TW.key(u, KZ);
        if (headMoves) {
          /* the plate stands still: the gantry comes forward from its park and the head sweeps along it */
          var g = TW.key(u, [[0, 0], [0.08, 0], [0.22, 1], [0.72, 1], [0.88, 0], [1, 0]]);
          if (isGantry) { TW.slide(parts.gantry, 0, 0, -parkZ * g - Z); TW.slide(parts.head, -parkX * g - X, 0, 0); }
          else TW.slide(parts.head, -X, 0, -Z);
        } else TW.slide(parts.carrier, X, 0, Z);
        if (sweep === 'dip') TW.slide(parts.head, 0, -(TW.win(u, 0.26, 0.30, 0.40, 0.44) + TW.win(u, 0.50, 0.54, 0.64, 0.68)) * dipD, 0);
        var ang = TW.key(u, [[0, 0], [0.2, 0], [0.72, turns * Math.PI * 2], [1, turns * Math.PI * 2]]);
        rotors.forEach(function (r, n) { TW.turn(parts['rotor' + (n + 1)], 0, 0, (n % 2 ? 1 : -1) * ang); });
        if (parts.plungers) TW.slide(parts.plungers, 0, -TW.key(u, [[0, 0], [0.22, 0], [0.46, 1], [0.5, 1], [0.72, 0], [1, 0]]) * 0.05, 0);
        if (hasLid) TW.turn(parts.lid, -o * (body === 'frame' ? 1.2 : 1.05), 0, 0);
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('reagent_dispenser'); } }

/* ---- scara_plate_mover ---- */
try {
/* arch/scara_plate_mover.js - plate handling robots: SCARA arms on a vertical lift (Brooks PreciseFlex PF400 and
   PF3400, PAA KX-2, Thermo Spinnaker) and cylindrical robots with a radial arm surrounded by plate stacks or
   hotels (Hudson PlateCrane EX, Thermo Orbitor RS2), optionally on a linear rail.
   Rest pose: the lift at its home height, the 2 links folded into a V in front of the column, the gripper pointing
   forward. The fold angle is solved so the rest pose fills dims_mm.d; reach_mm sets the link lengths.
   A drawing only: the robot moves a plate between 2 accessory stations and back in a fixed loop. */
(function (TW) {
  'use strict';
  var S = TW.SBS, PI = Math.PI, clamp = TW.clamp;

  var STYLE = {
    /* col: column footprint [w, d] (m); lw, tl: link width and thickness; rb: round base radius (0 = none);
       lift: 'carriage' (rides the column front, home at the top), 'tele' (telescoping column, home at the bottom),
       'ring' (a collar around a round column, home at the top), 'turret' (radial arm on a turning column) */
    pf400:      { col: [0.15, 0.18], lw: 0.08, tl: 0.045, rb: 0, lift: 'carriage', reach: 0.588 },
    kx2:        { col: [0.13, 0.13], lw: 0.075, tl: 0.05, rb: 0.15, lift: 'tele', reach: 0.6 },
    spinnaker:  { col: [0.16, 0.16], lw: 0.085, tl: 0.05, rb: 0.16, lift: 'ring', reach: 0.6 },
    platecrane: { col: [0.12, 0.12], lw: 0.06, tl: 0.045, rb: 0.2, lift: 'turret', reach: 0.45 }
  };

  TW.doc.scara_plate_mover = {
    title: 'Plate mover (SCARA or cylindrical robot)',
    describes: 'Robots that carry microplates between instruments: Brooks PreciseFlex PF400, PF3400 and PFDD (style ' +
      'pf400: a tall rectangular column with a Z carriage on its front, 2 flat links and a paddle gripper), PAA KX-2 ' +
      '(kx2: a round base, a telescoping round column, the links on top), Thermo Spinnaker (spinnaker: a round column ' +
      'with a collar carriage), Hudson PlateCrane EX and Thermo Orbitor RS2 (platecrane: a turning column with a radial ' +
      'arm, plate stacks or hotels in a ring around it). Any of them on a linear rail.',
    features: {
      style: { 'default': 'pf400', values: ['pf400', 'kx2', 'spinnaker', 'platecrane'], meaning: 'the robot type (see describes)' },
      reach_mm: { 'default': 0, range: [0, 1500], meaning: 'published reach to the plate centre; sets the link lengths (or the radius of the stations ring for platecrane); 0 = from style' },
      link_ratio: { 'default': 0.95, range: [0.6, 1.2], meaning: 'outer link length / inner link length' },
      column_mm: { 'default': [0, 0], meaning: 'column footprint [w, d] in mm; 0 = from style' },
      lift_mm: { 'default': 0, range: [0, 1500], meaning: 'vertical travel shown in the loop; 0 = most of the column' },
      rail_mm: { 'default': 0, range: [0, 6000], meaning: 'more than 0 = the robot rides a linear rail; the rail is drawn the full width w (set w to the rail length)' },
      stations: { 'default': 'auto', values: ['auto', 'nests', 'stacks', 'hotels', 'none'], meaning: 'accessory: what the plate moves between. nests = 2 side tables at 2 heights; stacks = a ring of plate stacks; hotels = a ring of shelved hotels; auto = stacks for platecrane, nests otherwise' },
      n_stations: { 'default': 6, range: [2, 10], meaning: 'stacks or hotels: how many stand in the ring' },
      light: { 'default': true, values: [true, false], meaning: 'status light strip on the column' }
    },
    parts: ['carriage (rail)', 'lift', 'shoulder', 'elbow', 'wrist', 'turret (platecrane)', 'reach (platecrane)', 'finger_l', 'finger_r', 'item', 'stations (accessory, fixed)'],
    colors: ['body', 'body2', 'base', 'dark', 'accent', 'metal', 'plate', 'glass']
  };

  /* top-view (u = x, v = z) profile of a link with round ends of radius r around points a and b */
  function stad(a, b, r, n) {
    var ph = Math.atan2(b[1] - a[1], b[0] - a[0]), pts = [], i, t;
    n = n || 6;
    for (i = 0; i <= n; i++) { t = ph - PI / 2 + PI * i / n; pts.push([b[0] + r * Math.cos(t), b[1] + r * Math.sin(t)]); }
    for (i = 0; i <= n; i++) { t = ph + PI / 2 + PI * i / n; pts.push([a[0] + r * Math.cos(t), a[1] + r * Math.sin(t)]); }
    return pts;
  }
  function wrapA(a) { while (a > PI) a -= 2 * PI; while (a < -PI) a += 2 * PI; return a; }
  /* plate item: the long side along the item's local z (the gripper direction) */
  function plateItem(p) { TW.plate(p, 0, 0, 0, { ry: PI / 2 }); }
  /* paddle fingers: centre distance from the gripper axis */
  var FC = S.d / 2 - 0.012, FG = S.d / 2 + 0.0035, FO = S.d / 2 + 0.018;

  TW.arch.scara_plate_mover = function (spec) {
    var k = TW.begin(spec, 'scara_plate_mover'), f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, i;
    var sty = STYLE[f.style] ? f.style : 'pf400', st = STYLE[sty], crane = sty === 'platecrane';
    var cm = f.column_mm || [0, 0];
    var cw = cm[0] > 0 ? mm(cm[0]) : st.col[0], cd = cm[1] > 0 ? mm(cm[1]) : st.col[1];
    cw = Math.min(cw, w * 0.9); cd = Math.min(cd, d * 0.6);
    var reach = f.reach_mm > 0 ? mm(f.reach_mm) : st.reach;
    var lw = st.lw, tl = st.tl, rail = f.rail_mm > 0, rh = rail ? Math.min(0.11, h * 0.15) : 0, rd = rail ? Math.min(0.24, d * 0.5) : 0;
    var stations = f.stations === 'auto' ? (crane ? 'stacks' : 'nests') : f.stations;
    var rb = st.rb > 0 ? Math.min(st.rb, Math.min(w, d) / 2 - 0.005) : 0;
    var lightOn = f.light !== false;

    /* ---- the robot is drawn in its own frame: column axis at x = 0, z = 0, floor (or rail carriage) at y = 0 ---- */
    var pfw = sty === 'pf400' ? 0.025 : 0;                                /* the pf400 foot plate is wider than the column */
    var back = Math.max(cd / 2 + pfw * 0.8, rb), xs = 0, zs, L1, L2, a = 0.5, a2 = 0, gOff = 0.1;
    if (st.lift === 'carriage') zs = cd / 2 + 0.045;
    else if (st.lift === 'ring') zs = cw / 2 + 0.02 + lw / 2;
    else zs = 0;
    var ext = { x0: -Math.max(cw / 2 + pfw, rb), x1: Math.max(cw / 2 + pfw, rb) };
    if (rail) back = Math.max(back, rd / 2 + 0.01);

    /* ---- SCARA styles: link lengths from reach, fold angle from the depth ---- */
    var front, yG0, tcp0;
    if (!crane) {
      var Ls = Math.max(0.1, reach - gOff), ratio = clamp(f.link_ratio, 0.6, 1.2);
      L1 = Ls / (1 + ratio); L2 = Ls - L1;
      var frontAt = function (aa) {
        var ex = L1 * Math.sin(aa), ez = L1 * Math.cos(aa), s2 = clamp(-ex / L2, -1, 1), a2r = Math.asin(s2);
        return { a2: a2r, z: zs + ez + L2 * Math.cos(a2r) + 0.17, ex: ex, ez: ez };
      };
      var aMax = L1 * 0.98 < L2 ? 1.45 : Math.asin(0.98 * L2 / L1), want = d - back, lo = 0.02, hi = aMax, fa;
      if (frontAt(lo).z < want || frontAt(hi).z > want) {
        /* the fold alone cannot fill d: scale the links */
        var tgt = frontAt(lo).z < want ? lo : hi, cur = frontAt(tgt).z - zs - 0.17, need = want - zs - 0.17;
        if (cur > 0.01 && need > 0.05) { L1 *= need / cur; L2 *= need / cur; }
        a = tgt;
      } else {
        for (i = 0; i < 40; i++) { a = (lo + hi) / 2; if (frontAt(a).z > want) lo = a; else hi = a; }
      }
      fa = frontAt(a); a2 = fa.a2;
      front = fa.z;
      ext.x0 = Math.min(ext.x0, -lw / 2 - 0.01, -0.05); ext.x1 = Math.max(ext.x1, fa.ex + lw / 2, 0.05);
      yG0 = -(tl + 0.004) - 0.05;                                        /* gripper bottom, from the shoulder link bottom */
      tcp0 = yG0 + 0.004;
    } else {
      front = d - back;
    }
    /* heights: the robot origin sits on the rail carriage, on a mounting plate, or on the floor */
    var oy = rail ? rh : (ext.x1 - ext.x0 < w - 0.004 ? 0.01 : 0), H = h - oy, yS;   /* yS: shoulder link bottom at rest */
    if (st.lift === 'carriage') yS = H - tl - 0.02;
    else if (st.lift === 'ring') yS = H - tl - 0.03;
    else yS = H - tl - 0.006;
    var zo = back - d / 2;                                               /* robot frame z in the instrument */
    var xo = rail ? 0 : -(ext.x0 + ext.x1) / 2;
    var park = rail ? -w / 2 + Math.max(-ext.x0, rb, cw / 2) + 0.03 : 0;

    /* ---- mount: a plate that fills w, or a rail ---- */
    var host = k, Y0 = 0;
    if (rail) {
      k.box(w, rh - 0.03, rd, 0, 0, zo, 'body2');
      [-1, 1].forEach(function (s) { k.line([[-w / 2 + 0.02, rh - 0.03, zo + s * rd * 0.3], [w / 2 - 0.02, rh - 0.03, zo + s * rd * 0.3]], 'soft'); });
      host = k.part('carriage', [park, rh, zo]);
      host.box(Math.max(0.2, 2 * Math.max(cw / 2, rb) + 0.04), 0.03, rd + 0.02, 0, -0.03, 0, 'metal');
      back = Math.max(back, (rd + 0.02) / 2);
    } else if (oy > 0) {
      k.box(w, oy, Math.min(d, 2 * back), 0, 0, zo, 'base', { edge: 'soft' });
      Y0 = oy;
    }
    var R = host === k ? [xo, Y0, zo] : [0, 0, 0];                      /* robot origin in the host */
    function hb(w_, h_, d_, x, y, z, c, o) { host.box(w_, h_, d_, R[0] + x, R[1] + y, R[2] + z, c, o); }
    function hc(r, hh, x, y, z, c, o) { host.cyl(r, hh, R[0] + x, R[1] + y, R[2] + z, c, o); }
    var Yt = H;                                                          /* top of the robot above its origin */

    /* ---- column and base ---- */
    if (rb > 0) hc(rb, 0.035, 0, 0, 0, crane ? 'base' : 'body2', { seg: 32 });
    var y0c = rb > 0 ? 0.035 : 0;
    if (sty === 'pf400') {
      hb(cw + 2 * pfw, 0.014, cd + 0.04, 0, 0, 0, 'body2');
      host.ext(TW.rrect(cw, cd, 0.022, 3), Yt - 0.014, R[0], R[1] + 0.014, R[2] - cd / 2, 'body', { axis: 'y' });
      hb(cw * 0.5, Yt - 0.06, 0.002, 0, 0.03, cd / 2 + 0.0005, 'dark', { edge: false });
      if (lightOn) TW.statusbar(host, 0.05, R[0] + cw / 2 + 0.001, R[1] + Yt - 0.08, R[2] + cd / 4, { face: 'right', vertical: true, h: 0.005 });
    } else if (sty === 'kx2') {
      hc(cw / 2, yS - 0.09 - y0c, 0, y0c, 0, 'body', { seg: 24, outline: 2 });
      if (lightOn) hc(cw / 2 + 0.001, 0.008, 0, yS - 0.13, 0, 'accent', { seg: 24, edge: false });
    } else if (sty === 'spinnaker') {
      hc(cw / 2, Yt - y0c, 0, y0c, 0, 'body2', { seg: 24, outline: 2 });
      hc(cw / 2 + 0.01, 0.012, 0, Yt - 0.012, 0, 'body', { seg: 24 });
      if (lightOn) hc(cw / 2 + 0.002, 0.006, 0, y0c + 0.05, 0, 'accent', { seg: 24, edge: false });
    }

    /* ---- the moving chain ---- */
    var lift, sh, el, wr, fl, fr, turret = null, reachP = null, liftMin, liftMax;
    var pv = host === k ? [xo, Y0, zo] : [0, 0, 0];
    if (!crane) {
      lift = host.part('lift', [pv[0] + xs, pv[1] + yS, pv[2] + zs]);
      if (st.lift === 'carriage') {
        lift.box(cw + 0.02, 0.13, 0.075, -xs, -0.11, -zs + cd / 2 + 0.035, 'body2');
        lift.cyl(lw / 2 + 0.006, 0.11, 0, -0.11, 0, 'body2', { seg: 20 });
        liftMin = -(yS - 0.2); liftMax = 0;
      } else if (st.lift === 'ring') {
        lift.cyl(cw / 2 + 0.016, 0.14, -xs, -0.12, -zs, 'body', { seg: 24 });
        lift.box(lw + 0.01, 0.06, zs - cw / 2, 0, -0.04, -(zs - cw / 2) / 2, 'body');
        liftMin = -(yS - 0.22); liftMax = 0;
      } else {
        /* telescoping inner column: hidden in the outer one at rest */
        lift.cyl(cw / 2 - 0.012, yS * 0.7, 0, -yS * 0.7 - 0.02, 0, 'metal', { seg: 20, outline: 2 });
        lift.cyl(cw / 2 + 0.004, 0.08, 0, -0.08, 0, 'body', { seg: 24 });
        liftMin = 0; liftMax = Math.min(yS * 0.6, 0.45);
      }
      if (f.lift_mm > 0) { var lm = mm(f.lift_mm); if (liftMax > 0) liftMax = Math.min(liftMax, lm); else liftMin = Math.max(liftMin, -lm); }
      sh = lift.part('shoulder', [0, 0, 0], { rot: [0, a, 0] });
      sh.cyl(lw / 2 + 0.004, tl + 0.006, 0, 0, 0, 'body', { seg: 20 });
      sh.ext(stad([0, 0], [0, L1], lw / 2), tl, 0, 0, 0, 'body', { axis: 'y', smooth: true });
      sh.cyl(lw * 0.36, 0.006, 0, tl, L1, 'dark', { seg: 16, edge: 'soft' });
      el = sh.part('elbow', [0, 0, L1], { rot: [0, a2 - a, 0] });
      el.ext(stad([0, 0], [0, L2], lw * 0.42), tl * 0.8, 0, -(tl * 0.8) - 0.004, 0, 'body', { axis: 'y', smooth: true });
      el.cyl(lw * 0.3, 0.006, 0, -0.004, L2, 'dark', { seg: 12, edge: false });
      wr = el.part('wrist', [0, 0, L2], { rot: [0, -a2, 0] });
      wr.box(0.09, 0.05, 0.07, 0, yG0, 0, 'dark');
      wr.box(0.1, 0.01, 0.03, 0, yG0, 0.03, 'metal', { edge: 'soft' });
      fl = wr.part('finger_l', [-FC, yG0, 0]); fr = wr.part('finger_r', [FC, yG0, 0]);
      [fl, fr].forEach(function (q) { q.box(0.006, 0.03, 0.14, 0, 0, 0.1, 'metal', { edge: 'soft' }); });
    } else {
      /* turning column with a carriage and a radial arm */
      var colH = Yt - y0c, cy0 = Yt - 0.14, beamY = 0.0, bl = Math.max(0.25, front + 0.1);
      turret = host.part('turret', [pv[0], pv[1] + y0c, pv[2]]);
      turret.cyl(rb * 0.62, 0.03, 0, 0, 0, 'body2', { seg: 24 });
      turret.box(cw, colH - 0.03, cw, 0, 0.03, 0, 'body');
      turret.box(cw * 0.4, colH - 0.1, 0.002, 0, 0.06, cw / 2 + 0.0005, 'dark', { edge: false });
      if (lightOn) TW.statusbar(turret, 0.04, cw / 2 + 0.001, colH - 0.06, 0, { face: 'right', vertical: true, h: 0.005 });
      lift = turret.part('lift', [0, cy0 - y0c, 0]);
      lift.box(cw + 0.05, 0.09, cw + 0.05, 0, -0.045, 0, 'body2');
      reachP = lift.part('reach', [0, 0, 0]);
      /* the beam slides in a sleeve on the front of the carriage; it never enters the column. Its front end carries
         the gripper, the plate hangs under it. The travel is known from the stations ring (below). */
      var bf = front, gO = bf - 0.035, Rs0 = Math.max(rb + S.w / 2 + 0.05, gO, reach), dr0 = Rs0 - gO;
      var rMin = Math.min(0, dr0 + (stations === 'hotels' ? -0.12 : 0)), bb = Math.min(bf - 0.06, cw / 2 + 0.01 - rMin);
      var zc = cw / 2 + 0.025, zf = Math.max(zc + 0.04, Math.min(bb + dr0 + 0.05, bf - 0.08));
      lift.box(0.075, 0.06, zf - zc, 0, beamY - 0.03, (zc + zf) / 2, 'body2');
      reachP.box(0.055, 0.04, bf - bb, 0, beamY - 0.02, (bf + bb) / 2, 'body');
      reachP.box(0.07, 0.06, 0.07, 0, -0.08, bf - 0.035, 'dark');
      yG0 = -0.08 - 0.045; tcp0 = yG0 + 0.004; gOff = bf - 0.035;
      fl = reachP.part('finger_l', [-FC, -0.08, gOff]); fr = reachP.part('finger_r', [FC, -0.08, gOff]);
      [fl, fr].forEach(function (q) { q.box(0.006, 0.05, 0.06, 0, -0.049, 0, 'metal', { edge: 'soft' }); });
      tcp0 = -0.08 - 0.049 + 0.003;
      liftMin = -(cy0 - 0.2); liftMax = 0;
    }

    /* ---- stations and the poses that reach them (robot frame: origin at the column axis on the mount) ---- */
    var P = { R: { c: 0, y: 0, s: 0, e: 0, w: 0, t: 0, r: 0 } }, yTCP, tA, tB, kind = stations;
    var Rr = rail ? { x: park, z: zo } : { x: xo, z: zo };
    if (!crane) yTCP = oy + yS + tcp0; else yTCP = oy + (Yt - 0.14) + tcp0;
    function scaraIK(px, pz, py, yaw, c) {
      var wx = px - gOff * Math.sin(yaw) - xs, wz = pz - gOff * Math.cos(yaw) - zs, D = Math.sqrt(wx * wx + wz * wz);
      D = clamp(D, Math.abs(L1 - L2) + 1e-4, L1 + L2 - 1e-4);
      var be = Math.atan2(wx, wz), c1 = Math.acos(clamp((L1 * L1 + D * D - L2 * L2) / (2 * L1 * D), -1, 1));
      var a1 = be + c1, ex = L1 * Math.sin(a1), ez = L1 * Math.cos(a1), a2w = Math.atan2(wx - ex, wz - ez);
      var s = wrapA(a1 - a), e = wrapA(a2w - a2 - s);
      return { c: c || 0, y: py - yTCP, s: s, e: e, w: wrapA(yaw - s - e), t: 0, r: 0 };
    }
    function scaraFK(q) {
      var a1 = a + q.s, a2w = a2 + q.s + q.e, yw = q.s + q.e + q.w;
      var x = xs + L1 * Math.sin(a1) + L2 * Math.sin(a2w) + gOff * Math.sin(yw), z = zs + L1 * Math.cos(a1) + L2 * Math.cos(a2w) + gOff * Math.cos(yw);
      return [Rr.x + q.c + x, yTCP + q.y, Rr.z + z, yw];
    }
    function craneFK(q) {
      var r0 = gOff + q.r;
      return [Rr.x + q.c + r0 * Math.sin(q.t), yTCP + q.y, Rr.z + r0 * Math.cos(q.t), q.t];
    }
    var FK = crane ? craneFK : scaraFK;
    var Lr = crane ? gOff : (L1 + L2 + gOff);
    var stn = null, WA, WB, lift2 = 0.05;
    function liftOK(y) { return clamp(y - yTCP, liftMin, liftMax) + yTCP; }
    if (stations !== 'none') stn = k.part('stations', [0, 0, 0], { accessory: true });
    if (!crane) {
      /* 2 side tables at 2 heights, in front of the robot to the left and right (or at the 2 ends of the rail) */
      var yA = liftOK(liftMax > 0 ? yTCP + 0.02 : Math.max(0.12, yTCP - (yTCP - 0.12) * 0.75));
      var yB = liftOK(liftMax > 0 ? yTCP + liftMax * 0.8 : Math.max(0.12, yTCP - (yTCP - 0.12) * 0.3));
      var rr = 0.78 * Lr, angA = -1.15, angB = 1.15, cA = 0, cB = 0;
      if (rail) { cA = clamp(-w * 0.3, park, -park) - park; cB = clamp(w * 0.3, park, -park) - park; angA = angB = 0; rr = 0.72 * Lr; }
      var pA = [xs + rr * Math.sin(angA), zs + rr * Math.cos(angA)], pB = [xs + rr * Math.sin(angB), zs + rr * Math.cos(angB)];
      P.A = scaraIK(pA[0], pA[1], yA, Math.atan2(pA[0] - xs, pA[1] - zs), cA);
      P.B = scaraIK(pB[0], pB[1], yB, Math.atan2(pB[0] - xs, pB[1] - zs), cB);
      P.Au = JSON.parse(JSON.stringify(P.A)); P.Au.y += lift2; P.Bu = JSON.parse(JSON.stringify(P.B)); P.Bu.y += lift2;
      if (P.Au.y > liftMax + 1e-6 && liftMax <= 0) { P.A.y -= lift2; P.Au.y -= lift2; }
      if (P.Bu.y > liftMax + 1e-6 && liftMax <= 0) { P.B.y -= lift2; P.Bu.y -= lift2; }
      WA = FK(P.A); WB = FK(P.B);
      if (stn) [WA, WB].forEach(function (W) {
        var ty = W[1] - 0.012, tw = 0.2, td = 0.16;
        stn.at([W[0], 0, W[2]], W[3], function () {
          if (ty > 0.06) {
            /* a small pedestal: foot plate, 1 square post, top plate */
            stn.box(tw * 0.85, 0.012, td * 0.85, 0, 0, 0, '#dde0e3', { edge: 'soft' });
            stn.box(0.05, ty - 0.028, 0.05, 0, 0.012, 0, 'metal', { edge: 'soft' });
            stn.box(tw, 0.016, td, 0, ty - 0.016, 0, '#dde0e3');
          }
          stn.box(S.d + 0.016, 0.012, S.w + 0.016, 0, Math.max(0, ty), 0, '#d9dcdf');
        });
      });
    } else {
      /* a ring of stacks or hotels around the base; the plate goes from the left one to the right one */
      var n = Math.round(clamp(f.n_stations, 2, 10)), Rs = Math.max(rb + S.w / 2 + 0.05, gOff, reach), hotel = stations === 'hotels';
      var angs = [], nA = 0, nB = 0;
      for (i = 0; i < n; i++) angs.push(PI / 2 + i * PI / Math.max(1, n - 1));
      var pitch = S.h + 0.0005, hS = Math.max(0.2, yTCP - 0.25), nMax = Math.floor((hS - 0.02) / pitch);
      var hy = [0.3, 0.55];                                             /* hotel shelves used, as fractions of the height */
      var topA, topB;
      if (hotel) { topA = 0.03 + hS * hy[0]; topB = 0.03 + hS * hy[1]; }
      else { nA = Math.max(3, Math.round(nMax * 0.8)); nB = Math.max(2, Math.round(nMax * 0.35)); topA = 0.02 + (nA - 1) * pitch; topB = 0.02 + nB * pitch; }
      var dr = Rs - gOff, rIn = hotel ? -0.12 : 0;
      P.A = { c: 0, y: liftOK(topA) - yTCP, s: 0, e: 0, w: 0, t: angs[n - 1] - 2 * PI, r: dr };
      P.B = { c: 0, y: liftOK(topB) - yTCP, s: 0, e: 0, w: 0, t: angs[0], r: dr };
      P.Au = { c: 0, y: P.A.y + (hotel ? 0 : lift2), s: 0, e: 0, w: 0, t: P.A.t, r: dr + rIn };
      P.Bu = { c: 0, y: P.B.y + (hotel ? 0 : lift2), s: 0, e: 0, w: 0, t: P.B.t, r: dr + rIn };
      WA = FK(P.A); WB = FK(P.B);
      if (stn) angs.forEach(function (an, j) {
        stn.at([Rr.x + Rs * Math.sin(an), 0, Rr.z + Rs * Math.cos(an)], an, function () {
          if (hotel) {
            var hw = S.d + 0.03, hd = S.w + 0.03, ns = 8, sp = hS / ns;
            stn.box(hw, 0.012, hd, 0, 0, 0, 'body2');
            [-1, 1].forEach(function (s) { stn.box(0.01, hS, hd, s * (hw / 2 - 0.005), 0.012, 0, 'body', { edge: 'soft' }); });
            stn.box(hw, hS, 0.008, 0, 0.012, hd / 2 - 0.004, 'body', { edge: 'soft' });
            stn.box(hw, 0.012, hd, 0, hS + 0.012, 0, 'body2');
            for (i = 1; i < ns; i++) stn.line([[-hw / 2 + 0.01, 0.012 + i * sp, -hd / 2], [-hw / 2 + 0.01, 0.012 + i * sp, hd / 2], [hw / 2 - 0.01, 0.012 + i * sp, hd / 2], [hw / 2 - 0.01, 0.012 + i * sp, -hd / 2]], 'soft');
            for (i = 0; i < ns; i += 2) if ((i + j) % 3 !== 0) TW.plate(stn, 0, 0.03 + i * sp, 0, { ry: PI / 2, wells: 0 });
          } else {
            var nn = j === n - 1 ? nA - 1 : j === 0 ? nB : Math.max(2, Math.round(nMax * (0.3 + 0.5 * ((j * 7) % 5) / 4)));
            stn.box(S.d + 0.03, 0.02, S.w + 0.03, 0, 0, 0, 'body2');
            [-1, 1].forEach(function (aa) { [-1, 1].forEach(function (bb) { stn.box(0.006, hS, 0.006, aa * (S.d / 2 + 0.008), 0.02, bb * (S.w / 2 - 0.02), 'metal', { edge: false }); }); });
            if (nn > 0) TW.stack(stn, 0, 0.02, 0, nn, { ry: PI / 2, pitch: pitch });
          }
        });
      });
    }
    var item = null;
    if (stations !== 'none') { item = k.part('item', [WA[0], WA[1], WA[2]], { accessory: true, rot: [0, WA[3], 0] }); plateItem(item); }

    /* ---- timeline: rest, A to B, rest, B to A, rest ---- */
    var TL = [[0, 'R', 'c'], [0.03, 'R', 'c'], [0.13, 'Au', 'o'], [0.165, 'A', 'o'], [0.19, 'A', 'g'], [0.225, 'Au', 'g'],
      [0.33, 'Bu', 'g'], [0.365, 'B', 'g'], [0.39, 'B', 'o'], [0.425, 'Bu', 'o'], [0.5, 'R', 'c'], [0.53, 'R', 'c'],
      [0.6, 'Bu', 'o'], [0.635, 'B', 'o'], [0.66, 'B', 'g'], [0.695, 'Bu', 'g'], [0.8, 'Au', 'g'], [0.835, 'A', 'g'],
      [0.86, 'A', 'o'], [0.895, 'Au', 'o'], [0.97, 'R', 'c'], [1, 'R', 'c']];
    function keys(ch) { return TL.map(function (e) { return [e[0], P[e[1]][ch]]; }); }
    var K = {}, KG = TL.map(function (e) { return [e[0], e[2] === 'o' ? FO : e[2] === 'g' ? FG : FC]; });
    ['c', 'y', 's', 'e', 'w', 't', 'r'].forEach(function (ch) { K[ch] = keys(ch); });

    return k.done({
      animate: function (t, parts) {
        var u = TW.loop(t), q = {}, g = TW.key(u, KG), p;
        for (var ch in K) q[ch] = TW.key(u, K[ch]);
        if (parts.carriage) TW.slide(parts.carriage, q.c, 0, 0);
        TW.slide(parts.lift, 0, q.y, 0);
        if (parts.shoulder) {
          TW.turn(parts.shoulder, 0, q.s, 0); TW.turn(parts.elbow, 0, q.e, 0); TW.turn(parts.wrist, 0, q.w, 0);
        } else {
          TW.turn(parts.turret, 0, q.t, 0); TW.slide(parts.reach, 0, 0, q.r);
        }
        TW.slide(parts.finger_l, -(g - FC), 0, 0); TW.slide(parts.finger_r, g - FC, 0, 0);
        if (parts.item) {
          if (u < 0.165 || u >= 0.86) p = WA; else if (u >= 0.39 && u < 0.635) p = WB; else p = FK(q);
          parts.item.position.set(p[0], p[1], p[2]);
          TW.turn(parts.item, 0, p[3] - WA[3], 0);
        }
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('scara_plate_mover'); } }

/* ---- six_axis_arm ---- */
try {
/* arch/six_axis_arm.js - articulated arms: collaborative and industrial 6 and 7 joint arms, and dual-arm torsos.
   A mount (table flange, pedestal or linear rail), a chain of joint housings and links, a gripper, and (as an
   accessory) 2 nests the arm moves a plate or a vial between.
   dims_mm of an arm is the box around its REST pose: upper arm upright, forearm level and pointing forward, tool
   pointing down. The builder takes the upper arm length from h and the forearm length from d, so write dims_mm
   from the published link lengths (see the specs for worked examples).
   A drawing only: the joints follow a fixed loop to show how the arm moves. */
(function (TW) {
  'use strict';
  var S = TW.SBS, PI = Math.PI, clamp = TW.clamp;

  /* ===== ARM KIT begin: the same block is in mobile_manipulator.js; keep both copies identical ===== */
  /* Lengths in units of R, the radius of the shoulder housing. jr = R in metres for a 1 m reach; R grows with
     reach^0.6. r = housing radii [base, shoulder, elbow, wrist]. xu, xf, xw = lateral positions of the upper arm,
     forearm and tool axis (UR-like arms step sideways; inline arms do not). hb = shoulder axis height. fr = forearm
     rise above the elbow axis. L3 = drop from the wrist pitch axis to the next joint (offset wrists). L4 = drop to
     the tool flange. wz = forward offset of the tool axis from the wrist pitch axis. lr = link radii. */
  var ARM_STYLE = {
    ur:         { jr: 0.083, hb: 2.2, r: [1, 1, 0.84, 0.62], xu: 1.85, xf: 0.1, xw: 1.79, L3: 1.34, L4: 1.3, wz: 0, fr: 0,
                  lr: [0.6, 0.5], link: 'tube', wrist: 'offset', base: 'flange', caps: 'accent', seven: false, knuckle: false, grip: 'plate' },
    xarm:       { jr: 0.064, hb: 5.1, r: [1, 1, 0.92, 0.78], xu: 0, xf: 0, xw: 0, L3: 0, L4: 1.87, wz: 1.46, fr: 1.5,
                  lr: [0.82, 0.74], link: 'slab', wrist: 'inline', base: 'flange', caps: 'dark', seven: false, knuckle: false, grip: 'parallel' },
    franka:     { jr: 0.072, hb: 5.05, r: [1, 1, 0.96, 0.82], xu: 0, xf: 0, xw: 0, L3: 0, L4: 1.6, wz: 1.33, fr: 0,
                  lr: [0.86, 0.78], link: 'slab', wrist: 'inline', base: 'block', caps: 'body2', seven: true, knuckle: true, grip: 'hand' },
    kinova:     { jr: 0.05, hb: 6.0, r: [1, 1, 0.88, 0.76], xu: 0, xf: 0, xw: 0, L3: 0, L4: 3.5, wz: 0, fr: 0,
                  lr: [0.58, 0.52], link: 'tube', wrist: 'inline', base: 'flange', caps: 'body', seven: true, knuckle: false, grip: 'parallel' },
    industrial: { jr: 0.06, hb: 4.35, r: [1, 0.96, 0.82, 0.64], xu: 0, xf: 0, xw: 0, L3: 0, L4: 2.25, wz: 0, fr: 1.2,
                  lr: [0.86, 0.62], link: 'slab', wrist: 'inline', base: 'tower', caps: 'none', seven: false, knuckle: false, grip: 'parallel' },
    iiwa:       { jr: 0.088, hb: 4.6, r: [1, 1, 0.94, 0.82], xu: 0, xf: 0, xw: 0, L3: 0, L4: 1.65, wz: 0, fr: 0,
                  lr: [0.9, 0.84], link: 'slab', wrist: 'inline', base: 'flange', caps: 'metal', seven: true, knuckle: false, grip: 'parallel' },
    yumi:       { jr: 0.058, hb: 1.7, r: [1, 1, 0.9, 0.8], xu: 0, xf: 0, xw: 0, L3: 0, L4: 1.9, wz: 0.9, fr: 0,
                  lr: [0.82, 0.74], link: 'slab', wrist: 'inline', base: 'none', caps: 'dark', seven: true, knuckle: false, grip: 'small' }
  };
  /* grippers: glen = flange to the tool point (the bottom of the item held); closed, grip, open = finger centre
     distance from the tool axis at rest, holding the item, and open */
  var ARM_GRIP = {
    plate:    { len: 0.099, fw: 0.008, closed: 0.052, open: S.w / 2 + 0.016, item: 'plate' },
    parallel: { len: 0.132, fw: 0.012, closed: 0.008, open: 0.032, item: 'vial' },
    hand:     { len: 0.11, fw: 0.018, closed: 0.012, open: 0.036, item: 'vial' },
    small:    { len: 0.1, fw: 0.01, closed: 0.008, open: 0.026, item: 'vial' },
    none:     { len: 0, fw: 0, closed: 0, open: 0, item: 'none' }
  };
  var VIAL = { r: 0.0075, h: 0.05 };

  function armMake(st, o) {
    var R = o.R, A = {
      R: R, r: st.r.map(function (v) { return v * R; }), hb: st.hb * R, xu: st.xu * R, xf: st.xf * R, xw: st.xw * R,
      L3: st.L3 * R, L4: st.L4 * R, wz: st.wz * R, fr: st.fr * R, lr: [st.lr[0] * R, st.lr[1] * R],
      link: (o.link && o.link !== 'auto') ? o.link : st.link, wrist: st.wrist,
      base: (o.base && o.base !== 'auto') ? o.base : st.base,
      caps: (o.caps && o.caps !== 'auto') ? o.caps : st.caps,
      seven: Number(o.joints) === 7 || (Number(o.joints) !== 6 && st.seven), knuckle: st.knuckle,
      light: o.light || 'none', gripper: (o.gripper && o.gripper !== 'auto') ? o.gripper : st.grip,
      gc: o.gc || '#8f969d', L1: 1, L2: 1
    };
    /* small arms get small grippers (the plate gripper keeps its size: it fits the plate) */
    var g0 = ARM_GRIP[A.gripper] || ARM_GRIP.none, gs = A.gripper === 'plate' ? 1 : clamp(R / 0.055, 0.5, 1.4);
    A.gs = gs;
    A.G = { item: g0.item, closed: g0.closed * gs, fw: g0.fw * gs,
      grip: g0.item === 'plate' ? S.w / 2 + 0.0005 + g0.fw / 2 : VIAL.r + g0.fw * gs / 2,
      glen: g0.item === 'plate' ? g0.len : g0.item === 'vial' ? g0.len * gs + 0.02 : 0 };
    A.G.open = Math.max(g0.open * gs, A.G.grip + 0.008);
    A.Lt = A.L3 + A.L4 + A.G.glen;
    return A;
  }

  /* a stand-in part that only records the bounding box of what is drawn on it (translations only) */
  function Meter(b, o) { this.b = b || [1e9, 1e9, 1e9, -1e9, -1e9, -1e9]; this.o = o || [0, 0, 0]; }
  Meter.prototype._a = function (x0, y0, z0, x1, y1, z1) {
    var b = this.b, o = this.o;
    b[0] = Math.min(b[0], o[0] + Math.min(x0, x1)); b[3] = Math.max(b[3], o[0] + Math.max(x0, x1));
    b[1] = Math.min(b[1], o[1] + Math.min(y0, y1)); b[4] = Math.max(b[4], o[1] + Math.max(y0, y1));
    b[2] = Math.min(b[2], o[2] + Math.min(z0, z1)); b[5] = Math.max(b[5], o[2] + Math.max(z0, z1));
    return this;
  };
  Meter.prototype.box = function (w, h, d, x, y, z) { return this._a(x - w / 2, y, z - d / 2, x + w / 2, y + h, z + d / 2); };
  Meter.prototype.cyl = function (r, h, x, y, z, c, o) {
    o = o || {};
    var r2 = o.r2 === undefined ? r : o.r2, m = Math.max(r, r2), ax = o.axis || 'y';
    if (ax === 'x') return this._a(x, y - m, z - m, x + h, y + m, z + m);
    if (ax === 'z') return this._a(x - m, y - m, z, x + m, y + m, z + h);
    return this._a(x - m, y, z - m, x + m, y + h, z + m);
  };
  Meter.prototype.ext = function (pr, len, x, y, z, c, o) {
    var ax = (o && o.axis) || 'x', u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    pr.forEach(function (p) { u0 = Math.min(u0, p[0]); u1 = Math.max(u1, p[0]); v0 = Math.min(v0, p[1]); v1 = Math.max(v1, p[1]); });
    if (ax === 'x') return this._a(x - len / 2, y + v0, z + u0, x + len / 2, y + v1, z + u1);
    if (ax === 'z') return this._a(x + u0, y + v0, z - len / 2, x + u1, y + v1, z + len / 2);
    return this._a(x + u0, y, z + v0, x + u1, y + len, z + v1);
  };
  Meter.prototype.line = function (pts) { var s = this; pts.forEach(function (p) { s._a(p[0], p[1], p[2], p[0], p[1], p[2]); }); return s; };
  Meter.prototype.part = function (name, pv) { return new Meter(this.b, [this.o[0] + pv[0], this.o[1] + pv[1], this.o[2] + pv[2]]); };

  /* cylinders along x, along z, and upright */
  function hx(p, r, x0, x1, y, z, c, o) { o = o || {}; o.axis = 'x'; return p.cyl(r, x1 - x0, x0, y, z, c, o); }
  function hz(p, r, z0, z1, x, y, c, o) { o = o || {}; o.axis = 'z'; return p.cyl(r, z1 - z0, x, y, z0, c, o); }
  function vy(p, r, y0, y1, x, z, c, o) { return p.cyl(r, y1 - y0, x, y0, z, c, o || {}); }
  /* side profile (u = z, v = y) of a link with round ends of radius r around points a and b */
  function stad(a, b, r, n) {
    var ph = Math.atan2(b[1] - a[1], b[0] - a[0]), pts = [], i, t;
    n = n || 6;
    for (i = 0; i <= n; i++) { t = ph - PI / 2 + PI * i / n; pts.push([b[0] + r * Math.cos(t), b[1] + r * Math.sin(t)]); }
    for (i = 0; i <= n; i++) { t = ph + PI / 2 + PI * i / n; pts.push([a[0] + r * Math.cos(t), a[1] + r * Math.sin(t)]); }
    return pts;
  }

  /* the gripper hangs from the flange at y0 of the tool roll part p; adds 2 finger parts */
  function armGripper(p, A, y0, pre) {
    var g = A.gripper, G = A.G, q = A.gs, fl, fr, gc = A.gc, fy, fb;
    if (g === 'none') return;
    if (g === 'plate') {
      p.box(0.09, 0.045, 0.07, 0, y0 - 0.045, 0, gc);
      p.box(0.17, 0.012, 0.03, 0, y0 - 0.057, 0, 'metal', { edge: 'soft' });
      fy = y0 - 0.057; fb = [0.008, 0.045, 0.05];
    } else if (g === 'parallel') {
      vy(p, 0.034 * q, y0 - 0.075 * q, y0, 0, 0, gc, { seg: 16 });
      p.box(0.085 * q, 0.012 * q, 0.034 * q, 0, y0 - 0.087 * q, 0, gc, { edge: 'soft' });
      fy = y0 - 0.087 * q; fb = [0.012 * q, 0.045 * q, 0.022 * q];
    } else if (g === 'hand') {
      p.ext(TW.rrect(0.07 * q, 0.06 * q, [0.018 * q, 0.018 * q, 0.008 * q, 0.008 * q], 3), 0.19 * q, 0, y0 - 0.06 * q, 0, 'body', { smooth: true });
      p.box(0.192 * q, 0.012 * q, 0.05 * q, 0, y0 - 0.044 * q, 0, 'dark', { edge: false });
      fy = y0 - 0.06 * q; fb = [0.018 * q, 0.05 * q, 0.022 * q];
    } else {
      p.box(0.05 * q, 0.065 * q, 0.045 * q, 0, y0 - 0.065 * q, 0, gc);
      fy = y0 - 0.065 * q; fb = [0.01 * q, 0.035 * q, 0.016 * q];
    }
    fl = p.part(pre + 'finger_l', [-G.closed, fy, 0]);
    fr = p.part(pre + 'finger_r', [G.closed, fy, 0]);
    [fl, fr].forEach(function (f) { f.box(fb[0], fb[1], fb[2], 0, -fb[1], 0, g === 'hand' ? 'dark' : 'metal', { edge: 'soft' }); });
  }

  /* draws the arm on p, its origin on the mount surface on the base axis, forearm along +z. Parts:
     j1 (base yaw), j2 (shoulder), j3 (elbow), j4 (wrist pitch), j6 (tool roll), finger_l, finger_r */
  function drawArm(p, A, pre) {
    var R = A.R, r1 = A.r[0], r2 = A.r[1], r3 = A.r[2], r4 = A.r[3], off = A.wrist === 'offset';
    var cap = A.caps !== 'none' ? A.caps : null, ct = Math.max(0.003, 0.06 * R), H = 'body', L = 'body2';
    /* dark caps are many and large: tone them down so a row of arms does not read as a row of black discs */
    var capDark = cap === 'dark';
    if (capDark && p.kit && p.kit.c) cap = TW.mix(p.kit.c.dark, p.kit.c.body, 0.28);
    var yj = 0, hl = 1.04 * R, xu = A.xu, xf = A.xf, xw = A.xw, L1 = A.L1, L2 = A.L2, fr = A.fr;
    function caps2(q, r, x0, x1, y, z, both) {
      if (!cap) return;
      hx(q, r * 0.86, x1, x1 + ct, y, z, cap, { edge: 'soft' });
      if (both) hx(q, r * 0.86, x0 - ct, x0, y, z, cap, { edge: 'soft' });
    }
    /* ---- static base ---- */
    if (A.base === 'block') {
      p.ext(TW.rrect(3.3 * R, 1.5 * R, [0.55 * R, 0.55 * R, 0, 0], 3), 2.5 * R, 0, 0, -0.55 * R, H, { smooth: true });
      yj = Math.max(2.1 * R, A.hb - 1.7 * R);
      vy(p, r1 * 0.97, 1.5 * R, yj, 0, 0, H);
    } else if (A.base === 'tower') {
      yj = Math.max(1.4 * R, A.hb * 0.5);
      p.ext(TW.rrect(2.5 * R, 2.5 * R, 0.5 * R, 3), yj * 0.62, 0, 0, -1.25 * R, H, { axis: 'y' });
      vy(p, r1, yj * 0.62, yj, 0, 0, H);
    } else if (A.base === 'flange') {
      p.cyl(1.12 * R, 0.1 * R, 0, 0, 0, L);
      yj = Math.max(0.6 * R, A.hb - 1.6 * R);
      vy(p, r1, 0.1 * R, yj, 0, 0, H);
    }
    if (yj > 0 && capDark) vy(p, r1 * 1.012, yj - 0.08 * R, yj, 0, 0, cap, { edge: false });
    if (yj > 0 && A.light === 'base') vy(p, r1 * 1.014, yj - 0.3 * R, yj - 0.22 * R, 0, 0, 'accent', { edge: false });

    /* ---- j1: turret up to the shoulder axis, and the shoulder housing ---- */
    var j1 = p.part(pre + 'j1', [0, yj, 0]), ys = A.hb - yj;
    vy(j1, r1, 0, ys, 0, 0, H);
    hx(j1, r2, -hl, hl, ys, 0, H);
    if (cap) { hx(j1, r2 * 0.86, -hl - ct, -hl, ys, 0, cap, { edge: 'soft' }); if (!off) hx(j1, r2 * 0.86, hl, hl + ct, ys, 0, cap, { edge: 'soft' }); }

    /* ---- j2: upper arm ---- */
    var j2 = j1.part(pre + 'j2', [0, ys, 0]);
    if (off) hx(j2, r2, hl, xu + 0.72 * R, 0, 0, H);
    if (A.link === 'slab') j2.ext(stad([0, 0], [0, L1], A.lr[0]), 1.3 * R, xu, 0, 0, L, { smooth: true });
    else vy(j2, A.lr[0], 0, L1, xu, 0, L, { outline: 2 });
    if (A.seven) {
      vy(j2, r2 * 0.92, L1 * 0.36, L1 * 0.6, xu, 0, H);
      if (cap) vy(j2, r2 * 0.93, L1 * 0.6, L1 * 0.6 + ct, xu, 0, cap, { edge: false });
    }

    /* ---- j3: elbow and forearm ---- */
    var j3 = j2.part(pre + 'j3', [0, L1, 0]);
    var e0 = off ? Math.min(xu, xf) - 0.72 * R : -1.0 * R, e1 = off ? Math.max(xu, xf) + 0.72 * R : 1.0 * R;
    hx(j3, r3, e0, e1, 0, 0, H);
    caps2(j3, r3, e0, e1, 0, 0, !off);
    if (A.knuckle) {
      j3.ext(stad([0, 0], [-1.3 * R, 0], r3 * 0.88), 1.5 * R, 0, 0, 0, L, { smooth: true });
      hx(j3, r3 * 0.95, -0.95 * R, 0.95 * R, 0, -1.3 * R, H);
      caps2(j3, r3 * 0.95, -0.95 * R, 0.95 * R, 0, -1.3 * R, true);
    }
    if (A.link === 'slab') j3.ext(stad([0, 0], [L2, fr], A.lr[1]), 1.2 * R, xf, 0, 0, L, { smooth: true });
    else {
      if (fr > 0.01 * R) vy(j3, A.lr[1], 0, fr, xf, 0, L);
      hz(j3, A.lr[1], 0, L2, xf, fr, L, { outline: 2 });
    }
    if (A.seven) {
      hz(j3, r4 * 1.04, L2 * 0.3, L2 * 0.54, xf, fr * 0.42, H);
      if (cap) hz(j3, r4 * 1.05, L2 * 0.54, L2 * 0.54 + ct, xf, fr * 0.54, cap, { edge: false });
    }

    /* ---- j4: wrist pitch ---- */
    var j4 = j3.part(pre + 'j4', [0, fr, L2]);
    if (off) {
      hx(j4, r4, xf - 0.66 * R, xw + r4, 0, 0, H);
      if (cap) hx(j4, r4 * 0.86, xf - 0.66 * R - ct, xf - 0.66 * R, 0, 0, cap, { edge: 'soft' });
      vy(j4, r4, -A.L3, 0, xw, 0, H);
      hz(j4, r4, -r4, r4, xw, -A.L3, H);
      if (cap) hz(j4, r4 * 0.86, r4, r4 + ct, xw, -A.L3, cap, { edge: 'soft' });
    } else {
      hx(j4, r4, -1.25 * r4, 1.25 * r4, 0, 0, H);
      caps2(j4, r4, -1.25 * r4, 1.25 * r4, 0, 0, true);
      if (A.wz > 0.01 * R) j4.ext(stad([0, 0], [A.wz, 0], r4 * 0.8), 1.4 * r4, 0, 0, 0, L, { smooth: true });
    }

    /* ---- j6: tool roll, flange and gripper ---- */
    var j6 = j4.part(pre + 'j6', [xw, -A.L3, A.wz]);
    vy(j6, r4 * 0.9, -A.L4 + 0.06 * R, -r4 * 0.6, 0, 0, H);
    vy(j6, r4 * 0.62, -A.L4, -A.L4 + 0.06 * R, 0, 0, 'metal', { edge: 'soft' });
    if (cap && off) vy(j6, r4 * 0.91, -A.L4 + 0.06 * R, -A.L4 + 0.06 * R + ct, 0, 0, cap, { edge: false });
    if (A.light === 'wrist') vy(j6, r4 * 0.91, -A.L4 + 0.2 * R, -A.L4 + 0.27 * R, 0, 0, 'accent', { edge: false });
    armGripper(j6, A, -A.L4, pre);
  }

  /* tool point (bottom of the held item) in the arm frame for joint values q = {psi, a2, a3, j6} */
  function armFK(A, q) {
    var s3 = q.a2 + q.a3, zE = A.L1 * Math.sin(q.a2), yE = A.hb + A.L1 * Math.cos(q.a2);
    var zW = zE + A.fr * Math.sin(s3) + A.L2 * Math.cos(s3), yW = yE + A.fr * Math.cos(s3) - A.L2 * Math.sin(s3);
    var zr = zW + A.wz, c = Math.cos(q.psi), s = Math.sin(q.psi);
    return { x: A.xw * c + zr * s, y: yW - A.Lt, z: -A.xw * s + zr * c, yaw: q.psi + q.j6 };
  }
  function wrapA(a) { while (a > PI) a -= 2 * PI; while (a < -PI) a += 2 * PI; return a; }
  /* joint values that put the tool point at t (arm frame) with the tool pointing down and the item turned to yaw */
  function armIK(A, t, yaw) {
    var zr = Math.sqrt(Math.max(1e-8, t.x * t.x + t.z * t.z - A.xw * A.xw));
    var psi = wrapA(Math.atan2(t.x, t.z) - Math.atan2(A.xw, zr));
    var Pz = zr - A.wz, Py = t.y + A.Lt - A.hb, L1 = A.L1, L2e = Math.sqrt(A.L2 * A.L2 + A.fr * A.fr), dl = Math.atan2(A.fr, A.L2);
    var D = clamp(Math.sqrt(Pz * Pz + Py * Py), Math.abs(L1 - L2e) + 1e-4, L1 + L2e - 1e-4);
    var be = Math.acos(clamp((L1 * L1 + D * D - L2e * L2e) / (2 * L1 * D), -1, 1));
    var ga = Math.acos(clamp((L1 * L1 + L2e * L2e - D * D) / (2 * L1 * L2e), -1, 1));
    var th1 = Math.atan2(Py, Pz) + be, th2 = th1 - (PI - ga), a2 = PI / 2 - th1, s3 = dl - th2;
    return { psi: psi, a2: a2, a3: s3 - a2, j6: wrapA(yaw - psi) };
  }
  /* pose the arm parts for joint values q and finger opening xo */
  function armPose(parts, A, q, xo, pre) {
    TW.turn(parts[pre + 'j1'], 0, q.psi, 0);
    TW.turn(parts[pre + 'j2'], q.a2, 0, 0);
    TW.turn(parts[pre + 'j3'], q.a3, 0, 0);
    TW.turn(parts[pre + 'j4'], -(q.a2 + q.a3), 0, 0);
    TW.turn(parts[pre + 'j6'], 0, q.j6, 0);
    if (parts[pre + 'finger_l']) {
      TW.slide(parts[pre + 'finger_l'], -(xo - A.G.closed), 0, 0);
      TW.slide(parts[pre + 'finger_r'], xo - A.G.closed, 0, 0);
    }
  }
  /* the item a gripper carries: a plate or a vial, its bottom centre at the part origin */
  function armItem(p, kind) {
    if (kind === 'plate') TW.plate(p, 0, 0, 0);
    else if (kind === 'vial') {
      p.cyl(VIAL.r * 0.85, VIAL.h * 0.5, 0, 0.002, 0, 'liquid', { glass: 0.55, edge: false, seg: 8 });
      p.cyl(VIAL.r, VIAL.h * 0.82, 0, 0, 0, 'glass', { glass: 0.3, seg: 10 });
      p.cyl(VIAL.r * 1.05, VIAL.h * 0.18, 0, VIAL.h * 0.82, 0, 'dark', { seg: 10, edge: 'soft' });
    }
  }
  /* a nest for the item, its top at world height y (the item bottom sits at y, or 20 mm lower in a vial rack).
     stand = a small side table from the floor up to the nest */
  function armNest(p, kind, x, y, z, stand) {
    var top = kind === 'vial' ? y + 0.02 : y, hn = kind === 'vial' ? 0.035 : 0.012, ty = top - hn;
    if (stand && ty > 0.08) {
      /* a small pedestal: foot plate, 1 square post, top plate (fewer lines than a 4-legged table) */
      var tw = kind === 'vial' ? 0.16 : 0.2, td = kind === 'vial' ? 0.13 : 0.15, pw = 0.045;
      p.box(tw * 0.9, 0.012, td * 0.9, x, 0, z, '#dde0e3', { edge: 'soft' });
      p.box(pw, ty - 0.028, pw, x, 0.012, z, 'metal', { edge: 'soft' });
      p.box(tw, 0.016, td, x, ty - 0.016, z, '#dde0e3');
    } else ty = 0;
    if (kind === 'vial') {
      p.box(0.085, top - ty, 0.04, x, ty, z, '#d9dcdf');
      [-0.027, 0.027].forEach(function (dx) {
        p.cyl(VIAL.r, VIAL.h * 0.62, x + dx, top - 0.02, z, 'glass', { glass: 0.3, seg: 8 });
        p.cyl(VIAL.r * 1.05, VIAL.h * 0.18, x + dx, top - 0.02 + VIAL.h * 0.62, z, 'dark', { seg: 8, edge: false });
      });
    } else p.box(S.w + 0.016, top - ty, S.d + 0.016, x, ty, z, '#d9dcdf');
  }
  /* the shared pick and place timeline: rest, pick at A, place at B, rest, pick at B, place at A, rest.
     Each key: [u, pose name, gripper state]. c = closed (rest), o = open, g = holding the item. */
  var ARM_TL = [[0, 'R', 'c'], [0.03, 'R', 'c'], [0.13, 'Au', 'o'], [0.165, 'A', 'o'], [0.19, 'A', 'g'], [0.225, 'Au', 'g'],
    [0.33, 'Bu', 'g'], [0.365, 'B', 'g'], [0.39, 'B', 'o'], [0.425, 'Bu', 'o'], [0.5, 'R', 'c'], [0.53, 'R', 'c'],
    [0.6, 'Bu', 'o'], [0.635, 'B', 'o'], [0.66, 'B', 'g'], [0.695, 'Bu', 'g'], [0.8, 'Au', 'g'], [0.835, 'A', 'g'],
    [0.86, 'A', 'o'], [0.895, 'Au', 'o'], [0.97, 'R', 'c'], [1, 'R', 'c']];
  /* keys for 1 channel of the poses: poses = {R: {...}, A: {...}}, ch = channel name */
  function armKeys(poses, ch, tl) {
    return (tl || ARM_TL).map(function (e) { return [e[0], poses[e[1]][ch]]; });
  }
  function armGripKeys(G, tl) {
    return (tl || ARM_TL).map(function (e) { return [e[0], e[2] === 'o' ? G.open : e[2] === 'g' ? G.grip : G.closed]; });
  }
  /* where the item is at phase u: 'A', 'B' or 'carry' */
  function armItemAt(u) {
    if (u < 0.165 || u >= 0.86) return 'A';
    if (u >= 0.39 && u < 0.635) return 'B';
    return 'carry';
  }
  /* ===== ARM KIT end ===== */

  TW.doc.six_axis_arm = {
    title: 'Articulated arm',
    describes: 'Collaborative and industrial articulated arms with 6 or 7 joints, and dual-arm torsos: Universal ' +
      'Robots UR3e, UR5e, UR10e, UR16e, UR20 and UR30, Dobot CR, Techman TM, Fanuc CRX (style ur); UFACTORY xArm 5, 6, 7, ' +
      '850 and Lite 6 (style xarm); Franka Research 3 and Panda (style franka); Kinova Gen3 and Gen3 lite (style kinova); ' +
      'Mecademic Meca500, Denso COBOTTA, Staubli TX2 and small industrial arms (style industrial); ABB YuMi (dual). ' +
      'dims_mm is the box around the rest pose: upper arm upright, forearm level and forward, tool down.',
    features: {
      style: { 'default': 'ur', values: ['ur', 'xarm', 'franka', 'kinova', 'industrial'], meaning: 'the look of the chain: ur = round housings with the upper arm and wrist stepped sideways and coloured caps; xarm = flat rounded links in 1 plane, dark joint bands, a tall base; franka = big smooth housings, 7 joints, an elbow knuckle, a block base, a wide hand; kinova = slim tubes with 7 inline actuators; industrial = compact cast links on a square base' },
      reach_mm: { 'default': 850, range: [250, 2000], meaning: 'published reach: sets the joint size on a pedestal or rail (on a table the joint size follows the width), and how far the arm reaches out in the loop' },
      joint_mm: { 'default': 0, range: [0, 300], meaning: 'diameter of the shoulder housing; 0 = from reach_mm and style' },
      joints: { 'default': 'auto', values: ['auto', 6, 7], meaning: '7 adds roll housings in the upper arm and the forearm; auto = from style' },
      dual: { 'default': false, values: [true, false], meaning: 'a torso with 2 arms (ABB YuMi); the torso fills h and d; the upper arms point out to the sides (w), the forearms come forward and down and the hands point in, in front of the torso' },
      torso_w_mm: { 'default': 400, range: [150, 900], meaning: 'dual only: width of the torso at its foot' },
      mount: { 'default': 'table', values: ['table', 'pedestal', 'rail'], meaning: 'table = the base flange on the bench; pedestal = a steel column with a foot plate; rail = a linear track along the full width with a carriage' },
      pedestal_mm: { 'default': 650, range: [150, 1200], meaning: 'pedestal only: height of the column top' },
      rail_h_mm: { 'default': 160, range: [60, 600], meaning: 'rail only: height of the carriage top' },
      gripper: { 'default': 'auto', values: ['auto', 'plate', 'parallel', 'hand', 'small', 'none'], meaning: 'plate = a microplate gripper with 2 paddles; parallel = a round 2-finger gripper (vials); hand = a wide 2-finger hand (Franka); small = a compact box gripper; auto = from style' },
      stations: { 'default': true, values: [true, false], meaning: 'accessory: 2 nests (on the table, or on stands at mount height) that the arm moves a plate or a vial between' },
      caps: { 'default': 'auto', values: ['auto', 'accent', 'dark', 'body', 'body2', 'metal', 'none'], meaning: 'colour key of the end caps and bands on the joint housings (dark caps are drawn a little lighter than dark)' },
      link: { 'default': 'auto', values: ['auto', 'tube', 'slab'], meaning: 'tube = round links; slab = flat links with round ends; auto = from style' },
      base: { 'default': 'auto', values: ['auto', 'flange', 'block', 'tower'], meaning: 'what the first joint stands on' },
      light: { 'default': 'none', values: ['none', 'base', 'wrist'], meaning: 'a thin status light ring at the base or at the wrist' }
    },
    parts: ['j1', 'j2', 'j3', 'j4', 'j6', 'finger_l', 'finger_r', 'carriage (rail)', 'item', 'stations (accessory, fixed)',
      'dual: the same with l_ and r_ in front'],
    colors: ['body', 'body2', 'accent', 'dark', 'metal', 'base', 'plate', 'glass', 'liquid']
  };

  function dualArm(k) {
    var f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, st = ARM_STYLE.yumi;
    var reach = clamp(f.reach_mm, 250, 2000) / 1000;
    var R = f.joint_mm > 0 ? mm(f.joint_mm) / 2 : st.jr * Math.pow(reach, 0.6);
    var o = { R: R, joints: f.joints, caps: f.caps, link: f.link, base: 'none', gripper: f.gripper, light: f.light, gc: TW.mix(k.c.dark, '#ffffff', 0.4) };
    if (o.gripper === 'plate') o.gripper = 'small';
    var wt = clamp(mm(f.torso_w_mm), 0.12, w * 0.8), ht = h, yS = h * 0.8, hw = function (y) { return wt / 2 * (1 - 0.42 * y / ht); };
    /* each arm leaves its shoulder on the upper side of the torso: the upper arm points out to the side, the forearm
       comes forward and down at the angle GA, and the hand points in, in front of the torso (the YuMi working pose) */
    var GA = 0.9, sg = Math.sin(GA), cg = Math.cos(GA);
    var xS = hw(yS) - 0.004, zS = 0, A, mb, m, i;
    A = armMake(st, o); m = new Meter(); drawArm(m, A, ''); mb = m.b;
    var te = mb[4] - 1, fe = mb[5] - 1;
    A.L1 = Math.max(2 * R, w / 2 - xS - te);
    /* the forearm ends at the front of the torso (d) and stays above the plinth */
    var Lz = (d / 2 - 0.002 - zS + mb[0] * sg) / cg - fe, Ly = (yS - 0.03 - mb[3] * cg) / sg - fe;
    A.L2 = clamp(reach * 0.5, 2 * R, Math.max(2 * R, Math.min(Lz, Ly)));
    /* torso: wider at the foot, on a quiet plinth, a lighter panel low on the front */
    k.box(wt + 0.01, 0.02, d - 0.01, 0, 0, -0.001, 'base', { edge: 'soft' });
    k.ext([[-wt / 2, 0.02], [wt / 2, 0.02], [wt / 2 * 0.58, ht], [-wt / 2 * 0.58, ht]], d - 0.002, 0, 0, -0.001, 'body', { axis: 'z' });
    k.ext([[-wt / 2 * 0.86, 0.12 * h], [wt / 2 * 0.86, 0.12 * h], [wt / 2 * 0.7, 0.46 * h], [-wt / 2 * 0.7, 0.46 * h]], 0.002, 0, 0, d / 2 - 0.001, 'body2', { axis: 'z', edge: 'soft' });
    TW.statusbar(k, wt * 0.18, 0, 0.62 * h, d / 2 - 0.002);
    var sides = [['r_', 1], ['l_', -1]];
    sides.forEach(function (sd) {
      k.at([sd[1] * xS, yS, zS], [GA, 0, -sd[1] * PI / 2], function () { drawArm(k, A, sd[0]); });
    });
    var G = A.G;
    return k.done({
      animate: function (t, parts) {
        /* both hands reach forward together, work, part, reach again, and fold back */
        var u = TW.loop(t), lift = TW.key(u, [[0, 0], [0.06, 0], [0.24, 1], [0.44, 1], [0.56, 0.4], [0.72, 1], [0.86, 1], [0.97, 0], [1, 0]]);
        var bend = TW.key(u, [[0, 0], [0.1, 0], [0.28, 1], [0.4, 1], [0.5, 0.5], [0.62, 1], [0.84, 1], [0.97, 0], [1, 0]]);
        var g = TW.win(u, 0.22, 0.27, 0.36, 0.41) + TW.win(u, 0.62, 0.67, 0.78, 0.83);
        sides.forEach(function (sd) {
          var s = sd[1], q = { psi: -s * 0.6 * lift, a2: 0.5 * bend, a3: -0.3 * bend, j6: s * 0.6 * bend };
          armPose(parts, A, q, TW.lerp(G.closed, G.open, g), sd[0]);
        });
      }
    });
  }

  TW.arch.six_axis_arm = function (spec) {
    var k = TW.begin(spec, 'six_axis_arm'), f = k.f, w = k.w, d = k.d, h = k.h, mm = TW.mm, i;
    if (f.dual === true) return dualArm(k);
    var st = ARM_STYLE[f.style] || ARM_STYLE.ur;
    var reach = clamp(f.reach_mm, 250, 2000) / 1000;
    var o = { R: f.joint_mm > 0 ? mm(f.joint_mm) / 2 : st.jr * Math.pow(reach, 0.6), joints: f.joints, caps: f.caps,
      link: f.link, base: f.base, gripper: f.gripper, light: f.light, gc: TW.mix(k.c.dark, '#ffffff', 0.5) };
    var mount = f.mount === 'pedestal' || f.mount === 'rail' ? f.mount : 'table';
    var A, mb;
    function measure() { A = armMake(st, o); var m = new Meter(); drawArm(m, A, ''); mb = m.b; return mb[3] - mb[0]; }
    var aw = measure();
    /* ---- width: on a table the arm fills w; on a pedestal the foot plate takes the rest; a rail is w long ---- */
    for (i = 0; i < 5; i++) {
      if (mount === 'table' ? Math.abs(aw - w) < 0.001 : aw <= w) break;
      o.R *= (mount === 'table' ? w : w * 0.98) / aw;
      aw = measure();
    }
    var lo = mb[0], hi = mb[3], back = -mb[2], fe = mb[5] - 1, te = mb[4] - 1;
    var y0 = 0, ph = 0, rh = 0, rd = 0, pw = 0, pd = 0, adapt = 0, xa, za, park = 0;
    if (mount === 'table' && aw < w - 0.002) { adapt = 0.012; pw = w; pd = Math.min(2 * back, d * 0.5); }
    if (mount === 'pedestal') {
      ph = clamp(mm(f.pedestal_mm), 0.1, h * 0.75);
      var big = Math.max(-lo, hi), sm = Math.min(-lo, hi), half = w / 2 >= big ? w / 2 : Math.max(sm, w - big);
      pw = 2 * half; pd = Math.min(pw, 2 * Math.max(back, 0.16), d * 0.6);
      lo = Math.min(lo, -half); hi = Math.max(hi, half);
    }
    if (mount === 'rail') { rh = clamp(mm(f.rail_h_mm), 0.05, h * 0.5); rd = Math.min(0.26, d * 0.5); }
    y0 = ph + rh + adapt;
    var bk = Math.max(back, pd / 2, rd / 2 + 0.01);
    A.L1 = Math.max(2 * A.R, h - y0 - te);
    A.L2 = Math.max(2 * A.R, d - bk - fe);
    za = bk - d / 2;
    xa = mount === 'rail' ? 0 : -(lo + hi) / 2;

    /* ---- mount ---- */
    var host = k;
    if (adapt) k.box(pw, adapt, pd, xa, 0, za, 'metal', { edge: 'soft' });
    if (mount === 'pedestal') {
      var cs = Math.max(0.1, Math.min(2.3 * A.R, pd * 0.6));
      k.box(pw, 0.016, pd, xa, 0, za, 'metal');
      k.box(cs, ph - 0.032, cs, xa, 0.016, za, 'body2');
      k.box(Math.max(cs + 0.04, 2.5 * A.R), 0.016, Math.max(cs + 0.04, 2.5 * A.R), xa, ph - 0.016, za, 'metal');
    }
    if (mount === 'rail') {
      var cw = Math.max(0.24, (hi - lo) * 0.9), cH = Math.min(0.035, rh * 0.3);
      park = -w / 2 + Math.max(cw / 2, -lo) + 0.02;
      k.box(w, rh - cH, rd, 0, 0, za, 'body2');
      [-1, 1].forEach(function (s) { k.line([[-w / 2 + 0.02, rh - cH, za + s * rd * 0.3], [w / 2 - 0.02, rh - cH, za + s * rd * 0.3]], 'soft'); });
      k.line([[-w / 2 + 0.03, (rh - cH) * 0.5, za + rd / 2], [w / 2 - 0.03, (rh - cH) * 0.5, za + rd / 2]], 'soft');
      host = k.part('carriage', [park, rh, za]);
      host.box(cw, cH, rd + 0.02, 0, -cH, 0, 'metal');
      TW.statusbar(host, 0.04, cw / 2 - 0.04, -cH + 0.008, (rd + 0.02) / 2);
    }
    if (host === k) k.at([xa, y0, za], 0, function () { drawArm(k, A, ''); });
    else drawArm(host, A, '');

    /* ---- stations and the poses that reach them ---- */
    var kind = A.G.item, item = null, stand = mount !== 'table', yN = mount === 'table' ? Math.max(0.03, y0) : y0;
    var ly = (kind === 'vial' ? yN - 0.02 : yN) - y0;            /* item bottom in the arm frame */
    var Py = ly + A.Lt - A.hb, Lr = A.L1 + Math.sqrt(A.L2 * A.L2 + A.fr * A.fr);
    var Pz = Math.sqrt(Math.max(Math.pow(0.72 * Lr, 2) - Py * Py, Math.pow(0.35 * Lr, 2)));
    var rr = Math.sqrt(Math.pow(Pz + A.wz, 2) + A.xw * A.xw), ph2 = 0.92;
    var cA = 0, cB = 0, tA, tB;
    if (mount === 'rail') {
      cA = clamp(-w * 0.28, park, -park) - park; cB = clamp(w * 0.28, park, -park) - park;
      tA = { x: 0, y: ly, z: rr }; tB = { x: 0, y: ly, z: rr };
    } else {
      tA = { x: -rr * Math.sin(ph2), y: ly, z: rr * Math.cos(ph2) }; tB = { x: rr * Math.sin(ph2), y: ly, z: rr * Math.cos(ph2) };
    }
    function up(t, dy) { return { x: t.x, y: t.y + dy, z: t.z }; }
    var lift = kind === 'vial' ? 0.07 : 0.06;
    var P = { R: { psi: 0, a2: 0, a3: 0, j6: 0, c: 0 } };
    P.A = armIK(A, tA, 0); P.A.c = cA;
    P.Au = armIK(A, up(tA, lift), 0); P.Au.c = cA;
    P.B = armIK(A, tB, 0); P.B.c = cB;
    P.Bu = armIK(A, up(tB, lift), 0); P.Bu.c = cB;
    var ox = (host === k ? xa : park), oz = za;
    function world(q) { var p = armFK(A, q); return [ox + q.c + p.x, y0 + p.y, oz + p.z, p.yaw]; }
    var WA = world(P.A), WB = world(P.B);
    if (f.stations !== false && kind !== 'none') {
      var stn = k.part('stations', [0, 0, 0], { accessory: true });
      armNest(stn, kind, WA[0], WA[1] + (kind === 'vial' ? 0.02 : 0), WA[2], stand);
      armNest(stn, kind, WB[0], WB[1] + (kind === 'vial' ? 0.02 : 0), WB[2], stand);
      item = k.part('item', [WA[0], WA[1], WA[2]], { accessory: true, rot: [0, WA[3], 0] });
      armItem(item, kind);
    }
    var KP = armKeys(P, 'psi'), K2 = armKeys(P, 'a2'), K3 = armKeys(P, 'a3'), K6 = armKeys(P, 'j6'), KC = armKeys(P, 'c'), KG = armGripKeys(A.G);

    return k.done({
      animate: function (t, parts) {
        var u = TW.loop(t), q = { psi: TW.key(u, KP), a2: TW.key(u, K2), a3: TW.key(u, K3), j6: TW.key(u, K6), c: TW.key(u, KC) };
        if (parts.carriage) TW.slide(parts.carriage, q.c, 0, 0);
        armPose(parts, A, q, TW.key(u, KG), '');
        if (parts.item) {
          var at = armItemAt(u), p = at === 'A' ? WA : at === 'B' ? WB : world(q);
          parts.item.position.set(p[0], p[1], p[2]);
          TW.turn(parts.item, 0, p[3] - WA[3], 0);
        }
      }
    });
  };
})(this.TW);
} catch (e) { if (this.TW) { (this.TW.archErrors = this.TW.archErrors || []).push('six_axis_arm'); } }

