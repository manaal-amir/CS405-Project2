import { Vector3 } from 'three/webgpu';
import { CubicBezier, makeC1Curve } from '../math/Bezier.js';

export const GOD = Object.freeze({
  moveSpeed: 40, fastMult: 4,   // units/s, and the Shift multiplier
  lookSens: 0.0025,             // radians per pixel of mouse drag
  lookDist: 50,                 // the look-at point is this far in front of the camera
  returnMinT: 1.0, returnMaxT: 3.0, returnSpeed: 50,   // return duration T = clamp(distance / returnSpeed, min, max)
});

/** God-mode camera (S4). Free phase: written by hand (no FlyControls): mouse drag = look, WASD move,
 *  Q/E down/up, Shift fast. It follows the INPUT, not a curve. It runs on REAL frame time because the
 *  game clock is stopped (game dt = 0) while the scene keeps rendering.
 *  Return phase: a cubic Bezier from the free camera to the game camera's pose, built with the C1 rule
 *  (start velocity = free camera's current velocity, end velocity = the game camera's velocity) so the
 *  hand-over to the game camera has no jerk. */
export class GodCam {
  constructor() {
    this.pos = new Vector3(); this.look = new Vector3();
    this.vel = new Vector3(); this.lookVel = new Vector3();
    this.posCurve = new CubicBezier(); this.lookCurve = new CubicBezier();
    this._fwd = new Vector3(); this._right = new Vector3(); this._dir = new Vector3(); this._prevLook = new Vector3();
    this._tmp = new Vector3();
    this.reset();
  }

  reset() { this.phase = 'free'; this.returnDone = false; this.t = 0; this.T = 1; this.yaw = 0; this.pitch = 0; }

  /** Detach from the game camera: start exactly at its pose. */
  enter(pos, look) {
    this.reset();
    this.pos.copy(pos);
    const d = this._dir.copy(look).sub(pos).normalize();
    this.yaw = Math.atan2(-d.x, -d.z);                       // inverse of fwd = (-sin y cos p, sin p, -cos y cos p)
    this.pitch = Math.asin(Math.max(-1, Math.min(1, d.y)));
    this.vel.set(0, 0, 0); this.lookVel.set(0, 0, 0);
    this._updateLookPoint();
    this._prevLook.copy(this.look);
  }

  _forward(out) {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
  _updateLookPoint() { this.look.copy(this.pos).addScaledVector(this._forward(this._fwd), GOD.lookDist); }

  /** Start the flight back to the game camera (target pose + the target's own velocities). */
  beginReturn(targetPos, targetLook, targetPosVel, targetLookVel) {
    const dist = this.pos.distanceTo(targetPos);
    this.T = Math.min(GOD.returnMaxT, Math.max(GOD.returnMinT, dist / GOD.returnSpeed));
    makeC1Curve(this.pos, this.vel, targetPos, targetPosVel, this.T, this.posCurve);          // P1 = P0 + v T/3
    makeC1Curve(this.look, this.lookVel, targetLook, targetLookVel, this.T, this.lookCurve);
    this.t = 0; this.phase = 'return'; this.returnDone = false;
  }

  /** dt = REAL frame time. */
  update(dt, input) {
    if (dt <= 0) return;
    if (this.phase === 'free') {
      // mouse drag -> yaw / pitch (dragging right turns right, dragging down looks down)
      this.yaw -= input.mouseDX * GOD.lookSens;
      this.pitch = Math.max(-1.55, Math.min(1.55, this.pitch - input.mouseDY * GOD.lookSens));
      const fwd = this._forward(this._fwd);
      const right = this._right.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));   // fwd x up

      const d = this._dir.set(0, 0, 0);
      if (input.isDown('KeyW')) d.add(fwd);
      if (input.isDown('KeyS')) d.sub(fwd);
      if (input.isDown('KeyD')) d.add(right);
      if (input.isDown('KeyA')) d.sub(right);
      if (input.isDown('KeyE')) d.y += 1;
      if (input.isDown('KeyQ')) d.y -= 1;
      const fast = input.isDown('ShiftLeft') || input.isDown('ShiftRight');
      if (d.lengthSq() > 0) d.normalize();
      this.vel.copy(d).multiplyScalar(GOD.moveSpeed * (fast ? GOD.fastMult : 1));
      this.pos.addScaledVector(this.vel, dt);                  // position += velocity * dt

      this._prevLook.copy(this.look);
      this._updateLookPoint();
      this.lookVel.copy(this.look).sub(this._prevLook).multiplyScalar(1 / dt);
    } else {
      this.t = Math.min(1, this.t + dt / this.T);              // t += dt / duration
      this.posCurve.at(this.t, this.pos);
      this.lookCurve.at(this.t, this.look);
      this.posCurve.velocity(this.t, this.vel).multiplyScalar(1 / this.T);
      this.lookCurve.velocity(this.t, this.lookVel).multiplyScalar(1 / this.T);
      if (this.t >= 1) this.returnDone = true;
    }
  }
}