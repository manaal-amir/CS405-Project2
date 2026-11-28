import * as TSL from 'three/tsl';

// Spherical (equirectangular) texture mapping in TSL, computed from the OBJECT-SPACE position (T2).
// TSL names are looked up inside the functions (not at import time) so a missing export gives a clear
// error that materials.js can catch, instead of breaking the whole game at load.

const TWO_PI = Math.PI * 2;

/** Direction (object space) -> equirectangular UV.
 *    u = atan2(x, z) / 2PI + 0.5      longitude: +Z direction -> u = 0.5, +X -> 0.75, -Z -> 0 or 1 (the SEAM)
 *    v = asin(y) / PI + 0.5           latitude:  +Y (north pole) -> v = 1
 *  Object space (positionLocal) means the texture is glued to the planet: when the mesh rotates, the
 *  surface pattern rotates with it. World-space coordinates would make the texture slide over a spinning planet. */
export function sphUV(dir) {
  const { vec2, normalize, atan, asin, clamp } = TSL;
  const n = normalize(dir);
  const u = atan(n.x, n.z).div(TWO_PI).add(0.5);          // TSL atan(y, x) is atan2
  const v = asin(clamp(n.y, -1, 1)).div(Math.PI).add(0.5);
  return vec2(u, v);
}

/** Sample `map` with spherical UVs and a SEAM-SAFE mip level.
 *
 *  The seam problem: u = atan2(...) jumps from ~1 to ~0 across the -Z meridian. Two neighbouring
 *  pixels on either side of it get u = 0.999 and u = 0.001, so the GPU's screen-space derivative du/dx
 *  is ~1000x too big. The mip level is chosen from that derivative (lambda = log2 of texels per pixel),
 *  so it picks the blurriest mip and a thin line of wrong colour appears along the seam.
 *
 *  The fix: build a second u, uB = fract(u + 0.5), which jumps on the OPPOSITE meridian. At any pixel at
 *  most one of u / uB is near its jump, so we take the derivatives from whichever has the smaller
 *  fwidth(), and pass them explicitly with textureGrad (.grad). We still SAMPLE at u (the texture wraps
 *  horizontally), only the derivatives come from the safe copy. */
export function sphericalTexture(map, dir = TSL.positionLocal) {
  const { texture, vec2, fract, fwidth, dFdx, dFdy, select } = TSL;
  if (!fwidth || !dFdx || !dFdy || !select) throw new Error('[sphUV] three/tsl build lacks fwidth/dFdx/dFdy/select');
  const uv = sphUV(dir);
  const u = uv.x, v = uv.y;
  const uB = fract(u.add(0.5));

  const useB = fwidth(u).greaterThan(fwidth(uB));
  const dux = select(useB, dFdx(uB), dFdx(u));
  const duy = select(useB, dFdy(uB), dFdy(u));
  const gradX = vec2(dux, dFdx(v));
  const gradY = vec2(duy, dFdy(v));

  const t = texture(map, uv);
  if (typeof t.grad !== 'function') {
    console.warn('[sphUV] TextureNode.grad() missing: sampling without seam-safe derivatives');
    return t;
  }
  return t.grad(gradX, gradY);
}