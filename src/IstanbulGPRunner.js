import * as THREE from 'three/webgpu';
import { Clock } from './core/Clock.js';
import { Input } from './core/Input.js';
import { GameState, State } from './core/GameState.js';

// Main game class. Phase A: renderer, star light, placeholder ship,
// clock/pause, state machine, input. Gameplay arrives in Phase B.
export class IstanbulGPRunner {
  constructor(container) {
    this.container = container;
    this.overlay = document.getElementById('overlay');
    this.debug = document.getElementById('debug');

    this.clock = new Clock();
    this.state = new GameState((n, o) => this.onStateChange(n, o));
    this.shipSpeed = 20; // units/second (placeholder; real min/max in Phase B)
  }

  async init() {
    // --- Renderer (WebGPU; Three falls back to WebGL2 if WebGPU is missing)
    this.renderer = new THREE.WebGPURenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.container.appendChild(this.renderer.domElement);
    await this.renderer.init(); // WebGPU device creation is async

    this.input = new Input(this.renderer.domElement);

    // --- Scene
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02030a);

    // Depth precision: near/far ratio decides z-fighting. 0.5 .. 20000 for now;
    // we will revisit when the planet is added (Week 4 depth precision).
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 20000);

    // --- Star (S3): directional light = sun at infinity, parallel rays.
    this.sun = new THREE.DirectionalLight(0xfff2d6, 3.0);
    this.sun.position.set(100, 60, 80);
    this.scene.add(this.sun);
    this.scene.add(new THREE.AmbientLight(0x223355, 0.4)); // faint fill so shadow side isn't pure black

    // --- Placeholder ship (replaced by the >=3-level scene graph in Phase C)
    this.ship = new THREE.Group();
    const hull = new THREE.Mesh(
      new THREE.ConeGeometry(0.6, 3, 8),
      new THREE.MeshStandardMaterial({ color: 0xe10600, roughness: 0.4, metalness: 0.3 })
    );
    hull.rotation.x = -Math.PI / 2; // cone tip points to -Z (forward)
    this.ship.add(hull);
    this.scene.add(this.ship);

    // Static markers so forward motion (and pause) is visible.
    const markerGeo = new THREE.BoxGeometry(1, 1, 1);
    const markerMat = new THREE.MeshStandardMaterial({ color: 0x8899aa });
    for (let i = 0; i < 40; i++) {
      const m = new THREE.Mesh(markerGeo, markerMat);
      m.position.set((Math.random() - 0.5) * 60, (Math.random() - 0.5) * 30, -i * 25);
      this.scene.add(m);
    }

    addEventListener('resize', () => this.onResize());
    this.resetRun();
    this.onStateChange(State.START, null);
    console.log('IstanbulGPRunner initialised');

    this.renderer.setAnimationLoop(() => this.frame());
  }

  resetRun() {
    this.clock.reset();
    this.clock.paused = false;
    this.ship.position.set(0, 0, 0);
    // TEMPORARY camera: fixed behind the ship. Phase C replaces this with
    // Bezier-driven cameras (S2); no camera motion is added here.
    this.placeholderCamOffset = new THREE.Vector3(0, 3, 10);
  }

  // Runs on every state change. Pause = clock.paused, NOT stopping rendering.
  onStateChange(next) {
    this.clock.paused = next !== State.PLAYING;
    const text = {
      [State.START]: '<h1>FORMULA 405</h1>ISTANBUL GP 2027\n\nPress SPACE to start\n\nControls (final): arrows/WASD steer · W/S speed · SPACE laser\nP pause · G god mode · R restart',
      [State.PAUSED]: '<h1>PAUSED</h1>Press P to resume',
      [State.GOD]: '',
      [State.PLAYING]: '',
      [State.GAME_OVER]: '<h1>GAME OVER</h1>Press R to restart',
      [State.WIN]: '<h1>YOU MADE IT</h1>Press R to restart',
    }[next];
    this.overlay.innerHTML = text;
  }

  frame() {
    const dt = this.clock.tick(); // 0 whenever the game is not PLAYING
    const inp = this.input;

    // --- State-machine keys (edge-triggered)
    if (inp.wasPressed('Space')) this.state.startPressed();
    if (inp.wasPressed('KeyP')) this.state.togglePause();
    if (inp.wasPressed('KeyG')) this.state.toggleGod();
    if (inp.wasPressed('KeyR')) { this.resetRun(); this.state.restart(); this.clock.paused = false; }

    // --- Game update: everything moves by speed * dt (frame-rate independent)
    this.ship.position.z -= this.shipSpeed * dt;

    // Temporary rigid camera
    this.camera.position.copy(this.ship.position).add(this.placeholderCamOffset);
    this.camera.lookAt(this.ship.position);

    this.debug.textContent =
      `state=${this.state.current}  t=${this.clock.elapsed.toFixed(1)}s  dt=${(dt * 1000).toFixed(1)}ms`;

    this.renderer.render(this.scene, this.camera); // always renders, even when dt = 0
    inp.endFrame();
  }

  onResize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
  }
}