import * as THREE from 'three/webgpu';

export const SHIP = Object.freeze({
  minSpeed: 20, maxSpeed: 40, startSpeed: 28,  // units/s. minSpeed > 0: the ship can never stop (G1)
  speedAccel: 12,                              // units/s^2 while W/S held
  steerAccel: 60, steerDamp: 3.0,              // lateral top speed ~ steerAccel/steerDamp = 20 u/s
  boundsX: 45, boundsY: 28,                    // the play "tube" around the route
  radius: 1.3,                                 // collision sphere
  lives: 3, invulnTime: 2.0, blinkHz: 4,       // G5
});

export class Ship {
  constructor(scene) {
    // PLACEHOLDER model; Phase C replaces it with the >=3-level scene graph (S1).
    this.group = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0xe10600, roughness: 0.4, metalness: 0.3 });
    const hull = new THREE.Mesh(new THREE.ConeGeometry(0.6, 3, 8), mat);
    hull.rotation.x = -Math.PI / 2;            // cone tip points to -Z (forward)
    this.group.add(hull);
    const wing = new THREE.Mesh(new THREE.BoxGeometry(3, 0.1, 0.8), mat);
    wing.position.z = 0.6;
    this.group.add(wing);
    scene.add(this.group);
    this.reset();
  }

  get position() { return this.group.position; }
  get radius() { return SHIP.radius; }
  get invulnerable() { return this.invulnLeft > 0; }

  reset() {
    this.group.position.set(0, 0, 0);
    this.group.rotation.set(0, 0, 0);
    this.group.visible = true;
    this.speed = SHIP.startSpeed;
    this.vx = 0; this.vy = 0;
    this.lives = SHIP.lives;
    this.invulnLeft = 0;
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

    // Cosmetic bank/pitch from lateral velocity
    this.group.rotation.z = -this.vx * 0.02;
    this.group.rotation.x = this.vy * 0.015;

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

  /** World position of the nose, where laser bolts spawn. */
  noseWorld(out) { return out.set(this.group.position.x, this.group.position.y, this.group.position.z - 2); }
}