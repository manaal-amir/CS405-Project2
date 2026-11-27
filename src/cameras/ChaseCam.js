import { Vector3 } from 'three/webgpu';
import { CubicBezier, makeC1Curve } from '../math/Bezier.js';

// Chase camera (S2b). Rest pose relative to the ship, in world axes (ship never yaws):
export const CHASE = Object.freeze({
  posOffset: new Vector3(0, 3, 10),      // behind (+Z) and above the ship
  lookOffset: new Vector3(0, 0.5, -20),  // looks at a point ahead of the ship
  posT: 0.4,                             // Bezier duration ("horizon") in seconds for the position. Bigger = lazier, more trailing
  lookT: 0.25,                           // horizon for the look-at target (trails less)
});

/** Follows an "ideal point" (ship position + offset) along cubic Beziers.
 *
 *  EVERY FRAME a fresh Bezier of duration T (the horizon) is built from the follower's current state:
 *     P0 = current position            P1 = P0 + v*T/3                 (C1: starts with the current velocity)
 *     P3 = where the ideal point will be after T if the ship keeps its current velocity
 *     P2 = P3 - shipVel*T/3            (arrives moving with the ship)
 *  and the follower moves along it by t = dt / T. The new position AND velocity (B'(t)/T) become the next
 *  frame's P0 and v, so position and velocity are continuous.
 *
 *  Why per frame and not once per segment (what Phase C did): a segment built once is committed to a
 *  prediction that goes stale while the ship steers, and the camera's acceleration then jumps at every
 *  segment joint (C1 only, not C2) -> visible stepping every 0.4 s while turning. Rebuilding each frame
 *  makes the acceleration a continuous function of (camera state, ship state), so it changes smoothly.
 *  Trailing is kept: for P0 error e and relative velocity, the camera acceleration is
 *      a = -(6/T^2) e + (4/T) (shipVel - v)
 *  i.e. a damped spring (natural freq sqrt(6)/T, damping ratio 2/sqrt(6) = 0.82) with a steady lag of
 *  a_ship * T^2 / 6 behind a ship that accelerates sideways. T is the single "how much trailing" knob. */
class TrailFollower {
  constructor(offset, restT) {
    this.offset = offset.clone();
    this.restT = restT;                 // horizon the camera settles to
    this.T = restT;                     // current horizon (may start longer, see start())
    this.pos = new Vector3(); this.vel = new Vector3();   // world position / velocity of the follower
    this.curve = new CubicBezier();     // this frame's curve (kept for inspection)
    this._p3 = new Vector3();
  }

  /** Begin following from an arbitrary state (e.g. the end of the intro). T0 is the starting horizon;
   *  a long T0 (skip hand-over) gives a gentle first approach and relaxes smoothly to restT. */
  start(pos, vel, ship, T0 = this.restT) {
    this.pos.copy(pos); this.vel.copy(vel);
    this.T = T0;
  }

  update(dt, ship) {
    if (dt <= 0) return;                                   // paused: nothing moves
    // Relax the horizon toward its rest value (exponential, tau = 0.5 s). Only matters after start().
    this.T += (this.restT - this.T) * (1 - Math.exp(-dt / 0.5));
    const T = this.T, sv = ship.velocity;
    this._p3.copy(ship.position).add(this.offset).addScaledVector(sv, T);
    makeC1Curve(this.pos, this.vel, this._p3, sv, T, this.curve);   // copies pos/vel into the curve first
    const t = dt / T;                                      // t += dt / duration (frame-rate independent)
    this.curve.at(t, this.pos);                            // new position
    this.curve.velocity(t, this.vel).multiplyScalar(1 / T);// new velocity = B'(t) / T  (world units per second)
  }
}

export class ChaseCam {
  constructor() {
    this.posF = new TrailFollower(CHASE.posOffset, CHASE.posT);
    this.lookF = new TrailFollower(CHASE.lookOffset, CHASE.lookT);
  }
  get pos() { return this.posF.pos; }
  get posVel() { return this.posF.vel; }
  get look() { return this.lookF.pos; }
  get lookVel() { return this.lookF.vel; }

  /** posT / lookT = starting horizons (longer than rest = gentle hand-over, relaxes to CHASE.posT / lookT). */
  start(pos, posVel, look, lookVel, ship, posT = CHASE.posT, lookT = CHASE.lookT) {
    this.posF.start(pos, posVel, ship, posT);
    this.lookF.start(look, lookVel, ship, lookT);
  }
  update(dt, ship) { this.posF.update(dt, ship); this.lookF.update(dt, ship); }
}