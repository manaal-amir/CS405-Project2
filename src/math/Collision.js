// Hand-written collision tests (no physics engine). Pure math: works on any
// object with numeric x, y, z fields, so it has no dependency on Three.js.

/** Sphere–sphere: collide when |c1 - c2| < r1 + r2.
 *  We compare SQUARED distances to avoid a sqrt every test; the result is identical
 *  because both sides are non-negative. */
export function sphereSphere(c1, r1, c2, r2) {
  const dx = c1.x - c2.x, dy = c1.y - c2.y, dz = c1.z - c2.z;
  const rs = r1 + r2;
  return dx * dx + dy * dy + dz * dz < rs * rs;
}

/** Segment–sphere (ray–sphere restricted to this frame's travel).
 *  Segment: P(t) = p0 + t*d, d = p1 - p0, t in [0,1].
 *  Sphere:  |P - c|^2 = r^2.
 *  Substituting gives a quadratic a t^2 + b t + k = 0 with
 *     a = d.d,  b = 2 f.d,  k = f.f - r^2,  f = p0 - c.
 *  Returns the first hit t in [0,1], or -1 if the segment misses.
 *  Testing the whole segment (not just the bolt's end position) stops a fast bolt
 *  from "tunnelling" through an asteroid between two frames. */
export function segmentSphere(p0, p1, c, r) {
  const dx = p1.x - p0.x, dy = p1.y - p0.y, dz = p1.z - p0.z;
  const fx = p0.x - c.x, fy = p0.y - c.y, fz = p0.z - c.z;
  const k = fx * fx + fy * fy + fz * fz - r * r;
  if (k <= 0) return 0;                       // segment starts inside the sphere
  const a = dx * dx + dy * dy + dz * dz;
  if (a < 1e-12) return -1;                   // zero-length segment, not inside -> miss
  const b = 2 * (fx * dx + fy * dy + fz * dz);
  const disc = b * b - 4 * a * k;
  if (disc < 0) return -1;                    // line misses the sphere entirely
  const t = (-b - Math.sqrt(disc)) / (2 * a); // smaller root = entry point
  return t >= 0 && t <= 1 ? t : -1;           // entry must lie within this frame's travel
}