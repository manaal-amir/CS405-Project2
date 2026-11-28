import * as THREE from 'three/webgpu';

// =============================================================================================
// PARTICLE SYSTEM (technique 3). Replaces the Phase B placeholder (expanding spheres).
//
//  - Simulation on the CPU in a fixed-size ring-buffer POOL (typed arrays, no allocation per particle).
//  - Every particle has: position, velocity, age/life, size over life, colour over life, drag, spin.
//  - Drawing is GPU-INSTANCED: one InstancedMesh per layer, one draw call per layer.
//      glow layer   : additive, camera-facing quads with a soft alpha sprite  (fireballs, flashes, exhaust)
//      spark layer  : additive, camera-facing quads with a flare alpha sprite (sparks)
//      debris layer : real lit 3D rock chunks, tumbling and shrinking away
//  - Billboards: each quad's rotation = the camera's rotation * a roll about the view axis, so it faces the camera.
//  - All motion uses dt (frame-rate independent): x += v dt, v *= exp(-drag dt), emission uses an accumulator.
//  - Additive blending: colour * alpha is ADDED to the screen, so "fading out" = scaling the colour toward black,
//    and overlapping particles brighten each other. Colours above 1.0 (HDR) are what the bloom pass picks up.
// =============================================================================================

/** Pure simulation pool (no Three.js, unit-tested). Slot i is live while alive[i] = 1. */
export class ParticlePool {
  constructor(capacity) {
    this.n = capacity; this.cursor = 0;
    const f = () => new Float32Array(capacity);
    this.alive = new Uint8Array(capacity);
    this.px = f(); this.py = f(); this.pz = f();
    this.vx = f(); this.vy = f(); this.vz = f();
    this.age = f(); this.life = f(); this.drag = f();
    this.s0 = f(); this.s1 = f();                        // size at birth / at death
    this.rot = f(); this.rv = f();                       // angle and angular velocity (rad, rad/s)
    this.ax = f(); this.ay = f(); this.az = f();         // spin axis (debris only)
    this.r0 = f(); this.g0 = f(); this.b0 = f();         // colour at birth
    this.r1 = f(); this.g1 = f(); this.b1 = f();         // colour at death
  }

  /** Ring buffer: when the pool is full the OLDEST slot is overwritten, so it never fails or allocates. */
  spawn(o) {
    const i = this.cursor; this.cursor = (this.cursor + 1) % this.n;
    this.alive[i] = 1; this.age[i] = 0;
    this.px[i] = o.x; this.py[i] = o.y; this.pz[i] = o.z;
    this.vx[i] = o.vx ?? 0; this.vy[i] = o.vy ?? 0; this.vz[i] = o.vz ?? 0;
    this.life[i] = o.life; this.drag[i] = o.drag ?? 0;
    this.s0[i] = o.s0 ?? 1; this.s1[i] = o.s1 ?? o.s0 ?? 1;
    this.rot[i] = o.rot ?? 0; this.rv[i] = o.rv ?? 0;
    this.ax[i] = o.ax ?? 0; this.ay[i] = o.ay ?? 1; this.az[i] = o.az ?? 0;
    this.r0[i] = o.r0 ?? 1; this.g0[i] = o.g0 ?? 1; this.b0[i] = o.b0 ?? 1;
    this.r1[i] = o.r1 ?? 0; this.g1[i] = o.g1 ?? 0; this.b1[i] = o.b1 ?? 0;
    return i;
  }

  /** Advance every live particle by dt seconds. */
  update(dt) {
    if (dt <= 0) return;
    for (let i = 0; i < this.n; i++) {
      if (!this.alive[i]) continue;
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) { this.alive[i] = 0; continue; }
      const k = Math.exp(-this.drag[i] * dt);            // drag as exp(-c dt): same result at any frame rate
      this.vx[i] *= k; this.vy[i] *= k; this.vz[i] *= k;
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      this.rot[i] += this.rv[i] * dt;
    }
  }

  clear() { this.alive.fill(0); this.cursor = 0; }
  get liveCount() { let c = 0; for (let i = 0; i < this.n; i++) c += this.alive[i]; return c; }
}

/** "Emit `rate` particles per second" with any dt: the fractional remainder carries over to the next frame. */
export class RateAccumulator {
  constructor() { this.acc = 0; }
  add(rate, dt) { this.acc += rate * dt; const n = Math.floor(this.acc); this.acc -= n; return n; }
  reset() { this.acc = 0; }
}

/** Brightness over a particle's life t in [0,1]: quick fade-in (no popping) and a smooth quadratic fade-out. */
export const fadeEnvelope = (t) => Math.min(1, t * 12) * (1 - t) * (1 - t);

const lerp = (a, b, t) => a + (b - a) * t;
const rnd = (a, b) => a + Math.random() * (b - a);
function randUnit(out) {
  const z = rnd(-1, 1), a = rnd(0, Math.PI * 2), s = Math.sqrt(1 - z * z);
  out.x = s * Math.cos(a); out.y = z; out.z = s * Math.sin(a);
  return out;
}

