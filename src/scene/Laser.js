import * as THREE from 'three/webgpu';
import { segmentSphere } from '../math/Collision.js';

export const LASER = Object.freeze({
  speed: 220,       // units/s (world space, along -Z)
  life: 3,          // seconds before a bolt expires (range ~660 units)
  cooldown: 0.25,   // seconds between shots = fire-rate limit (G4)
  poolSize: 16,
});

export class Laser {
  constructor(scene) {
    const geo = new THREE.BoxGeometry(0.15, 0.15, 3);
    // MeshBasicMaterial = unlit, so bolts always look bright (Phase D bloom will make them glow).
    const mat = new THREE.MeshBasicMaterial({ color: 0xff3b30 });
    this.bolts = [];
    for (let i = 0; i < LASER.poolSize; i++) {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.bolts.push({ mesh, alive: false, age: 0, prev: new THREE.Vector3() });
    }
    this.cool = 0;
    this._hit = new THREE.Vector3();
  }

  reset() {
    this.cool = 0;
    for (const b of this.bolts) { b.alive = false; b.mesh.visible = false; }
  }

  /** Try to shoot from `origin`. Fails while the cooldown runs or the pool is exhausted. */
  tryFire(origin) {
    if (this.cool > 0) return false;
    const b = this.bolts.find((x) => !x.alive);
    if (!b) return false;
    b.alive = true; b.age = 0;
    b.mesh.position.copy(origin);
    b.prev.copy(origin);
    b.mesh.visible = true;
    this.cool = LASER.cooldown;
    return true;
  }

  /** Move bolts by speed*dt and test the SEGMENT travelled this frame against every live
   *  asteroid's bounding sphere. onHit(index, hitPoint) is called for each hit. */
  update(dt, asteroids, onHit) {
    this.cool = Math.max(0, this.cool - dt);
    for (const b of this.bolts) {
      if (!b.alive) continue;
      b.prev.copy(b.mesh.position);
      b.mesh.position.z -= LASER.speed * dt;

      // Find the NEAREST asteroid along the segment (smallest t), so a bolt only kills one.
      let bestT = Infinity, bestI = -1;
      for (let i = 0; i < asteroids.count; i++) {
        if (!asteroids.alive[i]) continue;
        const t = segmentSphere(b.prev, b.mesh.position, asteroids.pos[i], asteroids.radius[i]);
        if (t >= 0 && t < bestT) { bestT = t; bestI = i; }
      }
      if (bestI >= 0) {
        this._hit.lerpVectors(b.prev, b.mesh.position, bestT);
        b.alive = false; b.mesh.visible = false;
        onHit(bestI, this._hit);
        continue;
      }
      b.age += dt;
      if (b.age > LASER.life) { b.alive = false; b.mesh.visible = false; }
    }
  }
}