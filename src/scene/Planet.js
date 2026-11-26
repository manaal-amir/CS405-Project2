import * as THREE from 'three/webgpu';

// Run length: travel = |PLANET.z| - radius*winFactor = 3000 - 450 = 2550 units.
// Ship speed is 20..40 u/s  ->  64 s (max speed) .. 128 s (min speed): inside 60-180 s (G2).
export const PLANET = Object.freeze({ radius: 300, z: -3000, winFactor: 1.5, spinRate: 0.02 });

export class Planet {
  constructor(scene) {
    // PLACEHOLDER material. Phase D: equirectangular texture + TSL spherical mapping (T2),
    // day/night terminator (S3).
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(PLANET.radius, 64, 32),
      new THREE.MeshStandardMaterial({ color: 0x335577, roughness: 0.9 })
    );
    this.mesh.position.set(0, 0, PLANET.z);
    scene.add(this.mesh);
  }

  get position() { return this.mesh.position; }
  /** Win when the ship is inside this sphere around the planet centre (1.5 x radius). */
  get winRadius() { return PLANET.radius * PLANET.winFactor; }

  update(dt) { this.mesh.rotation.y += PLANET.spinRate * dt; }
  reset() { this.mesh.rotation.set(0, 0, 0); }
}