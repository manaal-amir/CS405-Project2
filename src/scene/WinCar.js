import * as THREE from 'three/webgpu';
import { CIRCUIT } from '../assets/proceduralTextures.js';
import { PLANET } from './Planet.js';

// =============================================================================================
// WIN SEQUENCE (presentation only). When the game enters WIN, the spaceship transforms into an F1 car that drives
// down to Istanbul Park. It adds NO gameplay: the real ship, the asteroids, the score and the cameras are untouched.
// The real ship is only hidden/shown; the car is a separate model. The planet is turned (its mesh rotation) so that
// the circuit faces the ship. If anything here throws, the runner calls abort() and the plain win screen remains.
//
// Timeline (seconds after WIN):
//   0.0 - 2.0   the planet turns Istanbul Park toward the ship
//   0.4 - 1.5   charge: the ship spins up and swells while a flash grows
//   1.5         swap: ship hidden, F1 car appears with a flash
//   1.5 - 2.6   the car pops to size, wheels spinning
//   2.6 - 7.0   the car drives down onto the circuit; exhaust trail; wheels slow as it lands
// =============================================================================================
export const WIN = Object.freeze({ turn: 2.0, chargeStart: 0.4, swap: 1.5, driveStart: 2.6, driveEnd: 7.0 });

// ---- pure helpers (unit-tested in Node) ------------------------------------------------------
export const clamp01 = (x) => (x < 0 ? 0 : x > 1 ? 1 : x);
export const lerp = (a, b, t) => a + (b - a) * t;
export const easeInOut = (t) => { t = clamp01(t); return t * t * (3 - 2 * t); };
/** Overshooting ease: 0 -> 1 with a small bounce past 1 (the "pop" of the car appearing). */
export const easeOutBack = (t) => { t = clamp01(t); const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); };
/** Wrap an angle to (-PI, PI]. */
export function wrapAngle(a) { a = (a + Math.PI) % (Math.PI * 2); if (a < 0) a += Math.PI * 2; return a - Math.PI; }

/** Object-space direction of the circuit centre on the planet: the inverse of sphUV (u = atan2(x,z)/2PI + 0.5, v = asin(y)/PI + 0.5). */
export function circuitDirection(out = { x: 0, y: 0, z: 0 }) {
  const lon = (CIRCUIT.u - 0.5) * Math.PI * 2, lat = (CIRCUIT.v - 0.5) * Math.PI, c = Math.cos(lat);
  out.x = c * Math.sin(lon); out.y = Math.sin(lat); out.z = c * Math.cos(lon);
  return out;
}
/** Rotation about Y (three.js convention) that turns the circuit toward `target`, reached by the SHORTEST turn from
 *  `currentYaw`. Rotating (x,z) by yaw adds yaw to its azimuth atan2(x,z), so yaw = azimuth(target) - azimuth(circuit). */
export function yawToFace(circuitDir, planetPos, targetPos, currentYaw) {
  const aC = Math.atan2(circuitDir.x, circuitDir.z);
  const aS = Math.atan2(targetPos.x - planetPos.x, targetPos.z - planetPos.z);
  return currentYaw + wrapAngle(aS - aC - currentYaw);
}

