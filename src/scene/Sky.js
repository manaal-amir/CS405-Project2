import * as THREE from 'three/webgpu';

/** Sky sphere (T3). It is re-centred on the camera every frame, so the camera can never fly out of it and the
 *  stars have no parallax (they are infinitely far). Radius 10000 < camera far plane 20000. It is drawn first
 *  (renderOrder -1000) with depth test/write off (see createSkyMaterial), so it never hides or z-fights anything. */
export class Sky {
  constructor(scene, material) {
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(10000, 64, 32), material);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1000;
    scene.add(this.mesh);
  }
  /** Call AFTER the camera has been moved for this frame. */
  follow(camera) { this.mesh.position.copy(camera.position); }
}