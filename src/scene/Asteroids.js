import * as THREE from 'three/webgpu';

export const FIELD = Object.freeze({
  count: 60,                       // spec: >= 30
  zStart: -160, zEnd: -2450,       // along the route (win sphere begins near z = -2550)
  spreadX: 48, spreadY: 30,        // lateral extent (a bit wider than the ship's bounds)
  minScale: 2, maxScale: 7,
  driftFraction: 0.4, driftSpeed: 5,
  seed: 405,                       // fixed seed -> same field after every restart (easy to test)
});

// Small deterministic RNG (mulberry32) so restarts rebuild the identical field.
function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Lumpy rock: an icosphere whose vertices are pushed in/out by a smooth function of
 *  their direction. The displacement depends only on position, so vertices shared by
 *  neighbouring triangles move identically and no cracks open. Returns the geometry
 *  and its largest vertex radius (for the bounding sphere). */
function makeRockGeometry() {
  const geo = new THREE.IcosahedronGeometry(1, 2);
  const pos = geo.attributes.position;
  let maxR = 0;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = 1 + 0.14 * Math.sin(3 * x + 1.3) * Math.sin(3 * y + 2.1)
                + 0.10 * Math.sin(5 * z + 0.7) * Math.cos(4 * x)
                + 0.05 * Math.sin(9 * (x + y + z));
    pos.setXYZ(i, x * r, y * r, z * r);
    maxR = Math.max(maxR, Math.hypot(x * r, y * r, z * r));
  }
  geo.computeVertexNormals();      // faceted look (non-indexed geometry), fine for rocks
  return { geo, baseRadius: maxR };
}

export class Asteroids {
  /** `material` = createAsteroidMaterial(tex): rock colour map (T1) + crater normal map (T4). Its base colour is white,
   *  so the per-instance colour (instanceColor) multiplies the texture: each asteroid gets its own tint
   *  from ONE draw call (instancing, technique 1). The geometry's built-in spherical UVs map the textures. */
  constructor(scene, material) {
    const { geo, baseRadius } = makeRockGeometry();
    this.baseRadius = baseRadius;
    const n = FIELD.count;
    this.mesh = new THREE.InstancedMesh(geo, material, n);
    this.mesh.frustumCulled = false; // instances move; the mesh's initial bounding sphere would go stale
    scene.add(this.mesh);

    this.count = n;
    this.pos = Array.from({ length: n }, () => new THREE.Vector3());
    this.vel = Array.from({ length: n }, () => new THREE.Vector3());
    this.quat = Array.from({ length: n }, () => new THREE.Quaternion());
    this.axis = Array.from({ length: n }, () => new THREE.Vector3());
    this.spin = new Float32Array(n);        // rad/s tumble rate
    this.scale = Array.from({ length: n }, () => new THREE.Vector3());
    this.radius = new Float32Array(n);      // bounding-sphere radius (world units)
    this.alive = new Uint8Array(n);
    this.colors = Array.from({ length: n }, () => new THREE.Color());   // per-instance tint (debris copies it)

    this._m = new THREE.Matrix4();
    this._dq = new THREE.Quaternion();
    this._color = new THREE.Color();
    this.reset();
  }

  reset() {
    const F = FIELD, rng = mulberry32(F.seed);
    for (let i = 0; i < this.count; i++) {
      // Stratified along z (one per slot, jittered) so the field is spread over the whole route.
      const z = F.zStart + ((i + rng()) / this.count) * (F.zEnd - F.zStart);
      // (rng+rng-1) is triangular: more asteroids near the flight line, fewer at the edges.
      this.pos[i].set((rng() + rng() - 1) * F.spreadX, (rng() + rng() - 1) * F.spreadY, z);

      // Size biased toward small (rng^2) with per-axis squash -> varied shapes (G3)
      const s = F.minScale + (F.maxScale - F.minScale) * rng() * rng();
      this.scale[i].set(s * (0.7 + 0.6 * rng()), s * (0.7 + 0.6 * rng()), s * (0.7 + 0.6 * rng()));
      this.radius[i] = this.baseRadius * Math.max(this.scale[i].x, this.scale[i].y, this.scale[i].z);

      // Tumbling: random axis + rate; random starting orientation
      this.axis[i].set(rng() - 0.5, rng() - 0.5, rng() - 0.5).normalize();
      this.spin[i] = (0.2 + rng() * 0.8) * (rng() < 0.5 ? -1 : 1);
      this.quat[i].setFromAxisAngle(this.axis[i], rng() * Math.PI * 2);

      // Drifting: ~40% move slowly sideways (and a little along z)
      if (rng() < F.driftFraction) {
        this.vel[i].set(rng() - 0.5, rng() - 0.5, (rng() - 0.5) * 0.4).normalize().multiplyScalar(F.driftSpeed * (0.3 + 0.7 * rng()));
      } else this.vel[i].set(0, 0, 0);

      // Per-instance colour: ~25% near-black "carbon" debris, the rest brownish-grey rock.
      // The number of rng() calls per branch is the same as before (2 for carbon, 4 otherwise), so the random stream
      // - and therefore every asteroid's position, size and drift - is unchanged. Only the colour mapping differs.
      const pick = rng();
      if (pick < 0.25) {                                         // carbon-fibre debris (same 25 % as before)
        this._color.setHSL(0, 0, 0.08 + 0.08 * rng());
      } else {
        const a = rng(), b = rng(), c = rng();
        if (pick < 0.33) {                                       // ~8 %: tyre debris in F1 compound colours
          if (a < 0.34) this._color.setHSL(0.0, 0.5 + 0.2 * b, 0.28 + 0.12 * c);        // soft  = red
          else if (a < 0.67) this._color.setHSL(0.13, 0.55 + 0.2 * b, 0.34 + 0.12 * c); // medium = yellow
          else this._color.setHSL(0.6, 0.06, 0.5 + 0.2 * c);                            // hard  = white
        } else {                                                 // floating rock (unchanged formula)
          this._color.setHSL(0.05 + 0.05 * a, 0.1 + 0.3 * b, 0.25 + 0.3 * c);
        }
      }
      this.mesh.setColorAt(i, this._color);
      this.colors[i].copy(this._color);

      this.alive[i] = 1;
      this._writeMatrix(i);
    }
    this.mesh.instanceColor.needsUpdate = true;
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  _writeMatrix(i) {
    this._m.compose(this.pos[i], this.quat[i], this.scale[i]);
    this.mesh.setMatrixAt(i, this._m);
  }

  update(dt) {
    for (let i = 0; i < this.count; i++) {
      if (!this.alive[i]) continue;
      this.pos[i].addScaledVector(this.vel[i], dt);               // drift:  x += v * dt
      this._dq.setFromAxisAngle(this.axis[i], this.spin[i] * dt); // tumble: rotate by w * dt
      this.quat[i].premultiply(this._dq).normalize();
      this._writeMatrix(i);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Remove asteroid i: stop simulating/colliding it and collapse its instance to zero scale. */
  destroy(i) {
    this.alive[i] = 0;
    this._m.makeScale(0, 0, 0);
    this.mesh.setMatrixAt(i, this._m);
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}