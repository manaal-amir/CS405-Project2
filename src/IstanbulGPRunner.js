import * as THREE from 'three/webgpu';
import { Clock } from './core/Clock.js';
import { Input } from './core/Input.js';
import { GameState, State } from './core/GameState.js';
import { sphereSphere } from './math/Collision.js';
import { Ship, SHIP } from './scene/Ship.js';
import { Planet } from './scene/Planet.js';
import { Asteroids } from './scene/Asteroids.js';
import { Laser } from './scene/Laser.js';
import { Sky } from './scene/Sky.js';
import { WinCar } from './scene/WinCar.js';
import { ParticleSystem } from './render/particles.js';
import {
  SUN_DIR, createTextures, createPlanetMaterial, createAsteroidMaterial,
  createShipMaterials, createLaserMaterial, createSkyMaterial,
} from './render/materials.js';
import { IntroCam } from './cameras/IntroCam.js';
import { ViewSwitch } from './cameras/ViewSwitch.js';
import { GodCam } from './cameras/GodCam.js';
import { HUD } from './hud/HUD.js';

/* ------------------------------------------------------------------------------
 * STATUS
 *  [x] Phase A-B: skeleton, game loop (G1-G8), asteroid InstancedMesh, laser, collisions, HUD.
 *  [x] Phase C: Bezier intro / chase / cockpit-view cameras, God mode (free cam + Bezier return), ship scene graph.
 *  [x] Phase D: T1-T6 textures, TSL planet + u-seam fix, sky, S3 sun + day/night, particles, bloom + red hit flash.
 *  [x] Phase E: theme polish (textures/tints only), win-screen ship -> F1 car (scene/WinCar.js, presentation only),
 *      README, ASSETS.md, report scaffolding, video checklist.
 *  Fallbacks (the game keeps running): post-processing fails -> plain render; TSL planet material fails -> built-in
 *  sphere UVs; win sequence fails -> plain win screen.
 *  Remaining for the student: GitHub URL in README, screenshots in report/, record the 20 s video, convert report to PDF.
 * ------------------------------------------------------------------------------ */

// Single source of truth for the start screen. Keep in sync with what is implemented.
const CONTROLS = [
  '← ↑ ↓ →   steer',
  'W / S     speed up / down',
  'SPACE     fire laser',
  'V         switch chase / cockpit view',
  'ENTER     skip the intro fly-in',
  'P         pause',
  'G         god mode: drag = look, WASD move, Q/E down/up, SHIFT fast; G again = fly back and resume',
  'R         restart',
];

export class IstanbulGPRunner {
  constructor(container) {
    this.container = container;
    this.overlay = document.getElementById('overlay');
    this.debug = document.getElementById('debug');

    // Small hint line at the bottom of the screen (used by God mode)
    this.hint = document.createElement('div');
    this.hint.style.cssText = 'position:fixed;left:0;right:0;bottom:10px;text-align:center;' +
      "font:14px 'Courier New',monospace;color:#fff;text-shadow:0 0 6px #e10600;pointer-events:none";
    document.body.appendChild(this.hint);

    this.clock = new Clock();
    this.state = new GameState((n, o) => this.onStateChange(n, o));
    this.score = 0;
    this.camMode = 'intro';       // 'intro' | 'view'  (God mode is the GOD game state)
    this.post = null;
    this.winCar = null;
    this._tmp = new THREE.Vector3();
  }

  async init() {
    this.renderer = new THREE.WebGPURenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.setSize(innerWidth, innerHeight);
    this.container.appendChild(this.renderer.domElement);
    await this.renderer.init();

    this.input = new Input(this.renderer.domElement);

    // Procedural textures take a few seconds: show a message first, and let the browser paint it.
    this.overlay.textContent = 'GENERATING TEXTURES…';
    await new Promise((r) => setTimeout(r, 50));
    const aniso = this.renderer.getMaxAnisotropy?.() ?? 4;
    const tex = createTextures(Math.min(aniso, 8));
    this.tex = tex;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x02030a);
    // Near 0.5 / far 20000. The planet is ~3000 away; ship/asteroids are within ~100 of the camera.
    this.camera = new THREE.PerspectiveCamera(60, innerWidth / innerHeight, 0.5, 20000);

    // Star (S3): directional light = parallel rays from a very distant sun. Same direction as the planet shader's night mask.
    this.sun = new THREE.DirectionalLight(0xfff2d6, 3.0);
    this.sun.position.copy(SUN_DIR).multiplyScalar(1000);
    this.scene.add(this.sun);
    this.scene.add(new THREE.AmbientLight(0x223355, 0.4));

