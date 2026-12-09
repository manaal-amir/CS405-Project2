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
import { BackgroundPlanets } from './scene/BackgroundPlanets.js';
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
 *  [x] Phase E.1 (presentation only): cleaner start/win/game-over overlays, planet atmosphere/terminator/cloud polish,
 *      strait moved south, decorative background planets (scene/BackgroundPlanets.js; no collision, not in any loop).
 *  Fallbacks (the game keeps running): post-processing fails -> plain render; TSL planet material fails -> built-in
 *  sphere UVs; win sequence fails -> plain win screen.
 *  Remaining for the student: GitHub URL in README, screenshots in report/, record the 20 s video, convert report to PDF.
 * ------------------------------------------------------------------------------ */

// Single source of truth for the start screen (G1: the controls must be shown). Keep in sync with what is implemented.
const CONTROLS = [
  ['← ↑ ↓ →', 'steer'],
  ['W / S', 'speed up / down'],
  ['SPACE', 'fire laser'],
  ['V', 'switch chase / cockpit view'],
  ['ENTER', 'skip the intro fly-in'],
  ['P', 'pause'],
  ['G', 'god mode: drag to look, WASD move, Q / E down / up, SHIFT fast; G again flies back and resumes'],
  ['R', 'restart'],
];
const SCENARIO = 'The 2027 Turkish Grand Prix is three months away. Your alien racer has one shot to reach Istanbul Park in time.';

// Overlay styling (start / paused / win / game over). Injected here so index.html stays untouched; selectors start with #overlay
// so they win over the base #overlay rules in index.html.
const OVERLAY_CSS = `
#overlay .ov-card{pointer-events:none;white-space:normal;text-shadow:none;text-align:left;box-sizing:border-box;
  font-family:'Segoe UI',system-ui,-apple-system,Roboto,Helvetica,Arial,sans-serif;color:#fff;
  background:rgba(6,8,14,.74);border-left:4px solid #e10600;padding:28px 36px 26px;width:min(600px,90vw);
  box-shadow:0 10px 44px rgba(0,0,0,.55)}
#overlay .ov-card.center{text-align:center;border-left:none;border-top:4px solid #e10600;width:min(680px,90vw)}
#overlay .ov-card.win{width:min(480px,86vw)}
#overlay .ov-card:not(.center) .ov-stats{justify-content:flex-start}
#overlay .ov-title{margin:0;font-size:clamp(34px,5vw,56px);font-weight:800;font-style:italic;letter-spacing:.05em;line-height:1.05;text-transform:uppercase}
#overlay .ov-title.sm{font-size:clamp(24px,3.2vw,38px);line-height:1.2}
#overlay .ov-title b{color:#e10600}
#overlay .ov-accent{color:#e10600;font-style:normal;font-weight:600;text-transform:none;letter-spacing:.02em}
#overlay .ov-sub{margin:8px 0 0;font-size:15px;font-weight:600;letter-spacing:.42em;color:#e10600}
#overlay .ov-scenario{margin:18px 0 20px;font-size:15px;line-height:1.55;color:#cfd3dc}
#overlay .ov-controls{display:grid;grid-template-columns:max-content 1fr;gap:7px 16px;align-items:center;margin:0 0 22px;font-size:14px;color:#e8eaf0}
#overlay kbd{display:inline-block;min-width:24px;padding:2px 8px;border:1px solid rgba(255,255,255,.35);border-bottom-width:2px;
  border-radius:4px;background:rgba(255,255,255,.08);font:600 12px/18px 'Segoe UI',system-ui,sans-serif;color:#fff;text-align:center;white-space:nowrap}
#overlay .ov-prompt{font-size:14px;font-weight:600;letter-spacing:.2em;animation:ovPulse 1.6s ease-in-out infinite}
@keyframes ovPulse{0%,100%{opacity:1}50%{opacity:.35}}
#overlay .ov-stats{display:flex;gap:18px;justify-content:center;margin:22px 0 20px}
#overlay .ov-stat{min-width:130px;padding:10px 20px 8px;background:rgba(255,255,255,.06);border-bottom:3px solid #e10600}
#overlay .ov-stat .n{font-size:34px;font-weight:700;line-height:1.15}
#overlay .ov-stat .l{font-size:11px;font-weight:600;letter-spacing:.3em;color:#e10600}
`;

