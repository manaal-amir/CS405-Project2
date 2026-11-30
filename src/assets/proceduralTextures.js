// Procedural texture generators (no downloaded assets). Everything is built in code from noise,
// Canvas2D drawing and raw pixel buffers, so it is self-contained and fully explainable.
//
// This file only PRODUCES pixels:  Canvas elements (colour images) or {data,width,height} (data maps).
// Colour spaces, mipmaps and filtering are applied in render/materials.js, in one place.
// No imports: pure JS + Canvas2D (the maths below is unit-tested in Node).

// ---------------------------------------------------------------------------------------------
// Random numbers and 3D value noise
// ---------------------------------------------------------------------------------------------
export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const lerp = (a, b, t) => a + (b - a) * t;
const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };

// Cosmetic switches for the F1 / Istanbul theme. Set one to false/0 to get the previous look back.
export const THEME = Object.freeze({
  clouds: 0.5,      // baked cloud cover on the planet (0 = none); kept clear of the circuit
  moon: true,       // crescent moon + star in the sky
  emblem: true,     // crescent + star emblem and extra text on the ship livery
});

/** Crescent-and-star motif (a nod to Turkey / Istanbul). Crescent opens to the right, star sits in its mouth. */
function drawCrescentStar(ctx, cx, cy, R, rgb) {
  const S = Math.ceil(R * 2.4), t = makeCanvas(S, S), tc = t.getContext('2d'), m = S / 2;
  tc.fillStyle = rgb; tc.beginPath(); tc.arc(m, m, R, 0, Math.PI * 2); tc.fill();
  tc.globalCompositeOperation = 'destination-out';                       // cut a second disc out of the first
  tc.beginPath(); tc.arc(m + R * 0.38, m, R * 0.82, 0, Math.PI * 2); tc.fill();
  ctx.drawImage(t, cx - m, cy - m);
  const sx = cx + R * 0.62, sy = cy, sr = R * 0.3;
  ctx.fillStyle = rgb; ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? sr * 0.4 : sr;
    ctx.lineTo(sx + Math.cos(a) * r, sy + Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill();
}

/** Integer lattice hash -> [0,1). */
function hash3(ix, iy, iz, seed) {
  let h = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(iz | 0, 1013904223) ^ Math.imul(seed | 0, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** 3D value noise, trilinear with a smoothstep fade. 3D (not 2D) on purpose: we sample it with a
 *  DIRECTION on the unit sphere, so textures built from it have no seam and no pole pinching. */
export function noise3(x, y, z, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy), uz = fz * fz * (3 - 2 * fz);
  const a = hash3(ix, iy, iz, seed), b = hash3(ix + 1, iy, iz, seed);
  const c = hash3(ix, iy + 1, iz, seed), d = hash3(ix + 1, iy + 1, iz, seed);
  const e = hash3(ix, iy, iz + 1, seed), f = hash3(ix + 1, iy, iz + 1, seed);
  const g = hash3(ix, iy + 1, iz + 1, seed), h = hash3(ix + 1, iy + 1, iz + 1, seed);
  return lerp(lerp(lerp(a, b, ux), lerp(c, d, ux), uy), lerp(lerp(e, f, ux), lerp(g, h, ux), uy), uz);
}

/** Fractal Brownian motion: sum of octaves, each twice the frequency and half the amplitude. Output ~[0,1]. */
export function fbm3(x, y, z, oct = 5, seed = 0) {
  let sum = 0, amp = 0.5, f = 1, tot = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * noise3(x * f, y * f, z * f, seed + i * 17);
    tot += amp; amp *= 0.5; f *= 2.03;
  }
  return sum / tot;
}

/** Equirectangular (u,v) in [0,1] -> unit direction. u is periodic (longitude), so u=0 and u=1 give the same
 *  direction: any texture computed from this is automatically seamless in u. */
export function dirFromUV(u, v, out = [0, 0, 0]) {
  const lon = u * Math.PI * 2, lat = (v - 0.5) * Math.PI, c = Math.cos(lat);
  out[0] = c * Math.cos(lon); out[1] = Math.sin(lat); out[2] = c * Math.sin(lon);
  return out;
}

// ---------------------------------------------------------------------------------------------
// Height field -> tangent-space normal map
// ---------------------------------------------------------------------------------------------
/** Central differences of a height field. n = normalize(-dh/du, -dh/dv, 1), stored as rgb = n*0.5+0.5.
 *  Row j corresponds to v = j/(h-1) (DataTexture has flipY = false). wrapU / wrapV make the map tileable.
 *  This is DATA, not colour: the texture must be uploaded with NoColorSpace (linear). */
export function heightToNormalRGBA(H, w, h, strength, wrapU = true, wrapV = false) {
  const out = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    const jD = wrapV ? (j - 1 + h) % h : Math.max(j - 1, 0), jU = wrapV ? (j + 1) % h : Math.min(j + 1, h - 1);
    for (let i = 0; i < w; i++) {
      const iL = wrapU ? (i - 1 + w) % w : Math.max(i - 1, 0), iR = wrapU ? (i + 1) % w : Math.min(i + 1, w - 1);
      const dx = (H[j * w + iR] - H[j * w + iL]) * 0.5 * strength;
      const dy = (H[jU * w + i] - H[jD * w + i]) * 0.5 * strength;
      const inv = 1 / Math.hypot(dx, dy, 1);
      const k = (j * w + i) * 4;
      out[k] = Math.round((-dx * inv * 0.5 + 0.5) * 255);
      out[k + 1] = Math.round((-dy * inv * 0.5 + 0.5) * 255);
      out[k + 2] = Math.round((inv * 0.5 + 0.5) * 255);
      out[k + 3] = 255;
    }
  }
  return { data: out, width: w, height: h };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

// ---------------------------------------------------------------------------------------------
// Splines used for the circuit / strait drawings
// ---------------------------------------------------------------------------------------------
/** Uniform Catmull-Rom spline through `pts` ([x,y] pairs), sampled `per` times per segment. */
export function catmullRom(pts, per = 20, closed = true) {
  const n = pts.length, out = [];
  const P = (i) => pts[closed ? (i + n) % n : Math.min(n - 1, Math.max(0, i))];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = P(i - 1), p1 = P(i), p2 = P(i + 1), p3 = P(i + 2);
    for (let s = 0; s < per; s++) {
      const t = s / per, t2 = t * t, t3 = t2 * t;
      out.push([
        0.5 * (2 * p1[0] + (-p0[0] + p2[0]) * t + (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 + (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3),
        0.5 * (2 * p1[1] + (-p0[1] + p2[1]) * t + (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 + (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3),
      ]);
    }
  }
  if (!closed) out.push(pts[n - 1].slice());
  return out;
}

// ---------------------------------------------------------------------------------------------
// Planet: stylised "Istanbul Park" circuit on an equirectangular map
// ---------------------------------------------------------------------------------------------
// Where the circuit sits on the map. (0.5, 0.5) is the point that faces the player on arrival
// (sphUV maps the +Z direction to u = 0.5, v = 0.5), so the circuit is centred just left of it.
export const CIRCUIT = Object.freeze({ u: 0.48, v: 0.52 });

// Closed loop, pixel offsets from the circuit centre at the 4096-px reference size (x right, y DOWN).
// Anticlockwise, long main straight along the bottom, a looping wiggle inspired by the "quadruple-apex" corner.
export const CIRCUIT_LOOP = [
  [-250, 70], [-140, 70], [-20, 70], [100, 68],
  [185, 55], [225, 15], [215, -25],
  [160, -45], [120, -85], [140, -120],
  [60, -135], [-20, -120],
  [-60, -90], [-40, -55], [-90, -45], [-120, -70],
  [-190, -95], [-245, -60], [-270, -10], [-265, 40],
];
// The "Bosphorus": an open strait south of the circuit, plus a "Golden Horn" branch.
// Both are shifted STRAIT_SOUTH texture pixels south (canvas y grows downward) so the strait runs clearly below the circuit and
// its pit building instead of just under the main straight. genPlanetAlbedo() draws the water and genPlanetLights() the city
// lights from these SAME points, so the two always move together.
const STRAIT_SOUTH = 110;
const south = (pts) => pts.map(([x, y]) => [x, y + STRAIT_SOUTH]);
export const STRAIT = south([[-1000, 230], [-700, 210], [-420, 190], [-150, 180], [150, 185], [420, 240], [760, 170], [1100, 200]]);
export const GOLDEN_HORN = south([[150, 185], [330, 110], [520, 60], [640, 20]]);

const SEA = 0.5;
const CIRC_DIR = dirFromUV(CIRCUIT.u, CIRCUIT.v, [0, 0, 0]);   // direction of the circuit centre (for the cloud-free disc)
export const planetHeight = (x, y, z) => fbm3(x * 1.8 + 3.1, y * 1.8 + 7.7, z * 1.8 - 2.2, 6, 11);

function planetPixel(x, y, z, out) {
  const h = planetHeight(x, y, z), lat = Math.abs(y);
  let r, g, b;
  if (h < SEA) {                                           // ocean: shallow turquoise -> deep blue
    const d = Math.min(1, (SEA - h) / 0.12);
    r = lerp(28, 6, d); g = lerp(135, 30, d); b = lerp(160, 78, d);
  } else {                                                 // land: green <-> tan by moisture, grey rock with height
    const e = Math.min(1, (h - SEA) / 0.2);
    const m = noise3(x * 5, y * 5, z * 5, 5);
    const dry = smooth(0.35, 0.65, m);
    let lr = lerp(45, 150, dry), lg = lerp(105, 125, dry), lb = lerp(50, 75, dry);
    const rock = Math.pow(e, 1.5);
    lr = lerp(lr, 124, rock); lg = lerp(lg, 114, rock); lb = lerp(lb, 114, rock);
    r = lr; g = lg; b = lb;
  }
  const ice = smooth(0.8, 0.92, lat + (h - 0.5) * 0.2);    // polar caps
  out[0] = lerp(r, 232, ice); out[1] = lerp(g, 241, ice); out[2] = lerp(b, 250, ice);
  if (THEME.clouds > 0) {                                  // baked clouds, cleared in a disc around the circuit so it stays readable
    const dc = x * CIRC_DIR[0] + y * CIRC_DIR[1] + z * CIRC_DIR[2];
    const clear = smooth(0.90, 0.97, dc);
    const base = fbm3(x * 3.2 + 4, y * 3.2, z * 3.2 - 9, 5, 40);
    const wisp = fbm3(x * 9 + 2, y * 9 - 3, z * 9, 4, 41);                  // fine detail that breaks up the big blobs
    const dens = smooth(0.56, 0.80, base * 0.78 + wisp * 0.22);
    const shadow = smooth(0.56, 0.80, fbm3((x + 0.05) * 3.2 + 4, (y - 0.02) * 3.2, z * 3.2 - 9, 5, 40));   // the same clouds, displaced: a soft shadow
    const k = THEME.clouds * (1 - clear);
    const sh = 0.16 * shadow * (1 - dens) * k;                              // darken the ground beside the clouds
    out[0] *= 1 - sh; out[1] *= 1 - sh; out[2] *= 1 - sh;
    const cl = dens * k;
    out[0] = lerp(out[0], 245, cl); out[1] = lerp(out[1], 246, cl); out[2] = lerp(out[2], 250, cl);
  }
  return out;
}

function pathFrom(ctx, pts, cx, cy, S, closed) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(cx + p[0] * S, cy + p[1] * S) : ctx.moveTo(cx + p[0] * S, cy + p[1] * S)));
  if (closed) ctx.closePath();
}

function strokeLayer(ctx, pts, cx, cy, S, closed, width, style, dash = []) {
  pathFrom(ctx, pts, cx, cy, S, closed);
  ctx.lineWidth = width * S; ctx.strokeStyle = style;
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  ctx.setLineDash(dash.map((d) => d * S));
  ctx.stroke();
  ctx.setLineDash([]);
}

function drawCircuit(ctx, cx, cy, S, mode) {
  const pts = catmullRom(CIRCUIT_LOOP, 24, true);
  if (mode === 'albedo') {
    strokeLayer(ctx, pts, cx, cy, S, true, 72, 'rgba(70,140,60,0.78)');   // grass run-off
    strokeLayer(ctx, pts, cx, cy, S, true, 40, '#b8a468');                // gravel traps
    strokeLayer(ctx, pts, cx, cy, S, true, 26, '#c8281e');                // red kerbs ...
    strokeLayer(ctx, pts, cx, cy, S, true, 26, '#f2f2f2', [9, 9]);        // ... with white stripes
    strokeLayer(ctx, pts, cx, cy, S, true, 17, '#2b2b30');                // asphalt
    strokeLayer(ctx, pts, cx, cy, S, true, 8, 'rgba(78,78,86,0.75)');     // rubbered-in racing line
    // start/finish chequer across the main straight
    const a = pts[8], b = pts[9], tx = b[0] - a[0], ty = b[1] - a[1], tl = Math.hypot(tx, ty), nx = -ty / tl, ny = tx / tl;
    for (let k = -4; k < 4; k++) for (let m = 0; m < 2; m++) {
      ctx.fillStyle = (k + m) & 1 ? '#fff' : '#111';
      ctx.fillRect(cx + (a[0] + nx * (k + 0.5) * 2.1 + (tx / tl) * m * 2.1) * S - 1.05 * S, cy + (a[1] + ny * (k + 0.5) * 2.1 + (ty / tl) * m * 2.1) * S - 1.05 * S, 2.1 * S, 2.1 * S);
    }
    // pit building + grandstands beside the main straight
    ctx.fillStyle = '#8c8c94'; ctx.fillRect(cx - 170 * S, cy + 88 * S, 200 * S, 14 * S);
    ctx.fillStyle = '#c23b2e'; ctx.fillRect(cx - 170 * S, cy + 50 * S, 120 * S, 7 * S);
    ctx.fillStyle = '#e8e8ee'; ctx.fillRect(cx - 50 * S, cy + 50 * S, 80 * S, 7 * S);
  } else {                                                                 // night-light layer: glowing circuit
    ctx.save();
    ctx.shadowColor = 'rgba(140,225,255,1)'; ctx.shadowBlur = 12 * S;
    strokeLayer(ctx, pts, cx, cy, S, true, 3.2, 'rgba(200,245,255,0.95)');
    ctx.restore();
    for (let i = 0; i < pts.length; i += 6) {                              // floodlight posts
      ctx.fillStyle = 'rgba(255,240,200,0.95)';
      ctx.beginPath(); ctx.arc(cx + pts[i][0] * S, cy + pts[i][1] * S, 2.4 * S, 0, Math.PI * 2); ctx.fill();
    }
    ctx.fillStyle = 'rgba(255,230,160,1)'; ctx.fillRect(cx - 170 * S, cy + 88 * S, 200 * S, 14 * S);   // pit building lit
    ctx.fillStyle = 'rgba(255,120,90,1)'; ctx.fillRect(cx - 170 * S, cy + 50 * S, 120 * S, 7 * S);     // stands
  }
}

/** Planet colour map (sRGB). 4096x2048: 1024x512 noise terrain upscaled smoothly, then vector detail on top. */
export function genPlanetAlbedo(W = 4096, H = 2048) {
  const lw = 1024, lh = 512;
  const small = makeCanvas(lw, lh), sctx = small.getContext('2d');
  const img = sctx.createImageData(lw, lh), px = img.data, d = [0, 0, 0], col = [0, 0, 0];
  for (let j = 0; j < lh; j++) {
    const v = 1 - (j + 0.5) / lh;                           // canvas row 0 is the TOP of the image = v 1 (north)
    for (let i = 0; i < lw; i++) {
      dirFromUV((i + 0.5) / lw, v, d);
      planetPixel(d[0], d[1], d[2], col);
      const k = (j * lw + i) * 4;
      px[k] = col[0]; px[k + 1] = col[1]; px[k + 2] = col[2]; px[k + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);

  const big = makeCanvas(W, H), ctx = big.getContext('2d');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, W, H);

  const S = W / 4096, cx = CIRCUIT.u * W, cy = (1 - CIRCUIT.v) * H, rng = mulberry32(77);

  // fine land detail: translucent field/forest patches (skipped over sea and ice)
  for (let k = 0; k < 45000; k++) {
    const x = rng() * W, y = rng() * H;
    dirFromUV(x / W, 1 - y / H, d);
    if (planetHeight(d[0], d[1], d[2]) < SEA + 0.01 || Math.abs(d[1]) > 0.88) continue;
    const t = rng(), s = (4 + rng() * 22) * S;
    ctx.fillStyle = t < 0.5 ? 'rgba(30,60,25,0.10)' : t < 0.8 ? 'rgba(170,150,95,0.10)' : 'rgba(90,80,60,0.10)';
    ctx.fillRect(x, y, s * (1 + rng()), s * (0.6 + rng() * 0.8));
  }

  // guarantee land around the circuit regardless of the noise
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, 720 * S);
  g.addColorStop(0, 'rgba(86,128,70,1)'); g.addColorStop(0.55, 'rgba(80,120,66,0.95)'); g.addColorStop(1, 'rgba(80,120,66,0)');
  ctx.fillStyle = g; ctx.beginPath(); ctx.arc(cx, cy, 720 * S, 0, Math.PI * 2); ctx.fill();
  for (let k = 0; k < 3500; k++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 700 * S, s = (4 + rng() * 18) * S;
    ctx.fillStyle = rng() < 0.55 ? 'rgba(40,90,40,0.16)' : 'rgba(160,140,90,0.14)';
    ctx.fillRect(cx + Math.cos(a) * r, cy + Math.sin(a) * r, s * (1 + rng()), s * (0.6 + rng() * 0.8));
  }

  // the strait + Golden Horn
  const strait = catmullRom(STRAIT, 18, false), horn = catmullRom(GOLDEN_HORN, 18, false);
  for (const path of [strait, horn]) {
    strokeLayer(ctx, path, cx, cy, S, false, 30, '#124a75');
    strokeLayer(ctx, path, cx, cy, S, false, 20, '#2a78b0');
  }
  // city blocks along both banks
  for (const path of [strait, horn]) {
    for (let i = 0; i < path.length; i += 2) for (let side = -1; side <= 1; side += 2) {
      const off = (26 + rng() * 130) * side, s = (5 + rng() * 11) * S;
      const q = rng();
      ctx.fillStyle = q < 0.4 ? 'rgba(150,140,130,0.85)' : q < 0.7 ? 'rgba(118,108,98,0.85)' : 'rgba(176,104,78,0.85)';   // stone, dark stone, terracotta roofs
      ctx.fillRect(cx + path[i][0] * S + (rng() - 0.5) * 20 * S, cy + path[i][1] * S + off * S, s, s * (0.6 + rng()));
    }
  }

  drawCircuit(ctx, cx, cy, S, 'albedo');
  return big;
}

/** Night-side lights (sRGB colour, used as an EMISSIVE map): city lights + the glowing circuit. 2048x1024. */
export function genPlanetLights(W = 2048, H = 1024) {
  const c = makeCanvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  const S = W / 4096, cx = CIRCUIT.u * W, cy = (1 - CIRCUIT.v) * H, rng = mulberry32(31), d = [0, 0, 0];

  for (let k = 0; k < 60000; k++) {                         // scattered cities on land, clustered by a noise mask
    const x = rng() * W, y = rng() * H;
    dirFromUV(x / W, 1 - y / H, d);
    if (planetHeight(d[0], d[1], d[2]) < SEA + 0.02 || Math.abs(d[1]) > 0.85) continue;
    if (fbm3(d[0] * 6 + 5, d[1] * 6, d[2] * 6 - 3, 3, 5) < 0.58) continue;
    const a = 0.35 + rng() * 0.65, s = (1 + rng() * 1.5) * Math.max(1, S * 2);
    ctx.fillStyle = `rgba(255,${190 + (rng() * 50) | 0},${110 + (rng() * 40) | 0},${a})`;
    ctx.fillRect(x, y, s, s);
  }
  const strait = catmullRom(STRAIT, 18, false), horn = catmullRom(GOLDEN_HORN, 18, false);
  for (const path of [strait, horn]) {                      // dense lights along both banks
    for (let i = 0; i < path.length; i++) for (let n = 0; n < 6; n++) {
      const off = (24 + rng() * 120) * (rng() < 0.5 ? -1 : 1), s = (1 + rng() * 1.6) * Math.max(1, S * 2);
      ctx.fillStyle = `rgba(255,${200 + (rng() * 40) | 0},130,${0.5 + rng() * 0.5})`;
      ctx.fillRect(cx + (path[i][0] + (rng() - 0.5) * 16) * S, cy + (path[i][1] + off) * S, s, s);
    }
  }
  drawCircuit(ctx, cx, cy, S, 'lights');
  return c;
}

// ---------------------------------------------------------------------------------------------
// Sky: Bosphorus-night nebula + stars (equirectangular, sRGB)
// ---------------------------------------------------------------------------------------------
export function genSky(W = 4096, H = 2048) {
  const lw = 1024, lh = 512;
  const small = makeCanvas(lw, lh), sctx = small.getContext('2d');
  const img = sctx.createImageData(lw, lh), px = img.data, d = [0, 0, 0];
  const gl = Math.hypot(0.3, 0.85, 0.43), gn = [0.3 / gl, 0.85 / gl, 0.43 / gl];   // normal of the "galactic plane"
  for (let j = 0; j < lh; j++) {
    const v = 1 - (j + 0.5) / lh;
    for (let i = 0; i < lw; i++) {
      dirFromUV((i + 0.5) / lw, v, d);
      const x = d[0], y = d[1], z = d[2];
      const plane = x * gn[0] + y * gn[1] + z * gn[2];
      const band = Math.exp(-(plane * plane) / 0.06);
      const n1 = fbm3(x * 2.2 + 9, y * 2.2, z * 2.2 - 4, 5, 21);
      const n2 = fbm3(x * 4.5 - 2, y * 4.5 + 5, z * 4.5, 4, 22);
      const dust = fbm3(x * 7, y * 7, z * 7, 3, 23);
      const glow = fbm3(x * 1.2, y * 1.2 + 3, z * 1.2, 3, 24);
      let neb = band * Math.pow(n1, 1.5) * 2.0 * (0.6 + 0.8 * n2);
      neb *= 1 - 0.6 * smooth(0.55, 0.75, dust) * band;                              // dark dust lanes
      const t = smooth(0.35, 0.65, n2);
      // teal <-> amber (Bosphorus-night palette) with a little magenta
      const cr = lerp(0.05, 0.6, t) + 0.25 * smooth(0.5, 0.8, dust) * 0.5;
      const cg = lerp(0.3, 0.3, t), cb = lerp(0.42, 0.12, t) + 0.12 * smooth(0.5, 0.8, dust);
      const base = 0.008 + 0.02 * glow;
      const k = (j * lw + i) * 4;
      px[k] = Math.min(0.6, base * 0.6 + cr * neb * 0.9) * 255;
      px[k + 1] = Math.min(0.6, base * 0.9 + cg * neb * 0.9) * 255;
      px[k + 2] = Math.min(0.6, base * 1.8 + cb * neb * 0.9) * 255;
      px[k + 3] = 255;
    }
  }
  sctx.putImageData(img, 0, 0);

  const big = makeCanvas(W, H), ctx = big.getContext('2d');
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(small, 0, 0, W, H);

  // stars: uniform on the SPHERE (not on the rectangle), so they are not over-dense near the poles
  const rng = mulberry32(405);
  const palette = [[255, 244, 232], [200, 215, 255], [255, 220, 170], [255, 190, 160]];
  for (let k = 0; k < 9000; k++) {
    const u = rng(), sinLat = rng() * 2 - 1, lat = Math.asin(sinLat), v = lat / Math.PI + 0.5;
    const x = u * W, y = (1 - v) * H;
    const b = Math.pow(rng(), 6), c = palette[(rng() * 4) | 0];
    const stretch = Math.min(4, 1 / Math.max(0.2, Math.cos(lat)));                // equirect pixels are wider at the poles
    const a = 0.3 + 0.65 * b;                                                       // capped < 0.95: the sky stays below the bloom threshold
    if (b > 0.93) {                                                                  // a few bright stars get a soft halo
      const gr = ctx.createRadialGradient(x, y, 0, x, y, 7);
      gr.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},0.55)`); gr.addColorStop(1, `rgba(${c[0]},${c[1]},${c[2]},0)`);
      ctx.fillStyle = gr; ctx.fillRect(x - 7 * stretch, y - 7, 14 * stretch, 14);
    }
    ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${a})`;
    const s = b > 0.7 ? 2 : 1;
    ctx.fillRect(x, y, s * stretch, s);
  }
  if (THEME.moon) {                                         // crescent moon + star, up and slightly off the flight direction
    const cx = 0.76 * W, cy = (1 - 0.62) * H, R = 46;
    const g = ctx.createRadialGradient(cx, cy, R * 0.6, cx, cy, R * 3);
    g.addColorStop(0, 'rgba(210,225,255,0.18)'); g.addColorStop(1, 'rgba(210,225,255,0)');
    ctx.fillStyle = g; ctx.fillRect(cx - R * 3, cy - R * 3, R * 6, R * 6);
    // The sky sphere is viewed from INSIDE (BackSide), which mirrors the texture left-to-right, so the crescent is drawn
    // mirrored here (about the moon's centre) to appear opening RIGHT in the game. The helper itself is shared with the livery.
    ctx.save();
    ctx.translate(cx, cy); ctx.scale(-1, 1);
    drawCrescentStar(ctx, 0, 0, R, 'rgb(238,234,214)');       // kept below 1.0 after sRGB decoding: no bloom
    ctx.restore();
  }
  return big;
}