    const asteroidMat = createAsteroidMaterial(tex);
    this.sky = new Sky(this.scene, createSkyMaterial(tex));
    const shipMats = createShipMaterials(tex);
    this.ship = new Ship(this.scene, shipMats);
    this.planet = new Planet(this.scene, createPlanetMaterial(tex));
    this.asteroids = new Asteroids(this.scene, asteroidMat);
    this.laser = new Laser(this.scene, createLaserMaterial(tex));
    this.particles = new ParticleSystem(this.scene, tex, asteroidMat);
    try { this.winCar = new WinCar(this.scene, shipMats, tex, this.camera); }   // presentation only; the game works without it
    catch (e) { console.warn('[win] car sequence unavailable:', e); this.winCar = null; }
    this.intro = new IntroCam();
    this.view = new ViewSwitch();
    this.godCam = new GodCam();
    this.hud = new HUD(SHIP.lives);
    console.log('Ship scene graph depth (levels, root = 1):', this.ship.sceneGraphDepth());

    // Post-processing is loaded defensively: if this build's API differs, the game still runs (without bloom/flash).
    try {
      const { PostFX } = await import('./render/post.js');
      this.post = new PostFX(this.renderer, this.scene, this.camera);
    } catch (e) {
      console.warn('[post] bloom + hit flash disabled:', e);
      this.post = null;
    }

    addEventListener('resize', () => this.onResize());
    this.resetRun();
    this.onStateChange(State.START, null);

    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Restart without reloading the page (G8): rebuild every piece of game state. */
  resetRun() {
    this.winCar?.reset();          // restore the real ship if the win animation had hidden it
    this.score = 0;
    this.clock.reset();
    this.ship.reset();
    this.planet.reset();
    this.asteroids.reset();
    this.laser.reset();
    this.particles.reset();
    this.post?.reset();
    this.intro.reset();
    this.view.reset();
    this.godCam.reset();
    this.camMode = 'intro';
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
    this.hint.textContent = next === State.GOD
      ? 'GOD MODE · drag = look · WASD move · Q/E down/up · SHIFT fast · G = fly back and resume' : '';
    // On WIN the text moves to the top so the ship -> F1 car animation stays visible in the middle
    this.overlay.style.justifyContent = next === State.WIN ? 'flex-start' : 'center';
    this.overlay.style.paddingTop = next === State.WIN ? '7vh' : '0';
    if (next === State.WIN) this.startWinSequence();
  }

  /** Presentation only. Any failure leaves the plain win screen (the overlay text is already set). */
  startWinSequence() {
    if (!this.winCar) return;
    try { this.winCar.start(this.ship, this.planet, this.particles); }
    catch (e) { console.warn('[win] sequence disabled:', e); this.winCar.abort(); this.winCar = null; }
  }
  updateWinSequence() {
    if (!this.winCar || !this.state.is(State.WIN)) return;
    try { this.winCar.update(this.clock.realDt); }
    catch (e) { console.warn('[win] sequence aborted:', e); this.winCar.abort(); this.winCar = null; }
  }

  frame() {
    const dt = this.clock.tick(); // GAME dt: 0 whenever the game is not PLAYING
    const inp = this.input;

    // Remember whether we were playing at the START of the frame, so the key press that
    // starts the game is not also treated as a laser shot.
    const wasPlaying = this.state.is(State.PLAYING);

    if (inp.wasPressed('Space')) this.state.startPressed();
    if (inp.wasPressed('KeyP')) this.state.togglePause();
    if (inp.wasPressed('KeyG')) {
      if (wasPlaying && this.state.is(State.PLAYING)) this.enterGodMode();
      else if (this.state.is(State.GOD)) this.beginGodReturn();
    }
    if (inp.wasPressed('KeyR')) {
      this.resetRun();
      this.state.restart();
      this.clock.paused = false;
    }
    if (wasPlaying && this.state.is(State.PLAYING)) {
      if (inp.wasPressed('KeyV') && this.camMode === 'view') this.view.toggle(this.ship);
      if (inp.wasPressed('Enter') && this.camMode === 'intro') this.intro.finish();
    }

    if (wasPlaying && this.state.is(State.PLAYING)) this.updateGame(dt, inp);
    this.updateWinSequence();      // presentation only: animates the WIN screen, does nothing in other states

    this.updateCamera(dt);

    // Things that depend on where the camera ended up this frame (run even when paused / in God mode)
    this.sky.follow(this.camera);
    this.particles.syncToCamera(this.camera);
    this.post?.update(dt);

    this.hud.update(this.ship.lives, this.score, this.distanceToWin(), this.ship.speed);
    this.debug.textContent =
      `state=${this.state.current}  cam=${this.camLabel()}  t=${this.clock.elapsed.toFixed(1)}s  dt=${(dt * 1000).toFixed(1)}ms`;

    // Always renders, even when dt = 0 (pause stops the game clock, not the render loop).
    // Exactly ONE render path per frame: the post pipeline (it renders the scene itself) or the plain renderer.
    this.renderFrame();
    inp.endFrame();
  }