// ---- GPU side ------------------------------------------------------------------------------
const _q = new THREE.Quaternion(), _qr = new THREE.Quaternion(), _m = new THREE.Matrix4();
const _p = new THREE.Vector3(), _s = new THREE.Vector3(), _c = new THREE.Color(), _axis = new THREE.Vector3();
const _Z = new THREE.Vector3(0, 0, 1);
const _zero = new THREE.Matrix4().makeScale(0, 0, 0);

class BillboardLayer {
  constructor(scene, capacity, map) {
    this.pool = new ParticlePool(capacity);
    const mat = new THREE.MeshBasicMaterial({
      map, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false,
    });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), mat, capacity);
    this.mesh.frustumCulled = false;                       // instances move around; the initial bounds would go stale
    for (let i = 0; i < capacity; i++) { this.mesh.setMatrixAt(i, _zero); this.mesh.setColorAt(i, _c.setRGB(0, 0, 0)); }
    scene.add(this.mesh);
  }

  /** Write every instance's matrix (position, camera-facing rotation, size) and colour (fade applied). */
  sync(camQuat) {
    const P = this.pool;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) { this.mesh.setMatrixAt(i, _zero); continue; }
      const t = P.age[i] / P.life[i], size = lerp(P.s0[i], P.s1[i], t), env = fadeEnvelope(t);
      this.mesh.setColorAt(i, _c.setRGB(lerp(P.r0[i], P.r1[i], t) * env, lerp(P.g0[i], P.g1[i], t) * env, lerp(P.b0[i], P.b1[i], t) * env));
      _qr.setFromAxisAngle(_Z, P.rot[i]);
      _q.copy(camQuat).multiply(_qr);                      // face the camera, then roll about the view axis
      this.mesh.setMatrixAt(i, _m.compose(_p.set(P.px[i], P.py[i], P.pz[i]), _q, _s.set(size, size, 1)));
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
  reset() { this.pool.clear(); }
}

class DebrisLayer {
  constructor(scene, capacity, material) {
    this.pool = new ParticlePool(capacity);
    this.mesh = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 0), material, capacity);
    this.mesh.frustumCulled = false;
    for (let i = 0; i < capacity; i++) { this.mesh.setMatrixAt(i, _zero); this.mesh.setColorAt(i, _c.setRGB(1, 1, 1)); }
    scene.add(this.mesh);
  }
  sync() {
    const P = this.pool;
    for (let i = 0; i < P.n; i++) {
      if (!P.alive[i]) { this.mesh.setMatrixAt(i, _zero); continue; }
      const t = P.age[i] / P.life[i];
      const size = P.s0[i] * (t < 0.7 ? 1 : (1 - t) / 0.3);      // shrink away over the last 30 % of life
      _q.setFromAxisAngle(_axis.set(P.ax[i], P.ay[i], P.az[i]), P.rot[i]);   // tumble about its own axis
      this.mesh.setMatrixAt(i, _m.compose(_p.set(P.px[i], P.py[i], P.pz[i]), _q, _s.set(size, size, size)));
      this.mesh.setColorAt(i, _c.setRGB(P.r0[i], P.g0[i], P.b0[i]));        // tint (the asteroid's own colour)
    }
    this.mesh.instanceMatrix.needsUpdate = true;
    this.mesh.instanceColor.needsUpdate = true;
  }
  reset() { this.pool.clear(); }
}

// ---- Public facade ---------------------------------------------------------------------------
export class ParticleSystem {
  /** tex.glow / tex.spark: alpha sprites (T6). debrisMaterial: lit material for the 3D chunks. */
  constructor(scene, tex, debrisMaterial) {
    this.glow = new BillboardLayer(scene, 900, tex.glow);
    this.spark = new BillboardLayer(scene, 600, tex.spark);
    this.debris = new DebrisLayer(scene, 160, debrisMaterial);
    this._exhaust = new RateAccumulator();
    this._dir = new THREE.Vector3();
  }

  reset() { this.glow.reset(); this.spark.reset(); this.debris.reset(); this._exhaust.reset(); }

  /** Simulation step. dt = GAME dt, so everything freezes while paused / in God mode. */
  update(dt) { this.glow.pool.update(dt); this.spark.pool.update(dt); this.debris.pool.update(dt); }

  /** Write instance data. Call EVERY frame after the camera moved (even when paused), so billboards keep facing it. */
  syncToCamera(camera) { this.glow.sync(camera.quaternion); this.spark.sync(camera.quaternion); this.debris.sync(); }

