import * as THREE from 'three/webgpu';
import { Clock } from './core/Clock.js';
import { Input } from './core/Input.js';
import { GameState, State } from './core/GameState.js';
import { sphereSphere } from './math/Collision.js';
import { Ship, SHIP } from './scene/Ship.js';
import { Planet } from './scene/Planet.js';
import { Asteroids } from './scene/Asteroids.js';
import { Laser } from './scene/Laser.js';
import { ExplosionFlashes } from './render/particles.js';
import { HUD } from './hud/HUD.js';

/* ------------------------------------------------------------------------------
 * TODO / temporary scaffolding (remove or replace as noted)
 *  [x] Phase A "marker boxes": REMOVED in Phase B now that the asteroid InstancedMesh exists.
 *  [ ] Placeholder camera in frame(): rigid follow cam -> Phase C Bezier cameras (S2).
 *  [ ] G currently only freezes the game -> Phase C free camera + Bezier return (S4).
 *  [ ] Ship model is a placeholder -> Phase C scene graph >= 3 levels (S1).
 *  [ ] Planet material is a placeholder colour -> Phase D TSL spherical UVs + day/night (T2, S3).
 *  [ ] ExplosionFlashes (render/particles.js) -> Phase D real particle system.
 *  [ ] No sky yet -> Phase D (T3). Until then forward speed is only visible via asteroids/planet.
 *  [ ] Red hit flash + bloom -> Phase D post-processing.
 * ------------------------------------------------------------------------------ */

// Single source of truth for the start screen. Keep in sync with what is implemented.
const CONTROLS = [
  '← ↑ ↓ →   steer',
  'W / S     speed up / down',
  'SPACE     fire laser',
  'P         pause',
  'G         god mode (free camera arrives in Phase C)',
  'R         restart',
];

export class IstanbulGPRunner {
  constructor(container) {
    this.container = container;
    this.overlay = document.getElementById('overlay');
    this.debug = document.getElementById('debug');

    this.clock = new Clock();
    this.state = new GameState((n, o) => this.onStateChange(n, o));
    this.score = 0;
    this._tmp = new THREE.Vector3();
  }

  async init() {
    this.renderer = new THREE.WebGPURenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.container.appendChild(this.renderer.domElement);
    await this.renderer.init();

    this.input = new Input(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02030a);
    // Near 0.5 / far 20000. The planet is ~3000 away; ship/asteroids are within ~100 of the camera.
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 20000);

    // Star (S3): directional light = parallel rays from a very distant sun.
    this.sun = new THREE.DirectionalLight(0xfff2d6, 3.0);
    this.sun.position.set(100, 60, 80);
    this.scene.add(this.sun);
    this.scene.add(new THREE.AmbientLight(0x223355, 0.4));

    this.ship = new Ship(this.scene);
    this.planet = new Planet(this.scene);
    this.asteroids = new Asteroids(this.scene);
    this.laser = new Laser(this.scene);
    this.explosions = new ExplosionFlashes(this.scene);
    this.hud = new HUD(SHIP.lives);

    addEventListener('resize', () => this.onResize());
    this.resetRun();
    this.onStateChange(State.START, null);
    console.log('IstanbulGPRunner initialised');

    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Restart without reloading the page (G8): rebuild every piece of game state. */
  resetRun() {
    this.score = 0;
    this.clock.reset();
    this.ship.reset();
    this.planet.reset();
    this.asteroids.reset();
    this.laser.reset();
    this.explosions.reset();
  }

  // Pause = clock.paused (game dt = 0); the render loop keeps running.
  onStateChange(next) {
    this.clock.paused = next !== State.PLAYING;
    const stats = `SCORE ${this.score}   TIME ${this.clock.elapsed.toFixed(1)} s`;
    this.overlay.innerHTML = {
      [State.START]: `<h1>FORMULA 405</h1>ISTANBUL GP 2027\n\n${CONTROLS.join('\n')}\n\nPress SPACE to start`,
      [State.PAUSED]: '<h1>PAUSED</h1>Press P to resume',
      [State.GOD]: '',
      [State.PLAYING]: '',
      [State.GAME_OVER]: `<h1>GAME OVER</h1>${stats}\n\nPress R to restart`,
      [State.WIN]: `<h1>YOU MADE IT TO ISTANBUL PARK</h1>${stats}\n\nPress R to restart`,
    }[next];
  }

  frame() {
    const dt = this.clock.tick(); // 0 whenever the game is not PLAYING
    const inp = this.input;

    // Remember whether we were playing at the START of the frame, so the SPACE press that
    // starts the game is not also treated as a laser shot.
    const wasPlaying = this.state.is(State.PLAYING);

    if (inp.wasPressed('Space')) this.state.startPressed();
    if (inp.wasPressed('KeyP')) this.state.togglePause();
    if (inp.wasPressed('KeyG')) this.state.toggleGod();
    if (inp.wasPressed('KeyR')) {
      this.resetRun();
      this.state.restart();
      this.clock.paused = false;
    }

    if (wasPlaying && this.state.is(State.PLAYING)) this.updateGame(dt, inp);

    // TEMPORARY rigid follow camera (Phase C replaces it with Bezier cameras).
    const s = this.ship.position;
    this.camera.position.set(s.x * 0.6, s.y * 0.6 + 3, s.z + 10);
    this.camera.lookAt(s.x * 0.6, s.y * 0.6, s.z - 30);

    this.hud.update(this.ship.lives, this.score, this.distanceToWin(), this.ship.speed);
    this.debug.textContent =
      `state=${this.state.current}  t=${this.clock.elapsed.toFixed(1)}s  dt=${(dt * 1000).toFixed(1)}ms`;

    this.renderer.render(this.scene, this.camera); // always renders, even when dt = 0
    inp.endFrame();
  }

  /** Distance still to fly until the ship enters the win sphere (0 = arrived). */
  distanceToWin() {
    return this.ship.position.distanceTo(this.planet.position) - this.planet.winRadius;
  }

  /** One game tick. Order matters: move things first, then test collisions. */
  updateGame(dt, inp) {
    this.ship.update(dt, inp);
    this.planet.update(dt);
    this.asteroids.update(dt);

    // G4: fire (hold SPACE; rate limited by LASER.cooldown)
    if (inp.isDown('Space')) this.laser.tryFire(this.ship.noseWorld(this._tmp));

    // Laser vs asteroids: segment ray-sphere test, +1 point per kill (G6)
    this.laser.update(dt, this.asteroids, (i, point) => {
      this.asteroids.destroy(i);
      this.score += 1;
      this.explosions.spawn(point, this.asteroids.radius[i], 0xffaa33);
    });

    // G5: ship vs asteroids (sphere-sphere). Skipped while invulnerable. One hit per frame.
    if (!this.ship.invulnerable) {
      for (let i = 0; i < this.asteroids.count; i++) {
        if (!this.asteroids.alive[i]) continue;
        if (sphereSphere(this.ship.position, this.ship.radius, this.asteroids.pos[i], this.asteroids.radius[i])) {
          this.explosions.spawn(this.asteroids.pos[i], this.asteroids.radius[i], 0xff3300);
          this.asteroids.destroy(i);
          this.ship.hit();
          break;
        }
      }
    }
    this.explosions.update(dt);

    // End conditions. Lose check first: arriving with 0 lives is not a win.
    if (this.ship.lives <= 0) this.state.set(State.GAME_OVER);
    else if (this.distanceToWin() <= 0) this.state.set(State.WIN);
  }

  onResize() {
    this.camera.aspect = innerWidth / innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(innerWidth, innerHeight);
  }
}