// ---- model ----------------------------------------------------------------------------------
function buildCar(mats) {
  const root = new THREE.Group(), model = new THREE.Group();
  model.rotation.y = Math.PI;                       // the model is built facing -Z; root.lookAt() points +Z at its target
  root.add(model);
  const red = mats.hull, carbon = mats.carbon;
  const rubber = new THREE.MeshStandardMaterial({ color: 0x141414, roughness: 0.9, metalness: 0 });
  const rim = new THREE.MeshStandardMaterial({ color: 0xb8bcc4, roughness: 0.3, metalness: 0.9 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xffd400, roughness: 0.4, metalness: 0 });
  const add = (parent, geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); parent.add(m); return m; };

  const tubGeo = new THREE.CapsuleGeometry(0.28, 2.0, 4, 12); tubGeo.rotateX(Math.PI / 2);
  add(model, tubGeo, red, 0, 0.45, 0.1);
  const noseGeo = new THREE.ConeGeometry(0.2, 1.2, 12); noseGeo.rotateX(-Math.PI / 2); noseGeo.translate(0, 0, -0.6);
  add(model, noseGeo, red, 0, 0.42, -1.2);
  add(model, new THREE.BoxGeometry(2.0, 0.05, 0.5), carbon, 0, 0.18, -1.9);                     // front wing
  for (const sx of [-1, 1]) add(model, new THREE.BoxGeometry(0.05, 0.22, 0.5), carbon, sx * 1.0, 0.27, -1.9);
  for (const sx of [-1, 1]) add(model, new THREE.BoxGeometry(0.5, 0.35, 1.2), red, sx * 0.45, 0.45, 0.35);   // sidepods
  add(model, new THREE.BoxGeometry(0.35, 0.4, 1.0), red, 0, 0.75, 0.9);                          // engine cover
  add(model, new THREE.BoxGeometry(1.7, 0.05, 0.4), carbon, 0, 1.0, 1.85);                        // rear wing
  for (const sx of [-1, 1]) {
    add(model, new THREE.BoxGeometry(0.05, 0.55, 0.3), carbon, sx * 0.3, 0.72, 1.8);
    add(model, new THREE.BoxGeometry(0.05, 0.35, 0.5), carbon, sx * 0.85, 0.95, 1.85);
  }
  const haloGeo = new THREE.TorusGeometry(0.26, 0.022, 8, 20, Math.PI); haloGeo.rotateY(Math.PI / 2);
  add(model, haloGeo, carbon, 0, 0.62, -0.05);                                                    // halo
  add(model, new THREE.SphereGeometry(0.14, 16, 12), yellow, 0, 0.7, 0.0);                        // helmet

  const wheels = [];
  const wheel = (x, y, z, r, w) => {                                                              // rotation.x = rolling
    const g = new THREE.CylinderGeometry(r, r, w, 20); g.rotateZ(Math.PI / 2);
    const m = add(model, g, rubber, x, y, z);
    const rg = new THREE.CylinderGeometry(r * 0.55, r * 0.55, w * 1.02, 16); rg.rotateZ(Math.PI / 2);
    m.add(new THREE.Mesh(rg, rim));
    for (let i = 0; i < 5; i++) {                            // 5 bars = 10 spokes, so the rolling is visible
      const sp = new THREE.Mesh(new THREE.BoxGeometry(w * 1.05, r * 0.1, r * 1.05), rim);
      sp.rotation.x = (i * Math.PI) / 5;
      m.add(sp);
    }
    wheels.push({ mesh: m, r });
  };
  wheel(-0.95, 0.42, -1.25, 0.42, 0.38); wheel(0.95, 0.42, -1.25, 0.42, 0.38);                    // front
  wheel(-0.98, 0.46, 1.25, 0.46, 0.5); wheel(0.98, 0.46, 1.25, 0.46, 0.5);                        // rear
  return { root, wheels };
}

export class WinCar {
  /** mats = createShipMaterials(tex): the car reuses the ship's livery and carbon materials. */
  constructor(scene, mats, tex, camera) {
    this.camera = camera;
    const { root, wheels } = buildCar(mats);
    this.car = root; this.wheels = wheels;
    this.car.visible = false;
    scene.add(this.car);

    this.flash = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({
      map: tex.glow, color: new THREE.Color(0, 0, 0), transparent: true, blending: THREE.AdditiveBlending,
      depthWrite: false, toneMapped: false }));
    this.flash.visible = false;
    scene.add(this.flash);