  /** Post pipeline if it built, otherwise plain render. If the pipeline THROWS while rendering, switch it off for good
   *  and draw this frame plainly, so a post-processing failure degrades the look instead of freezing the game. */
  renderFrame() {
    if (this.post) {
      try { this.post.render(); return; }
      catch (e) { console.warn('[post] render failed, falling back to plain rendering:', e); this.post = null; }
    }
    this.renderer.render(this.scene, this.camera);
  }

  camLabel() {
    if (this.state.is(State.GOD)) return `god-${this.godCam.phase}`;
    return this.camMode === 'intro' ? 'intro' : this.view.mode;
  }

  /** The camera that currently drives the game view. */
  get gameRig() { return this.camMode === 'intro' ? this.intro : this.view; }

  enterGodMode() {
    const rig = this.gameRig;
    this.state.toggleGod();                    // PLAYING -> GOD: game clock stops (dt = 0)
    this.godCam.enter(rig.pos, rig.look);      // free camera starts exactly where the game camera is
  }

  beginGodReturn() {
    if (this.godCam.phase !== 'free') return;
    const rig = this.gameRig;                  // the game is frozen, so the rig's pose/velocity are exactly where we resume
    this.godCam.beginReturn(rig.pos, rig.look, rig.posVel, rig.lookVel);
    this.hint.textContent = 'returning to the game camera…';
  }

  /** Drives this.camera. Gameplay cameras use the GAME dt (they freeze on pause); God mode uses real time. */
  updateCamera(dt) {
    const ship = this.ship;

    if (this.state.is(State.GOD)) {
      this.godCam.update(this.clock.realDt, this.input);
      if (this.godCam.returnDone) {
        this.godCam.reset();
        this.state.toggleGod();                // GOD -> PLAYING: the clock resumes
      }
      this.camera.position.copy(this.godCam.pos);
      this.camera.lookAt(this.godCam.look);
      return;
    }

    if (this.camMode === 'intro') {
      this.intro.update(dt, ship);
      if (this.intro.finished) {               // hand over to the chase camera with the intro's exact pose AND velocity
        const i = this.intro;
        this.view.start(i.pos, i.posVel, i.look, i.lookVel, ship, i.skipped ? 1.2 : undefined, i.skipped ? 0.8 : undefined);
        this.camMode = 'view';
      }
    }
    if (this.camMode === 'view') this.view.update(dt, ship);

    const rig = this.gameRig;
    this.camera.position.copy(rig.pos);
    this.camera.lookAt(rig.look);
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

    // Engine exhaust trail (particles). Throttle 0..1 from the current speed.
    if (this.ship.group.visible) {
      const throttle = (this.ship.speed - SHIP.minSpeed) / (SHIP.maxSpeed - SHIP.minSpeed);
      this.particles.emitExhaust(this.ship.nozzleWorld(this._tmp), this.ship.velocity, dt, throttle);
    }

    // G4: fire (hold SPACE; rate limited by LASER.cooldown)
    if (inp.isDown('Space')) this.laser.tryFire(this.ship.noseWorld(this._tmp));

    // Laser vs asteroids: segment ray-sphere test, +1 point per kill (G6)
    this.laser.update(dt, this.asteroids, (i, point) => {
      this.asteroids.destroy(i);
      this.score += 1;
      this.particles.explosion(point, this.asteroids.radius[i], 'rock', this.asteroids.colors[i]);
    });

    // G5: ship vs asteroids (sphere-sphere). Skipped while invulnerable. One hit per frame.
    if (!this.ship.invulnerable) {
      for (let i = 0; i < this.asteroids.count; i++) {
        if (!this.asteroids.alive[i]) continue;
        if (sphereSphere(this.ship.position, this.ship.radius, this.asteroids.pos[i], this.asteroids.radius[i])) {
          this.particles.explosion(this.asteroids.pos[i], this.asteroids.radius[i], 'hit', this.asteroids.colors[i]);
          this.asteroids.destroy(i);
          this.ship.hit();
          this.post?.hitFlash();                // red full-screen flash (post-processing)
          break;
        }
      }
    }
    this.particles.update(dt);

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