import * as THREE from 'three/webgpu';

// PHASE B PLACEHOLDER: a pool of expanding, fading additive spheres gives the required
// visible hit feedback (G4/G5). Phase D replaces this file's contents with the real
// particle system (explosions, exhaust, debris) for the "Particle effects" technique.
export class ExplosionFlashes {
  constructor(scene, poolSize = 24, life = 0.45) {
    this.life = life;
    const geo = new THREE.SphereGeometry(1, 16, 12);
    this.items = [];
    for (let i = 0; i < poolSize; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffaa33, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.visible = false;
      scene.add(mesh);
      this.items.push({ mesh, mat, age: 0, radius: 1, alive: false });
    }
  }

  spawn(position, radius, color) {
    const it = this.items.find((x) => !x.alive) ?? this.items[0]; // reuse the oldest slot if full
    it.alive = true; it.age = 0; it.radius = radius;
    it.mat.color.set(color);
    it.mesh.position.copy(position);
    it.mesh.visible = true;
  }

  update(dt) {
    for (const it of this.items) {
      if (!it.alive) continue;
      it.age += dt;
      const u = it.age / this.life;               // 0 -> 1 over the effect's life
      if (u >= 1) { it.alive = false; it.mesh.visible = false; continue; }
      it.mesh.scale.setScalar(it.radius * (0.6 + 1.2 * u)); // grows
      it.mat.opacity = 1 - u;                               // fades
    }
  }

  reset() { for (const it of this.items) { it.alive = false; it.mesh.visible = false; } }
}