import { Vector3 } from 'three/webgpu';
import { CubicBezier, makeC1Curve } from '../math/Bezier.js';
import { ChaseCam, CHASE } from './ChaseCam.js';
import { COCKPIT_LOCAL } from '../scene/Ship.js';

export const COCKPIT = Object.freeze({
  posLocal: COCKPIT_LOCAL,                 // camera position in the ship frame
  lookLocal: new Vector3(0, 0.3, -50),     // look-at point in the ship frame (far ahead)
  transitionT: 0.9,                        // seconds
});

const ZERO = new Vector3();

/** Second view (S2c): chase <-> cockpit, switched with V.
 *  The transition curves are defined in the SHIP-LOCAL frame: local point = world - ship position.
 *  Their end points (cockpit or chase rest pose) therefore travel with the ship. Rebuilding the curve
 *  mid-flight (V pressed during a transition) uses the C1 rule with the camera's velocity RELATIVE to
 *  the ship:  P1 = P0 + (v_camera - v_ship) * T/3  (the ship's own motion is carried by the frame). */
export class ViewSwitch {
  constructor() {
    this.chase = new ChaseCam();
    this.pos = new Vector3(); this.look = new Vector3();
    this.posVel = new Vector3(); this.lookVel = new Vector3();
    this.posCurve = new CubicBezier(); this.lookCurve = new CubicBezier();
    this.T = COCKPIT.transitionT; this.t = 0;
    this._t1 = new Vector3(); this._t2 = new Vector3(); this._t3 = new Vector3();
    this.mode = 'chase';       // 'chase' | 'toCockpit' | 'cockpit' | 'toChase'
  }

  reset() { this.mode = 'chase'; }

  /** Take over from another camera (intro / restart) with its exact pose and velocity. */
  start(pos, posVel, look, lookVel, ship, posT = CHASE.posT, lookT = CHASE.lookT) {
    this.chase.start(pos, posVel, look, lookVel, ship, posT, lookT);
    this.mode = 'chase';
    this._copyFromChase();
  }

  _copyFromChase() {
    this.pos.copy(this.chase.pos); this.posVel.copy(this.chase.posVel);
    this.look.copy(this.chase.look); this.lookVel.copy(this.chase.lookVel);
  }

  /** V pressed. Works from any mode, including in the middle of a transition. */
  toggle(ship) {
    const toCockpit = this.mode === 'chase' || this.mode === 'toChase';
    const sp = ship.position, sv = ship.velocity;
    const endPos = toCockpit ? COCKPIT.posLocal : CHASE.posOffset;
    const endLook = toCockpit ? COCKPIT.lookLocal : CHASE.lookOffset;

    // Start state in the ship frame: local position and velocity relative to the ship.
    const p0 = this._t1.copy(this.pos).sub(sp);
    const vRel = this._t2.copy(this.posVel).sub(sv);
    makeC1Curve(p0, vRel, endPos, ZERO, this.T, this.posCurve);   // ends at rest relative to the ship

    const l0 = this._t1.copy(this.look).sub(sp);
    const lRel = this._t2.copy(this.lookVel).sub(sv);
    makeC1Curve(l0, lRel, endLook, ZERO, this.T, this.lookCurve);

    this.t = 0;
    this.mode = toCockpit ? 'toCockpit' : 'toChase';
  }

  update(dt, ship) {
    const sp = ship.position, sv = ship.velocity;
    switch (this.mode) {
      case 'chase':
        this.chase.update(dt, ship);
        this._copyFromChase();
        break;

      case 'cockpit':   // rigidly attached: ship-local offsets, same velocity as the ship
        this.pos.copy(sp).add(COCKPIT.posLocal); this.look.copy(sp).add(COCKPIT.lookLocal);
        this.posVel.copy(sv); this.lookVel.copy(sv);
        break;

      case 'toCockpit':
      case 'toChase': {
        this.t = Math.min(1, this.t + dt / this.T);                // t += dt / duration
        const u = this.t;
        // world = ship position (NOW) + local curve point  ->  the end point moves with the ship
        this.pos.copy(sp).add(this.posCurve.at(u, this._t3));
        this.look.copy(sp).add(this.lookCurve.at(u, this._t3));
        this.posVel.copy(sv).add(this.posCurve.velocity(u, this._t3).multiplyScalar(1 / this.T));
        this.lookVel.copy(sv).add(this.lookCurve.velocity(u, this._t3).multiplyScalar(1 / this.T));
        if (this.t >= 1) {
          if (this.mode === 'toCockpit') this.mode = 'cockpit';
          else {                                                   // hand back to the chase camera
            this.chase.start(this.pos, this.posVel, this.look, this.lookVel, ship);
            this.mode = 'chase';
          }
        }
        break;
      }
    }
  }
}