// ---------------------------------------------------------------------------------------------
// Asteroids: rock colour + crater normal map from ONE shared height field
// ---------------------------------------------------------------------------------------------
/** Crater height field on the sphere. Craters are placed by DIRECTION and measured by angular distance, so
 *  they have no seam. Profile: a parabolic bowl inside the radius plus a raised rim just outside it. */
export function makeCraterField(seed = 9, count = 80) {
  const rng = mulberry32(seed), craters = [];
  for (let i = 0; i < count; i++) {
    const z = rng() * 2 - 1, a = rng() * Math.PI * 2, s = Math.sqrt(1 - z * z);
    const r = 0.06 + 0.22 * rng() * rng();
    craters.push({ x: s * Math.cos(a), y: z, z: s * Math.sin(a), r, depth: 0.35 * r });
  }
  return craters;
}
export function craterHeight(x, y, z, craters) {
  let h = 0;
  for (const c of craters) {
    const dot = x * c.x + y * c.y + z * c.z;
    if (dot < Math.cos(c.r * 1.6)) continue;                 // far away: no contribution (cheap early-out)
    const ang = Math.acos(dot > 1 ? 1 : dot);
    if (ang < c.r) { const q = ang / c.r; h -= c.depth * (1 - q * q); }
    const rim = (ang - c.r) / (0.18 * c.r);
    h += 0.25 * c.depth * Math.exp(-rim * rim);
  }
  return h;
}

