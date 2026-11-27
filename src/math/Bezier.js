import { Vector3 } from 'three/webgpu';

// Cubic Bezier maths, written by hand (S2). Three evaluators are provided:
//   deCasteljau        - repeated linear interpolation (used by the cameras)
//   bernstein          - the polynomial form  sum_i B_i(t) P_i   (used to cross-check)
//   bezierDerivative   - dP/dt, the velocity along the curve
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _e = new Vector3();

/** de Casteljau: lerp(P0,P1), lerp(P1,P2), lerp(P2,P3) at t, then lerp those, then lerp again. */
export function deCasteljau(p0, p1, p2, p3, t, out) {
  _a.lerpVectors(p0, p1, t); _b.lerpVectors(p1, p2, t); _c.lerpVectors(p2, p3, t); // level 1
  _d.lerpVectors(_a, _b, t); _e.lerpVectors(_b, _c, t);                             // level 2
  return out.lerpVectors(_d, _e, t);                                                // level 3 = B(t)
}

/** Bernstein form: B(t) = (1-t)^3 P0 + 3t(1-t)^2 P1 + 3t^2(1-t) P2 + t^3 P3. Same curve, same result. */
export function bernstein(p0, p1, p2, p3, t, out) {
  const u = 1 - t, b0 = u * u * u, b1 = 3 * t * u * u, b2 = 3 * t * t * u, b3 = t * t * t;
  return out.set(
    p0.x * b0 + p1.x * b1 + p2.x * b2 + p3.x * b3,
    p0.y * b0 + p1.y * b1 + p2.y * b2 + p3.y * b3,
    p0.z * b0 + p1.z * b1 + p2.z * b2 + p3.z * b3);
}

/** B'(t) = 3[(1-t)^2 (P1-P0) + 2(1-t)t (P2-P1) + t^2 (P3-P2)].
 *  Units: position per unit of t. Divide by the duration T (seconds) to get position per second. */
export function bezierDerivative(p0, p1, p2, p3, t, out) {
  const u = 1 - t, c0 = 3 * u * u, c1 = 6 * u * t, c2 = 3 * t * t;
  return out.set(
    c0 * (p1.x - p0.x) + c1 * (p2.x - p1.x) + c2 * (p3.x - p2.x),
    c0 * (p1.y - p0.y) + c1 * (p2.y - p1.y) + c2 * (p3.y - p2.y),
    c0 * (p1.z - p0.z) + c1 * (p2.z - p1.z) + c2 * (p3.z - p2.z));
}

export class CubicBezier {
  constructor(p0 = new Vector3(), p1 = new Vector3(), p2 = new Vector3(), p3 = new Vector3()) {
    this.p0 = p0.clone(); this.p1 = p1.clone(); this.p2 = p2.clone(); this.p3 = p3.clone(); // own copies: no aliasing
  }
  set(p0, p1, p2, p3) { this.p0.copy(p0); this.p1.copy(p1); this.p2.copy(p2); this.p3.copy(p3); return this; }
  at(t, out) { return deCasteljau(this.p0, this.p1, this.p2, this.p3, t, out); }
  atBernstein(t, out) { return bernstein(this.p0, this.p1, this.p2, this.p3, t, out); }
  /** dP/dt (per unit t) */
  velocity(t, out) { return bezierDerivative(this.p0, this.p1, this.p2, this.p3, t, out); }
}

/** The C1 rule. Build a curve of duration T that STARTS with world velocity v0 and ENDS with velocity v3:
 *    P1 = P0 + v0 * T/3        (since B'(0) = 3 (P1 - P0)  =>  velocity = B'(0)/T = v0)
 *    P2 = P3 - v3 * T/3        (since B'(1) = 3 (P3 - P2)  =>  velocity = B'(1)/T = v3)
 *  This is what stops the camera jerking when a curve is rebuilt while it is already moving. */
export function makeC1Curve(p0, v0, p3, v3, T, curve = new CubicBezier()) {
  curve.p0.copy(p0);
  curve.p1.copy(p0).addScaledVector(v0, T / 3);
  curve.p2.copy(p3).addScaledVector(v3, -T / 3);
  curve.p3.copy(p3);
  return curve;
}

/** Piecewise cubic Bezier path: N segments, EACH TAKING THE SAME PARAMETER SPAN (path parameter
 *  u in [0,1] maps to segment i and local t). With equal spans, matching tangents at a joint
 *  means matching velocity, i.e. C1 continuity. */
export class PiecewiseBezier {
  constructor(segments) { this.segments = segments; }

  /** Build a C1 path through `knots` (Catmull-Rom style tangents M_i = (K_{i+1} - K_{i-1}) / 2).
   *  Segment i:  P0 = K_i,  P1 = K_i + M_i/3,  P2 = K_{i+1} - M_{i+1}/3,  P3 = K_{i+1}.
   *  At knot i the incoming tangent is 3(P3 - P2) = M_i and the outgoing tangent is 3(P1 - P0) = M_i,
   *  so the joint is C1 by construction. The last tangent defaults to zero (the path comes to rest). */
  static fromKnots(knots, startTangent = null, endTangent = null) {
    const n = knots.length - 1;
    const M = [];
    for (let i = 0; i <= n; i++) {
      if (i === 0) M.push(startTangent ? startTangent.clone() : knots[1].clone().sub(knots[0]));
      else if (i === n) M.push(endTangent ? endTangent.clone() : new Vector3());
      else M.push(knots[i + 1].clone().sub(knots[i - 1]).multiplyScalar(0.5));
    }
    const segs = [];
    for (let i = 0; i < n; i++) {
      segs.push(new CubicBezier(
        knots[i],
        knots[i].clone().addScaledVector(M[i], 1 / 3),
        knots[i + 1].clone().addScaledVector(M[i + 1], -1 / 3),
        knots[i + 1]));
    }
    return new PiecewiseBezier(segs);
  }

  get count() { return this.segments.length; }

  _locate(u) {
    const N = this.count, s = Math.min(1, Math.max(0, u)) * N;
    const i = Math.min(Math.floor(s), N - 1);
    return [i, s - i];
  }
  at(u, out) { const [i, t] = this._locate(u); return this.segments[i].at(t, out); }
  /** dP/du (per unit of the whole-path parameter). Divide by the path duration for position per second. */
  velocity(u, out) {
    const [i, t] = this._locate(u);
    return this.segments[i].velocity(t, out).multiplyScalar(this.count);
  }

  /** Largest position gap and velocity gap across all joints (both should be ~0). Handy for the demo. */
  maxJointError() {
    const va = new Vector3(), vb = new Vector3();
    let pos = 0, vel = 0;
    for (let i = 1; i < this.count; i++) {
      const a = this.segments[i - 1], b = this.segments[i];
      pos = Math.max(pos, a.p3.distanceTo(b.p0));
      a.velocity(1, va); b.velocity(0, vb);
      vel = Math.max(vel, va.distanceTo(vb));
    }
    return { pos, vel };
  }
}