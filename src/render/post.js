import * as THREE from 'three/webgpu';
import { pass, uniform, vec3, vec4, mix, smoothstep, length, screenUV } from 'three/tsl';
import { bloom } from 'three/addons/tsl/display/BloomNode.js';

/** Multi-pass post-processing (technique 2): scene pass -> bloom (bright-pass, blur chain, add) -> red hit flash.
 *    1. The scene is rendered into an offscreen HDR texture instead of the screen.
 *    2. BloomNode keeps only pixels brighter than `threshold`, blurs them at several resolutions and adds them back.
 *       Only HDR values (> 1.0) pass: lasers, flames, particles, engine emissive and city lights. The sky, the lit
 *       planet and the asteroids stay below the threshold, so they do not glow.
 *    3. A red tint, strongest at the screen edges (vignette), is mixed in while `hit` > 0. */
export class PostFX {
  constructor(renderer, scene, camera) {
    this.hit = uniform(0);                                   // 0..1, set to 1 on a hit and decays

    const scenePass = pass(scene, camera);
    const color = scenePass.getTextureNode('output');
    this.bloomPass = bloom(color, 0.8, 0.4, 1.0);            // strength, radius, threshold
    const base = color.add(this.bloomPass);

    const d = length(screenUV.sub(0.5)).mul(1.5);            // 0 in the centre, ~1 in the corners
    const vignette = smoothstep(0.25, 0.9, d);
    const redAmount = this.hit.mul(vignette.mul(0.6).add(0.2));
    const rgb = mix(base.rgb, vec3(1.0, 0.08, 0.04), redAmount);

    // r182+ renamed PostProcessing to RenderPipeline; accept either
    const Pipeline = THREE.RenderPipeline ?? THREE.PostProcessing;
    this.pipeline = new Pipeline(renderer);
    this.pipeline.outputNode = vec4(rgb, base.a);
  }

  hitFlash() { this.hit.value = 1; }
  reset() { this.hit.value = 0; }
  /** dt = game dt: the flash freezes with the game and fades over ~0.45 s. */
  update(dt) { if (this.hit.value > 0) this.hit.value = Math.max(0, this.hit.value - dt / 0.45); }
  render() { this.pipeline.render(); }
}