    this.active = false;
    this._v = new THREE.Vector3(); this._prev = new THREE.Vector3(); this._nozzle = new THREE.Vector3();
    this._cdir = { x: 0, y: 0, z: 0 };
    this.start0 = new THREE.Vector3(); this.land = new THREE.Vector3(); this.aim = new THREE.Vector3();
  }

  /** Begin the sequence (called when the game enters WIN). */
  start(ship, planet, particles) {
    this.ship = ship; this.planet = planet; this.particles = particles;
    this.t = 0; this.swapped = false; this.active = true;
    this.start0.copy(ship.position);
    ship.group.visible = true;                               // the blink state at the moment of winning must not hide it
    this.yaw0 = planet.mesh.rotation.y;
    circuitDirection(this._cdir);
    this.yaw1 = yawToFace(this._cdir, planet.position, ship.position, this.yaw0);
    // landing point: the circuit centre on the planet after the planet has turned, plus a little height for the wheels
    const c = this._cdir, cs = Math.cos(this.yaw1), sn = Math.sin(this.yaw1);
    const dir = new THREE.Vector3(c.x * cs + c.z * sn, c.y, -c.x * sn + c.z * cs);   // rotate about Y by yaw1
    this.land.copy(planet.position).addScaledVector(dir, PLANET.radius + 0.9);
    this._prev.copy(ship.position);
    // aim far along the line start -> landing, so the heading stays stable even as the car reaches the landing point
    this.aim.copy(this.land).sub(this.start0).normalize().multiplyScalar(60).add(this.land);
  }

  /** dt = REAL frame time (the game clock is stopped in WIN). */
  update(dt) {
    if (!this.active) return;
    this.t += dt;
    const t = this.t, ship = this.ship;

    // 1. the planet turns Istanbul Park toward the ship
    this.planet.mesh.rotation.y = lerp(this.yaw0, this.yaw1, easeInOut(t / WIN.turn));

    // 2. charge: the real ship spins up and swells, a flash grows behind it
    let flashA = 0, flashS = 1;
    if (t < WIN.swap) {
      const c = clamp01((t - WIN.chargeStart) / (WIN.swap - WIN.chargeStart));
      ship.body.rotation.z = c * c * Math.PI * 4;
      ship.group.scale.setScalar(1 + 0.35 * c);
      flashA = c * c; flashS = 2 + 8 * c * c;
      this.flash.position.copy(this.start0);
    } else if (!this.swapped) {
      this.swapped = true;                                    // 3. swap: ship -> F1 car
      ship.group.visible = false;
      this.car.visible = true;
      this.car.position.copy(this.start0); this._prev.copy(this.start0);
    }

    // 4. the car
    if (this.swapped) {
      const s = t - WIN.swap;
      flashA = Math.max(0, 1 - s / 0.5); flashS = 10 + 14 * clamp01(s / 0.5);   // flash peaks at the swap, then fades
      const pop = 0.4 + 0.6 * easeOutBack(s / 1.1);
      const k = easeInOut((t - WIN.driveStart) / (WIN.driveEnd - WIN.driveStart));   // 0 -> 1 while driving down
      this.car.position.lerpVectors(this.start0, this.land, k);
      this.car.position.y += Math.sin(Math.PI * k) * 6;      // a gentle arc, so it "lands" rather than slides
      this.car.scale.setScalar(pop * (1 + 0.2 * k));
      this.car.lookAt(this.aim);

      // wheels roll in proportion to the speed actually travelled (angle = distance / radius), scaled by a cosmetic factor
      // so they do not strobe at 60 fps; they keep a minimum spin until the car has landed
      if (dt > 0) {
        const speed = this.car.position.distanceTo(this._prev) / dt;
        for (const w of this.wheels) w.mesh.rotation.x -= (Math.max(speed, k < 1 ? 8 : 0) / w.r) * dt * 0.35;
        if (t > WIN.driveStart && k < 1) {                   // exhaust trail while driving
          this._v.copy(this.car.position).sub(this._prev).divideScalar(dt);
          this._nozzle.copy(this.car.position).addScaledVector(this._v, -0.02);
          this.particles.emitExhaust(this._nozzle, this._v, dt, 0.8);
        }
        this._prev.copy(this.car.position);
      }
      this.flash.position.copy(this.start0);
    }

    this.particles.update(dt);                                // let the exhaust (and any leftover explosion) animate
    this.flash.visible = flashA > 0.01;
    if (this.flash.visible) {
      this.flash.material.color.setRGB(3 * flashA, 2.2 * flashA, 1.4 * flashA);   // HDR: blooms
      this.flash.scale.setScalar(flashS);
      this.flash.quaternion.copy(this.camera.quaternion);    // billboard
    }
  }

  /** Stop and restore the plain ship (used on restart and if the sequence ever fails). */
  abort() {
    this.active = false;
    this.car.visible = false; this.flash.visible = false;
    if (this.ship) { this.ship.group.visible = true; this.ship.group.scale.setScalar(1); this.ship.body.rotation.set(0, 0, 0); }
  }
  reset() { this.abort(); this.swapped = false; this.t = 0; }
}