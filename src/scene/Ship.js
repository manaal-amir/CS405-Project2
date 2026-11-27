import * as THREE from 'three/webgpu';

export const SHIP = Object.freeze({
  minSpeed: 20, maxSpeed: 40, startSpeed: 28,  // units/s. minSpeed > 0: the ship can never stop (G1)
  speedAccel: 12,                              // units/s^2 while W/S held
  steerAccel: 60, steerDamp: 3.0,              // lateral top speed ~ steerAccel/steerDamp = 20 u/s
  boundsX: 45, boundsY: 28,                    // the play "tube" around the route
  radius: 1.3,                                 // collision sphere
  lives: 3, invulnTime: 2.0, blinkHz: 4,       // G5
});

// Where the cockpit camera sits, in the SHIP-LOCAL frame (forward = -Z, up = +Y).
export const COCKPIT_LOCAL = new THREE.Vector3(0, 0.8, 0.3);

/**
 * Scene graph (S1). Depth counted from the root:
 *   group (1, root: translation ONLY - the "ship frame" the cameras use)
 *    └ body (2, bank/pitch tilt node)
 *       └ hull (3)
 *          ├ nose (4) └ frontWing (5) └ flap (6)   <- ANIMATED: tilts with vertical speed
 *          ├ engine (4) └ flame (5)                 <- ANIMATED: flickers, length follows speed
 *          ├ rearWing (4) └ endplates (5)
 *          └ canopy (4)
 * Because the ship never yaws and the tilt lives on `body`, the root's local frame is just a translation,
 * which keeps camera maths simple (cameras do not roll with the bank).
 */
