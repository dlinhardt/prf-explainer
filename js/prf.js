// Live scenes for "How the Brain Maps the Visual Field" (pRF mapping explained) and its
// workflow rail. Written by David Linhardt for a talk in Coimbra (2026) and published with
// the slides; MIT licence, see LICENSE. If you reuse it, please cite (see README).
//
// The stimulus and the forward model were checked against the pRF analysis of the same data:
// this procedural bar reproduces the analysis' stimulus frames and prediction (r = 0.9999).
// Data (one subject, sub-roadmap01, the author): js/roadmap_data.js (window.ROADMAP: run,
// time course, HRF, fit), js/inflation_data.js (window.INFLATION: the left hemisphere's
// surfaces and polar-angle map), js/atlas_data.js (window.ATLAS: both hemispheres' pRFs, for
// the wave). They were exported by scripts that are not part of this repository.
//
// A canvas opts in with data-prf="<scene>"; its width/height attributes are slide
// pixels. Scenes advance with the slide's fragments: phase = number of fragments shown
// on the current slide, so the clicker paces everything. Slides with a data-rail
// attribute get the workflow rail; data-rail lists the slots already filled.
//
// "slide N" in the comments counts the slides of the original talk; the README maps every
// scene to its slide title.

(function () {
  "use strict";

  const D = window.ROADMAP;
  const COL = {
    // colour roles: accent = the pRF model and nothing else; mdb = measured data and where
    // it comes from; task = the fixation task; hemifields in HEMI below
    accent: "#D55E00", ink: "#333333", structure: "#7f7f7f", label: "#5f5f5f", faint: "#bfbfbf", task: "#3cbfae",
    blank: "#dddddd", paper: "#ffffff", mdb: "#111d4e", stimGrey: "#9e9e9e",
  };
  const FONT = '"Lucida Sans", "Lucida Grande", sans-serif';
  const DPR = 2; // canvases are drawn at 2x slide pixels
  const SPEED = 6; // stimulus seconds per wall-clock second (a slide may set data-prf-speed)
  const speedOf = (slide) => +(slide.getAttribute("data-prf-speed") || SPEED);
  const FLICKER_HZ = 4; // carrier reversal on screen (the real 8 Hz is too fast at 6x)
  const RUN_S = D.nTR * D.tr;
  const FIT = D.fit;

  // ---- stimulus ---------------------------------------------------------------

  // (direction, centre) of the bar at time t (s), or null during blanks
  function barState(t) {
    for (const [start, u] of D.sweeps) {
      if (start <= t && t < start + D.sweepSeconds) {
        return { u: u, c: -D.fov + (2 * D.fov * (t - start)) / D.sweepSeconds };
      }
    }
    return null;
  }

  // ---- model ------------------------------------------------------------------

  let MODEL = null; // computed once, on first use

  // The neural response is the overlap of the Gaussian pRF with the bar. For a strip
  // that overlap is exact: along the bar's normal the Gaussian is 1D, so the covered
  // fraction is a difference of two error functions. (A sum over a 0.2 deg grid, as in
  // gem, gives the same curve with small steps each time a bar edge crosses a grid
  // column, which shows as a staircase at the peaks.) The disc edge is ignored: the
  // pRF sits ~8 deg inside it.
  function model() {
    if (MODEL) return MODEL;
    const nf = Math.round(RUN_S / D.frameDt);
    const neural = new Float64Array(nf);
    const half = D.barWidth / 2, q = FIT.sigma * Math.SQRT2;
    for (let k = 0; k < nf; k++) {
      const st = barState(k * D.frameDt);
      if (!st) continue;
      const d = FIT.x0 * st.u[0] + FIT.y0 * st.u[1]; // pRF centre along the normal
      neural[k] = 0.5 * (erf((st.c + half - d) / q) - erf((st.c - half - d) / q));
    }
    const bold = new Float64Array(nf);
    for (let k = 0; k < nf; k++) {
      let s = 0;
      for (let j = 0; j < D.hrf.length && j <= k; j++) s += D.hrf[j] * neural[k - j];
      bold[k] = s;
    }
    MODEL = { neural: norm(neural), bold: norm(bold), nf: nf };
    return MODEL;
  }

  // The prediction for any pRF (slide 10's sliders): neural response as the covered
  // fraction of the Gaussian, BOLD as its convolution with the HRF, both at frame rate.
  // Scaled by the fitted pRF's maxima, so a pRF the bar barely reaches gives small peaks.
  let PRED_CACHE = { key: "", out: null };
  function predictAt(x0, y0, sigma) {
    const key = [x0, y0, sigma].map((v) => v.toFixed(3)).join();
    if (PRED_CACHE.key === key) return PRED_CACHE.out;
    const nf = Math.round(RUN_S / D.frameDt), neural = new Float64Array(nf);
    const half = D.barWidth / 2, q = sigma * Math.SQRT2;
    for (let k = 0; k < nf; k++) {
      const st = barState(k * D.frameDt);
      if (!st) continue;
      const d = x0 * st.u[0] + y0 * st.u[1];
      neural[k] = 0.5 * (erf((st.c + half - d) / q) - erf((st.c - half - d) / q));
    }
    const bold = new Float64Array(nf);
    for (let k = 0; k < nf; k++) {
      let v = 0;
      for (let j = 0; j < D.hrf.length && j <= k; j++) v += D.hrf[j] * neural[k - j];
      bold[k] = v;
    }
    PRED_CACHE = { key: key, out: { neural: neural, bold: bold } };
    return PRED_CACHE.out;
  }
  let PRED_SCALE = null; // maxima of the fitted pRF's traces
  function predScale() {
    if (!PRED_SCALE) {
      const p = predictAt(FIT.x0, FIT.y0, FIT.sigma);
      PRED_SCALE = { n: Math.max(...p.neural), b: Math.max(...p.bold) };
    }
    return PRED_SCALE;
  }

  // Abramowitz & Stegun 7.1.26, |error| < 1.5e-7
  function erf(x) {
    const sgn = x < 0 ? -1 : 1, a = Math.abs(x), t = 1 / (1 + 0.3275911 * a);
    const y = 1 - ((((1.061405429 * t - 1.453152027) * t + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
    return sgn * y;
  }

  function norm(a) {
    let m = 0;
    for (const v of a) m = Math.max(m, Math.abs(v));
    return a.map((v) => v / m);
  }

  // ---- slide 10: what the peaks encode -------------------------------------------
  // Click 3 fast-forwards the playhead to the end of the run, so both traces finish
  // smoothly before anything moves. Click 4 tours the pRF across the field (peak timing = position), click 4 changes its
  // size (peak width = size). After that, or any time on the slide, the presenter can
  // drag the pRF, scroll to change sigma, double-click to go back to the fit.
  const TOUR = { xy: [[0, FIT.x0, FIT.y0], [2.6, -5, FIT.y0], [5.6, 5, -3], [8.2, FIT.x0, FIT.y0]],
                 sigma: [[0, FIT.sigma], [2.0, 3.5], [4.2, 0.6], [6.2, FIT.sigma]] };
  const USER = { on: false, x: FIT.x0, y: FIT.y0, sigma: FIT.sigma };

  function keyframes(list, t) {
    if (t <= list[0][0]) return list[0].slice(1);
    for (let i = 1; i < list.length; i++) {
      if (t <= list[i][0]) {
        const a = ease((t - list[i - 1][0]) / (list[i][0] - list[i - 1][0]));
        return list[i].slice(1).map((v, j) => list[i - 1][j + 1] + a * (v - list[i - 1][j + 1]));
      }
    }
    return list[list.length - 1].slice(1);
  }

  function slide10Params(s) {
    if (USER.on) return { x: USER.x, y: USER.y, sigma: USER.sigma, free: true };
    const pw = s.phase >= 99 ? 1e9 : s.phaseWall;
    if (s.phase === 4) { const [x, y] = keyframes(TOUR.xy, pw); return { x: x, y: y, sigma: FIT.sigma, free: true }; }
    if (s.phase >= 5) { const [sg] = keyframes(TOUR.sigma, pw); return { x: FIT.x0, y: FIT.y0, sigma: sg, free: true }; }
    return { x: FIT.x0, y: FIT.y0, sigma: FIT.sigma, free: false };
  }

  const T_FF = 1.8; // fast-forward to the end of the run (s)

  // the stimulus time on slide 10: playing, or (click 3) speeding up to the end of the run
  function predT(s) {
    if (s.phase !== 3) return s.t;
    const to = RUN_S - D.frameDt, a = ease(s.phaseWall / T_FF);
    return s.tAtPhase + a * (to - s.tAtPhase);
  }

  // blank periods as grey bands (as on the stimulus timeline and in Roadmap Fig 2B), and
  // each sweep's direction above it
  function blankBands(ctx, tx, tw, y0, y1) {
    let last = 0;
    ctx.fillStyle = COL.blank;
    for (const [start] of D.sweeps.concat([[RUN_S]])) {
      if (start > last) ctx.fillRect(tx + (last / RUN_S) * tw, y0, ((start - last) / RUN_S) * tw, y1 - y0);
      last = start + D.sweepSeconds;
    }
    for (const [start, u] of D.sweeps) {
      const cx = tx + ((start + D.sweepSeconds / 2) / RUN_S) * tw, cy = y0 - 16;
      arrow(ctx, cx - u[0] * 13, cy + u[1] * 13, cx + u[0] * 13, cy - u[1] * 13, COL.ink, 2.5);
    }
  }

  function predictionFree(ctx, w, h, s, P, L) {
    const sc = predScale(), fit = predictAt(FIT.x0, FIT.y0, FIT.sigma), cur = predictAt(P.x, P.y, P.sigma);
    const { lx, tx, tw, r1, r2 } = L, lo = -0.35;
    blankBands(ctx, tx, tw, r1.y - 8, r2.y + r2.h + 8);
    text(ctx, "neural response", lx, r1.y + 70, { size: 28 });
    text(ctx, "bar \u00d7 pRF", lx, r1.y + 108, { size: 24, colour: COL.structure });
    text(ctx, "predicted", lx, r2.y + 80, { size: 28 });
    text(ctx, "BOLD signal", lx, r2.y + 116, { size: 28 });
    axisLine(ctx, r1);
    axisLine(ctx, r2, lo);
    const n = (a) => a.map((v) => Math.min(1.15, v / sc.n)), b = (a) => a.map((v) => Math.min(1.15, v / sc.b));
    trace(ctx, r1, n(fit.neural), 1e9, COL.faint, 2.5);
    trace(ctx, r2, b(fit.bold), 1e9, COL.faint, 2.5, lo);
    trace(ctx, r1, n(cur.neural), 1e9, COL.accent, 3);
    trace(ctx, r2, b(cur.bold), 1e9, COL.accent, 3.5, lo);
    text(ctx, `x\u2080 ${P.x.toFixed(1)}\u00b0   y\u2080 ${P.y.toFixed(1)}\u00b0   \u03c3 ${P.sigma.toFixed(2)}\u00b0`, tx, h - 6, { size: 26, colour: COL.accent });
    text(ctx, "grey: the fitted pRF", tx + tw, h - 6, { colour: COL.structure, size: 22, align: "right" });
  }

  // ---- slides 4, 5, 7: the photo, the hemifields, the map on V1 ---------------------
  // The photo (figures/field_photo.jpg, 2:1, fixation in the centre) stands for the
  // visual field: its half-height is FIELD_DEG. Left field in MUW light blue, right field
  // in reddish purple (the model's orange is not used here).
  const FIELD_DEG = 30;
  // sky blue and reddish purple (a colour-blind-safe pair, Okabe & Ito), deepened to work
  // as lines; text versions 5.4:1 and 6.5:1. Not orange: that is the model's.
  const HEMI = { left: "#3f9fd9", right: "#b9549a", leftText: "#1f6fa3", rightText: "#963d7c" };
  let FIELD = null; // <img class="prf-field">
  const PHOTO = { x: 0, y: 140, w: 960, h: 480 }; // where the photo sits on slides 4, 5, 7

  function fieldReady() { return FIELD && FIELD.complete && FIELD.naturalWidth; }

  function fixCross(ctx, x, y, size, colour) {
    ctx.save();
    ctx.strokeStyle = colour || COL.paper; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.moveTo(x - size, y); ctx.lineTo(x + size, y); ctx.moveTo(x, y - size); ctx.lineTo(x, y + size); ctx.stroke();
    ctx.strokeStyle = COL.ink; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x - size, y); ctx.lineTo(x + size, y); ctx.moveTo(x, y - size); ctx.lineTo(x, y + size); ctx.stroke();
    ctx.restore();
  }

  // a polyline drawn up to fraction a of its length
  function partialLine(ctx, pts, a) {
    if (a <= 0) return;
    let total = 0;
    for (let i = 1; i < pts.length; i++) total += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    let left = a * total;
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length && left > 0; i++) {
      const L = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]), f = Math.min(1, left / L);
      ctx.lineTo(pts[i - 1][0] + f * (pts[i][0] - pts[i - 1][0]), pts[i - 1][1] + f * (pts[i][1] - pts[i - 1][1]));
      left -= L;
    }
    ctx.stroke();
  }

  // texture-map one triangle of the image: source s (image px) -> destination d (canvas px)
  function texTri(ctx, img, s, d) {
    const [[x0, y0], [x1, y1], [x2, y2]] = s, [[u0, v0], [u1, v1], [u2, v2]] = d;
    const D0 = x0 * (y1 - y2) + x1 * (y2 - y0) + x2 * (y0 - y1);
    if (Math.abs(D0) < 1e-6) return;
    const a = (u0 * (y1 - y2) + u1 * (y2 - y0) + u2 * (y0 - y1)) / D0;
    const b = (v0 * (y1 - y2) + v1 * (y2 - y0) + v2 * (y0 - y1)) / D0;
    const c = (u0 * (x2 - x1) + u1 * (x0 - x2) + u2 * (x1 - x0)) / D0;
    const dd = (v0 * (x2 - x1) + v1 * (x0 - x2) + v2 * (x1 - x0)) / D0;
    const e = (u0 * (x1 * y2 - x2 * y1) + u1 * (x2 * y0 - x0 * y2) + u2 * (x0 * y1 - x1 * y0)) / D0;
    const f = (v0 * (x1 * y2 - x2 * y1) + v1 * (x2 * y0 - x0 * y2) + v2 * (x0 * y1 - x1 * y0)) / D0;
    // clip to the destination triangle, grown by ~0.7 px so neighbours leave no seams
    const cx = (u0 + u1 + u2) / 3, cy = (v0 + v1 + v2) / 3;
    const grow = (u, v) => { const L = Math.hypot(u - cx, v - cy) || 1; return [u + (0.7 * (u - cx)) / L, v + (0.7 * (v - cy)) / L]; };
    ctx.save();
    ctx.beginPath();
    [[u0, v0], [u1, v1], [u2, v2]].forEach(([u, v], i) => { const [p, q] = grow(u, v); i === 0 ? ctx.moveTo(p, q) : ctx.lineTo(p, q); });
    ctx.closePath(); ctx.clip();
    ctx.transform(a, b, c, dd, e, f);
    const sx = Math.max(0, Math.floor(Math.min(x0, x1, x2)) - 1), sy = Math.max(0, Math.floor(Math.min(y0, y1, y2)) - 1);
    const sw = Math.min(img.naturalWidth - sx, Math.ceil(Math.max(x0, x1, x2)) - sx + 2);
    const sh = Math.min(img.naturalHeight - sy, Math.ceil(Math.max(y0, y1, y2)) - sy + 2);
    if (sw > 0 && sh > 0) ctx.drawImage(img, sx, sy, sw, sh, sx, sy, sw, sh);
    ctx.restore();
  }

  // Slide 5: the halves of the field and the visual pathway in 3D, seen from behind,
  // left and above: the photo stands upright in front of the eyes (left on the slide), the
  // pathway lies in the horizontal plane of the head (right). Light from each half of the
  // field passes the pupil and lands on the opposite half of each retina; from there the
  // fibres run to V1: temporal fibres stay on their side, nasal fibres cross at the chiasm.
  // World: x = the subject's right, y = up, z = forward (the gaze); the head plane is y = 0.
  const W5 = { cw: 1840, ch: 780, cam: [-340, 150, -250], target: [10, 0, 50], f: 1100,
               photo: { hw: 150, hh: 75, z: 230 }, eye: { x: 32, r: 13 },
               chiasm: -55, lgn: { x: 40, z: -105 }, v1: { x: 26, z: -158 }, head: { z: -72, rx: 78, rz: 104 } };
  // built on first use: it needs the vector helpers defined further down
  let PROJ5_FN = null;
  function PROJ5(x, y, z) { if (!PROJ5_FN) PROJ5_FN = makeProj5(); return PROJ5_FN(x, y, z); }
  function makeProj5() {
    const sub = (a, b) => a.map((x, i) => x - b[i]), dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const fw = v3.norm(sub(W5.target, W5.cam)), r = v3.norm(v3.cross([0, 1, 0], fw)), u = v3.cross(fw, r);
    const raw = (p) => { const d = sub(p, W5.cam), z = dot(d, fw); return [(dot(d, r) * W5.f) / z, (-dot(d, u) * W5.f) / z]; };
    // fit the photo and the head into the canvas, leaving room for the labels above
    const pts = [], { hw, hh, z } = W5.photo, H = W5.head;
    for (const [x, y] of [[-hw, hh], [hw, hh], [hw, -hh], [-hw, -hh]]) pts.push(raw([x, y, z]));
    for (let i = 0; i < 64; i++) {
      const t = (2 * Math.PI * i) / 64;
      pts.push(raw(tilt5(H.rx * Math.cos(t), 0, H.z + H.rz * Math.sin(t))));
    }
    const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const box = { x0: 40, x1: W5.cw - 150, y0: 70, y1: W5.ch - 30 }; // room for "right V1"
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const k = Math.min((box.x1 - box.x0) / (x1 - x0), (box.y1 - box.y0) / (y1 - y0));
    const ox = box.x0 + ((box.x1 - box.x0) - (x1 - x0) * k) / 2 - x0 * k, oy = box.y0 + ((box.y1 - box.y0) - (y1 - y0) * k) / 2 - y0 * k;
    return (x, y, zz) => { const [a, b] = raw([x, y, zz]); return [ox + a * k, oy + b * k]; };
  }
  // a point in the plane of the head. The plane is tipped towards the viewer about the
  // camera's horizontal right axis through the eyes, so the pathway is seen more from above
  // while the photo keeps its view.
  const TILT5 = (-24 * Math.PI) / 180;
  function tilt5(x, y, z) {
    const a = W5.target[0] - W5.cam[0], c = W5.target[2] - W5.cam[2], L = Math.hypot(a, c);
    const k = [c / L, 0, -a / L], v = [x, y, z];
    const kv = k[0] * v[0] + k[2] * v[2], cr = [k[1] * v[2] - k[2] * v[1], k[2] * v[0] - k[0] * v[2], k[0] * v[1] - k[1] * v[0]];
    const co = Math.cos(TILT5), si = Math.sin(TILT5);
    return v.map((vi, i) => vi * co + cr[i] * si + k[i] * kv * (1 - co));
  }
  const p5 = (x, z) => PROJ5(...tilt5(x, 0, z));

  // the photo as a grid of (canvas point, image point), u right, v down
  function photoGrid5(nx, ny) {
    const { hw, hh, z } = W5.photo, out = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / ny;
      out.push({ u: u, v: v, p: PROJ5(-hw + 2 * hw * u, hh - 2 * hh * v, z) });
    }
    return out;
  }
  // draw a grid of the photo (canvas points pts[k], image points from u, v) through WebGL
  function drawPhotoGrid(ctx, w, h, grid, nx, ny) {
    if (!fieldReady()) return;
    const iw = FIELD.naturalWidth, ih = FIELD.naturalHeight, d = [], sxy = [];
    const at = (i, j) => grid[j * (nx + 1) + i];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      for (const [a, b] of [[i, j], [i + 1, j], [i + 1, j + 1], [i, j], [i + 1, j + 1], [i, j + 1]]) {
        const g = at(a, b); d.push(g.p[0], g.p[1]); sxy.push(g.u * iw, g.v * ih);
      }
    }
    if (!drawMeshGL(ctx, FIELD, w, h, d, sxy)) {
      for (let k = 0; k < d.length; k += 6) {
        texTri(ctx, FIELD, [[sxy[k], sxy[k + 1]], [sxy[k + 2], sxy[k + 3]], [sxy[k + 4], sxy[k + 5]]],
                           [[d[k], d[k + 1]], [d[k + 2], d[k + 3]], [d[k + 4], d[k + 5]]]);
      }
    }
  }
  // the two tints over a grid: outline of the cells with u in [u0, u1]
  function tintHalf(ctx, grid, nx, ny, half, colour, alpha) {
    const at = (i, j) => grid[j * (nx + 1) + i].p, i0 = half ? nx / 2 : 0, i1 = half ? nx : nx / 2, pts = [];
    for (let i = i0; i <= i1; i++) pts.push(at(i, 0));
    for (let j = 0; j <= ny; j++) pts.push(at(i1, j));
    for (let i = i1; i >= i0; i--) pts.push(at(i, ny));
    for (let j = ny; j >= 0; j--) pts.push(at(i0, j));
    ctx.globalAlpha = alpha; ctx.fillStyle = colour;
    ctx.beginPath(); pts.forEach(([x, y], k) => (k ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); ctx.fill();
    ctx.globalAlpha = 1;
  }
  const NX5 = 24, NY5 = 12;
  const T_PATH = { tint: [0, 0.8], rays: [0.5, 1.9], fibres: [1.8, 4.0], arrive: [3.8, 4.4] };

  function drawHemifields(ctx, w, h, pw) {
    const span = (k) => ease((pw - T_PATH[k][0]) / (T_PATH[k][1] - T_PATH[k][0]));
    const a = span("tint"), rays = span("rays"), path = span("fibres"), arrive = span("arrive");
    const E = W5.eye, H = W5.head, PH = W5.photo;
    const ring = (x0, z0, rx, rz, t0, t1, n) => Array.from({ length: n + 1 }, (_, i) => {
      const t = t0 + ((t1 - t0) * i) / n;
      return p5(x0 + rx * Math.cos(t), z0 + rz * Math.sin(t));
    });
    const poly = (pts) => { ctx.beginPath(); pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y))); };

    // the head and its midline
    ctx.save();
    ctx.strokeStyle = COL.faint; ctx.lineWidth = 2;
    poly(ring(0, H.z, H.rx, H.rz, 0, 2 * Math.PI, 90)); ctx.closePath(); ctx.stroke();
    ctx.setLineDash([6, 8]);
    poly([p5(0, H.z + H.rz), p5(0, H.z - H.rz)]); ctx.stroke();
    ctx.restore();

    // the photo, upright in front of the eyes, in perspective
    const grid = photoGrid5(NX5, NY5);
    drawPhotoGrid(ctx, w, h, grid, NX5, NY5);
    if (a > 0) {
      tintHalf(ctx, grid, NX5, NY5, 0, HEMI.left, 0.42 * a);
      tintHalf(ctx, grid, NX5, NY5, 1, HEMI.right, 0.42 * a);
      ctx.save();
      ctx.strokeStyle = COL.paper; ctx.lineWidth = 3; ctx.setLineDash([12, 9]);
      poly([PROJ5(0, PH.hh, PH.z), PROJ5(0, -PH.hh, PH.z)]); ctx.stroke();
      ctx.restore();
      // each label lies in the photo's plane, above the top edge of its half: x along
      // that edge, y down the photo's vertical (an affine fit of the perspective there)
      const onPhoto = (t, x0, x1, colour) => {
        const A = PROJ5(x0, PH.hh, PH.z), B = PROJ5(x1, PH.hh, PH.z), M = PROJ5((x0 + x1) / 2, PH.hh, PH.z);
        const D = PROJ5((x0 + x1) / 2, PH.hh * 0.9, PH.z);
        const lu = Math.hypot(B[0] - A[0], B[1] - A[1]), lv = Math.hypot(D[0] - M[0], D[1] - M[1]);
        const u = [(B[0] - A[0]) / lu, (B[1] - A[1]) / lu], v = [(D[0] - M[0]) / lv, (D[1] - M[1]) / lv];
        ctx.save();
        ctx.transform(u[0], u[1], v[0], v[1], M[0] - 16 * v[0], M[1] - 16 * v[1]);
        text(ctx, t, 0, 0, { size: 30, align: "center", colour: colour, weight: "bold" });
        ctx.restore();
      };
      ctx.globalAlpha = a;
      onPhoto("left visual field", -PH.hw, 0, HEMI.leftText);
      onPhoto("right visual field", 0, PH.hw, HEMI.rightText);
      ctx.globalAlpha = 1;
    }
    fixCross(ctx, ...PROJ5(0, 0, PH.z), 14);

    // retina halves: side -1 = the subject's left half of the retina (sees the right field)
    const retina = (xe, side) => [xe + side * E.r * 0.62, -E.r * 0.78];
    // light: from the photo through the pupil onto the opposite half of the retina
    if (rays > 0) {
      ctx.save();
      ctx.lineWidth = 3; ctx.globalAlpha = 0.8;
      for (const sx of [-1, 1]) {
        const xe = sx * E.x;
        for (const [colour, X, side] of [[HEMI.left, -PH.hw * 0.55, 1], [HEMI.right, PH.hw * 0.55, -1]]) {
          ctx.strokeStyle = colour;
          partialLine(ctx, [PROJ5(X, -PH.hh * 0.4, PH.z), p5(xe, E.r), p5(...retina(xe, side))], rays);
        }
      }
      ctx.restore();
    }
    // fibres: each retina half to the hemisphere of its side (the nasal half crosses)
    ctx.save();
    ctx.lineWidth = 6; ctx.lineCap = "round"; ctx.lineJoin = "round";
    for (const sx of [-1, 1]) for (const side of [-1, 1]) {
      const crossing = side !== sx;
      const pts = [retina(sx * E.x, side), [side * (crossing ? 3 : 20), W5.chiasm], [side * W5.lgn.x, W5.lgn.z], [side * W5.v1.x, W5.v1.z]];
      ctx.strokeStyle = side < 0 ? HEMI.right : HEMI.left;
      partialLine(ctx, pts.map(([X, Z]) => p5(X, Z)), path);
    }
    ctx.restore();
    // eyes (circles in the plane), pupils towards the photo, retinas at the back
    for (const sx of [-1, 1]) {
      const xe = sx * E.x;
      ctx.fillStyle = COL.paper; ctx.strokeStyle = COL.ink; ctx.lineWidth = 3;
      poly(ring(xe, 0, E.r, E.r, 0, 2 * Math.PI, 48)); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.fillStyle = COL.ink;
      poly(ring(xe, E.r - 2, 3.5, 1.5, 0, 2 * Math.PI, 16)); ctx.closePath(); ctx.fill();
      if (a > 0) {
        ctx.lineWidth = 8;
        ctx.strokeStyle = HEMI.right; poly(ring(xe, 0, E.r - 2.5, E.r - 2.5, -Math.PI * 0.95, -Math.PI / 2, 16)); ctx.stroke();
        ctx.strokeStyle = HEMI.left; poly(ring(xe, 0, E.r - 2.5, E.r - 2.5, -Math.PI / 2, -Math.PI * 0.05, 16)); ctx.stroke();
      }
      ctx.fillStyle = COL.structure;
      poly(ring(sx * W5.lgn.x, W5.lgn.z, 4, 4, 0, 2 * Math.PI, 16)); ctx.closePath(); ctx.fill();
      ctx.fillStyle = arrive > 0 ? (sx < 0 ? HEMI.right : HEMI.left) : COL.blank;
      ctx.globalAlpha = arrive > 0 ? 0.35 + 0.65 * arrive : 1;
      poly(ring(sx * W5.v1.x, W5.v1.z - 4, 19, 9, 0, 2 * Math.PI, 40)); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
    }
    const lab = (t, X, Z, o) => { const [x, y] = p5(X, Z); text(ctx, t, x + (o.dx || 0), y + (o.dy || 0), o); };
    // the chiasm: a leader from the label, in the gap below the crossing, to the crossing
    // (where the two crossing fibres meet, on the way from the retinas to (+-3, chiasm))
    const fa = retina(-E.x, 1), fb = retina(E.x, -1), ta = [3, W5.chiasm], tb = [-3, W5.chiasm];
    const da = [ta[0] - fa[0], ta[1] - fa[1]], db = [tb[0] - fb[0], tb[1] - fb[1]];
    const ka = ((fb[0] - fa[0]) * db[1] - (fb[1] - fa[1]) * db[0]) / (da[0] * db[1] - da[1] * db[0]);
    const [qx, qy] = p5(fa[0] + ka * da[0], fa[1] + ka * da[1]);
    ctx.save();
    ctx.strokeStyle = COL.structure; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(qx + 6, qy + 4); ctx.lineTo(qx + 58, qy + 30); ctx.stroke();
    ctx.fillStyle = COL.structure; ctx.beginPath(); ctx.arc(qx, qy, 4, 0, 2 * Math.PI); ctx.fill();
    ctx.restore();
    text(ctx, "optic chiasm", qx + 64, qy + 42, { size: 24, colour: COL.structure });
    lab("LGN", W5.lgn.x + 6, W5.lgn.z, { size: 24, colour: COL.structure, dx: 10, dy: 8 });
    lab("left V1", -W5.v1.x - 20, W5.v1.z - 4, { size: 26, align: "right", dy: 9 });
    lab("right V1", W5.v1.x + 20, W5.v1.z - 4, { size: 26, dy: 9 });
    lab("left", -H.rx - 6, H.z, { size: 22, colour: COL.structure, align: "right", dy: 8 });
    lab("right", H.rx + 6, H.z, { size: 22, colour: COL.structure, dy: 8, dx: 6 });
  }

  // Slides 5 and 7: the right half of the field lands on left V1, drawn flat. Slide 5:
  // as it is, only flipped (the upper field lands below the calcarine). Slide 7 (m -> 1):
  // V1's log-polar layout, w = log(z + a) with a = 0.75 deg (Schwartz 1977; the same
  // a as Horton & Hoyt's M(E) = 17.3 / (E + 0.75) mm/deg): the fovea swells, the
  // periphery shrinks. Fovea on the left, periphery on the right.
  const V1RECT = { x: 1090, y: 110, w: 590, h: 520 };
  const HH_E2 = 0.75;
  function v1XY(E, theta, m) {
    const c = Math.cos((theta * Math.PI) / 180), sn = Math.sin((theta * Math.PI) / 180);
    const R = V1RECT, cy = R.y + R.h / 2;
    const k = R.h / 2 / FIELD_DEG; // the half-disc fills the height
    const lin = [R.x + E * c * k, cy + E * sn * k];
    const zx = E * c + HH_E2, zy = E * sn;
    const u = (Math.log(Math.hypot(zx, zy)) - Math.log(HH_E2)) / (Math.log(FIELD_DEG + HH_E2) - Math.log(HH_E2));
    const log = [R.x + u * R.w, cy + (Math.atan2(zy, zx) / (Math.PI / 2)) * (R.h / 2)];
    return [lin[0] + m * (log[0] - lin[0]), lin[1] + m * (log[1] - lin[1])];
  }

  // The photo warp as a textured triangle mesh in WebGL: the 2D canvas would need a clip
  // and a transform per triangle, too slow to animate. One offscreen WebGL canvas, the
  // photo uploaded once; the result is copied onto the scene's 2D canvas. null if WebGL
  // is not available (then texTri does it, slowly).
  let WARP = null;
  function warpGL(img, w, h) {
    if (WARP === false) return null;
    if (!WARP) {
      const c = document.createElement("canvas");
      const g = c.getContext("webgl", { premultipliedAlpha: true, antialias: true });
      if (!g) { WARP = false; return null; }
      const sh = (type, src) => { const o = g.createShader(type); g.shaderSource(o, src); g.compileShader(o); return o; };
      const prog = g.createProgram();
      g.attachShader(prog, sh(g.VERTEX_SHADER,
        "attribute vec2 p; attribute vec2 uv; uniform vec2 size; varying vec2 v;" +
        "void main(){ v = uv; gl_Position = vec4(p.x / size.x * 2.0 - 1.0, 1.0 - p.y / size.y * 2.0, 0.0, 1.0); }"));
      g.attachShader(prog, sh(g.FRAGMENT_SHADER,
        "precision mediump float; uniform sampler2D tex; varying vec2 v; void main(){ gl_FragColor = texture2D(tex, v); }"));
      g.linkProgram(prog);
      WARP = { c: c, g: g, prog: prog, pos: g.createBuffer(), uv: g.createBuffer(), tex: null, img: null };
    }
    const W = WARP, g = W.g;
    if (W.img !== img) {
      W.tex = g.createTexture();
      g.bindTexture(g.TEXTURE_2D, W.tex);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
      g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.LINEAR);
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, img);
      W.img = img;
    }
    if (W.c.width !== w * DPR || W.c.height !== h * DPR) { W.c.width = w * DPR; W.c.height = h * DPR; }
    return W;
  }

  // draw triangles (canvas px, image px) of the photo through WebGL; false if unavailable
  function drawMeshGL(ctx, img, w, h, dstXY, srcXY) {
    const W = warpGL(img, w, h);
    if (!W) return false;
    const g = W.g;
    g.viewport(0, 0, W.c.width, W.c.height);
    g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT);
    g.useProgram(W.prog);
    const iw = img.naturalWidth, ih = img.naturalHeight;
    const uv = new Float32Array(srcXY.length);
    for (let i = 0; i < srcXY.length; i += 2) { uv[i] = srcXY[i] / iw; uv[i + 1] = srcXY[i + 1] / ih; }
    const bind = (buf, data, name) => {
      g.bindBuffer(g.ARRAY_BUFFER, buf);
      g.bufferData(g.ARRAY_BUFFER, data, g.DYNAMIC_DRAW);
      const loc = g.getAttribLocation(W.prog, name);
      g.enableVertexAttribArray(loc);
      g.vertexAttribPointer(loc, 2, g.FLOAT, false, 0, 0);
    };
    bind(W.pos, new Float32Array(dstXY), "p");
    bind(W.uv, uv, "uv");
    g.uniform2f(g.getUniformLocation(W.prog, "size"), w, h);
    g.bindTexture(g.TEXTURE_2D, W.tex);
    g.drawArrays(g.TRIANGLES, 0, dstXY.length / 2);
    ctx.drawImage(W.c, 0, 0, w, h);
    return true;
  }

  function drawRetinotopy(ctx, w, h, t, m, o) {
    const P = o.photo || PHOTO, fx = P.x + P.w / 2, fy = P.y + P.h / 2, kc = P.h / 2 / FIELD_DEG;
    const img = FIELD, ready = fieldReady();
    const ki = ready ? img.naturalHeight / 2 / FIELD_DEG : 1;
    const ix = ready ? img.naturalWidth / 2 : 0, iy = ready ? img.naturalHeight / 2 : 0;
    const rad = (d) => (d * Math.PI) / 180;
    // the photo stays behind as a faded reference
    if (ready && !o.noPhoto) {
      ctx.globalAlpha = 1 - 0.75 * t;
      ctx.drawImage(img, 0, 0, img.naturalWidth / 2, img.naturalHeight, P.x, P.y, P.w / 2, P.h);
      ctx.globalAlpha = 0.25 * t;
      ctx.drawImage(img, img.naturalWidth / 2, 0, img.naturalWidth / 2, img.naturalHeight, fx, P.y, P.w / 2, P.h);
      ctx.globalAlpha = 1;
    }
    // the right half-disc as a mesh in (eccentricity, polar angle); denser near the fovea
    const NE = 48, NT = 40, Es = [], Ts = [];
    for (let i = 0; i <= NE; i++) Es.push(Math.max(0.03, FIELD_DEG * (i / NE) ** 2));
    for (let j = 0; j <= NT; j++) Ts.push(-90 + (180 * j) / NT);
    const src = (E, th) => [ix + E * ki * Math.cos(rad(th)), iy - E * ki * Math.sin(rad(th))];
    const dst = (E, th) => {
      const sx = fx + E * kc * Math.cos(rad(th)), sy = fy - E * kc * Math.sin(rad(th));
      const [tx, ty] = v1XY(E, th, m);
      return [sx + t * (tx - sx), sy + t * (ty - sy)];
    };
    if (ready) {
      // vertices once, then two triangles per cell
      const S = [], Dv = [];
      for (let i = 0; i <= NE; i++) for (let j = 0; j <= NT; j++) { S.push(src(Es[i], Ts[j])); Dv.push(dst(Es[i], Ts[j])); }
      const at = (i, j) => i * (NT + 1) + j, dXY = [], sXY = [];
      for (let i = 0; i < NE; i++) for (let j = 0; j < NT; j++) {
        for (const v of [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j), at(i + 1, j + 1), at(i, j + 1)]) {
          dXY.push(Dv[v][0], Dv[v][1]); sXY.push(S[v][0], S[v][1]);
        }
      }
      if (!drawMeshGL(ctx, img, w, h, dXY, sXY)) {
        for (let k = 0; k < dXY.length; k += 6) {
          texTri(ctx, img, [[sXY[k], sXY[k + 1]], [sXY[k + 2], sXY[k + 3]], [sXY[k + 4], sXY[k + 5]]],
                           [[dXY[k], dXY[k + 1]], [dXY[k + 2], dXY[k + 3]], [dXY[k + 4], dXY[k + 5]]]);
        }
      }
    }
    const path = (pts, close) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
      if (close) ctx.closePath();
    };
    // sampled densely, eccentricity cubically towards the fovea, where the log-polar map
    // stretches most: otherwise the outline shows corners
    const ring = (E) => Array.from({ length: 181 }, (_, j) => dst(E, -90 + j));
    const ray = (th, E1) => Array.from({ length: 121 }, (_, i) => dst(Math.max(0.03, (E1 || FIELD_DEG) * (i / 120) ** 3), th));
    // slide 7: the central 10 degrees, shaded where they land
    if (o.shade > 0) {
      ctx.globalAlpha = o.shade;
      ctx.fillStyle = "rgba(17,29,78,0.14)";
      path(ray(-90, 10).concat(ring(10)).concat(ray(90, 10).reverse()), true);
      ctx.fill();
      ctx.globalAlpha = 1;
    }
    // slide 6 intro: the full photo from slide 5, with its tints, gives way to the half-disc
    if (o.intro != null && o.intro < 1 && ready) {
      const q = 1 - o.intro;
      ctx.globalAlpha = q;
      ctx.drawImage(img, img.naturalWidth / 2, 0, img.naturalWidth / 2, img.naturalHeight, fx, P.y, P.w / 2, P.h);
      ctx.globalAlpha = (o.tint == null ? 0.42 : o.tint) * q;
      ctx.fillStyle = HEMI.left; ctx.fillRect(P.x, P.y, P.w / 2, P.h);
      ctx.fillStyle = HEMI.right; ctx.fillRect(fx, P.y, P.w / 2, P.h);
      ctx.globalAlpha = 1;
    }
    // eccentricity rings and polar-angle rays travel with the image
    ctx.save();
    ctx.globalAlpha = o.intro == null ? 1 : o.intro;
    ctx.strokeStyle = "rgba(255,255,255,0.9)";
    // ring10: true, or how much of it is shown (0-1), fading back to a plain ring
    const r10 = o.ring10 === true ? 1 : +o.ring10 || 0, base = ctx.globalAlpha;
    for (const E of [2, 5, 10, 20]) {
      if (r10 > 0 && E === 10) {
        // MUW blue on a white halo, so it reads on the dark and the light parts of the photo
        ctx.globalAlpha = base * r10;
        ctx.lineWidth = 11; ctx.strokeStyle = COL.paper; path(ring(E)); ctx.stroke();
        ctx.lineWidth = 5; ctx.strokeStyle = COL.mdb; path(ring(E)); ctx.stroke();
        ctx.globalAlpha = base * (1 - r10);
        if (r10 < 1) { ctx.lineWidth = 2.5; ctx.strokeStyle = "rgba(255,255,255,0.9)"; path(ring(E)); ctx.stroke(); }
        ctx.globalAlpha = base;
        continue;
      }
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "rgba(255,255,255,0.9)";
      path(ring(E)); ctx.stroke();
    }
    ctx.strokeStyle = "rgba(255,255,255,0.9)"; ctx.lineWidth = 2.5;
    for (const th of [-45, 0, 45]) { ctx.setLineDash(th === 0 ? [10, 8] : []); path(ray(th)); ctx.stroke(); }
    ctx.restore();
    if (t < 0.4) { ctx.globalAlpha = 1 - t / 0.4; fixCross(ctx, fx, fy, 14); ctx.globalAlpha = 1; }
    // the outline of the map and its labels
    const la = ease((t - 0.85) / 0.15);
    if (la > 0) {
      ctx.globalAlpha = la;
      ctx.strokeStyle = COL.ink; ctx.lineWidth = 2.5;
      path(ray(-90).concat(ring(FIELD_DEG)).concat(ray(90).reverse()), true); ctx.stroke();
      // labels outside the outline: its extent, from the boundary itself
      const edge = ray(-90).concat(ring(FIELD_DEG)).concat(ray(90));
      const xs = edge.map((p) => p[0]), ys = edge.map((p) => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const [, cyM] = dst(0.03, 0);
      text(ctx, "left V1, flattened", (x0 + x1) / 2, y0 - 44, { size: 28, align: "center", weight: "bold", colour: HEMI.rightText });
      text(ctx, "lower field", x0, y0 - 12, { size: 22, colour: COL.structure });
      text(ctx, "upper field", x0, y1 + 30, { size: 22, colour: COL.structure });
      text(ctx, "fovea", x0 - 12, cyM + 8, { size: 24, colour: COL.structure, align: "right" });
      text(ctx, "periphery", x1, y1 + 30, { size: 22, colour: COL.structure, align: "right" });
      ctx.globalAlpha = 1;
    }
    if (o.shade > 0) {
      // the label under the shaded part, between the fovea and the 10-degree ring
      const [xf] = dst(0.03, 0), [x10] = dst(10, 0), lowest = Math.max(...ring(FIELD_DEG).map((p) => p[1]));
      ctx.globalAlpha = o.shade;
      text(ctx, "central 10\u00b0", (xf + x10) / 2, lowest + 62, { size: 26, colour: COL.mdb, weight: "bold", align: "center" });
      ctx.globalAlpha = 1;
    }
  }

  function surfImg(cls) {
    const im = document.querySelector("img." + cls);
    return im && im.complete && im.naturalWidth ? im : null;
  }

  // ---- slide 7: the folded cortex inflated to a sphere, in 3D -------------------------
  // The subject's left hemisphere (js/inflation_data.js: sub-roadmap01, resampled to the
  // fsaverage6 mesh) on three surfaces with the same vertices. The vertex shader glides
  // every vertex pial -> inflated -> sphere while the camera turns from the medial view to
  // the camera of the Roadmap sphere render (PRFclass FIXED_VIEWS, left: azimuth -75,
  // elevation 125, roll -170). Colours as in that render: binarised curvature
  // (gyri 0.778, sulci 0.408), polar angle in PRFclass' cyclic map, V1-V3 borders (Benson).
  // So the animation ends in the plot itself.
  // the bare cortex inflates and turns; only on the sphere do the map and the V1-V3
  // borders appear, then the Roadmap render takes over
  const T_INFL = { inflate: [0.9, 3.5], turn: [2.1, 6.0], sphere: [3.7, 6.2], hires: [6.4, 7.6] };
  let MESH = null;

  function b64bytes(s) {
    const bin = atob(s), u = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u.buffer;
  }

  function meshGL(w, h) {
    if (MESH === false) return null;
    if (!MESH) {
      const M = window.INFLATION;
      const c = document.createElement("canvas");
      const g = M && c.getContext("webgl", { antialias: true, premultipliedAlpha: true });
      if (!g) { MESH = false; return null; }
      const n = M.n, faces = new Uint16Array(b64bytes(M.faces));
      const pos = ["pial", "inflated", "sphere"].map((k) => new Int16Array(b64bytes(M[k])));
      // vertex normals per surface (area-weighted face normals)
      const normals = pos.map((p) => {
        const nr = new Float32Array(3 * n);
        for (let f = 0; f < faces.length; f += 3) {
          const a = 3 * faces[f], b = 3 * faces[f + 1], d = 3 * faces[f + 2];
          const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
          const vx = p[d] - p[a], vy = p[d + 1] - p[a + 1], vz = p[d + 2] - p[a + 2];
          const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
          for (const i of [a, b, d]) { nr[i] += nx; nr[i + 1] += ny; nr[i + 2] += nz; }
        }
        for (let i = 0; i < 3 * n; i += 3) {
          const L = Math.hypot(nr[i], nr[i + 1], nr[i + 2]) || 1;
          nr[i] /= L; nr[i + 1] /= L; nr[i + 2] /= L;
        }
        return nr;
      });
      const sh = (type, src) => {
        const o = g.createShader(type); g.shaderSource(o, src); g.compileShader(o);
        if (!g.getShaderParameter(o, g.COMPILE_STATUS)) console.error(g.getShaderInfoLog(o));
        return o;
      };
      const prog = g.createProgram();
      g.attachShader(prog, sh(g.VERTEX_SHADER, `
        attribute vec3 pP, pI, pS, nP, nI, nS; attribute float pol, flags;
        uniform float uA, uB, uScale, uTan, uHalf, uAspect; uniform vec2 uCentre; uniform vec3 uCam; uniform mat3 uRot;
        varying float vShade, vC, vS, vSulc, vMask, vBorder;
        void main() {
          vec3 p = mix(mix(pP, pI, uA), pS, uB) * uScale;
          vec3 n = normalize(mix(mix(nP, nI, uA), nS, uB));
          vec3 q = uRot * (p - uCam), m = uRot * n;
          vShade = max(dot(m, normalize(vec3(0.25, 0.35, 1.0))), 0.0);
          vSulc = mod(flags, 2.0); vMask = mod(floor(flags / 2.0), 2.0); vBorder = floor(flags / 4.0);
          // the angle as a unit vector, zero outside the mask: interpolating it never runs the
          // wrong way round the colour wheel, and the mask edge keeps the inside colour
          vC = cos(pol * 6.2831853) * vMask; vS = sin(pol * 6.2831853) * vMask;
          // perspective as VTK's camera: q.z < 0 in front; the Roadmap sphere's silhouette
          // (uCentre +- uHalf in normalised device coordinates) fills the image square
          float d = -q.z;
          vec2 ndc = (q.xy / (d * uTan) - uCentre) / uHalf;
          gl_Position = vec4(ndc.x / uAspect, ndc.y, (d - 3.0) / 4.0, 1.0);
        }`));
      g.attachShader(prog, sh(g.FRAGMENT_SHADER, `
        precision mediump float;
        uniform float uData; varying float vShade, vC, vS, vSulc, vMask, vBorder;
        // PRFclass POLAR_CMAP: yellow, blue, green, red, yellow over 0..2 pi
        vec3 polar(float t) {
          vec3 Y = vec3(1.0, 1.0, 0.0), B = vec3(0.0, 0.0, 1.0), G = vec3(0.0, 1.0, 0.0), R = vec3(1.0, 0.0, 0.0);
          float s = fract(t) * 4.0;
          if (s < 1.0) return mix(Y, B, s);
          if (s < 2.0) return mix(B, G, s - 1.0);
          if (s < 3.0) return mix(G, R, s - 2.0);
          return mix(R, Y, s - 3.0);
        }
        void main() {
          vec3 col = vec3(mix(0.778, 0.408, step(0.5, vSulc)));
          // only inside the mask: outside, (vC, vS) is zero and atan(0, 0) is undefined
          if (vMask > 0.5) col = mix(col, polar(atan(vS, vC) / 6.2831853), uData);
          col = mix(col, vec3(0.0), uData * smoothstep(0.45, 0.85, vBorder));
          gl_FragColor = vec4(col * (0.42 + 0.58 * vShade), 1.0);
        }`));
      g.linkProgram(prog);
      const buf = (data) => { const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW); return b; };
      const ib = g.createBuffer();
      g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ib); g.bufferData(g.ELEMENT_ARRAY_BUFFER, faces, g.STATIC_DRAW);
      MESH = {
        c: c, g: g, prog: prog, ib: ib, nIdx: faces.length, scale: M.scale, pial: pos[0],
        attrs: [
          ["pP", buf(pos[0]), 3, g.SHORT, true], ["pI", buf(pos[1]), 3, g.SHORT, true], ["pS", buf(pos[2]), 3, g.SHORT, true],
          ["nP", buf(normals[0]), 3, g.FLOAT, false], ["nI", buf(normals[1]), 3, g.FLOAT, false], ["nS", buf(normals[2]), 3, g.FLOAT, false],
          ["pol", buf(new Uint8Array(b64bytes(M.pol))), 1, g.UNSIGNED_BYTE, true],
          ["flags", buf(new Uint8Array(b64bytes(M.flags))), 1, g.UNSIGNED_BYTE, false],
        ],
      };
    }
    if (MESH.c.width !== w * DPR || MESH.c.height !== h * DPR) { MESH.c.width = w * DPR; MESH.c.height = h * DPR; }
    return MESH;
  }

  // camera frames as quaternions (rows of the view matrix: right, up, toward the camera)
  const v3 = {
    cross: (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]],
    norm: (a) => { const L = Math.hypot(...a); return a.map((x) => x / L); },
  };
  function frameToQuat(r, u, t) {
    // rotation matrix with rows r, u, t -> quaternion (w, x, y, z)
    const m = [r, u, t], tr = m[0][0] + m[1][1] + m[2][2];
    let q;
    if (tr > 0) { const S = Math.sqrt(tr + 1) * 2; q = [0.25 * S, (m[2][1] - m[1][2]) / S, (m[0][2] - m[2][0]) / S, (m[1][0] - m[0][1]) / S]; }
    else if (m[0][0] > m[1][1] && m[0][0] > m[2][2]) { const S = Math.sqrt(1 + m[0][0] - m[1][1] - m[2][2]) * 2; q = [(m[2][1] - m[1][2]) / S, 0.25 * S, (m[0][1] + m[1][0]) / S, (m[0][2] + m[2][0]) / S]; }
    else if (m[1][1] > m[2][2]) { const S = Math.sqrt(1 + m[1][1] - m[0][0] - m[2][2]) * 2; q = [(m[0][2] - m[2][0]) / S, (m[0][1] + m[1][0]) / S, 0.25 * S, (m[1][2] + m[2][1]) / S]; }
    else { const S = Math.sqrt(1 + m[2][2] - m[0][0] - m[1][1]) * 2; q = [(m[1][0] - m[0][1]) / S, (m[0][2] + m[2][0]) / S, (m[1][2] + m[2][1]) / S, 0.25 * S]; }
    return q;
  }
  function quatToRows(q) {
    const [w, x, y, z] = q;
    return [[1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)]];
  }
  function slerp(a, b, t) {
    let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
    if (d < 0) { b = b.map((x) => -x); d = -d; }
    if (d > 0.9995) return v3.norm(a.map((x, i) => x + t * (b[i] - x)));
    const th = Math.acos(d), s = Math.sin(th);
    return a.map((x, i) => (Math.sin((1 - t) * th) * x + Math.sin(t * th) * b[i]) / s);
  }
  // the camera: from the medial view of the left hemisphere (from +x, up +z) to exactly
  // the camera of the Roadmap sphere render (from the export script: VTK's camera for
  // PRFclass' left-sphere view, in the mesh's normalised space), at the same distance
  function cameraAt(turn) {
    const E = window.INFLATION.camEnd;
    const sub = (a, b) => a.map((x, i) => x - b[i]);
    const tEnd = v3.norm(sub(E.pos, E.focal)), dist = Math.hypot(...sub(E.pos, E.focal));
    const rEnd = v3.norm(v3.cross(E.up, tEnd)), uEnd = v3.cross(tEnd, rEnd);
    const q = slerp(frameToQuat([0, 1, 0], [0, 0, 1], [1, 0, 0]), frameToQuat(rEnd, uEnd, tEnd), turn);
    const rows = quatToRows(q), focal = E.focal.map((x) => x * turn);
    return { rows: rows, pos: focal.map((x, i) => x + rows[2][i] * dist), E: E };
  }

  // ---- end of Act 2: the bar's sweep as a wave over the cortex ------------------------
  // Both inflated hemispheres from the medial side (js/atlas_data.js; the faces are those
  // of js/inflation_data.js, fsaverage6). Every vertex carries a pRF from the anatomical
  // retinotopy template; its response to the bar is the exact Gaussian x bar overlap (erf
  // difference), computed in the vertex shader. "What fMRI sees" (click 1) sums the overlap
  // at the last 16 s of the run weighted by the HRF. One WebGL context draws both
  // hemispheres in turn and each is copied onto its slide canvas.
  const WAVE_TAPS = 16;
  let WAVE = null;
  function waveGL() {
    if (WAVE === false) return null;
    if (WAVE) return WAVE;
    const A = window.ATLAS, I = window.INFLATION;
    const c = document.createElement("canvas");
    const g = A && I && c.getContext("webgl", { antialias: true, premultipliedAlpha: true });
    if (!g) { WAVE = false; return null; }
    const faces = new Uint16Array(b64bytes(I.faces));
    const sh = (type, src) => {
      const o = g.createShader(type); g.shaderSource(o, src); g.compileShader(o);
      if (!g.getShaderParameter(o, g.COMPILE_STATUS)) console.error(g.getShaderInfoLog(o));
      return o;
    };
    const prog = g.createProgram();
    g.attachShader(prog, sh(g.VERTEX_SHADER, `
      attribute vec3 p, n, prf; attribute float flags;
      uniform mat3 uRot; uniform vec3 uCam; uniform float uTan, uHalf, uAspect, uHW; uniform vec2 uCentre;
      uniform vec4 uTap[${WAVE_TAPS}];
      varying float vShade, vSulc, vBorder, vAct;
      float erf1(float x) { // Abramowitz & Stegun 7.1.26
        float s = sign(x); x = abs(x);
        float t = 1.0 / (1.0 + 0.3275911 * x);
        return s * (1.0 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * exp(-x * x));
      }
      void main() {
        vec3 q = uRot * (p - uCam), m = uRot * n;
        vShade = max(dot(m, normalize(vec3(0.25, 0.35, 1.0))), 0.0);
        vSulc = mod(flags, 2.0); vBorder = floor(flags / 4.0);
        float a = 0.0;
        if (prf.z > 0.0) {
          float s = 1.41421356 * prf.z;
          for (int k = 0; k < ${WAVE_TAPS}; k++) {
            vec4 t = uTap[k]; // (bar direction, bar centre, weight)
            if (t.w > 0.0) {
              float d = dot(prf.xy, t.xy);
              a += t.w * 0.5 * (erf1((t.z + uHW - d) / s) - erf1((t.z - uHW - d) / s));
            }
          }
        }
        vAct = a;
        float d = -q.z;
        vec2 ndc = (q.xy / (d * uTan) - uCentre) / uHalf;
        gl_Position = vec4(ndc.x / uAspect, ndc.y, (d - 1.0) / 10.0, 1.0);
      }`));
    g.attachShader(prog, sh(g.FRAGMENT_SHADER, `
      precision mediump float;
      uniform float uGain; varying float vShade, vSulc, vBorder, vAct;
      void main() {
        vec3 col = vec3(mix(0.778, 0.408, step(0.5, vSulc)));
        // binarised: a vertex is active once the bar covers about a third of its pRF
        // (uGain 1.5), with a narrow edge so the patch reads clearly on the cortex
        float a = smoothstep(0.44, 0.52, vAct * uGain);
        col = mix(col, vec3(0.835, 0.369, 0.0), 0.95 * a);
        col = mix(col, vec3(0.0), 0.75 * smoothstep(0.45, 0.85, vBorder));
        gl_FragColor = vec4(col * (0.42 + 0.58 * vShade), 1.0);
      }`));
    g.linkProgram(prog);
    const buf = (data) => { const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, data, g.STATIC_DRAW); return b; };
    const ib = g.createBuffer();
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, ib); g.bufferData(g.ELEMENT_ARRAY_BUFFER, faces, g.STATIC_DRAW);
    const hemis = {};
    for (const hemi of ["lh", "rh"]) {
      const H = A[hemi], n = H.n;
      const pi = new Int16Array(b64bytes(H.pos)), k = A.scale / 32767;
      const pos = Float32Array.from(pi, (v) => v * k);
      const prf = Float32Array.from(new Int16Array(b64bytes(H.prf)), (v) => v / A.prfScale);
      const nr = new Float32Array(3 * n);
      for (let f = 0; f < faces.length; f += 3) {
        const a = 3 * faces[f], b = 3 * faces[f + 1], d = 3 * faces[f + 2];
        const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
        const vx = pos[d] - pos[a], vy = pos[d + 1] - pos[a + 1], vz = pos[d + 2] - pos[a + 2];
        const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
        for (const i of [a, b, d]) { nr[i] += nx; nr[i + 1] += ny; nr[i + 2] += nz; }
      }
      for (let i = 0; i < 3 * n; i += 3) {
        const L = Math.hypot(nr[i], nr[i + 1], nr[i + 2]) || 1;
        nr[i] /= L; nr[i + 1] /= L; nr[i + 2] /= L;
      }
      // the medial view: the left hemisphere's medial wall faces +x, the right one's -x;
      // seen that way the occipital poles point at each other (and at the stimulus between)
      // turned 25 deg towards the back, so the occipital pole and the calcarine show
      const side = hemi === "lh" ? 1 : -1, ang = (25 * Math.PI) / 180;
      const back = [side * Math.cos(ang), -Math.sin(ang), 0];
      const rows = [[-back[1], back[0], 0], [0, 0, 1], back], dist = 4;
      const cam = rows[2].map((x) => x * dist), tan = Math.tan((24 * Math.PI) / 360);
      // frame the template's V1-V3 (where the wave runs), with room around it
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (let i = 0; i < n; i++) {
        if (prf[3 * i + 2] <= 0) continue;
        const q = rows.map((r) => r[0] * (pos[3 * i] - cam[0]) + r[1] * (pos[3 * i + 1] - cam[1]) + r[2] * (pos[3 * i + 2] - cam[2]));
        const x = q[0] / (-q[2] * tan), y = q[1] / (-q[2] * tan);
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      hemis[hemi] = {
        rows: rows, cam: cam, tan: tan, centre: [(x0 + x1) / 2, (y0 + y1) / 2], ext: [(x1 - x0) / 2, (y1 - y0) / 2],
        attrs: [["p", buf(pos), 3, g.FLOAT], ["n", buf(nr), 3, g.FLOAT], ["prf", buf(prf), 3, g.FLOAT],
                ["flags", buf(new Uint8Array(b64bytes(H.flags))), 1, g.UNSIGNED_BYTE]],
      };
    }
    WAVE = { c: c, g: g, prog: prog, ib: ib, nIdx: faces.length, hemis: hemis };
    return WAVE;
  }

  // the taps of the wave at stimulus time t: the bar now (neural), blended with the bar of
  // the last 16 s weighted by the HRF (bold, 0..1)
  function waveTaps(t, bold) {
    const taps = new Float32Array(4 * WAVE_TAPS), hrfAt = (sec) => D.hrf[Math.round(sec / D.frameDt)] || 0;
    let sum = 0;
    for (let k = 0; k < WAVE_TAPS; k++) sum += hrfAt(k);
    for (let k = 0; k < WAVE_TAPS; k++) {
      const st = barState((((t - k) % RUN_S) + RUN_S) % RUN_S);
      const w = (k === 0 ? 1 - bold : 0) + (bold * hrfAt(k)) / sum;
      if (!st || w <= 0) continue;
      taps.set([st.u[0], st.u[1], st.c, w], 4 * k);
    }
    return taps;
  }

  function drawWave(ctx, w, h, hemi, t, bold) {
    const W = waveGL();
    if (!W) return false;
    const g = W.g, H = W.hemis[hemi];
    if (W.c.width !== w * DPR || W.c.height !== h * DPR) { W.c.width = w * DPR; W.c.height = h * DPR; }
    g.viewport(0, 0, W.c.width, W.c.height);
    g.clearColor(0, 0, 0, 0); g.clear(g.COLOR_BUFFER_BIT | g.DEPTH_BUFFER_BIT);
    g.enable(g.DEPTH_TEST); g.depthFunc(g.LESS);
    g.useProgram(W.prog);
    for (const [name, bufr, n, type] of H.attrs) {
      const loc = g.getAttribLocation(W.prog, name);
      if (loc < 0) continue;
      g.bindBuffer(g.ARRAY_BUFFER, bufr); g.enableVertexAttribArray(loc);
      g.vertexAttribPointer(loc, n, type, false, 0, 0);
    }
    const u = (k) => g.getUniformLocation(W.prog, k), R = H.rows;
    const aspect = w / h;
    g.uniformMatrix3fv(u("uRot"), false, new Float32Array([R[0][0], R[1][0], R[2][0], R[0][1], R[1][1], R[2][1], R[0][2], R[1][2], R[2][2]]));
    g.uniform3f(u("uCam"), ...H.cam);
    g.uniform1f(u("uTan"), H.tan);
    g.uniform2f(u("uCentre"), ...H.centre);
    g.uniform1f(u("uHalf"), 1.8 * Math.max(H.ext[0] / aspect, H.ext[1]));
    g.uniform1f(u("uAspect"), aspect);
    g.uniform1f(u("uHW"), D.barWidth / 2);
    g.uniform1f(u("uGain"), 1.5 + 1.6 * bold);
    g.uniform4fv(u("uTap[0]"), waveTaps(t, bold));
    g.bindBuffer(g.ELEMENT_ARRAY_BUFFER, W.ib);
    g.drawElements(g.TRIANGLES, W.nIdx, g.UNSIGNED_SHORT, 0);
    ctx.drawImage(W.c, 0, 0, w, h);
    // the rest of the hemisphere fades out instead of being cut at the canvas edge
    ctx.save();
    ctx.globalCompositeOperation = "destination-in";
    ctx.translate(w / 2, h / 2); ctx.scale(w / h, 1);
    const fade = ctx.createRadialGradient(0, 0, 0.3 * h, 0, 0, 0.5 * h);
    fade.addColorStop(0, "rgba(0,0,0,1)"); fade.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = fade; ctx.fillRect(-h / 2, -h / 2, h, h);
    ctx.restore();
    return true;
  }

  // the centre of the pial surface's outline in the starting view (camera at turn 0), in
  // the shader's normalised device coordinates
  function pialCentre(M) {
    const C = cameraAt(0), R = C.rows, P = M.pial, k = M.scale / 32767;
    const tan = Math.tan((C.E.viewAngle * Math.PI) / 360);
    let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
    for (let i = 0; i < P.length; i += 3) {
      const p = [P[i] * k - C.pos[0], P[i + 1] * k - C.pos[1], P[i + 2] * k - C.pos[2]];
      const q = R.map((r) => r[0] * p[0] + r[1] * p[1] + r[2] * p[2]);
      const x = q[0] / (-q[2] * tan), y = q[1] / (-q[2] * tan);
      x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
    }
    return [(x0 + x1) / 2, (y0 + y1) / 2];
  }

  function drawInflation(ctx, w, h, g) {
    const span = (k) => ease((g - T_INFL[k][0]) / (T_INFL[k][1] - T_INFL[k][0]));
    const a = span("inflate"), turn = span("turn"), b = span("sphere"), hires = span("hires");
    const size = Math.min(w, h - 50);
    const M = meshGL(w, size);
    if (M) {
      const gl = M.g;
      gl.viewport(0, 0, M.c.width, M.c.height);
      gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LESS);
      gl.useProgram(M.prog);
      for (const [name, bufr, n, type, norm] of M.attrs) {
        const loc = gl.getAttribLocation(M.prog, name);
        if (loc < 0) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, bufr);
        gl.enableVertexAttribArray(loc);
        gl.vertexAttribPointer(loc, n, type, norm, 0, 0);
      }
      const u = (k) => gl.getUniformLocation(M.prog, k);
      const C = cameraAt(turn), rows = C.rows;
      gl.uniform1f(u("uA"), a);
      gl.uniform1f(u("uB"), b);
      gl.uniform1f(u("uScale"), M.scale);
      gl.uniform3f(u("uCam"), ...C.pos);
      gl.uniform1f(u("uTan"), Math.tan((C.E.viewAngle * Math.PI) / 360));
      // centred on the folded brain's own outline at the start, on the Roadmap sphere's at
      // the end (otherwise the brain starts off-centre and slides over while it inflates)
      const c0 = M.c0 || (M.c0 = pialCentre(M));
      gl.uniform2f(u("uCentre"), ...c0.map((x, i) => x + turn * (C.E.ndcCentre[i] - x)));
      gl.uniform1f(u("uHalf"), C.E.ndcHalf / (0.86 + 0.14 * b));
      gl.uniform1f(u("uAspect"), w / size);
      gl.uniform1f(u("uData"), 0); // the bare cortex: the map comes with the Roadmap render
      // column-major: columns of the GL matrix are the rows' components
      gl.uniformMatrix3fv(u("uRot"), false, new Float32Array([
        rows[0][0], rows[1][0], rows[2][0], rows[0][1], rows[1][1], rows[2][1], rows[0][2], rows[1][2], rows[2][2]]));
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, M.ib);
      gl.drawElements(gl.TRIANGLES, M.nIdx, gl.UNSIGNED_SHORT, 0);
      ctx.drawImage(M.c, 0, 0, w, size);
      // at the end the Roadmap render itself takes over: same view, full resolution
      const sph = surfImg("prf-surf-sphere-pol");
      if (sph && hires > 0) {
        ctx.globalAlpha = hires;
        ctx.drawImage(sph, (w - size) / 2, 0, size, size);
        ctx.globalAlpha = 1;
      }
    } else {
      // no WebGL: the Roadmap render of the end state
      const sph = surfImg("prf-surf-sphere-pol");
      if (sph) ctx.drawImage(sph, (w - size * 0.97) / 2, size * 0.015, size * 0.97, size * 0.97);
    }
    const label = hires > 0.5 ? "its polar-angle map, V1\u2013V3 outlined" : b > 0.5 ? "inflated to a sphere, seen from behind"
      : a > 0.5 ? "inflated" : "our subject's folded cortex";
    ctx.globalAlpha = 1 - ease((g - T_INFL.hires[1] - 0.6) / 0.6);
    text(ctx, label, w / 2, h - 12, { size: 26, align: "center", colour: COL.structure });
    ctx.globalAlpha = 1;
    // the polar-angle colour wheel, bottom left, with the colours
    polWheel(ctx, 100, h - 100, 48, hires);
  }

  // the Roadmap's polar-angle wheel (the disc of its colour bar, from
  // <img class="prf-colorbar-pol">), with labels drawn here at a readable size
  function polWheel(ctx, cx, cy, r, a) {
    const im = surfImg("prf-colorbar-pol");
    if (!im || a <= 0) return;
    const k = im.naturalWidth / 480, ix = 239.5 * k, iy = 151.5 * k, ir = 106 * k; // disc in the PNG
    ctx.save();
    ctx.globalAlpha = a;
    ctx.save();
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.clip();
    ctx.drawImage(im, ix - ir, iy - ir, 2 * ir, 2 * ir, cx - r, cy - r, 2 * r, 2 * r);
    ctx.restore();
    const o = { size: 20, colour: COL.structure, align: "center" };
    text(ctx, "90\u00b0", cx, cy - r - 8, o);
    text(ctx, "270\u00b0", cx, cy + r + 22, o);
    text(ctx, "0\u00b0", cx + r + 8, cy + 7, { ...o, align: "left" });
    text(ctx, "180\u00b0", cx - r - 8, cy + 7, { ...o, align: "right" });
    ctx.restore();
  }

  // ---- drawing helpers (Roadmap style) ----------------------------------------

  function setup(canvas) {
    if (!canvas._ctx) {
      const w = +canvas.getAttribute("width"), h = +canvas.getAttribute("height");
      canvas._w = w; canvas._h = h;
      canvas.width = w * DPR; canvas.height = h * DPR;
      canvas.style.width = w + "px"; canvas.style.height = h + "px";
      canvas._ctx = canvas.getContext("2d");
    }
    const ctx = canvas._ctx;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, canvas._w, canvas._h);
    return ctx;
  }

  // visual field (deg) -> canvas px for a disc at (cx, cy) with radius R; the disc shows
  // f.fov degrees (default: the stimulus field of view) around (f.ox, f.oy) (default 0, 0)
  function px(f, x, y) {
    const k = f.R / (f.fov || D.fov);
    return [f.cx + (x - (f.ox || 0)) * k, f.cy - (y - (f.oy || 0)) * k];
  }

  function polarGrid(ctx, f, colour) {
    ctx.save();
    ctx.strokeStyle = colour || COL.faint;
    ctx.lineWidth = 1.5;
    for (const r of [f.R / 3, (2 * f.R) / 3]) {
      ctx.beginPath(); ctx.arc(f.cx, f.cy, r, 0, 2 * Math.PI); ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(f.cx - f.R, f.cy); ctx.lineTo(f.cx + f.R, f.cy);
    ctx.moveTo(f.cx, f.cy - f.R); ctx.lineTo(f.cx, f.cy + f.R);
    ctx.stroke();
    ctx.restore();
  }

  function rim(ctx, f, colour, width) {
    ctx.save();
    ctx.strokeStyle = colour || COL.ink;
    ctx.lineWidth = width || 2.5;
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.stroke();
    ctx.restore();
  }

  function disc(ctx, f, fill) {
    ctx.fillStyle = fill;
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.fill();
  }

  // the pRF: a Gaussian, white -> accent, as in Roadmap Fig 1E
  function prfBlob(ctx, f, alpha) {
    const [x, y] = px(f, FIT.x0, FIT.y0);
    const s = (FIT.sigma * f.R) / (f.fov || D.fov);
    const g = ctx.createRadialGradient(x, y, 0, x, y, 3 * s);
    for (let i = 0; i <= 12; i++) {
      const r = (3 * i) / 12;
      g.addColorStop(i / 12, `rgba(213,94,0,${(alpha * Math.exp(-(r * r) / 2)).toFixed(3)})`);
    }
    ctx.save();
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, 3 * s, 0, 2 * Math.PI); ctx.fill();
    ctx.restore();
  }

  // a small Gaussian receptive field at (x, y) deg with sigma sg deg
  function rfSpot(ctx, f, x, y, sg, alpha) {
    const [cx, cy] = px(f, x, y);
    const r = (3 * sg * f.R) / (f.fov || D.fov);
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    for (let i = 0; i <= 8; i++) {
      const q = (3 * i) / 8;
      g.addColorStop(i / 8, `rgba(213,94,0,${(alpha * Math.exp(-(q * q) / 2)).toFixed(3)})`);
    }
    ctx.save();
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, 2 * Math.PI); ctx.fill();
    ctx.restore();
  }

  // the bar at time t, clipped to the disc; carrier = flickering checkerboard
  function bar(ctx, f, t, opts) {
    const st = barState(t);
    if (!st) return;
    const k = f.R / D.fov; // px per deg
    const ang = Math.atan2(-st.u[1], st.u[0]); // canvas y points down
    ctx.save();
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
    ctx.translate(f.cx, f.cy);
    ctx.rotate(ang);
    ctx.globalAlpha = opts.alpha == null ? 1 : opts.alpha;
    const x0 = (st.c - D.barWidth / 2) * k, w = D.barWidth * k;
    if (!opts.checker) {
      ctx.fillStyle = opts.fill || COL.paper;
      ctx.fillRect(x0, -f.R, w, 2 * f.R);
    } else {
      const c = D.checkDeg * k;
      const flip = opts.flip ? 1 : 0;
      for (let i = 0; i * c < w + 0.5; i++) {
        for (let j = -Math.ceil(f.R / c); j * c < f.R; j++) {
          ctx.fillStyle = (i + j + flip) % 2 === 0 ? "#111" : "#f4f4f4";
          ctx.fillRect(x0 + i * c, j * c, Math.min(c, w - i * c) + 0.3, c + 0.3);
        }
      }
    }
    ctx.restore();
  }

  // clip to the part of the disc the bar covers at time t; false during blanks
  function clipToBar(ctx, f, t) {
    const st = barState(t);
    if (!st) return false;
    const k = f.R / (f.fov || D.fov);
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
    ctx.translate(f.cx, f.cy);
    ctx.rotate(Math.atan2(-st.u[1], st.u[0]));
    ctx.beginPath(); ctx.rect((st.c - D.barWidth / 2) * k, -f.R, D.barWidth * k, 2 * f.R);
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clip();
    return true;
  }

  function barEdges(ctx, f, t) {
    const st = barState(t);
    if (!st) return;
    const k = f.R / (f.fov || D.fov);
    ctx.save();
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
    ctx.translate(f.cx, f.cy);
    ctx.rotate(Math.atan2(-st.u[1], st.u[0]));
    ctx.strokeStyle = COL.ink; ctx.lineWidth = 2;
    for (const e of [-1, 1]) {
      const x = (st.c + (e * D.barWidth) / 2) * k;
      ctx.beginPath(); ctx.moveTo(x, -f.R); ctx.lineTo(x, f.R); ctx.stroke();
    }
    ctx.restore();
  }

  function fixation(ctx, f, colour) {
    ctx.fillStyle = colour;
    ctx.beginPath(); ctx.arc(f.cx, f.cy, 6, 0, 2 * Math.PI); ctx.fill();
    ctx.strokeStyle = COL.paper; ctx.lineWidth = 1.5; ctx.stroke();
  }

  // grey text is drawn darker than grey line art (COL.label vs COL.structure): the
  // Roadmap grey is only 4.0:1 on white, too faint for text on a projector
  function text(ctx, s, x, y, o) {
    o = o || {};
    ctx.save();
    // nothing below 24 px on a full-size canvas (the rail thumbnails carry no text)
    ctx.font = `${o.weight || "normal"} ${Math.max(o.size || 26, 24)}px ${FONT}`;
    ctx.fillStyle = o.colour === COL.structure ? COL.label : o.colour || COL.ink;
    ctx.textAlign = o.align || "left";
    ctx.textBaseline = o.baseline || "alphabetic";
    ctx.fillText(s, x, y);
    ctx.restore();
  }

  function arrow(ctx, x1, y1, x2, y2, colour, width, head) {
    const a = Math.atan2(y2 - y1, x2 - x1), h = head || 14;
    ctx.save();
    ctx.strokeStyle = ctx.fillStyle = colour;
    ctx.lineWidth = width || 3;
    ctx.beginPath(); ctx.moveTo(x1, y1);
    ctx.lineTo(x2 - h * 0.8 * Math.cos(a), y2 - h * 0.8 * Math.sin(a)); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x2, y2);
    ctx.lineTo(x2 - h * Math.cos(a - 0.4), y2 - h * Math.sin(a - 0.4));
    ctx.lineTo(x2 - h * Math.cos(a + 0.4), y2 - h * Math.sin(a + 0.4));
    ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  // a time series in box b = {x, y, w, h}; drawn up to sample `upto`
  function trace(ctx, b, a, upto, colour, width, lo) {
    lo = lo == null ? 0 : lo;
    const n = a.length, end = Math.min(upto, n - 1);
    ctx.save();
    ctx.strokeStyle = colour; ctx.lineWidth = width || 3; ctx.lineJoin = "round";
    ctx.beginPath();
    for (let i = 0; i <= end; i++) {
      const x = b.x + (i / (n - 1)) * b.w;
      const y = b.y + b.h - ((a[i] - lo) / (1 - lo)) * b.h;
      i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.restore();
  }

  function axisLine(ctx, b, lo) {
    const y0 = b.y + b.h - ((0 - (lo || 0)) / (1 - (lo || 0))) * b.h;
    ctx.save();
    ctx.strokeStyle = COL.faint; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(b.x, y0); ctx.lineTo(b.x + b.w, y0); ctx.stroke();
    ctx.restore();
  }

  // ---- fitting (slide 11) --------------------------------------------------------
  // R2 is computed live on the drawn trace: the run-averaged measurement, both traces
  // drift-residualised against a DCT basis (constant + 2 cosines, nDCT = 3), beta by
  // least squares. At the fitted pRF this gives 0.79 (the paper's 0.51 pools the two
  // runs separately; see the speaker notes). The search is an illustration: a 1 deg grid
  // at sigma = 1 deg, then a glide to the fitted centre and size.

  const GRID_STEP = 1, GRID_SIGMA = 1.0;
  let FITDATA = null;

  function dctBasis(n, k) {
    // orthonormal: Gram-Schmidt on constant + (k - 1) slow cosines
    const B = [];
    for (let j = 0; j < k; j++) {
      let v = new Float64Array(n);
      for (let t = 0; t < n; t++) v[t] = j === 0 ? 1 : Math.cos((Math.PI * j * (t + 0.5)) / n);
      for (const b of B) {
        let d = 0;
        for (let t = 0; t < n; t++) d += v[t] * b[t];
        for (let t = 0; t < n; t++) v[t] -= d * b[t];
      }
      let s = 0;
      for (let t = 0; t < n; t++) s += v[t] * v[t];
      s = Math.sqrt(s);
      for (let t = 0; t < n; t++) v[t] /= s;
      B.push(v);
    }
    return B;
  }

  function residualise(y, B) {
    const r = Float64Array.from(y);
    for (const b of B) {
      let d = 0;
      for (let t = 0; t < r.length; t++) d += r[t] * b[t];
      for (let t = 0; t < r.length; t++) r[t] -= d * b[t];
    }
    return r;
  }

  // predicted BOLD at the TR samples (half-way into each TR, as gem samples)
  function predictTR(x0, y0, sigma) {
    const nf = Math.round(RUN_S / D.frameDt), neural = new Float64Array(nf);
    const half = D.barWidth / 2, q = sigma * Math.SQRT2;
    for (let k = 0; k < nf; k++) {
      const st = barState(k * D.frameDt);
      if (!st) continue;
      const d = x0 * st.u[0] + y0 * st.u[1];
      neural[k] = 0.5 * (erf((st.c + half - d) / q) - erf((st.c - half - d) / q));
    }
    const out = new Float64Array(D.nTR);
    for (let i = 0; i < D.nTR; i++) {
      const k = Math.round(((i + 0.5) * D.tr) / D.frameDt);
      let s = 0;
      for (let j = 0; j < D.hrf.length && j <= k; j++) s += D.hrf[j] * neural[k - j];
      out[i] = s;
    }
    return out;
  }

  function fitData() {
    if (FITDATA) return FITDATA;
    const B = dctBasis(D.nTR, 3);
    const y = residualise(D.measured, B);
    let sst = 0;
    for (const v of y) sst += v * v;
    const evalAt = (x0, y0, sigma) => {
      const m = residualise(predictTR(x0, y0, sigma), B);
      let my = 0, mm = 0;
      for (let t = 0; t < m.length; t++) { my += m[t] * y[t]; mm += m[t] * m[t]; }
      const beta = mm > 0 ? my / mm : 0;
      let sse = 0;
      for (let t = 0; t < m.length; t++) sse += (y[t] - beta * m[t]) ** 2;
      return { r2: 1 - sse / sst, pred: m.map((v) => beta * v), x: x0, y: y0, sigma: sigma };
    };
    // coarse grid, raster order (top row first), inside the stimulated field
    const cells = [];
    const r = Math.floor((D.fov - 1) / GRID_STEP);
    for (let gy = r; gy >= -r; gy--) for (let gx = -r; gx <= r; gx++) {
      const x = gx * GRID_STEP, yy = gy * GRID_STEP;
      if (x * x + yy * yy <= (D.fov - 1) ** 2) cells.push(evalAt(x, yy, GRID_SIGMA));
    }
    let best = cells[0];
    for (const c of cells) if (c.r2 > best.r2) best = c;
    let lo = Infinity, hi = -Infinity;
    for (const v of y) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
    const pad = 0.08 * (hi - lo);
    FITDATA = { y: y, evalAt: evalAt, cells: cells, best: best, lo: lo, hi: hi, range: [lo - pad, hi + pad],
                final: evalAt(FIT.x0, FIT.y0, FIT.sigma) };
    return FITDATA;
  }

  const ease = (a) => (a <= 0 ? 0 : a >= 1 ? 1 : a * a * (3 - 2 * a));
  const T_GROW = [0.6, 1.4, 4.4]; // vertex appears, link drawn, trace unrolled (s)
  const T_GRID = 7.2; // coarse grid search (253 candidates)
  // fine fit: zoom in on the winner, glide the centre, then grow the size
  const T_ZOOM = 1.2, T_XY = 2.3, T_SIGMA = 1.9;
  const FOV_ZOOM = 1.45; // half-width of the zoomed view (deg): the 8 grid neighbours stay in view

  // where the fit is at this moment: the candidate shown, what has been searched, and
  // the view (fov: half-width in deg; z: 0 = whole field, 1 = zoomed in on the winner)
  // a candidate the presenter picks by clicking on the map (slide 11), any time
  const TRY = { on: false, x: 0, y: 0, sigma: GRID_SIGMA, key: "", cur: null };
  function tryCandidate(F) {
    const key = [TRY.x, TRY.y, TRY.sigma].map((v) => v.toFixed(3)).join();
    if (key !== TRY.key) { TRY.key = key; TRY.cur = F.evalAt(TRY.x, TRY.y, TRY.sigma); }
    return TRY.cur;
  }

  function fitState(s) {
    const F = fitData();
    if (TRY.on) {
      // the map keeps what has been searched so far; the view is the whole field
      const n = s.phase <= 0 ? 0 : s.phase === 1
        ? Math.min(F.cells.length, Math.floor((s.phaseWall / T_GRID) * F.cells.length)) : F.cells.length;
      return { stage: "manual", F: F, n: n, z: 0, fov: D.fov, cur: tryCandidate(F) };
    }
    if (s.phase <= 0) return { stage: "grow", F: F, z: 0, fov: D.fov };
    if (s.phase === 1) {
      const n = Math.min(F.cells.length, Math.floor((s.phaseWall / T_GRID) * F.cells.length));
      if (n < F.cells.length) return { stage: "grid", F: F, n: n, cur: F.cells[n], z: 0, fov: D.fov };
      return { stage: "gridDone", F: F, n: n, cur: F.best, z: 0, fov: D.fov };
    }
    // fine fit (phase 2 and later)
    const pw = s.phase >= 3 ? 1e9 : s.phaseWall; // later clicks leave the fit standing
    const z = ease(pw / T_ZOOM);
    const a = ease((pw - T_ZOOM) / T_XY);
    const b = ease((pw - T_ZOOM - T_XY) / T_SIGMA);
    // zoom in log-scale, so it feels even
    const fov = Math.exp(Math.log(D.fov) + z * (Math.log(FOV_ZOOM) - Math.log(D.fov)));
    const x = F.best.x + a * (FIT.x0 - F.best.x), y = F.best.y + a * (FIT.y0 - F.best.y);
    const sigma = GRID_SIGMA + b * (FIT.sigma - GRID_SIGMA);
    const stage = b >= 1 ? "done" : z < 1 ? "zoom" : a < 1 ? "glide" : "size";
    return { stage: stage, F: F, n: F.cells.length, z: z, fov: fov,
             cur: b >= 1 ? F.final : a > 0 ? F.evalAt(x, y, sigma) : F.best };
  }

  // the view of the disc: the whole field, zooming towards the winner
  function fitView(f, st) {
    const F = st.F, cx = (F.best.x + FIT.x0) / 2, cy = (F.best.y + FIT.y0) / 2;
    const w = (D.fov - st.fov) / (D.fov - FOV_ZOOM); // 0 = whole field, 1 = centred on the winner
    return Object.assign({}, f, { fov: st.fov, ox: w * cx, oy: w * cy });
  }

  // The R2 landscape is goodness of fit, not a pRF: MUW blue, not the model's orange.
  const RAMP = [[255, 255, 255], [95, 180, 229], [17, 29, 78]];
  function ramp(a) {
    a = Math.max(0, Math.min(1, a));
    const i = a < 0.5 ? 0 : 1, t = a < 0.5 ? a / 0.5 : (a - 0.5) / 0.5;
    return RAMP[i].map((v, j) => Math.round(v + t * (RAMP[i + 1][j] - v)));
  }

  // the coarse grid's R2 (first n cells), as 1-deg squares
  function heatmap(ctx, f, F, n, alpha) {
    const c = (GRID_STEP * f.R) / (f.fov || D.fov);
    ctx.save();
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
    ctx.globalAlpha = alpha;
    for (let i = 0; i < n; i++) {
      const cell = F.cells[i];
      const [r, g, b] = ramp(Math.max(0, cell.r2 / F.best.r2) ** 1.5);
      const [x, y] = px(f, cell.x, cell.y);
      ctx.fillStyle = `rgb(${r},${g},${b})`;
      ctx.fillRect(x - c / 2, y - c / 2, c + 0.5, c + 0.5);
    }
    ctx.restore();
  }

  // the fine landscape around the best grid point (sigma = the fitted size), computed a
  // few points per frame in the background while the grid search runs
  const FINE_STEP = 0.15, FINE_HALF = 2.0;
  let FINE = null;
  function fineLandscape(all) {
    const F = fitData();
    if (!FINE) {
      const n = Math.round((2 * FINE_HALF) / FINE_STEP) + 1;
      FINE = { n: n, x0: F.best.x - FINE_HALF, y0: F.best.y - FINE_HALF, r2: new Float64Array(n * n), done: 0, img: null };
    }
    const N = FINE.n * FINE.n, stop = all ? N : Math.min(N, FINE.done + 12);
    for (; FINE.done < stop; FINE.done++) {
      const i = FINE.done % FINE.n, j = Math.floor(FINE.done / FINE.n);
      FINE.r2[FINE.done] = F.evalAt(FINE.x0 + i * FINE_STEP, FINE.y0 + j * FINE_STEP, FIT.sigma).r2;
    }
    if (FINE.done === N && !FINE.img) {
      let lo = Infinity, hi = -Infinity;
      for (const v of FINE.r2) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
      // upsample bilinearly, then quantise into bands: reads as isolines of equal R2
      const M = 240, BANDS = 9, n = FINE.n;
      const c = document.createElement("canvas");
      c.width = c.height = M;
      const g = c.getContext("2d"), im = g.createImageData(M, M);
      for (let r = 0; r < M; r++) for (let q = 0; q < M; q++) {
        const u = (q / (M - 1)) * (n - 1), v = ((M - 1 - r) / (M - 1)) * (n - 1); // row 0 = top
        const i = Math.min(n - 2, Math.floor(u)), j = Math.min(n - 2, Math.floor(v)), du = u - i, dv = v - j;
        const R = (ii, jj) => FINE.r2[jj * n + ii];
        const val = (1 - du) * (1 - dv) * R(i, j) + du * (1 - dv) * R(i + 1, j) + (1 - du) * dv * R(i, j + 1) + du * dv * R(i + 1, j + 1);
        const t = ((val - lo) / (hi - lo)) ** 3;
        const band = Math.min(BANDS - 1, Math.floor(t * BANDS)) / (BANDS - 1);
        const [cr, cg, cb] = ramp(band);
        const o = (r * M + q) * 4;
        im.data[o] = cr; im.data[o + 1] = cg; im.data[o + 2] = cb; im.data[o + 3] = 255;
      }
      g.putImageData(im, 0, 0);
      FINE.img = c;
    }
    return FINE;
  }

  function star(ctx, x, y, r, colour) {
    ctx.save();
    ctx.fillStyle = colour; ctx.strokeStyle = COL.paper; ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, rr = i % 2 ? r * 0.45 : r;
      ctx.lineTo(x + rr * Math.cos(a), y + rr * Math.sin(a));
    }
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // a pRF blob at arbitrary parameters (prfBlob draws the fitted one)
  function blobAt(ctx, f, x0, y0, sigma, alpha) {
    const [x, y] = px(f, x0, y0);
    const s = (sigma * f.R) / (f.fov || D.fov);
    const g = ctx.createRadialGradient(x, y, 0, x, y, 3 * s);
    for (let i = 0; i <= 12; i++) {
      const r = (3 * i) / 12;
      g.addColorStop(i / 12, `rgba(213,94,0,${(alpha * Math.exp(-(r * r) / 2)).toFixed(3)})`);
    }
    ctx.save();
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(x, y, 3 * s, 0, 2 * Math.PI); ctx.fill();
    ctx.restore();
  }

  function fitField(ctx, f0, st, thumb) {
    const F = st.F, f = fitView(f0, st), k = f.R / f.fov;
    disc(ctx, f, COL.paper);
    if (st.stage !== "grow") heatmap(ctx, f, F, st.n, 1);
    // zoomed in: the fine landscape fades in over the coarse squares
    if (st.z > 0) {
      const L = fineLandscape(st.stage === "done");
      if (L.img) {
        const span = (L.n - 1) * FINE_STEP;
        const [x, y] = px(f, L.x0, L.y0 + span);
        ctx.save();
        ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
        ctx.globalAlpha = st.z;
        ctx.imageSmoothingEnabled = true;
        ctx.drawImage(L.img, x, y, span * k, span * k);
        ctx.restore();
      }
    }
    // eccentricity rings and meridians, in degrees, so they stay right while zooming
    ctx.save();
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
    ctx.strokeStyle = COL.faint; ctx.lineWidth = 1.5;
    const [ox, oy] = px(f, 0, 0);
    for (const e of [D.fov / 3, (2 * D.fov) / 3]) { ctx.beginPath(); ctx.arc(ox, oy, e * k, 0, 2 * Math.PI); ctx.stroke(); }
    ctx.beginPath();
    ctx.moveTo(ox - D.fov * k, oy); ctx.lineTo(ox + D.fov * k, oy);
    ctx.moveTo(ox, oy - D.fov * k); ctx.lineTo(ox, oy + D.fov * k);
    ctx.stroke();
    // zoomed in: the grid points as + (Roadmap Fig 1F)
    if (st.z > 0.3) {
      ctx.globalAlpha = Math.min(1, (st.z - 0.3) / 0.5);
      ctx.strokeStyle = COL.ink; ctx.lineWidth = 2;
      for (const c of F.cells) {
        if (Math.abs(c.x - f.ox) > f.fov + 1 || Math.abs(c.y - f.oy) > f.fov + 1) continue;
        const [x, y] = px(f, c.x, c.y);
        ctx.beginPath(); ctx.moveTo(x - 8, y); ctx.lineTo(x + 8, y); ctx.moveTo(x, y - 8); ctx.lineTo(x, y + 8); ctx.stroke();
      }
    }
    ctx.restore();
    // the current candidate: a blob over the whole field; zoomed in, centre + sigma circle
    if (st.cur && !thumb) {
      const [x, y] = px(f, st.cur.x, st.cur.y);
      if (st.z < 1) blobAt(ctx, f, st.cur.x, st.cur.y, st.cur.sigma, 0.55 * (1 - st.z));
      if (st.z > 0 && st.stage !== "done") { // zoomed in: centre dot and sigma circle
        ctx.save();
        ctx.globalAlpha = st.z;
        ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
        ctx.strokeStyle = COL.accent; ctx.lineWidth = 3; ctx.setLineDash([9, 7]);
        ctx.beginPath(); ctx.arc(x, y, st.cur.sigma * k, 0, 2 * Math.PI); ctx.stroke();
        ctx.setLineDash([]);
        ctx.fillStyle = COL.accent;
        ctx.beginPath(); ctx.arc(x, y, 7, 0, 2 * Math.PI); ctx.fill();
        ctx.restore();
      }
      if (st.stage === "grid") {
        const c = GRID_STEP * k;
        ctx.strokeStyle = COL.ink; ctx.lineWidth = 2;
        ctx.strokeRect(x - c / 2, y - c / 2, c, c);
      }
    }
    if (["gridDone", "zoom", "glide", "size", "done"].includes(st.stage)) {
      const [bx, by] = px(f, F.best.x, F.best.y);
      if (st.stage === "glide" || st.stage === "size" || st.stage === "done") {
        const [cx, cy] = st.stage === "done" ? px(f, FIT.x0, FIT.y0) : px(f, st.cur.x, st.cur.y);
        ctx.strokeStyle = COL.accent; ctx.lineWidth = thumb ? 2 : 4;
        ctx.beginPath(); ctx.moveTo(bx, by); ctx.lineTo(cx, cy); ctx.stroke();
      }
      ctx.fillStyle = COL.paper; ctx.strokeStyle = COL.ink; ctx.lineWidth = thumb ? 1.5 : 3;
      ctx.beginPath(); ctx.arc(bx, by, thumb ? 4 : 10, 0, 2 * Math.PI); ctx.fill(); ctx.stroke();
    }
    if (st.stage === "done") {
      const [x, y] = px(f, FIT.x0, FIT.y0);
      if (!thumb) {
        ctx.save();
        ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
        ctx.strokeStyle = COL.accent; ctx.lineWidth = 3; ctx.setLineDash([9, 7]);
        ctx.beginPath(); ctx.arc(x, y, FIT.sigma * k, 0, 2 * Math.PI); ctx.stroke();
        ctx.restore();
      }
      star(ctx, x, y, thumb ? 10 : 20, COL.accent);
    }
    rim(ctx, f, COL.ink, thumb ? 2 : 2.5);
  }

  // ---- scanning and preprocessing (slide 11a) ----------------------------------

  // the brain-and-trace row shared by slides 11a and 11b: same geometry on both, so
  // the row stays put when the slide changes
  function traceGeom(w, h) {
    const bh = h - 50, bw = bh * D.pial.aspect;
    return { bw: bw, bh: bh, vx: D.pial.vertex[0] * bw, vy: D.pial.vertex[1] * bh,
             pb: { x: bw + 110, y: 20, w: w - bw - 120, h: h - 90 } };
  }

  // the vertex, then a dashed link from it to (sx, sy), on the growth clock g
  function vertexAndLink(ctx, G, g, sx, sy, h) {
    if (g > 0) {
      const a = ease(g / T_GROW[0]);
      ctx.fillStyle = COL.mdb; // the vertex: where the measured data come from
      ctx.beginPath(); ctx.arc(G.vx, G.vy, 11 * a, 0, 2 * Math.PI); ctx.fill();
      ctx.strokeStyle = COL.paper; ctx.lineWidth = 3; ctx.stroke();
    }
    const link = ease((g - T_GROW[0]) / (T_GROW[1] - T_GROW[0]));
    if (link <= 0) return;
    const c = [[G.vx, G.vy], [G.vx + 80, h - 4], [sx - 160, h - 4], [sx, sy]];
    ctx.save();
    ctx.strokeStyle = COL.ink; ctx.lineWidth = 2.5; ctx.setLineDash([8, 7]);
    ctx.beginPath();
    for (let i = 0; i <= 60 * link; i++) {
      const t = i / 60, u = 1 - t;
      const p = [0, 1].map((j) => u * u * u * c[0][j] + 3 * u * u * t * c[1][j] + 3 * u * t * t * c[2][j] + t * t * t * c[3][j]);
      i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  // scanning: run 1 grows in 3.2 s, the others in 0.9 s each; preprocessing (after the
  // click, phase clock): % signal change, drift removal, average
  // the three corrections on the disc, one after the other (s after the click); the
  // arrow into the disc comes first (T_ARROW), then the disc fades in (T_DISC)
  const T_ARROW = [0, 0.35], T_DISC = [0.35, 0.7];
  const T_CORR = { motion: [0.8, 3.2], distortion: [3.2, 5.0], surface: [5.3, 6.9], note: 7.2 };
  // slide 13, click 1: the scanner's arrow (s after the click), then the scan: the trace
  // grows with the volume counter. Click 2: preprocessing (T_ARROW, T_DISC, T_CORR, T_DRIFT)
  const T_SCAN_ARROW = [0, 0.4], T_SCAN = [0.7, 4.7];
  // the clocks of the two clicks (negative: not yet; 1e9: done)
  const scanClock = (s) => (s.phase >= 2 ? 1e9 : s.phase === 1 ? s.phaseWall : -1);
  const prepClock = (s) => (s.phase >= 99 ? 1e9 : s.phase >= 2 ? s.phaseWall : -1);
  const T_DRIFT = [8.0, 9.6]; // drift removal, after the three corrections

  // What preprocessing removes, simulated on top of the real (clean, averaged) trace:
  // one artefact per step, so each fades out while its correction runs on the disc.
  //   motion       two head movements: baseline jumps with spikes
  //   distortion   part of the signal comes from a displaced neighbouring location,
  //                here the model's prediction for a pRF ~2 deg away (peaks at wrong times)
  //   surface      partial volume with CSF / white matter: weaker peaks plus a
  //                breathing-like oscillation
  //   drift        slow scanner drift (removed in the analysis, nDCT = 3)
  // An illustration of what each step is for, not a measurement.
  let ART = null;
  function artefacts() {
    if (ART) return ART;
    const F = fitData(), n = D.nTR, y = F.y;
    const motion = new Float64Array(n);
    for (let i = 0; i < n; i++) motion[i] = (i >= 118 ? 2.2 : 0) + (i >= 262 ? -3.6 : 0);
    for (const [i, v] of [[117, 4.5], [118, -1.5], [261, -4.0], [262, 2.5]]) motion[i] += v;
    const nb = F.evalAt(FIT.x0 + 1.6, FIT.y0 - 1.2, FIT.sigma).pred;
    const distortion = y.map((v, i) => 0.5 * (nb[i] - v));
    const surface = y.map((v, i) => -0.3 * v + 0.6 * Math.sin((2 * Math.PI * i) / 4.3) * (0.6 + 0.4 * Math.sin((2 * Math.PI * i) / 97)));
    const drift = new Float64Array(n);
    for (let i = 0; i < n; i++) { const u = i / (n - 1) - 0.5; drift[i] = 3.2 * u + 6.0 * u * u - 0.5; }
    const comps = [motion, distortion, surface, drift];
    // display range after each step (all artefacts, then one fewer each time)
    const ranges = [0, 1, 2, 3, 4].map((k) => {
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i < n; i++) {
        let v = y[i];
        for (let c = k; c < 4; c++) v += comps[c][i];
        lo = Math.min(lo, v); hi = Math.max(hi, v);
      }
      const pad = 0.08 * (hi - lo);
      return [lo - pad, hi + pad];
    });
    ranges[4] = F.range; // ends on exactly the next slide's scale
    ART = { comps: comps, ranges: ranges };
    return ART;
  }

  // how much of each artefact is left, seconds pw after the click (negative: before)
  function artefactWeights(pw) {
    const span = (t0, t1) => ease((pw - t0) / (t1 - t0));
    return [1 - span(...T_CORR.motion), 1 - span(...T_CORR.distortion),
            1 - span(...T_CORR.surface), 1 - span(...T_DRIFT)];
  }

  // the preprocessing disc: the head's outline in three volumes, each moved (shifted and
  // turned) differently; two of them distorted into ovals. Motion correction turns
  // them upright, then centres them; distortion correction rounds them, so the three
  // become one circle; then the cortical surface fades in (registration to the surface).
  // pw: seconds since the click (negative: not yet)
  // distortion acts along one axis (the phase-encoding direction): the two ovals are
  // stretched the same way
  const PREP_VOLS = [ // offset (x, y in r), turn (rad), stretch
    { dx: -0.2, dy: -0.12, rot: -0.45, q: 0.0 },
    { dx: 0.17, dy: 0.08, rot: 0.3, q: 0.2 },
    { dx: 0.03, dy: 0.2, rot: 0.75, q: 0.3 },
  ];
  function prepDisc(ctx, w, h, pw, thumb) {
    const f = { cx: w / 2, cy: h / 2, R: w / 2 - (thumb ? 3 : 6) };
    const show = ease((pw - T_DISC[0]) / (T_DISC[1] - T_DISC[0]));
    if (show <= 0) return;
    const r = f.R * 0.6;
    const span = (t0, t1) => ease((pw - t0) / (t1 - t0));
    const [m0, m1] = T_CORR.motion, mid = (m0 + m1) / 2;
    const turn = 1 - span(m0, mid), shift = 1 - span(mid, m1); // what is left of each
    const squash = 1 - span(...T_CORR.distortion), surf = span(...T_CORR.surface);
    ctx.save();
    ctx.globalAlpha = show;
    disc(ctx, f, COL.paper);
    ctx.save();
    ctx.beginPath(); ctx.arc(f.cx, f.cy, f.R, 0, 2 * Math.PI); ctx.clip();
    if (surf < 1) {
      ctx.globalAlpha = show * (1 - surf);
      ctx.lineWidth = thumb ? 1.5 : 2.5;
      ctx.strokeStyle = COL.ink;
      for (const v of PREP_VOLS) {
        const q = v.q * squash;
        ctx.beginPath();
        ctx.ellipse(f.cx + v.dx * r * shift, f.cy + v.dy * r * shift, r * (1 + q), r * (1 - q), v.rot * turn, 0, 2 * Math.PI);
        ctx.stroke();
      }
    }
    if (surf > 0 && PIAL && PIAL.complete && PIAL.naturalWidth) {
      ctx.globalAlpha = surf;
      // the brain's outline reaches 0.553 image widths from the image centre: keep it at
      // 0.92 R, inside the rim
      const bw = (0.92 * f.R) / 0.553, bh = bw / D.pial.aspect;
      ctx.drawImage(PIAL, f.cx - bw / 2, f.cy - bh / 2, bw, bh);
    }
    ctx.restore();
    rim(ctx, f, COL.ink, thumb ? 2 : 2.5);
    ctx.restore();
  }

  // ---- scenes ------------------------------------------------------------------
  // each: draw(ctx, w, h, s) with s = {phase, t (stimulus s), wall (s since slide start)}
  // static scenes are drawn only when the slide or the phase changes.

  // the brain render comes from a hidden <img class="prf-pial"> on the slide, so that
  // embed-resources inlines it (a path inside this script would not be embedded)
  let PIAL = null;
  // slide 10, click 1 (s after it): the vertex, the link growing to the field, the pRF
  const T_LINK = { dot: 0.25, line: [0.15, 1.05], prf: [0.85, 1.35] };
  // click 2 (s after it): the voxel, the neurons' receptive fields one by one
  const T_POP = { voxel: 0.3, rfs: [0.2, 1.4], fade: 0.6 };
  // click 3 (s after it): the receptive fields draw together and sum to the pRF
  const T_SUM = { prf: [0.1, 1.1] };
  const RF1 = 0.3; // one neuron's receptive field, sigma in deg (schematic)
  // the population's receptive fields: offsets from the pRF centre and sizes, in deg (schematic,
  // a fixed pseudo-random draw so the slide looks the same every time)
  const POP = (() => {
    let r = 12345;
    const u = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
    const g = () => Math.sqrt(-2 * Math.log(u() + 1e-9)) * Math.cos(2 * Math.PI * u());
    return Array.from({ length: 40 }, () => [0.95 * g(), 0.95 * g(), 0.22 + 0.15 * u()]);
  })();
  const VOXEL_DOTS = (() => {
    let r = 777;
    const u = () => ((r = (r * 1103515245 + 12345) % 2147483648) / 2147483648);
    return Array.from({ length: 22 }, () => [u() - 0.5, u() - 0.5].map((v) => 0.8 * v));
  })();
  let SCANNER = null; // Roadmap Fig 1B's scanner pictogram, from <img class="prf-scanner">

  // the stimulus frame the rail shows: where slide 11's stimulus was left (else t = 120 s)
  const railStimT = () => (PRF.lastStimT != null && barState(PRF.lastStimT) ? PRF.lastStimT : 120);

  const SCENES = {
    // slide 8: one vertex <-> one region of the visual field
    "prf-intro": {
      // click 1: the link grows out of the vertex, then the pRF appears where it lands;
      // redrawn only while that runs
      // an <img> without a src yet also reports complete: wait for real pixels, or the brain
      // would only appear on the first click
      key: (s) => s.phase + ":" + (s.phase === 1 ? Math.min(T_LINK.prf[1], s.phaseWall).toFixed(2) : s.phase === 2 ? Math.min(T_POP.rfs[1] + 0.25, s.phaseWall).toFixed(2) : s.phase === 3 ? Math.min(T_SUM.prf[1], s.phaseWall).toFixed(2) : Math.min(T_POP.fade, s.phaseWall).toFixed(2)) + (PIAL && PIAL.complete && PIAL.naturalWidth ? "i" : ""),
      draw(ctx, w, h, s) {
        // click 1: one neuron and its receptive field; click 2: the voxel's population and
        // their receptive fields; click 3: these sum to the pRF; clicks 4 and 5: the pRF's
        // position and size
        const lw = s.phase >= 2 ? 1e9 : s.phase === 1 ? s.phaseWall : -1;
        const pw = s.phase >= 3 ? 1e9 : s.phase === 2 ? s.phaseWall : -1;
        const sw = s.phase >= 4 ? 1e9 : s.phase === 3 ? s.phaseWall : -1;
        const dot = ease(lw / T_LINK.dot), grow = ease((lw - T_LINK.line[0]) / (T_LINK.line[1] - T_LINK.line[0]));
        const one = ease((lw - T_LINK.prf[0]) / (T_LINK.prf[1] - T_LINK.prf[0]));
        const vox = ease(pw / T_POP.voxel), blob = ease((sw - T_SUM.prf[0]) / (T_SUM.prf[1] - T_SUM.prf[0]));
        const bh = h - 70, bw = bh * D.pial.aspect;
        const bx = 20, by = 10;
        if (PIAL && PIAL.complete && PIAL.naturalWidth) ctx.drawImage(PIAL, bx, by, bw, bh);
        text(ctx, "cortex", bx + bw / 2, h - 18, { colour: COL.structure, align: "center" });
        const f = { cx: w - 330, cy: h / 2 - 25, R: 280, fov: 5 }; // zoomed in: centre 5 deg
        disc(ctx, f, COL.paper);
        if (blob > 0) { ctx.globalAlpha = blob; prfBlob(ctx, f, 0.95); ctx.globalAlpha = 1; }
        // the single neurons' receptive fields: small; in the population they scatter around
        // the pRF's centre and, summed, give the pRF (schematic numbers)
        if (pw > 0 && (s.phase === 2 || s.phase === 3)) {
          POP.forEach(([dx, dy, sg], i) => {
            const t0 = T_POP.rfs[0] + (i / POP.length) * (T_POP.rfs[1] - T_POP.rfs[0]);
            // they fade in one by one (click 2), then draw together into the pRF as it appears (click 3)
            const a = ease((pw - t0) / 0.25) * (1 - blob), k = 1 - 0.6 * blob;
            if (a > 0) rfSpot(ctx, f, FIT.x0 + k * dx, FIT.y0 + k * dy, sg, 0.8 * a);
          });
        }
        if (one > 0 && s.phase < 2) rfSpot(ctx, f, FIT.x0, FIT.y0, RF1, 0.95 * one);
        polarGrid(ctx, f);
        rim(ctx, f);
        text(ctx, "visual field", f.cx, h - 18, { colour: COL.structure, align: "center" });
        const [vx, vy] = [bx + D.pial.vertex[0] * bw, by + D.pial.vertex[1] * bh];
        const [px0, py0] = px(f, FIT.x0, FIT.y0);
        if (grow > 0) {
          // the link, drawn from the vertex as far as it has grown
          const P = [[vx, vy], [vx + 380, vy + 120], [px0 - 420, py0 + 260], [px0, py0]];
          const at = (t) => [0, 1].map((k) => (1 - t) ** 3 * P[0][k] + 3 * (1 - t) ** 2 * t * P[1][k] + 3 * (1 - t) * t * t * P[2][k] + t ** 3 * P[3][k]);
          ctx.save();
          ctx.strokeStyle = COL.ink; ctx.lineWidth = 3; ctx.setLineDash([10, 8]);
          ctx.beginPath(); ctx.moveTo(vx, vy);
          const n = Math.max(1, Math.round(120 * grow));
          for (let i = 1; i <= n; i++) ctx.lineTo(...at((i / n) * grow));
          ctx.stroke();
          ctx.restore();
        }
        if (vox > 0) {
          // one voxel around the point: many neurons inside
          const q = 34;
          ctx.save();
          ctx.globalAlpha = vox;
          ctx.fillStyle = "rgba(255,255,255,0.85)"; ctx.fillRect(vx - q / 2, vy - q / 2, q, q);
          ctx.fillStyle = COL.mdb;
          VOXEL_DOTS.forEach(([u, v]) => { ctx.beginPath(); ctx.arc(vx + u * q, vy + v * q, 2.2, 0, 2 * Math.PI); ctx.fill(); });
          ctx.strokeStyle = COL.mdb; ctx.lineWidth = 2.5; ctx.strokeRect(vx - q / 2, vy - q / 2, q, q);
          text(ctx, "one voxel", vx, vy - q / 2 - 12, { colour: COL.mdb, align: "center", size: 24 });
          ctx.restore();
        } else if (dot > 0) {
          ctx.globalAlpha = dot;
          ctx.fillStyle = COL.mdb; // one neuron at this point
          ctx.beginPath(); ctx.arc(vx, vy, 11, 0, 2 * Math.PI); ctx.fill();
          ctx.strokeStyle = COL.paper; ctx.lineWidth = 3; ctx.stroke();
          ctx.globalAlpha = 1;
        }
        if (blob > 0) {
          ctx.globalAlpha = blob;
          ctx.fillStyle = COL.accent; // its pRF
          ctx.beginPath(); ctx.arc(px0, py0, 6, 0, 2 * Math.PI); ctx.fill();
          ctx.globalAlpha = 1;
        }
        // clicks 4 and 5: position, then size, each fading in
        const fadeIn = (k) => (s.phase > k ? 1 : s.phase === k ? ease(s.phaseWall / T_POP.fade) : 0);
        if (s.phase >= 4) {
          const [ox, oy] = px(f, 0, 0);
          ctx.save();
          ctx.globalAlpha = fadeIn(4);
          ctx.save();
          ctx.strokeStyle = COL.ink; ctx.lineWidth = 2; ctx.setLineDash([6, 6]);
          ctx.beginPath(); ctx.moveTo(px0, py0); ctx.lineTo(px0, oy); ctx.stroke();
          ctx.restore();
          arrow(ctx, ox, oy, px0, oy, COL.ink, 3.5);
          arrow(ctx, px0, oy, px0, py0 + 4, COL.ink, 3.5);
          text(ctx, "x₀", (ox + px0) / 2, oy + 40, { align: "center", size: 34 });
          text(ctx, "y₀", px0 + 14, (oy + py0) / 2 + 20, { size: 34 });
          ctx.restore();
        }
        if (s.phase >= 5) {
          const r = (FIT.sigma * f.R) / f.fov;
          ctx.save();
          ctx.globalAlpha = fadeIn(5);
          ctx.save();
          ctx.strokeStyle = COL.accent; ctx.lineWidth = 2.5; ctx.setLineDash([7, 6]);
          ctx.beginPath(); ctx.arc(px0, py0, r, 0, 2 * Math.PI); ctx.stroke();
          ctx.restore();
          const a = -Math.PI / 4;
          arrow(ctx, px0, py0, px0 + r * Math.cos(a), py0 + r * Math.sin(a), COL.accent, 3.5);
          text(ctx, "σ", px0 + r * Math.cos(a) + 10, py0 + r * Math.sin(a) - 6, { colour: COL.accent, size: 36 });
          ctx.restore();
        }
      },
    },

    // slide 9: the stimulus, built up component by component
    "stimulus": {
      draw(ctx, w, h, s) {
        const f = { cx: w / 2, cy: h / 2, R: w / 2 - 6 };
        disc(ctx, f, COL.stimGrey);
        if (s.phase >= 2) {
          const flip = Math.floor(s.wall * FLICKER_HZ * 2) % 2;
          bar(ctx, f, s.t, s.phase >= 3 ? { checker: true, flip: flip } : { fill: "#f4f4f4" });
        }
        // task: the fixation dot changes colour now and then
        const on = s.phase >= 4 && s.wall % 2.6 > 2.0;
        fixation(ctx, f, on ? COL.task : COL.ink);
        rim(ctx, f, COL.ink, 3);
        if (s.phase === 1) {
          // field of view: the radius, in degrees of visual angle
          arrow(ctx, f.cx, f.cy, f.cx + f.R - 4, f.cy, COL.paper, 4);
          text(ctx, D.fov + "°", f.cx + f.R / 2, f.cy - 16, { colour: COL.paper, align: "center", size: 34, weight: "bold" });
        }
        PRF.lastStimT = s.t;
      },
    },

    // slide 9: the run as a timeline (sweeps and blanks) with a playhead
    "timeline": {
      draw(ctx, w, h, s) {
        if (s.phase < 2) return;
        const b = { x: 10, y: 14, w: w - 20, h: h - 46 };
        ctx.fillStyle = COL.blank;
        ctx.fillRect(b.x, b.y, b.w, b.h);
        for (const [start, u] of D.sweeps) {
          const x = b.x + (start / RUN_S) * b.w, ww = (D.sweepSeconds / RUN_S) * b.w;
          ctx.fillStyle = COL.paper; ctx.strokeStyle = COL.structure; ctx.lineWidth = 1.5;
          ctx.fillRect(x, b.y, ww, b.h); ctx.strokeRect(x, b.y, ww, b.h);
          const cx = x + ww / 2, cy = b.y + b.h / 2, L = b.h * 0.32;
          arrow(ctx, cx - u[0] * L, cy + u[1] * L, cx + u[0] * L, cy - u[1] * L, COL.ink, 2.5);
        }
        const x = b.x + (s.t / RUN_S) * b.w;
        ctx.strokeStyle = COL.mdb; ctx.lineWidth = 4;
        ctx.beginPath(); ctx.moveTo(x, b.y - 8); ctx.lineTo(x, b.y + b.h + 8); ctx.stroke();
        text(ctx, "8 sweeps, blanks in grey", b.x, h - 4, { colour: COL.structure, size: 22 });
        text(ctx, "time →", b.x + b.w, h - 4, { colour: COL.structure, size: 22, align: "right" });
      },
    },

    // slide 10: the bar crossing the pRF
    "overlap": {
      draw(ctx, w, h, s) {
        const f = { cx: w / 2, cy: h / 2, R: w / 2 - 6 };
        const P = slide10Params(s);
        if (P.free) {
          // the pRF on its own, where the tour or the mouse put it; the fit as a faint ring
          disc(ctx, f, COL.paper);
          blobAt(ctx, f, P.x, P.y, P.sigma, 0.95);
          polarGrid(ctx, f);
          const [fx, fy] = px(f, FIT.x0, FIT.y0), [x, y] = px(f, P.x, P.y), k = f.R / D.fov;
          ctx.save();
          ctx.strokeStyle = COL.faint; ctx.lineWidth = 2; ctx.setLineDash([5, 6]);
          ctx.beginPath(); ctx.arc(fx, fy, FIT.sigma * k, 0, 2 * Math.PI); ctx.stroke();
          ctx.setLineDash([9, 7]); ctx.strokeStyle = COL.accent; ctx.lineWidth = 2.5;
          ctx.beginPath(); ctx.arc(x, y, P.sigma * k, 0, 2 * Math.PI); ctx.stroke();
          ctx.restore();
          ctx.fillStyle = COL.accent;
          ctx.beginPath(); ctx.arc(x, y, 6, 0, 2 * Math.PI); ctx.fill();
          rim(ctx, f);
          return;
        }
        // the pRF faint everywhere, full strength where the bar covers it: bar x pRF
        disc(ctx, f, COL.paper);
        prfBlob(ctx, f, 0.6);
        ctx.save();
        if (clipToBar(ctx, f, predT(s))) {
          ctx.fillStyle = "rgba(51,51,51,0.22)";
          ctx.fillRect(0, 0, w, h);
          prfBlob(ctx, f, 1);
          prfBlob(ctx, f, 1); // twice: saturated where the bar covers the pRF
        }
        ctx.restore();
        barEdges(ctx, f, predT(s));
        polarGrid(ctx, f);
        rim(ctx, f);
      },
    },

    // slide 10: neural response -> * HRF -> predicted BOLD, in sync with the bar
    "prediction": {
      draw(ctx, w, h, s) {
        const lx = 0, tx = 360, tw = w - tx - 10;
        const r1 = { x: tx, y: 40, w: tw, h: 170 };
        const r2 = { x: tx, y: 380, w: tw, h: 190 };
        const P = slide10Params(s);
        if (P.free) return predictionFree(ctx, w, h, s, P, { lx: lx, tx: tx, tw: tw, r1: r1, r2: r2 });
        const m = model();
        const k = Math.floor(predT(s) / D.frameDt);
        blankBands(ctx, tx, tw, r1.y - 8, (s.phase >= 2 ? r2.y + r2.h : r1.y + r1.h) + 8);
        text(ctx, "neural response", lx, r1.y + 70, { size: 28 });
        text(ctx, "bar × pRF", lx, r1.y + 108, { size: 24, colour: COL.structure });
        axisLine(ctx, r1);
        trace(ctx, r1, m.neural, k, COL.accent, 3);
        if (s.phase >= 1) {
          // the HRF, between the rows
          const hb = { x: lx + 40, y: 245, w: 170, h: 90 };
          text(ctx, "∗", lx, hb.y + 62, { size: 44 });
          const hm = Math.max(...D.hrf), lo = Math.min(...D.hrf) / hm;
          axisLine(ctx, hb, lo);
          trace(ctx, hb, D.hrf.map((v) => v / hm), D.hrf.length, COL.accent, 3, lo);
          text(ctx, "HRF", hb.x + hb.w + 14, hb.y + 40, { size: 28 });
          text(ctx, "(blood flow)", hb.x + hb.w + 14, hb.y + 74, { size: 22, colour: COL.structure });
        }
        if (s.phase >= 2) {
          text(ctx, "=  predicted", lx, r2.y + 80, { size: 28 });
          text(ctx, "BOLD signal", lx + 36, r2.y + 116, { size: 28 });
          const lo = -0.35;
          axisLine(ctx, r2, lo);
          trace(ctx, r2, m.bold, k, COL.accent, 3.5, lo);
        }
        // playhead across both rows
        const x = tx + (k / (m.nf - 1)) * tw;
        ctx.save();
        ctx.strokeStyle = COL.faint; ctx.lineWidth = 2; ctx.setLineDash([4, 6]);
        ctx.beginPath(); ctx.moveTo(x, r1.y - 10); ctx.lineTo(x, (s.phase >= 2 ? r2.y + r2.h : r1.y + r1.h) + 10); ctx.stroke();
        ctx.restore();
        text(ctx, "time →", tx + tw, h - 6, { colour: COL.structure, size: 22, align: "right" });
      },
    },

    // slide 7: the left hemisphere, from folded to sphere (runs on entering the slide)
    // click 1 starts the inflation; before it, the folded brain stands
    "inflate": {
      key: (s) => (s.phase >= 2 ? "end" : s.phase + ":" + (s.phase === 1 ? Math.min(10, s.phaseWall).toFixed(2) : "0")) + (surfImg("prf-surf-sphere-pol") ? "i" : "") + (surfImg("prf-colorbar-pol") ? "c" : ""),
      draw(ctx, w, h, s) { drawInflation(ctx, w, h, s.phase >= 2 ? 1e9 : s.phase === 1 ? s.phaseWall : 0); },
    },
    // the flat, log-polar V1 of slide 7, small, without the photo or the 10-degree mark
    // slide 8: slide 7's map, flown in from where it was (the fly-anchor on slide 7 has
    // the same box and aspect), shedding slide 7's shading and 10-degree ring on the way
    "v1-mini": {
      key: (s) => Math.min(1, s.wall).toFixed(2) + (fieldReady() ? "i" : "-"),
      draw(ctx, w, h, s) {
        const k = Math.min(w / 720, h / 640); // the map and its labels span x 1000-1720, y 50-690
        const fade = 1 - ease(s.wall / 0.9);
        ctx.save();
        ctx.translate((w - 720 * k) / 2 - 1000 * k, (h - 640 * k) / 2 - 50 * k);
        ctx.scale(k, k);
        drawRetinotopy(ctx, 1700, 780, 1, 1, { noPhoto: true, shade: fade, ring10: fade });
        ctx.restore();
      },
    },
    // slide 8: slide 7's faded photo, which fades out as slide 8 opens (same data-id as
    // slide 7's canvas, so reveal animates its opacity; the map itself is v1-mini)
    "mag-ghost": {
      static: true,
      draw(ctx, w, h) {
        ctx.save();
        ctx.beginPath(); ctx.rect(0, 0, 990, h); ctx.clip();
        drawRetinotopy(ctx, w, h, 1, 1, { shade: 0 });
        ctx.restore();
      },
    },
    // slide 4: two halves of the field, two hemispheres
    "hemifields": {
      key: (s) => (s.phase >= 1 ? Math.min(5, s.phase >= 99 ? 5 : s.phaseWall).toFixed(2) : "0") + (fieldReady() ? "i" : ""),
      draw(ctx, w, h, s) { drawHemifields(ctx, w, h, s.phase >= 2 ? 1e9 : s.phase === 1 ? s.phaseWall : -1); },
    },
    // slide 5: the right half of the field folds onto left V1 (click 1)
    "retinotopy": {
      key: (s) => (s.phase >= 99 ? "end" : s.phase + ":" + Math.min(3, s.phaseWall).toFixed(2) + ":" + Math.min(2.6, s.wall).toFixed(2)) + (fieldReady() ? "i" : ""),
      draw(ctx, w, h, s) {
        const t = s.phase >= 99 ? 1 : s.phase >= 2 ? 1 : s.phase === 1 ? ease(s.phaseWall / 2.6) : 0;
        // on entering: the photo leaves slide 5's perspective and turns flat while its tints
        // fade (1.1 s), then the right half becomes the half-disc and the grid appears
        const T_FLAT = 1.1;
        if (s.phase < 1 && s.wall < T_FLAT) {
          const q = ease(s.wall / T_FLAT), from = photoGrid5(NX5, NY5);
          const grid = from.map((g) => ({ u: g.u, v: g.v, p: [g.p[0] + q * (PHOTO.x + g.u * PHOTO.w - g.p[0]), g.p[1] + q * (PHOTO.y + g.v * PHOTO.h - g.p[1])] }));
          drawPhotoGrid(ctx, w, h, grid, NX5, NY5);
          tintHalf(ctx, grid, NX5, NY5, 0, HEMI.left, 0.42 * (1 - q));
          tintHalf(ctx, grid, NX5, NY5, 1, HEMI.right, 0.42 * (1 - q));
          return;
        }
        const k = s.phase >= 1 ? 1 : ease((s.wall - T_FLAT) / 1.3);
        drawRetinotopy(ctx, w, h, t, 0, { intro: k, tint: 0 });
      },
    },
    // slide 7: same map, then cortical magnification (click 1), the central 10 deg (click 2)
    "magnification": {
      // on entering the flat map of slide 6 turns log-polar by itself; the click marks the
      // central 10 degrees
      key: (s) => (s.phase >= 99 ? "end" : s.phase + ":" + Math.min(3.5, s.wall).toFixed(2) + ":" + Math.min(1, s.phaseWall).toFixed(2)) + (fieldReady() ? "i" : ""),
      draw(ctx, w, h, s) {
        const m = s.phase >= 1 ? 1 : ease((s.wall - 0.6) / 2.6);
        const shade = s.phase >= 99 ? 1 : s.phase >= 2 ? 1 : s.phase === 1 ? ease(s.phaseWall / 0.8) : 0;
        drawRetinotopy(ctx, w, h, 1, m, { shade: shade, ring10: s.phase >= 1 });
      },
    },
    // end of Act 2: the stimulus between the two hemispheres, and the wave it makes
    "wave-stim": {
      draw(ctx, w, h, s) {
        const f = { cx: w / 2, cy: h / 2, R: w / 2 - 6 };
        disc(ctx, f, COL.stimGrey);
        bar(ctx, f, s.t, { checker: true, flip: Math.floor(s.wall * FLICKER_HZ * 2) % 2 });
        ctx.save();
        ctx.strokeStyle = COL.paper; ctx.lineWidth = 2; ctx.setLineDash([8, 7]);
        ctx.beginPath(); ctx.moveTo(f.cx, f.cy - f.R); ctx.lineTo(f.cx, f.cy + f.R); ctx.stroke();
        ctx.restore();
        fixation(ctx, f, COL.ink);
        rim(ctx, f, COL.ink, 3);
      },
    },
    "wave-lh": {
      draw(ctx, w, h, s) {
        drawWave(ctx, w, h, "lh", s.t, 0);
      },
    },
    "wave-rh": {
      draw(ctx, w, h, s) {
        drawWave(ctx, w, h, "rh", s.t, 0);
      },
    },
    // rail thumbnails: the same drawing as the big scenes, frozen
    "thumb-stimulus": {
      static: true,
      redraw: true, // shows the bar where slide 9 left it
      draw(ctx, w, h) {
        const f = { cx: w / 2, cy: h / 2, R: w / 2 - 3 };
        disc(ctx, f, COL.stimGrey);
        // the bar where the big stimulus left it, so the flight lands on the same frame
        bar(ctx, f, railStimT(), { checker: true });
        fixation(ctx, f, COL.ink);
        rim(ctx, f, COL.ink, 2);
      },
    },
    "thumb-model": {
      static: true,
      draw(ctx, w, h) {
        const f = { cx: w / 2, cy: h / 2, R: w / 2 - 3 };
        disc(ctx, f, COL.paper);
        prfBlob(ctx, f, 0.95);
        polarGrid(ctx, f);
        rim(ctx, f, COL.ink, 2);
      },
    },

    // slide 11: the measured time course grows out of the brain, then the fit
    // slide 11a: scanning and preprocessing, shown on the vertex's time course
    "prep-trace": {
      draw(ctx, w, h, s) {
        const G = traceGeom(w, h), F = fitData(), A = artefacts();
        if (PIAL && PIAL.complete && PIAL.naturalWidth) ctx.drawImage(PIAL, 0, 0, G.bw, G.bh);
        // the vertex appears on entering; its link to the trace grows on click 1, with the
        // scanner's arrow, and reaches the trace as the scan starts
        const sc = scanClock(s);
        const g = s.phase >= 2 ? 1e9 : sc < 0 ? Math.min(s.wall, T_GROW[0])
          : T_GROW[0] + Math.min(1, sc / T_SCAN[0]) * (T_GROW[1] - T_GROW[0]);
        const wts = artefactWeights(prepClock(s));
        // the y-scale moves from step to step with the artefacts that are left
        const left = wts.reduce((a, b) => a + b, 0), k = Math.min(3, Math.floor(4 - left)), u = 4 - left - k;
        const lo = A.ranges[k][0] + u * (A.ranges[k + 1][0] - A.ranges[k][0]);
        const hi = A.ranges[k][1] + u * (A.ranges[k + 1][1] - A.ranges[k][1]);
        const xOf = (i) => G.pb.x + (i / (D.nTR - 1)) * G.pb.w;
        const yOf = (v) => G.pb.y + G.pb.h - ((v - lo) / (hi - lo)) * G.pb.h;
        const val = (i) => F.y[i] + wts.reduce((a, wt, c) => a + wt * A.comps[c][i], 0);
        vertexAndLink(ctx, G, g, xOf(0), yOf(val(0)), h);
        const grow = ease((sc - T_SCAN[0]) / (T_SCAN[1] - T_SCAN[0]));
        if (grow <= 0) return;
        ctx.save();
        ctx.strokeStyle = COL.ink; ctx.lineWidth = 2.2; ctx.lineJoin = "round";
        ctx.beginPath();
        const end = Math.floor(grow * (D.nTR - 1));
        for (let i = 0; i <= end; i++) i === 0 ? ctx.moveTo(xOf(i), yOf(val(i))) : ctx.lineTo(xOf(i), yOf(val(i)));
        ctx.stroke();
        ctx.restore();
        const label = left < 1e-6 ? "measured (average of 4 runs)"
          : wts[3] < 1 ? "slow drift removed" : "raw signal at this vertex (artefacts simulated)";
        text(ctx, label, G.pb.x, h - 14, { size: 24 });
        text(ctx, "time \u2192", G.pb.x + G.pb.w, h - 14, { size: 22, colour: COL.structure, align: "right" });
      },
    },
    "prep-scanner": {
      // redrawn every frame (cheap): the SVG may still be decoding when the slide opens
      draw(ctx, w, h) {
        if (SCANNER && SCANNER.complete && SCANNER.naturalWidth) ctx.drawImage(SCANNER, 4, 4, w - 8, h - 8);
      },
    },
    "prep-volumes": {
      draw(ctx, w, h, s) {
        const sc = scanClock(s), pw = prepClock(s);
        const vol = Math.min(D.nTR, Math.ceil(ease((sc - T_SCAN[0]) / (T_SCAN[1] - T_SCAN[0])) * D.nTR));
        // a stack of EPI volumes, one per TR (Roadmap Fig 1B), centred in the canvas; the
        // arrows run edge to edge, so they meet the scanner and the disc next door
        const fw = 190, fh = 150, step = 14;
        const x0 = w / 2 - fw / 2 - (step * 6) / 2, y0 = h / 2 - fh / 2 + (step * 6) / 2;
        // scanner -> volumes: on the first click, just before the scan starts
        const a1 = ease((sc - T_SCAN_ARROW[0]) / (T_SCAN_ARROW[1] - T_SCAN_ARROW[0]));
        if (a1 > 0) { ctx.globalAlpha = a1; arrow(ctx, 0, h / 2, x0 - 8, h / 2, COL.structure, 3); ctx.globalAlpha = 1; }
        // volumes -> preprocessing: on the click, just before the disc
        const a2 = ease((pw - T_ARROW[0]) / (T_ARROW[1] - T_ARROW[0]));
        if (a2 > 0) { ctx.globalAlpha = a2; arrow(ctx, x0 + 6 * step + fw + 8, h / 2, w, h / 2, COL.structure, 3); ctx.globalAlpha = 1; }
        if (vol <= 0) return;
        const n = Math.min(7, 1 + Math.floor(vol / 55));
        for (let i = 0; i < n; i++) {
          const x = x0 + i * step, y = y0 - i * step;
          ctx.fillStyle = COL.paper; ctx.fillRect(x, y, fw, fh);
          ctx.strokeStyle = COL.ink; ctx.lineWidth = 2.5; ctx.strokeRect(x, y, fw, fh);
        }
        const xl = x0 + (n - 1) * step, yl = y0 - (n - 1) * step;
        ctx.strokeStyle = COL.faint; ctx.lineWidth = 1.5;
        ctx.beginPath();
        for (let j = 1; j < 4; j++) { ctx.moveTo(xl + (j * fw) / 4, yl); ctx.lineTo(xl + (j * fw) / 4, yl + fh); }
        for (let j = 1; j < 3; j++) { ctx.moveTo(xl, yl + (j * fh) / 3); ctx.lineTo(xl + fw, yl + (j * fh) / 3); }
        ctx.stroke();
        text(ctx, `volume ${vol} / ${D.nTR}`, w / 2, h - 36, { size: 24, align: "center", colour: COL.structure });
        text(ctx, "fMRI: one volume per second", w / 2, 40, { size: 24, align: "center", colour: COL.structure });
      },
    },
    "prep-box": {
      draw(ctx, w, h, s) {
        prepDisc(ctx, w, h, prepClock(s));
      },
    },
    "prep-text": {
      draw(ctx, w, h, s) {
        const pw = prepClock(s);
        // each name appears as its correction starts; the one running is dark
        const items = [["motion correction", "motion"], ["distortion correction", "distortion"], ["registration to the surface", "surface"]];
        items.forEach(([t, k], i) => {
          const [t0, t1] = T_CORR[k], a = ease((pw - t0 + 0.2) / 0.5);
          if (a <= 0) return;
          ctx.globalAlpha = a;
          const running = pw < t1 + 0.2;
          text(ctx, t, 0, 120 + i * 56, { size: 30, colour: running ? COL.ink : COL.structure, weight: running ? "bold" : "normal" });
          ctx.globalAlpha = 1;
        });
        const a = ease((pw - T_CORR.note) / 0.6);
        if (a > 0) {
          ctx.globalAlpha = a;
          text(ctx, "all in one transformation,", 0, 120 + 3 * 56 + 6, { size: 24, colour: COL.structure });
          text(ctx, "so the data are resampled once", 0, 120 + 3 * 56 + 38, { size: 24, colour: COL.structure });
          ctx.globalAlpha = 1;
        }
        const d = ease((pw - T_DRIFT[0] + 0.2) / 0.5);
        if (d > 0) {
          ctx.globalAlpha = d;
          const running = pw < T_DRIFT[1] + 0.2;
          text(ctx, "slow drift removed (in the fit)", 0, 120 + 3 * 56 + 96, { size: 26, colour: running ? COL.ink : COL.structure, weight: running ? "bold" : "normal" });
          ctx.globalAlpha = 1;
        }
      },
    },
    "thumb-acquisition": {
      static: true,
      draw(ctx, w, h) {
        if (SCANNER && SCANNER.complete && SCANNER.naturalWidth) ctx.drawImage(SCANNER, 2, 2, w - 4, h - 4);
      },
    },
    "thumb-preprocessing": {
      static: true,
      draw(ctx, w, h) {
        prepDisc(ctx, w, h, 1e9, true);
      },
    },
    "fit-trace": {
      draw(ctx, w, h, s) {
        const st = fitState(s), F = st.F, G = traceGeom(w, h), pb = G.pb;
        if (PIAL && PIAL.complete && PIAL.naturalWidth) ctx.drawImage(PIAL, 0, 0, G.bw, G.bh);
        const [lo, hi] = F.range;
        const yOf = (v) => pb.y + pb.h - ((v - lo) / (hi - lo)) * pb.h;
        const xOf = (i) => pb.x + (i / (D.nTR - 1)) * pb.w;
        // growth clock: only phase 0 animates it, and not when slide 11a grew it already
        const g = s.phase >= 1 || s.grown ? 1e9 : s.wall;
        vertexAndLink(ctx, G, g, xOf(0), yOf(F.y[0]), h);
        // the measured trace unrolls
        const grow = ease((g - T_GROW[1]) / (T_GROW[2] - T_GROW[1]));
        if (grow > 0) {
          ctx.save();
          ctx.strokeStyle = COL.ink; ctx.lineWidth = 2.2; ctx.lineJoin = "round";
          ctx.beginPath();
          const end = Math.floor(grow * (D.nTR - 1));
          for (let i = 0; i <= end; i++) i === 0 ? ctx.moveTo(xOf(i), yOf(F.y[i])) : ctx.lineTo(xOf(i), yOf(F.y[i]));
          ctx.stroke();
          ctx.restore();
          text(ctx, "measured (average of 4 runs)", pb.x, h - 14, { size: 24, colour: COL.ink });
          text(ctx, "time \u2192", pb.x + pb.w, h - 14, { size: 22, colour: COL.structure, align: "right" });
        }
        // the prediction of the current candidate
        if (st.cur) {
          ctx.save();
          ctx.strokeStyle = COL.accent; ctx.lineWidth = 3; ctx.lineJoin = "round";
          ctx.beginPath();
          for (let i = 0; i < D.nTR; i++) i === 0 ? ctx.moveTo(xOf(i), yOf(st.cur.pred[i])) : ctx.lineTo(xOf(i), yOf(st.cur.pred[i]));
          ctx.stroke();
          ctx.restore();
          text(ctx, "predicted", pb.x + 420, h - 14, { size: 24, colour: COL.accent });
        }
      },
    },
    "fit-field": {
      draw(ctx, w, h, s) {
        if (s.phase >= 1) fineLandscape(false); // a little more each frame, ready for the zoom
        fitField(ctx, { cx: w / 2, cy: h / 2, R: w / 2 - 6 }, fitState(s), false);
      },
    },
    "fit-readout": {
      draw(ctx, w, h, s) {
        const st = fitState(s);
        const status = {
          grow: "", grid: `coarse grid: candidate ${st.n + 1} of ${st.F.cells.length}  (σ = ${GRID_SIGMA}°)`,
          gridDone: "best candidate on the grid", zoom: "fine fit: zoom in on the winner",
          glide: "fine fit: refine the centre", size: "fine fit: refine the size", done: "best fit",
          manual: "your candidate",
        }[st.stage];
        text(ctx, status, 0, 50, { size: 30, colour: COL.structure });
        if (!st.cur) return;
        text(ctx, "R² = " + st.cur.r2.toFixed(2), 0, 170, { size: 96, colour: COL.ink, weight: "bold" });
        text(ctx, "variance of the measured signal explained by the prediction", 0, 215, { size: 24, colour: COL.structure });
        const p = [["x₀", st.cur.x], ["y₀", st.cur.y], ["σ", st.cur.sigma]];
        p.forEach(([k, v], i) => {
          text(ctx, k, i * 230, 320, { size: 34, colour: COL.ink });
          text(ctx, v.toFixed(2) + "°", i * 230 + 50, 320, { size: 34, colour: COL.ink, weight: "bold" });
        });
        // click 3: the centre in the maps' coordinates, ready for the next slide
        const cv = s.phase >= 4 ? 1 : s.phase === 3 ? ease(s.phaseWall / 0.6) : 0;
        if (cv > 0 && st.stage === "done") {
          const ecc = Math.hypot(st.cur.x, st.cur.y), ang = ((Math.atan2(st.cur.y, st.cur.x) * 180) / Math.PI + 360) % 360;
          ctx.save();
          ctx.globalAlpha = cv;
          // the arrow at the height of the x0 / y0 / sigma row; the two values centred on it
          arrow(ctx, 690, 309, 750, 309, COL.ink, 3.5);
          text(ctx, "eccentricity", 775, 294, { size: 30, colour: COL.ink });
          text(ctx, ecc.toFixed(2) + "°", 980, 294, { size: 30, colour: COL.ink, weight: "bold" });
          text(ctx, "polar angle", 775, 344, { size: 30, colour: COL.ink });
          text(ctx, Math.round(ang) + "°", 980, 344, { size: 30, colour: COL.ink, weight: "bold" });
          text(ctx, "√(x₀²+y₀²) · atan2(y₀,x₀)", 775, 376, { size: 24, colour: COL.structure });
          ctx.restore();
        }
      },
    },
    "thumb-fit": {
      static: true,
      draw(ctx, w, h) {
        const F = fitData();
        fineLandscape(true);
        fitField(ctx, { cx: w / 2, cy: h / 2, R: w / 2 - 3 }, { stage: "done", F: F, n: F.cells.length, cur: F.final, z: 1, fov: FOV_ZOOM }, true);
      },
    },
  };

  // ---- workflow rail --------------------------------------------------------------

  const SLOTS = [
    ["stimulus", "stimulus"], ["acquisition", "acquisition"], ["preprocessing", "preprocessing"],
    ["model", "pRF model"], ["fit", "fit"], ["maps", "maps"],
  ];
  const THUMB = 104;

  function buildRails() {
    document.querySelectorAll(".reveal .slides section[data-rail]").forEach((sec) => {
      if (sec.querySelector(":scope > .rail")) return;
      const filled = sec.getAttribute("data-rail").split(",").map((x) => x.trim()).filter(Boolean);
      const rail = document.createElement("div");
      rail.className = "rail";
      const col = document.createElement("div");
      col.className = "rail-col";
      rail.appendChild(col);
      for (const [key, label] of SLOTS) {
        const slot = document.createElement("div");
        slot.className = "rail-slot" + (filled.includes(key) ? " filled" : "");
        // no data-id on the slot itself: its circle and label fly on their own (nested
        // flying elements compound their scaling, and reveal hides unmatched children)
        // auto-animate pairs elements by data-id AND tag: when the step's element is an
        // image (the maps), the thumbnail is that image too, otherwise a canvas
        const srcImg = document.querySelector(`.reveal .slides img[data-id="rail-${key}"]`);
        if (filled.includes(key) && srcImg) {
          const im = document.createElement("img");
          // reveal lazy-loads images: the source may still sit in data-src
          im.src = srcImg.getAttribute("src") || srcImg.getAttribute("data-src");
          im.className = "rail-img";
          im.setAttribute("data-id", "rail-" + key);
          slot.appendChild(im);
        } else if (filled.includes(key) && SCENES["thumb-" + key]) {
          const c = document.createElement("canvas");
          c.setAttribute("data-prf", "thumb-" + key);
          c.setAttribute("data-id", "rail-" + key);
          c.setAttribute("width", THUMB); c.setAttribute("height", THUMB);
          slot.appendChild(c);
        } else {
          const e = document.createElement("div");
          e.className = "rail-empty";
          e.setAttribute("data-id", "rail-ring-" + key);
          slot.appendChild(e);
        }
        const l = document.createElement("div");
        l.className = "rail-label";
        l.setAttribute("data-id", "rail-label-" + key);
        l.textContent = label;
        slot.appendChild(l);
        col.appendChild(slot);
      }
      sec.appendChild(rail);
    });
  }

  // ---- driving the scenes from reveal ----------------------------------------

  const PRF = (window.PRF = { lastStimT: null });
  let slideStart = performance.now();
  let phaseStart = performance.now();

  function phaseOf(slide) {
    if (window.Reveal.getConfig().fragments === false) return 99;
    return slide.querySelectorAll(".fragment.visible").length;
  }

  // scrubbing (slide 9): while the timeline is held the run stands at SCRUB.hold; on
  // release it plays on from there (SCRUB.shift)
  const SCRUB = { hold: null, shift: 0 };

  function stateOf(slide) {
    const wall = (performance.now() - slideStart) / 1000;
    const t0 = +(slide.getAttribute("data-prf-t0") || 0);
    const phaseWall = (performance.now() - phaseStart) / 1000;
    const v = speedOf(slide);
    const play = (((t0 + wall * v + SCRUB.shift) % RUN_S) + RUN_S) % RUN_S;
    // where the run was when the current phase began (slide 10's fast-forward starts there)
    const tAtPhase = (((t0 + (wall - phaseWall) * v + SCRUB.shift) % RUN_S) + RUN_S) % RUN_S;
    return { phase: phaseOf(slide), wall: wall, phaseWall: phaseWall, tAtPhase: tAtPhase,
             t: SCRUB.hold != null ? SCRUB.hold : play,
             grown: slide.hasAttribute("data-prf-grown") };
  }

  function drawCanvas(c, s) {
    const sc = SCENES[c.getAttribute("data-prf")];
    if (!sc) return;
    // heavy scenes (the photo warp) say when they look different; otherwise keep the canvas
    if (sc.key) {
      const k = sc.key(s);
      if (c._key === k) return;
      c._key = k;
    }
    const ctx = setup(c);
    sc.draw(ctx, c._w, c._h, s);
  }

  // Static scenes are drawn once at load (and when their images arrive). On a slide
  // change or a click only those marked redraw are drawn again: redrawing every icon and
  // rail thumbnail there would stall the fade or the flight that is just starting.
  function drawStatic(root, s) {
    root.querySelectorAll("canvas[data-prf]").forEach((c) => {
      const sc = SCENES[c.getAttribute("data-prf")];
      if (sc && sc.static && sc.redraw) drawCanvas(c, s);
    });
  }

  function loop() {
    const slide = window.Reveal.getCurrentSlide();
    if (slide) {
      const s = stateOf(slide);
      slide.querySelectorAll("canvas[data-prf]").forEach((c) => {
        const sc = SCENES[c.getAttribute("data-prf")];
        if (sc && !sc.static) drawCanvas(c, s);
      });
    }
    requestAnimationFrame(loop);
  }

  function start() {
    const R = window.Reveal;
    PIAL = document.querySelector("img.prf-pial");
    SCANNER = document.querySelector("img.prf-scanner");
    FIELD = document.querySelector("img.prf-field");
    // the faces and names top right never fly from slide to slide: they fade with it. And
    // reveal pairs paragraphs by their text, so every paragraph that only holds an image
    // (empty text) would fly to some other image paragraph: those fade too. Flights that
    // are meant (the rail, Act 2) go by data-id.
    const TEXTY = /^(H[1-6]|P|LI)$/;
    R.configure({
      autoAnimateMatcher: function (from, to) {
        // the deck is not centred, so reveal measures with offsetLeft/Top, relative to each
        // element's own container: a step flying between the rail and the workflow row sits in
        // two different containers, and would jump instead of fly. Those pairs are measured
        // on screen instead.
        const screen = (el) => {
          const r = el.getBoundingClientRect();
          return { x: r.left, y: r.top, width: r.width, height: r.height };
        };
        return this.getAutoAnimatePairs(from, to).filter((p) =>
          !p.from.closest(".credit") && !p.to.closest(".credit") &&
          !(TEXTY.test(p.from.nodeName) && !p.from.hasAttribute("data-id") && p.from.innerText.trim() === ""))
          .map((p) => {
            if (!!p.from.closest(".rail") !== !!p.to.closest(".rail")) p.options = Object.assign({}, p.options, { measure: screen });
            return p;
          });
      },
    });
    // the slide count ends at "Use, Share, Cite": "n / last" there, the references only "n"
    const allSlides = R.getSlides(), lastMain = allSlides.indexOf(document.getElementById("use-share-cite")) + 1;
    R.configure({
      slideNumber: (slide) => {
        const n = allSlides.indexOf(slide) + 1;
        return n <= lastMain ? [n, "/", lastMain] : [n];
      },
    });
    // readable from the back: no slide text smaller than --min-text (headings, the rail, the
    // footnotes' own size and photo credits aside). Measured relative to the deck's base size,
    // so reveal's scaling does not matter.
    const MIN_TEXT = 0.9;
    const base = parseFloat(getComputedStyle(document.querySelector(".reveal .slides")).fontSize);
    document.querySelectorAll(".reveal .slides section *").forEach((el) => {
      if (el.closest("h1, h2, .rail, aside, .photo-credit, svg, .rail-label, .annot")) return;
      if (![...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim())) return;
      if (parseFloat(getComputedStyle(el).fontSize) / base < MIN_TEXT) el.style.fontSize = `calc(${MIN_TEXT} * var(--deck-fs))`;
    });
    buildRails();
    // every canvas gets a first frame, so nothing is blank while a slide flies in
    document.querySelectorAll(".reveal .slides section").forEach((sec) => {
      if (sec.querySelector("section")) return; // vertical stack wrapper
      const s = { phase: R.getConfig().fragments === false ? 99 : 0, wall: 0, phaseWall: 0, t: +(sec.getAttribute("data-prf-t0") || 0) };
      sec.querySelectorAll("canvas[data-prf]").forEach((c) => drawCanvas(c, s));
    });
    R.on("slidechanged", (e) => {
      slideStart = phaseStart = performance.now();
      // slide 9's steps fade in one after the other, when coming forward (going back,
      // they fly out of the rail instead)
      const sec = e.currentSlide;
      if (sec.querySelector(".flow")) {
        sec.classList.remove("flow-seq");
        // (the act's slides are a vertical stack under its section title: compare h, then v)
        const p = e.previousSlide && R.getIndices(e.previousSlide), c = R.getIndices(sec);
        // coming from a slide with the rail, the steps fly out of it (no fade-in sequence)
        const fromRail = e.previousSlide && e.previousSlide.querySelector(":scope > .rail");
        if (p && !fromRail && (p.h < c.h || (p.h === c.h && (p.v || 0) < (c.v || 0)))) {
          void sec.offsetWidth; // restart the CSS animation
          sec.classList.add("flow-seq");
        }
      }
      SCRUB.hold = null; SCRUB.shift = 0; TRY.on = false;
      drawStatic(e.currentSlide, stateOf(e.currentSlide));
    });
    const redraw = () => {
      phaseStart = performance.now();
      TRY.on = false; // a click hands the map back to the search
      drawStatic(R.getCurrentSlide(), stateOf(R.getCurrentSlide()));
    };
    R.on("fragmentshown", redraw);
    R.on("fragmenthidden", redraw);
    // images drawn into canvases: redraw what uses them once they have loaded
    const redrawAll = () => document.querySelectorAll(".reveal .slides canvas[data-prf]").forEach((c) => {
      const sec = c.closest("section");
      drawCanvas(c, sec === R.getCurrentSlide() ? stateOf(sec) : { phase: 0, wall: 0, phaseWall: 0, t: 0 });
    });
    const surfs = [document.querySelector("img.prf-surf-sphere-pol"), document.querySelector("img.prf-colorbar-pol")];
    // reveal lazy-loads images (data-src, set only when their slide comes near), but
    // these are drawn on other slides too (the rail thumbnails): load them now
    for (const im of [PIAL, SCANNER, FIELD, document.querySelector('.reveal .slides img[data-id="rail-maps"]')].concat(surfs)) {
      if (!im) continue;
      im.addEventListener("load", redrawAll);
      if (!im.getAttribute("src") && im.getAttribute("data-src")) im.setAttribute("src", im.getAttribute("data-src"));
    }
    // slide 10: the pRF can be dragged (centre) and scrolled (size); double-click resets
    document.querySelectorAll('canvas[data-prf="overlap"]').forEach((c) => {
      const toDeg = (e) => {
        const r = c.getBoundingClientRect(), R = c._w / 2 - 6;
        const x = ((e.clientX - r.left) / r.width) * c._w - c._w / 2;
        const y = c._h / 2 - ((e.clientY - r.top) / r.height) * c._h;
        const k = D.fov / R, m = Math.hypot(x, y) * k, lim = D.fov - 0.5;
        return m > lim ? [(x * k * lim) / m, (y * k * lim) / m] : [x * k, y * k];
      };
      const grab = (e) => {
        if (!USER.on) { const P = slide10Params(stateOf(R.getCurrentSlide())); Object.assign(USER, { on: true, sigma: P.sigma }); }
        [USER.x, USER.y] = toDeg(e);
      };
      let down = false;
      c.style.cursor = "grab";
      c.addEventListener("pointerdown", (e) => { down = true; try { c.setPointerCapture(e.pointerId); } catch (_) { /* synthetic or lost pointer */ } grab(e); e.stopPropagation(); });
      c.addEventListener("pointermove", (e) => { if (down) grab(e); });
      c.addEventListener("pointerup", () => { down = false; });
      c.addEventListener("wheel", (e) => {
        if (!USER.on) { const P = slide10Params(stateOf(R.getCurrentSlide())); Object.assign(USER, { on: true, x: P.x, y: P.y, sigma: P.sigma }); }
        USER.sigma = Math.min(5, Math.max(0.3, USER.sigma * Math.exp(-e.deltaY * 0.0015)));
        e.preventDefault(); e.stopPropagation();
      }, { passive: false });
      c.addEventListener("dblclick", (e) => { USER.on = false; e.stopPropagation(); });
    });
    R.on("slidechanged", () => { USER.on = false; });

    // pointer position in a canvas's own (slide-pixel) coordinates
    const canvasXY = (c, e) => {
      const r = c.getBoundingClientRect();
      return [((e.clientX - r.left) / r.width) * c._w, ((e.clientY - r.top) / r.height) * c._h];
    };
    const onDrag = (c, fn) => {
      let down = false;
      c.addEventListener("pointerdown", (e) => { down = true; try { c.setPointerCapture(e.pointerId); } catch (_) { /* synthetic or lost pointer */ } fn(e, "down"); e.stopPropagation(); });
      c.addEventListener("pointermove", (e) => { if (down) fn(e, "move"); });
      c.addEventListener("pointerup", (e) => { if (down) { down = false; fn(e, "up"); } });
    };

    // slide 11: click or drag on the map to try a candidate, scroll for its size,
    // double-click to hand back to the search
    document.querySelectorAll('canvas[data-prf="fit-field"]').forEach((c) => {
      c.style.cursor = "crosshair";
      onDrag(c, (e) => {
        const [x, y] = canvasXY(c, e), R0 = c._w / 2 - 6, k = D.fov / R0;
        let gx = (x - c._w / 2) * k, gy = (c._h / 2 - y) * k;
        const m = Math.hypot(gx, gy), lim = D.fov - 0.5;
        if (m > lim) { gx *= lim / m; gy *= lim / m; }
        if (!TRY.on) TRY.sigma = GRID_SIGMA;
        Object.assign(TRY, { on: true, x: gx, y: gy });
      });
      c.addEventListener("wheel", (e) => {
        if (!TRY.on) return;
        TRY.sigma = Math.min(5, Math.max(0.3, TRY.sigma * Math.exp(-e.deltaY * 0.0015)));
        e.preventDefault(); e.stopPropagation();
      }, { passive: false });
      c.addEventListener("dblclick", (e) => { TRY.on = false; e.stopPropagation(); });
    });

    // slide 9: click or drag on the timeline to go to that moment of the run
    document.querySelectorAll('canvas[data-prf="timeline"]').forEach((c) => {
      c.style.cursor = "ew-resize";
      onDrag(c, (e, what) => {
        const [x] = canvasXY(c, e);
        const t = Math.min(RUN_S - 0.01, Math.max(0, ((x - 10) / (c._w - 20)) * RUN_S));
        if (what !== "up") { SCRUB.hold = t; return; }
        // play on from here
        SCRUB.hold = null;
        const sec = c.closest("section"), wall = (performance.now() - slideStart) / 1000;
        SCRUB.shift = t - (+(sec.getAttribute("data-prf-t0") || 0) + wall * speedOf(sec));
      });
    });
    requestAnimationFrame(loop);
  }

  if (window.Reveal && window.Reveal.isReady && window.Reveal.isReady()) start();
  else window.addEventListener("load", () => {
    if (window.Reveal.isReady()) start();
    else window.Reveal.on("ready", start);
  });
})();
