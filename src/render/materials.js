import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { sphericalTexture } from './tsl/sphUV.js';
import * as GEN from '../assets/proceduralTextures.js';

/** Direction TOWARDS the sun. One shared vector drives the DirectionalLight AND the planet's shader, so the
 *  rendered terminator and the shader's night mask always agree. It comes from the right and slightly in front,
 *  so the planet seen from the ship is lit on the right and dark on the left: a visible day/night boundary (S3). */
export const SUN_DIR = new THREE.Vector3(0.85, 0.30, 0.35).normalize();

// ---------------------------------------------------------------------------------------------
// Colour spaces and filtering (T1, T5). ALL texture set-up goes through these two functions.
// ---------------------------------------------------------------------------------------------
/** COLOUR image (albedo, emissive colour, sprites): stored as sRGB, so the GPU converts to linear on sampling
 *  and lighting is computed in linear space. */
export function colorTexture(canvas, opts = {}) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return applyFiltering(t, opts);
}

/** DATA map (normal, roughness, metalness): the numbers ARE the data, not colours, so they must NOT be
 *  sRGB-decoded. NoColorSpace = "linear, use the raw values". Decoding a normal map as sRGB would bend every
 *  normal and make the surface look wrong. */
export function dataTexture({ data, width, height }, opts = {}) {
  const t = new THREE.DataTexture(data, width, height, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = THREE.NoColorSpace;
  t.needsUpdate = true;
  return applyFiltering(t, opts);
}

/** Mipmaps + trilinear + anisotropic filtering (T5).
 *  How the mip level is chosen: for every 2x2 block of pixels the GPU measures how fast the UV changes on
 *  screen (the derivatives dUV/dx, dUV/dy), converts that to texels per pixel
 *      rho    = max( |d(u W, v H)/dx| , |d(u W, v H)/dy| )          (W,H = texture size)
 *      lambda = log2(rho)
 *  and samples mip level lambda: level 0 when 1 texel ~ 1 pixel (close), level 3 when 8x8 texels land on
 *  one pixel (far away: asteroids, the planet). Without mipmaps a distant texture is point-sampled from the
 *  big image and shimmers. LinearMipmapLinear blends the two nearest levels by fract(lambda) (trilinear).
 *  With anisotropy > 1 the GPU instead takes several taps along the footprint's long axis and picks the mip
 *  from the SHORT axis, keeping oblique surfaces sharp. */
function applyFiltering(t, { aniso = 1, wrapS = THREE.RepeatWrapping, wrapT = THREE.ClampToEdgeWrapping, mip = true, repeat = null } = {}) {
  t.generateMipmaps = mip;
  t.minFilter = mip ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = aniso;
  t.wrapS = wrapS; t.wrapT = wrapT;
  if (repeat) t.repeat.set(repeat[0], repeat[1]);
  return t;
}

/** Build every texture once. Heavy (a few seconds), so the game calls it before the first frame. */
export function createTextures(aniso = 4) {
  const t0 = performance.now();
  const lap = (name) => console.log(`[textures] ${name} ready at ${(performance.now() - t0).toFixed(0)} ms`);
  const equirect = { aniso };                                   // wrapS repeat (longitude wraps), wrapT clamp (poles)
  const tiled = { aniso, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping };
  const sprite = { aniso: 1, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping };
  const tex = {};

  tex.planetAlbedo = colorTexture(GEN.genPlanetAlbedo(), equirect);      lap('planet albedo (sRGB)');
  tex.planetLights = colorTexture(GEN.genPlanetLights(), equirect);      lap('planet night lights (sRGB, emissive)');
  tex.sky = colorTexture(GEN.genSky(), equirect);                         lap('sky (sRGB)');
  const rock = GEN.genRockMaps();
  tex.rockAlbedo = colorTexture(rock.albedo, equirect);                   // colour  -> sRGB
  tex.craterNormal = dataTexture(rock.normal, equirect);                  // data    -> linear
  lap('asteroid rock + crater normal map');
  tex.shipLivery = colorTexture(GEN.genShipLivery(), equirect);
  tex.shipORM = dataTexture(GEN.genShipORM(), tiled);                     // roughness (G) / metalness (B): data -> linear
  const carbonRepeat = [6, 3];
  tex.carbon = colorTexture(GEN.genCarbonWeave(), { ...tiled, repeat: carbonRepeat });
  tex.carbonNormal = dataTexture(GEN.genCarbonNormal(), { ...tiled, repeat: carbonRepeat });
  tex.engineEmissive = colorTexture(GEN.genEngineEmissive(), tiled);
  lap('ship textures');
  tex.glow = colorTexture(GEN.genGlowSprite(), sprite);
  tex.spark = colorTexture(GEN.genSparkSprite(), sprite);
  tex.laser = colorTexture(GEN.genLaserBolt(), sprite);
  lap('sprites (alpha)');
  return tex;
}

// ---------------------------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------------------------
// Cosmetic tuning for the planet's atmosphere and terminator (presentation only).
const PLANET_FX = Object.freeze({
  nightEdge0: -0.22, nightEdge1: 0.12,   // N.L range over which the night lights fade in (wider = gentler dusk)
  limb: 1.1, halo: 0.22,                 // brightness of the tight limb glow and of the faint wide halo
  twilightGlow: 0.10,                    // warm band on the ground along the terminator
});

/** Planet (T2 + S3): lit PBR material whose colour and night lights come from the seam-safe spherical mapping. */
export function createPlanetMaterial(tex) {
  try {
    const { float, vec3, uniform, dot, normalize, normalWorld, positionWorld, cameraPosition, smoothstep, saturate, pow, mix } = TSL;
    const mat = new THREE.MeshStandardNodeMaterial();

    const albedo = sphericalTexture(tex.planetAlbedo);       // vec4, already linear (sRGB texture decoded by the GPU)
    const lights = sphericalTexture(tex.planetLights);

    const sunDir = uniform(SUN_DIR.clone());
    const ndl = dot(normalWorld, sunDir);                    // > 0 day side, < 0 night side, 0 = terminator
    const nightMask = float(1).sub(smoothstep(PLANET_FX.nightEdge0, PLANET_FX.nightEdge1, ndl));   // 1 deep in the night, 0 in daylight, soft across the boundary

    // atmosphere (cosmetic): a tight bright limb + a faint wide halo, strongest at grazing view angles.
    // Sky blue by day, shifting to warm orange near the terminator (a sunset ring); it fades out slightly past the terminator.
    const viewDir = normalize(cameraPosition.sub(positionWorld));
    const fres = float(1).sub(saturate(dot(normalWorld, viewDir)));
    const twilight = smoothstep(-0.25, 0.0, ndl).mul(float(1).sub(smoothstep(0.0, 0.35, ndl)));   // 1 on the terminator, 0 in full day / deep night
    const rimColor = mix(vec3(0.25, 0.55, 1.0), vec3(1.0, 0.45, 0.18), twilight);
    const rimAmount = pow(fres, 5.0).mul(PLANET_FX.limb).add(pow(fres, 2.2).mul(PLANET_FX.halo));
    const atmosphere = rimColor.mul(rimAmount).mul(smoothstep(-0.35, 0.3, ndl));
    const twilightGlow = vec3(1.0, 0.45, 0.18).mul(twilight).mul(PLANET_FX.twilightGlow);          // faint warm band on the ground

    const ocean = smoothstep(0.0, 0.06, albedo.b.sub(albedo.r.mul(1.3)));   // blue-dominant texels = water -> glossy

    mat.colorNode = albedo.rgb;
    mat.emissiveNode = lights.rgb.mul(nightMask).mul(2.2).add(atmosphere).add(twilightGlow);  // city/circuit lights only where it is dark (also drives bloom)
    mat.roughnessNode = mix(float(0.92), float(0.3), ocean);
    mat.metalnessNode = float(0.0);
    return mat;
  } catch (e) {
    console.error('[planet] TSL spherical material failed, falling back to the sphere\'s built-in UVs:', e);
    return new THREE.MeshStandardMaterial({ map: tex.planetAlbedo, emissiveMap: tex.planetLights, emissive: 0xffffff, emissiveIntensity: 0.6, roughness: 0.9 });
  }
}

/** Asteroids (T1 + T4): rock colour (sRGB) + crater normal map (linear). The per-instance colour multiplies the map. */
export function createAsteroidMaterial(tex) {
  return new THREE.MeshStandardMaterial({
    color: 0xffffff, map: tex.rockAlbedo,
    normalMap: tex.craterNormal, normalScale: new THREE.Vector2(1.4, 1.4),
    roughness: 0.95, metalness: 0.05,
  });
}

/** Ship (T1, T4, T6): livery colour map, roughness+metalness data map, carbon weave with normal map, emissive engine. */
export function createShipMaterials(tex) {
  const hull = new THREE.MeshStandardMaterial({
    map: tex.shipLivery,
    roughnessMap: tex.shipORM, metalnessMap: tex.shipORM,   // glTF layout: roughness in G, metalness in B. The numbers multiply
    roughness: 1, metalness: 1,                             // these factors, so 1 = "use the texture value as is"
  });
  const carbon = new THREE.MeshStandardMaterial({
    map: tex.carbon, normalMap: tex.carbonNormal, normalScale: new THREE.Vector2(0.8, 0.8),
    roughness: 0.5, metalness: 0.4,
  });
  const engine = new THREE.MeshStandardMaterial({
    color: 0x59606a, metalness: 0.8, roughness: 0.4,
    emissive: 0xffffff, emissiveMap: tex.engineEmissive, emissiveIntensity: 2.5,   // T6: texture used as EMISSION, HDR so it blooms
  });
  const glass = new THREE.MeshStandardMaterial({ color: 0x0b2233, roughness: 0.1, metalness: 0.8 });
  const flame = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.6, 1.3, 0.35), toneMapped: false }); // HDR orange: blooms
  return { hull, carbon, engine, glass, flame };
}

/** Laser (T6): the texture's ALPHA channel shapes the bolt; additive blending + HDR colour makes it glow under bloom. */
export function createLaserMaterial(tex) {
  return new THREE.MeshBasicMaterial({
    map: tex.laser, color: new THREE.Color(2.5, 2.5, 2.5),
    transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false,
  });
}

/** Sky (T3): drawn from the inside of a big sphere, no depth test/write so it is always behind everything. */
export function createSkyMaterial(tex) {
  return new THREE.MeshBasicMaterial({ map: tex.sky, side: THREE.BackSide, depthWrite: false, depthTest: false, toneMapped: false });
}