/** Returns { albedo: Canvas (sRGB colour), normal: {data,width,height} (linear data) } for the asteroids. */
export function genRockMaps(W = 512, H = 256) {
  const craters = makeCraterField(), Hf = new Float32Array(W * H), d = [0, 0, 0];
  for (let j = 0; j < H; j++) {
    const v = (j + 0.5) / H;                                  // data row j <-> v = j/(h-1): same convention as heightToNormalRGBA
    for (let i = 0; i < W; i++) {
      dirFromUV((i + 0.5) / W, v, d);
      Hf[j * W + i] = craterHeight(d[0], d[1], d[2], craters) + 0.02 * (fbm3(d[0] * 9, d[1] * 9, d[2] * 9, 4, 3) - 0.5);
    }
  }
  const normal = heightToNormalRGBA(Hf, W, H, 60, true, false);

  const albedo = makeCanvas(W, H), ctx = albedo.getContext('2d');
  const img = ctx.createImageData(W, H), px = img.data, rng = mulberry32(5);
  for (let j = 0; j < H; j++) {
    for (let i = 0; i < W; i++) {
      dirFromUV((i + 0.5) / W, (j + 0.5) / H, d);             // NOTE: the canvas is uploaded with flipY, so rows are mirrored vs the data map
      const n = fbm3(d[0] * 3 + 1, d[1] * 3, d[2] * 3 - 2, 4, 8);
      const h = Hf[(H - 1 - j) * W + i];                      // match the flip: craters line up with their normals
      const shade = 1 + clamp01(h * -6) * -0.35 + clamp01(h * 12) * 0.25;
      const sp = (rng() - 0.5) * 18;
      const k = (j * W + i) * 4;
      px[k] = Math.max(0, Math.min(255, lerp(70, 150, n) * shade + sp));
      px[k + 1] = Math.max(0, Math.min(255, lerp(62, 138, n) * shade + sp));
      px[k + 2] = Math.max(0, Math.min(255, lerp(55, 122, n) * shade + sp));
      px[k + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return { albedo, normal };
}

// ---------------------------------------------------------------------------------------------
// Ship textures
// ---------------------------------------------------------------------------------------------
/** F1-style livery (sRGB). u runs AROUND the hull, v ALONG it: stripes are vertical lines, panel lines are hoops. */
export function genShipLivery(W = 1024, H = 512) {
  const c = makeCanvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#e10600'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#111'; ctx.fillRect(0.455 * W, 0, 0.015 * W, H); ctx.fillRect(0.53 * W, 0, 0.015 * W, H);   // pin-stripes
  ctx.fillStyle = '#f4f4f4'; ctx.fillRect(0.47 * W, 0, 0.06 * W, H);                                          // white centre stripe
  ctx.fillStyle = '#ffd400'; ctx.fillRect(0.446 * W, 0, 0.007 * W, H); ctx.fillRect(0.547 * W, 0, 0.007 * W, H);   // yellow accent lines
  const g = ctx.createLinearGradient(0.72 * W, 0, 0.84 * W, 0); g.addColorStop(0, '#15151a'); g.addColorStop(1, '#2a2a31');
  ctx.fillStyle = g; ctx.fillRect(0.72 * W, 0, 0.12 * W, H);                                                  // dark carbon panel
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 2;
  for (let y = 32; y < H; y += 64) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }    // panel lines
  ctx.fillStyle = '#fff'; ctx.strokeStyle = '#000'; ctx.lineWidth = 6; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const ux of [0.25, 0.75]) {                                                                            // race number, reading along the ship
    ctx.save(); ctx.translate(ux * W, H * 0.5); ctx.rotate(-Math.PI / 2);
    ctx.font = 'bold 150px Arial Black, Arial, sans-serif';
    ctx.strokeText('405', 0, 0); ctx.fillText('405', 0, 0);
    ctx.restore();
  }
  if (THEME.emblem) {
    for (const ux of [0.12, 0.62]) drawCrescentStar(ctx, ux * W, H * 0.5, 52, '#ffffff');   // crescent + star emblem
    ctx.fillStyle = '#fff'; ctx.font = 'bold 34px Arial, sans-serif';
    for (const ux of [0.375, 0.875]) {                                                        // small team text along the hull
      ctx.save(); ctx.translate(ux * W, H * 0.5); ctx.rotate(-Math.PI / 2);
      ctx.fillText('ISTANBUL GP 2027', 0, 0);
      ctx.restore();
    }
  }
  return c;
}

/** Carbon weave height function (period 16 px): each 8x8 cell is a ridge running one way or the other. Tileable. */
export function weaveH(x, y) {
  const cell = 8, cx = Math.floor(x / cell), cy = Math.floor(y / cell), parity = (cx + cy) & 1;
  const fx = ((x % cell) + 0.5) / cell, fy = ((y % cell) + 0.5) / cell;
  return parity ? 0.5 + 0.5 * Math.sin(Math.PI * fx) : 0.5 + 0.5 * Math.sin(Math.PI * fy);
}
export function genCarbonWeave(S = 128) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d'), img = ctx.createImageData(S, S), px = img.data;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const h = weaveH(x, y), k = (y * S + x) * 4;
    px[k] = lerp(18, 58, h); px[k + 1] = lerp(18, 60, h); px[k + 2] = lerp(22, 68, h); px[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}
export function genCarbonNormal(S = 128) {
  const Hf = new Float32Array(S * S);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) Hf[y * S + x] = weaveH(x, y);
  return heightToNormalRGBA(Hf, S, S, 2.5, true, true);                   // wrap both ways: tiles seamlessly
}