export class Ship {
  constructor(scene) {
    this.group = new THREE.Group();
    this.body = new THREE.Group();
    this.group.add(this.body);

    const red = new THREE.MeshStandardMaterial({ color: 0xe10600, roughness: 0.35, metalness: 0.3 });
    const carbon = new THREE.MeshStandardMaterial({ color: 0x1b1b1f, roughness: 0.5, metalness: 0.4 });
    const metal = new THREE.MeshStandardMaterial({ color: 0x59606a, roughness: 0.4, metalness: 0.8 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x0b2233, roughness: 0.1, metalness: 0.8 });
    const flameMat = new THREE.MeshBasicMaterial({ color: 0xff8a1f }); // unlit: always glows (T6/bloom later)

    // Geometries are pre-rotated/translated so each mesh stays UNROTATED and its child offsets are in ship axes.
    const hullGeo = new THREE.CapsuleGeometry(0.4, 1.8, 4, 12); hullGeo.rotateX(Math.PI / 2); // length 2.6 along Z
    this.hull = new THREE.Mesh(hullGeo, red);
    this.body.add(this.hull);

    const noseGeo = new THREE.ConeGeometry(0.28, 1.3, 12); noseGeo.rotateX(-Math.PI / 2); noseGeo.translate(0, 0, -0.65); // base at origin, tip at z=-1.3
    this.nose = new THREE.Mesh(noseGeo, red);
    this.nose.position.set(0, 0, -1.3);                       // front end of the hull
    this.hull.add(this.nose);

    this.frontWing = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.05, 0.7), carbon);
    this.frontWing.position.set(0, -0.2, -0.85);
    this.nose.add(this.frontWing);

    const flapGeo = new THREE.BoxGeometry(3.2, 0.04, 0.25); flapGeo.translate(0, 0, 0.125); // pivot = leading edge
    this.flap = new THREE.Mesh(flapGeo, red);
    this.flap.position.set(0, 0.02, 0.35);                    // trailing edge of the wing
    this.frontWing.add(this.flap);

    const engGeo = new THREE.CylinderGeometry(0.32, 0.38, 0.8, 16); engGeo.rotateX(Math.PI / 2);
    this.engine = new THREE.Mesh(engGeo, metal);
    this.engine.position.set(0, 0, 1.55);
    this.hull.add(this.engine);

    const flameGeo = new THREE.ConeGeometry(0.26, 1.4, 12); flameGeo.rotateX(Math.PI / 2); flameGeo.translate(0, 0, 0.7); // base at origin, tip +Z
    this.flame = new THREE.Mesh(flameGeo, flameMat);
    this.flame.position.set(0, 0, 0.4);                       // rear face of the engine
    this.engine.add(this.flame);

    this.rearWing = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.06, 0.55), carbon);
    this.rearWing.position.set(0, 0.55, 1.35);
    this.hull.add(this.rearWing);
    for (const sx of [-1.1, 1.1]) {
      const plate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.45, 0.6), carbon);
      plate.position.set(sx, -0.2, 0);
      this.rearWing.add(plate);
    }

    this.canopy = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 12), glass);
    this.canopy.scale.set(1, 0.8, 1.6);
    this.canopy.position.set(0, 0.3, -0.2);
    this.hull.add(this.canopy);

    this._vel = new THREE.Vector3();
    scene.add(this.group);
    this.reset();
  }

  get position() { return this.group.position; }
  get radius() { return SHIP.radius; }
  get invulnerable() { return this.invulnLeft > 0; }
  /** World velocity (units/s). The cameras need this to build C1-continuous curves. */
  get velocity() { return this._vel.set(this.vx, this.vy, -this.speed); }

  /** Number of levels in the scene graph, counting the root as level 1 (S1 needs >= 3). */
  sceneGraphDepth() {
    const depth = (o) => 1 + Math.max(0, ...o.children.map(depth));
    return depth(this.group);
  }

  reset() {
    this.group.position.set(0, 0, 0);
    this.body.rotation.set(0, 0, 0);
    this.group.visible = true;
    this.speed = SHIP.startSpeed;
    this.vx = 0; this.vy = 0;
    this.lives = SHIP.lives;
    this.invulnLeft = 0;
    this.time = 0;
    this.flame.scale.set(1, 1, 1);
    this.flap.rotation.set(0, 0, 0);
  }

  /** Called every game frame with the game dt (never when paused). */
  update(dt, input) {
    const s = SHIP, p = this.group.position;
    const dx = (input.isDown('ArrowRight') || input.isDown('KeyD') ? 1 : 0) -
               (input.isDown('ArrowLeft')  || input.isDown('KeyA') ? 1 : 0);
    const dy = (input.isDown('ArrowUp') ? 1 : 0) - (input.isDown('ArrowDown') ? 1 : 0);
    const ds = (input.isDown('KeyW') ? 1 : 0) - (input.isDown('KeyS') ? 1 : 0);

    // Speed: clamped to [min, max]
    this.speed = Math.min(s.maxSpeed, Math.max(s.minSpeed, this.speed + ds * s.speedAccel * dt));

    // Steering: acceleration + exponential damping. exp(-k dt) makes the damping
    // frame-rate independent (a fixed "vx *= 0.95" per frame would not be).
    this.vx += dx * s.steerAccel * dt;
    this.vy += dy * s.steerAccel * dt;
    const damp = Math.exp(-s.steerDamp * dt);
    this.vx *= damp; this.vy *= damp;

    p.x += this.vx * dt; p.y += this.vy * dt;
    if (Math.abs(p.x) > s.boundsX) { p.x = Math.sign(p.x) * s.boundsX; this.vx = 0; }
    if (Math.abs(p.y) > s.boundsY) { p.y = Math.sign(p.y) * s.boundsY; this.vy = 0; }

    p.z -= this.speed * dt;                    // continuous forward motion (G1)

    // Cosmetic bank/pitch on the body node (NOT the root, so the ship frame stays a pure translation)
    this.body.rotation.z = -this.vx * 0.02;
    this.body.rotation.x = this.vy * 0.015;

    // --- Animated parts (S1). `time` only advances with game dt, so they freeze on pause.
    this.time += dt;
    const throttle = (this.speed - s.minSpeed) / (s.maxSpeed - s.minSpeed);        // 0..1
    const flicker = 0.85 + 0.25 * Math.sin(this.time * 45) + 0.1 * Math.sin(this.time * 23.7);
    this.flame.scale.set(1, 1, flicker * (0.6 + 0.8 * throttle));                  // flame length ~ speed
    this.flap.rotation.x = Math.max(-0.5, Math.min(0.5, -this.vy * 0.03));         // wing flap follows climb/dive

    // Invulnerability timer + blinking (G5). Because dt = 0 while paused, the timer freezes too.
    if (this.invulnLeft > 0) {
      this.invulnLeft = Math.max(0, this.invulnLeft - dt);
      // visible/hidden toggles 2*blinkHz times per second
      this.group.visible = this.invulnLeft === 0 || Math.floor(this.invulnLeft * s.blinkHz * 2) % 2 === 0;
    } else {
      this.group.visible = true;
    }
  }

  /** Ship was hit by an asteroid: lose a life, start the 2 s invulnerability window. */
  hit() { this.lives -= 1; this.invulnLeft = SHIP.invulnTime; }

  /** World position just in front of the nose tip, where laser bolts spawn. */
  noseWorld(out) { return out.set(this.group.position.x, this.group.position.y, this.group.position.z - 2.6); }
}