export class OrionRunner405 {
  constructor(container) {
    this.container = container;
    this.overlay = document.getElementById('overlay');
    this.debug = document.getElementById('debug');

    // Small hint line at the bottom of the screen (used by God mode)
    this.hint = document.createElement('div');
    this.hint.style.cssText = 'position:fixed;left:0;right:0;bottom:10px;text-align:center;' +
      "font:14px 'Courier New',monospace;color:#fff;text-shadow:0 0 6px #e10600;pointer-events:none";
    document.body.appendChild(this.hint);

    if (!document.getElementById('ov-style')) {
      const st = document.createElement('style'); st.id = 'ov-style'; st.textContent = OVERLAY_CSS; document.head.appendChild(st);
    }
    this.clock = new Clock();
    this.state = new GameState((n, o) => this.onStateChange(n, o));
    this.score = 0;
    this.camMode = 'intro';       // 'intro' | 'view'  (God mode is the GOD game state)
    this.post = null;
    this.winCar = null;
    this.backdrop = null;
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
    try { this.backdrop = new BackgroundPlanets(this.scene, Math.min(aniso, 8)); }   // scenery only: not in any loop, not collidable
    catch (e) { console.warn('[backdrop] background planets disabled:', e); this.backdrop = null; }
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

    console.log("ORION-405 ready");   // required log line (project brief): printed once, when the game has been initialised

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

  /** HTML for the overlay of each state. Presentation only: it reads score/time, never writes game state. */
  overlayHTML(next) {
    const stats = `<div class="ov-stats"><div class="ov-stat"><div class="n">${this.score}</div><div class="l">SCORE</div></div>` +
      `<div class="ov-stat"><div class="n">${this.clock.elapsed.toFixed(1)} s</div><div class="l">TIME</div></div></div>`;
    switch (next) {
      case State.START:
        return '<div class="ov-card"><div class="ov-title">Formula <b>405</b></div><div class="ov-sub">ISTANBUL GP 2027</div>' +
          `<p class="ov-scenario">${SCENARIO}</p>` +
          `<div class="ov-controls">${CONTROLS.map(([k, a]) => `<kbd>${k}</kbd><span>${a}</span>`).join('')}</div>` +
          '<div class="ov-prompt">PRESS <kbd>SPACE</kbd> TO START</div></div>';
      case State.PAUSED:
        return '<div class="ov-card center"><div class="ov-title">Paused</div><p class="ov-scenario">&nbsp;</p><div class="ov-prompt">PRESS <kbd>P</kbd> TO RESUME</div></div>';
      case State.GAME_OVER:
        return `<div class="ov-card center"><div class="ov-title">Game over</div>${stats}<div class="ov-prompt">PRESS <kbd>R</kbd> TO RESTART</div></div>`;
      case State.WIN:
        return '<div class="ov-card win"><div class="ov-title sm">You made it to Istanbul Park <span class="ov-accent">— quali starts soon.</span></div>' +
          `${stats}<div class="ov-prompt">PRESS <kbd>R</kbd> TO RESTART</div></div>`;
      default:
        return '';
    }
  }

  // Pause = clock.paused (game dt = 0); the render loop keeps running.
  onStateChange(next) {
    this.clock.paused = next !== State.PLAYING;
    this.overlay.innerHTML = this.overlayHTML(next);
    this.hint.textContent = next === State.GOD
      ? 'GOD MODE · drag = look · WASD move · Q/E down/up · SHIFT fast · G = fly back and resume' : '';
    // Layout: the START and WIN cards sit on the left (so the intro shot / the ship -> F1 car animation stay visible on the
    // right); every other overlay is centred.
    const left = next === State.START || next === State.WIN;
    this.overlay.style.justifyContent = 'center';
    this.overlay.style.alignItems = left ? 'flex-start' : 'center';
    this.overlay.style.paddingTop = '0';
    this.overlay.style.paddingLeft = left ? '6vw' : '0';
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