/** Roughness (G) + metalness (B) packed in one LINEAR data map, like glTF. R = 255 (no baked AO). */
export function genShipORM(S = 256) {
  const data = new Uint8Array(S * S * 4);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const u = x / S;
    let rough = 0.32, metal = 0.25;
    if (y % 32 < 2) { rough = 0.85; metal = 0.0; }                          // panel gaps: rough, non-metal
    else if (u > 0.47 && u < 0.53) { rough = 0.18; metal = 0.1; }            // glossy white stripe
    else if (u > 0.72 && u < 0.84) { rough = 0.6; metal = 0.6; }             // carbon panel
    const k = (y * S + x) * 4;
    data[k] = 255; data[k + 1] = Math.round(rough * 255); data[k + 2] = Math.round(metal * 255); data[k + 3] = 255;
  }
  return { data, width: S, height: S };
}

/** Engine heat map (sRGB) used as an EMISSIVE map: glowing rings + vent slots. */
export function genEngineEmissive(W = 256, H = 128) {
  const c = makeCanvas(W, H), ctx = c.getContext('2d'), img = ctx.createImageData(W, H), px = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const v = y / H, u = x / W;
    let ring = 0;
    for (const c0 of [0.1, 0.3, 0.5, 0.7, 0.9]) ring = Math.max(ring, Math.exp(-Math.pow((v - c0) / 0.035, 2)));
    const slot = Math.sin(u * Math.PI * 2 * 24) > 0.6 && v > 0.55 && v < 0.95 ? 0.85 : 0;
    const I = Math.max(ring * 0.9, slot, 0.06);
    const k = (y * W + x) * 4;
    px[k] = 255 * I; px[k + 1] = 140 * I; px[k + 2] = 40 * I; px[k + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---------------------------------------------------------------------------------------------
// Alpha sprites (T6: textures used for ALPHA, not for base colour)
// ---------------------------------------------------------------------------------------------
export function genGlowSprite(S = 128) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d'), m = S / 2;
  const g = ctx.createRadialGradient(m, m, 0, m, m, m);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  g.addColorStop(0.6, 'rgba(255,255,255,0.12)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return c;
}
export function genSparkSprite(S = 128) {
  const c = makeCanvas(S, S), ctx = c.getContext('2d'), m = S / 2;
  const radial = (r) => { const g = ctx.createRadialGradient(0, 0, 0, 0, 0, r); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); return g; };
  ctx.save(); ctx.translate(m, m); ctx.fillStyle = radial(m * 0.3); ctx.beginPath(); ctx.arc(0, 0, m * 0.3, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  for (const [sx, sy] of [[1, 0.07], [0.07, 1]]) {                        // thin cross-shaped flare
    ctx.save(); ctx.translate(m, m); ctx.scale(sx, sy); ctx.fillStyle = radial(m);
    ctx.beginPath(); ctx.arc(0, 0, m, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  return c;
}
/** Laser bolt streak: white-hot core, red halo, soft ends. u = across the bolt, v = along it. */
export function genLaserBolt(W = 64, H = 256) {
  const c = makeCanvas(W, H), ctx = c.getContext('2d'), img = ctx.createImageData(W, H), px = img.data;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const w = Math.abs((x + 0.5) / W - 0.5) * 2, e = Math.pow(Math.sin(Math.PI * (y + 0.5) / H), 0.6);
    const core = Math.exp(-Math.pow(w / 0.18, 2)), halo = Math.exp(-Math.pow(w / 0.7, 2)) * 0.5;
    const k = (y * W + x) * 4;
    px[k] = 255; px[k + 1] = lerp(80, 255, core); px[k + 2] = lerp(60, 255, core); px[k + 3] = 255 * Math.min(1, (core + halo) * e);
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// ---------------------------------------------------------------------------------------------
// Decorative background planets (scene/BackgroundPlanets.js). Small equirectangular colour maps, 512x256, sRGB.
// ---------------------------------------------------------------------------------------------
/** style 'bands': gas/ice giant (latitude bands wobbled by turbulence, optional storm spot).
 *  style 'rock' : mottled rocky world with polar ice. pal = { a: light, b: highlight, c: dark } as [r,g,b]. */
export function genBackdropPlanet(style = 'bands', seed = 1, pal = {}, storm = false) {
  const W = 512, H = 256, c = makeCanvas(W, H), ctx = c.getContext('2d'), img = ctx.createImageData(W, H), px = img.data;
  const A = pal.a ?? [205, 150, 90], B = pal.b ?? [240, 220, 180], C = pal.c ?? [140, 80, 55];
  const d = [0, 0, 0], spot = dirFromUV(0.3, 0.38, [0, 0, 0]);
  for (let j = 0; j < H; j++) {
    const v = 1 - (j + 0.5) / H;
    for (let i = 0; i < W; i++) {
      dirFromUV((i + 0.5) / W, v, d);
      const x = d[0], y = d[1], z = d[2];
      let r, g, b;
      if (style === 'bands') {
        const warp = fbm3(x * 3 + seed, y * 6, z * 3, 4, seed) - 0.5;
        const band = 0.5 + 0.5 * Math.sin((y + warp * 0.35) * 17 + seed);          // bands follow latitude, wobbled by the turbulence
        const fine = fbm3(x * 14, y * 30, z * 14, 3, seed + 9);
        const k = clamp01(smooth(0.2, 0.8, band) * 0.75 + (fine - 0.5) * 0.5 + 0.12);
        r = lerp(A[0], B[0], k); g = lerp(A[1], B[1], k); b = lerp(A[2], B[2], k);
        const dark = smooth(0.7, 0.95, 1 - band) * 0.45;                           // darker belts
        r = lerp(r, C[0], dark); g = lerp(g, C[1], dark); b = lerp(b, C[2], dark);
        if (storm) {                                                               // a red storm spot
          const ang = Math.acos(Math.max(-1, Math.min(1, x * spot[0] + y * spot[1] + z * spot[2])));
          const s = 1 - smooth(0.05, 0.14, ang);
          r = lerp(r, 190, s); g = lerp(g, 70, s); b = lerp(b, 50, s);
        }
      } else {
        const h = fbm3(x * 4 + seed, y * 4, z * 4, 5, seed), m = fbm3(x * 9, y * 9, z * 9, 3, seed + 3);
        const k = smooth(0.35, 0.65, h);
        r = lerp(C[0], A[0], k) + (m - 0.5) * 30; g = lerp(C[1], A[1], k) + (m - 0.5) * 24; b = lerp(C[2], A[2], k) + (m - 0.5) * 20;
        const ice = smooth(0.82, 0.93, Math.abs(y));                               // polar caps
        r = lerp(r, 235, ice); g = lerp(g, 242, ice); b = lerp(b, 250, ice);
      }
      const k4 = (j * W + i) * 4;
      px[k4] = Math.max(0, Math.min(255, r)); px[k4 + 1] = Math.max(0, Math.min(255, g)); px[k4 + 2] = Math.max(0, Math.min(255, b)); px[k4 + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}