  /** Explosion at `pos`. kind 'rock' = laser kill, 'hit' = asteroid hit the ship (bigger, redder). tint = asteroid colour. */
  explosion(pos, radius, kind = 'rock', tint = null) {
    const hit = kind === 'hit', d = this._dir;
    const G = this.glow.pool, S = this.spark.pool, D = this.debris.pool;

    // 1. flash: one big, short white-hot sprite
    G.spawn({ x: pos.x, y: pos.y, z: pos.z, life: 0.22, s0: radius * 1.2, s1: radius * 3.5, drag: 0,
              r0: 3, g0: 2.4, b0: 1.6, r1: 2, g1: 0.8, b1: 0.2 });

    // 2. fireball: soft glow sprites flying outward, growing, cooling from yellow to dark red
    const nFire = Math.round(Math.min(34, 12 + radius * 2.5));
    for (let i = 0; i < nFire; i++) {
      randUnit(d);
      const sp = radius * rnd(1.5, 5) * (hit ? 1.3 : 1);
      G.spawn({ x: pos.x + d.x * radius * 0.2, y: pos.y + d.y * radius * 0.2, z: pos.z + d.z * radius * 0.2,
                vx: d.x * sp, vy: d.y * sp, vz: d.z * sp, drag: 2.2, life: rnd(0.5, 1.0),
                s0: radius * rnd(0.5, 0.9), s1: radius * rnd(1.4, 2.2), rot: rnd(0, 6.28), rv: rnd(-2, 2),
                r0: 1.6, g0: hit ? 0.55 : 0.9, b0: hit ? 0.25 : 0.35, r1: 0.5, g1: 0.05, b1: 0.0 });
    }

    // 3. sparks: small, fast, bright, short-lived
    const nSpark = hit ? 40 : 28;
    for (let i = 0; i < nSpark; i++) {
      randUnit(d);
      const sp = radius * rnd(4, 12) + 10;
      S.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp, drag: 1.2, life: rnd(0.35, 0.9),
                s0: rnd(0.5, 1.0) * (0.5 + radius * 0.12), s1: 0.1, rot: rnd(0, 6.28),
                r0: 3.5, g0: 2.8, b0: 1.5, r1: 1.2, g1: 0.2, b1: 0.05 });
    }

    // 4. debris: lit rock chunks that tumble and shrink away (a ship hit just throws fewer, hotter ones)
    const nDeb = Math.round(Math.min(14, 7 + radius)) - (hit ? 3 : 0);
    for (let i = 0; i < nDeb; i++) {
      randUnit(d);
      const sp = radius * rnd(1, 3.5), ax = randUnit(this._dir.clone());
      D.spawn({ x: pos.x, y: pos.y, z: pos.z, vx: d.x * sp, vy: d.y * sp, vz: d.z * sp, drag: 0.3, life: rnd(1.4, 2.6),
                s0: radius * rnd(0.12, 0.3), rot: rnd(0, 6.28), rv: rnd(2, 8), ax: ax.x, ay: ax.y, az: ax.z,
                r0: tint ? tint.r : 0.5, g0: tint ? tint.g : 0.5, b0: tint ? tint.b : 0.5 });
    }
  }

  /** Engine exhaust trail. Particles are born at the nozzle with the ship's velocity plus a backward kick, then drag
   *  slows them to a stop in WORLD space, so they stay behind the ship as it flies on and form a trail.
   *  Emission rate follows throttle (70..150 per second); the accumulator keeps the rate frame-rate independent. */
  emitExhaust(nozzle, shipVel, dt, throttle) {
    const n = this._exhaust.add(70 + 80 * throttle, dt), G = this.glow.pool, S = this.spark.pool;
    for (let k = 0; k < n; k++) {
      const f = Math.random() * dt;                                         // spread births over the frame (no clumps)
      G.spawn({ x: nozzle.x - shipVel.x * f + rnd(-0.12, 0.12), y: nozzle.y - shipVel.y * f + rnd(-0.12, 0.12), z: nozzle.z - shipVel.z * f,
                vx: shipVel.x * 0.6 + rnd(-1.2, 1.2), vy: shipVel.y * 0.6 + rnd(-1.2, 1.2), vz: shipVel.z + 18 + rnd(-2, 2),
                drag: 1.6, life: rnd(0.45, 0.8), s0: rnd(0.4, 0.6), s1: rnd(1.1, 1.7), rot: rnd(0, 6.28), rv: rnd(-1, 1),
                r0: 1.5, g0: 0.85, b0: 0.3, r1: 0.3, g1: 0.06, b1: 0.01 });
      if (Math.random() < 0.12) {                                           // the odd bright spark
        S.spawn({ x: nozzle.x, y: nozzle.y, z: nozzle.z, vx: shipVel.x * 0.6 + rnd(-4, 4), vy: shipVel.y * 0.6 + rnd(-4, 4), vz: shipVel.z + rnd(14, 30),
                  drag: 1.0, life: rnd(0.3, 0.6), s0: rnd(0.25, 0.45), s1: 0.08, rot: rnd(0, 6.28),
                  r0: 3, g0: 2.2, b0: 1.1, r1: 1, g1: 0.2, b1: 0.05 });
      }
    }
  }
}