import * as THREE from 'three/webgpu';
import * as TSL from 'three/tsl';
import { colorTexture, SUN_DIR } from '../render/materials.js';
import { genBackdropPlanet } from '../assets/proceduralTextures.js';

// =============================================================================================
// BACKGROUND PLANETS: pure scenery. They are NOT asteroids (G3 is unaffected), have no collision shape and are not
// part of any game loop: the asteroid / laser / ship-collision code only ever looks at Asteroids, so nothing here can
// be hit or cost a life. They are static (no update call), so they also need no change to the game loop.
//
// Placement: z between -5000 and -8000 (the target planet is at -3000, the camera far plane is 20000, the sky sphere
// has radius 10000), well off the flight corridor (|x| <= 45, |y| <= 28), far apart from each other.
// No z-fighting by construction: no two surfaces are close to each other. In particular there is NO atmosphere shell
// (a slightly larger sphere around each planet): with near 0.5 / far 20000 the 24-bit depth buffer resolves only about
// 4-9 units at these distances, so a shell a few units thick would flicker. The glow is a rim term inside the planet's
// own material instead.
// =============================================================================================
export const BACKDROP = Object.freeze([
  { name: 'amber gas giant', pos: [-1500, 700, -5800], radius: 380, tilt: 0.35, style: 'bands', seed: 3, storm: true,
    pal: { a: [205, 150, 90], b: [240, 220, 180], c: [140, 80, 55] }, rim: [1.0, 0.7, 0.4] },
  { name: 'ice world', pos: [2100, -600, -7400], radius: 330, tilt: -0.2, style: 'bands', seed: 5, storm: false,
    pal: { a: [130, 180, 225], b: [232, 244, 255], c: [80, 110, 170] }, rim: [0.4, 0.65, 1.0] },
  { name: 'rust world', pos: [-2700, -1000, -7900], radius: 240, tilt: 0.1, style: 'rock', seed: 11, storm: false,
    pal: { a: [190, 110, 70], b: [220, 150, 100], c: [92, 50, 38] }, rim: [1.0, 0.55, 0.35] },
]);

function makeMaterial(map, rim) {
  try {
    const { float, vec3, texture, uniform, dot, normalize, normalWorld, positionWorld, cameraPosition, smoothstep, saturate, pow } = TSL;
    const mat = new THREE.MeshStandardNodeMaterial();
    const sunDir = uniform(SUN_DIR.clone());                                   // same sun as the rest of the scene
    const ndl = dot(normalWorld, sunDir);
    const viewDir = normalize(cameraPosition.sub(positionWorld));
    const fres = float(1).sub(saturate(dot(normalWorld, viewDir)));
    const glow = pow(fres, 4.0).mul(smoothstep(-0.3, 0.3, ndl)).mul(0.6);      // faint rim on the lit side only
    mat.colorNode = texture(map);
    mat.emissiveNode = vec3(rim[0], rim[1], rim[2]).mul(glow);
    mat.roughnessNode = float(0.9);
    mat.metalnessNode = float(0.0);
    return mat;
  } catch (e) {
    console.warn('[backdrop] rim glow unavailable, using a plain lit material:', e);
    return new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  }
}

export class BackgroundPlanets {
  constructor(scene, aniso = 4) {
    this.meshes = [];
    for (const d of BACKDROP) {
      const map = colorTexture(genBackdropPlanet(d.style, d.seed, d.pal, d.storm), { aniso });   // sRGB colour map + mipmaps
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(d.radius, 48, 24), makeMaterial(map, d.rim));
      mesh.position.set(d.pos[0], d.pos[1], d.pos[2]);
      mesh.rotation.z = d.tilt;                                                // axial tilt
      mesh.name = `backdrop-${d.name}`;
      mesh.userData.decorative = true;                                         // marker: scenery only, never collidable
      scene.add(mesh);
      this.meshes.push(mesh);
    }
  }
}