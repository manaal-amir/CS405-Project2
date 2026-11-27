import { Vector3 } from 'three/webgpu';
import { PiecewiseBezier } from '../math/Bezier.js';
import { CHASE } from './ChaseCam.js';

export const INTRO = Object.freeze({ duration: 5 });   // seconds for the whole fly-in

const v = (x, y, z) => new Vector3(x, y, z);

/** Intro fly-in (S2a): a PIECEWISE cubic Bezier path (3 segments, C1 at the joints) for the camera
 *  position and a second one for the look-at target. Both are defined in the SHIP-LOCAL frame
 *  (world = ship position + local), so the end point stays behind the ship even though it is flying.
 *  The path starts in front of the ship looking back at it, swings round the left side and ends at
 *  the chase camera's rest pose with zero velocity relative to the ship. */
export class IntroCam {
  constructor() {
    const K = [v(26, 9, -40), v(-20, 5, -16), v(-9, 1.5, 4), CHASE.posOffset.clone()];
    const L = [v(0, 0, 0), v(0, 0.3, -4), v(0, 0.5, -10), CHASE.lookOffset.clone()];
    this.posPath = PiecewiseBezier.fromKnots(K);
    this.lookPath = PiecewiseBezier.fromKnots(L);
    const e = this.posPath.maxJointError();
    console.log(`[IntroCam] ${this.posPath.count} Bezier segments, joint error: position ${e.pos.toExponential(1)}, velocity ${e.vel.toExponential(1)} (0 = C1)`);

    this.pos = new Vector3(); this.look = new Vector3();
    this.posVel = new Vector3(); this.lookVel = new Vector3();
    this._tmp = new Vector3();
    this.reset();
  }

  reset() { this.u = 0; this.finished = false; this.skipped = false; }

  /** Skip: stop advancing and let the runner hand over to the chase camera from the CURRENT
   *  position and velocity (the chase camera's first Bezier is built with P1 = P0 + v*T/3). */
  finish() { if (!this.finished) { this.finished = true; this.skipped = this.u < 1; } }

  update(dt, ship) {
    if (!this.finished) {
      this.u = Math.min(1, this.u + dt / INTRO.duration);     // t += dt / duration
      if (this.u >= 1) this.finished = true;
    }
    const sp = ship.position, sv = ship.velocity;
    // world position = ship position + local curve point
    this.pos.copy(sp).add(this.posPath.at(this.u, this._tmp));
    this.look.copy(sp).add(this.lookPath.at(this.u, this._tmp));
    // world velocity = ship velocity + (local curve velocity per second)
    this.posVel.copy(sv).add(this.posPath.velocity(this.u, this._tmp).multiplyScalar(1 / INTRO.duration));
    this.lookVel.copy(sv).add(this.lookPath.velocity(this.u, this._tmp).multiplyScalar(1 / INTRO.duration));
  }
}