# Formula 405: Istanbul GP 2027 — CS405 Project 2 (Space Racer)

An alien racer flies a spaceship through an asteroid field to reach **Istanbul Park** for the 2027 Formula 1 Turkish Grand Prix.
Destroy asteroids with the laser (+1 point each), survive with three lives, and arrive at the planet — where the ship
transforms into an F1 car and drives down onto the circuit. The theme is visual identity only; the rules are exactly the
ones in the project brief.

- **GitHub repository:** `https://github.com/manaal-amir/CS405-Project2.git`
- **Student:** `Syeda Manaal Amir 33550`

## How to run

Requirements: Node.js 18+ and a current **Chrome or Edge** (WebGPU).

```bash
npm install
npm run dev
```

Open the local URL that Vite prints. `three` is pinned to **0.187.0** in `package.json` (exact version, no range).
On start the screen shows "GENERATING TEXTURES…" for about a second: every texture is generated in code (see Assets).

If a rendering feature is unavailable the game degrades instead of crashing: post-processing fails → plain render;
TSL planet material fails → the sphere's built-in UVs; win animation fails → the plain win screen. Each case logs a warning.

## Controls

| Key | Action |
|---|---|
| ← ↑ ↓ → | steer left / right / up / down |
| W / S | speed up / down (the ship can never stop: speed stays between 20 and 40 units/s) |
| SPACE | fire the laser (hold; fire rate limited to one bolt per 0.25 s). Also starts the game on the start screen |
| V | switch between chase view and cockpit view (animated along a Bézier curve) |
| ENTER | skip the intro fly-in |
| P | pause / resume |
| G | God mode: the game freezes and a free camera detaches. Drag the mouse = look, W A S D = move, Q / E = down / up, Shift = faster. Press **G again** to fly back along a Bézier curve; the game then resumes |
| R | restart without reloading the page |

HUD (always visible): lives, score, distance to the planet, speed.
States: start · playing · paused · God mode · game over · win.

## Game rules (G1–G8)

| ID | Requirement | Where (file → function) |
|---|---|---|
| G1 | Ship moves forward continuously; steering; speed limited to 20–40 | `src/scene/Ship.js` → `Ship.update()` |
| G2 | Target planet far ahead, grows on approach; win inside 1.5 × radius; run ≈ 64–128 s | `src/scene/Planet.js` → `Planet`; `src/IstanbulGPRunner.js` → `distanceToWin()` |
| G3 | 60 asteroids, tumbling, ~40 % drifting, varied scale/shape/tint | `src/scene/Asteroids.js` → `Asteroids.reset()`, `Asteroids.update()` |
| G4 | Laser with fire-rate limit; segment ray–sphere hit test; hit effect + 1 point | `src/scene/Laser.js` → `Laser.update()`; `src/math/Collision.js` → `segmentSphere()` |
| G5 | 3 lives, ~2 s invulnerability with blinking, game over at 0 | `src/math/Collision.js` → `sphereSphere()`; `src/scene/Ship.js` → `Ship.hit()` |
| G6 | Score = asteroids destroyed by the laser | `src/IstanbulGPRunner.js` → `updateGame()` |
| G7 | HUD with lives, score, distance | `src/hud/HUD.js` → `HUD.update()` |
| G8 | Start, playing, paused, God mode, game over, win; restart | `src/core/GameState.js` → `GameState`; `src/IstanbulGPRunner.js` → `resetRun()` |

All motion uses `speed × dt` (`src/core/Clock.js` → `Clock.tick()`), so the game behaves the same at 60 and 144 Hz.
Collision tests are written by hand (bounding spheres); there is no physics engine.

## Technique table

| ID | Technique | Where in the code (file → function / class) | Where it shows in the game |
|---|---|---|---|
| **T1** | UV-mapped textures, sRGB for colour maps and linear for data maps | `src/render/materials.js` → `colorTexture()`, `dataTexture()`, `createShipMaterials()`, `createAsteroidMaterial()`; `src/assets/proceduralTextures.js` → `genShipLivery()`, `genRockMaps()` | Red livery with "405" and crescent emblem on the ship; rock texture on every asteroid |
| **T2** | Planet: equirectangular texture, spherical mapping computed in TSL from the **object-space** position, **u seam handled** | `src/render/tsl/sphUV.js` → `sphUV()`, `sphericalTexture()`; `src/render/materials.js` → `createPlanetMaterial()` | The planet (Istanbul Park circuit, strait, clouds) stays glued to the surface while it spins; no seam line |
| **T3** | Sky sphere centred on the camera | `src/scene/Sky.js` → `Sky.follow()`; `src/render/materials.js` → `createSkyMaterial()`; `src/assets/proceduralTextures.js` → `genSky()` | Starry nebula and a crescent moon behind everything; the camera can never leave it |
| **T4** | Normal maps | `src/render/materials.js` → `createAsteroidMaterial()` (crater normal map), `createShipMaterials()` (carbon normal map); `src/assets/proceduralTextures.js` → `genRockMaps()`, `genCarbonNormal()`, `heightToNormalRGBA()` | Craters on asteroids; carbon weave on the wings |
| **T5** | Mipmaps + trilinear + anisotropic filtering on far-seen textures (the comment explains how the mip level is chosen) | `src/render/materials.js` → `colorTexture()`, `dataTexture()` (both call the private `applyFiltering()`) | Distant asteroids and the far planet stay smooth, no shimmer |
| **T6** | Textures used for something other than base colour | emissive: `createShipMaterials()` (engine `emissiveMap`), `createPlanetMaterial()` (night lights as `emissiveNode`); roughness/metalness: `genShipORM()` on the hull; alpha: `createLaserMaterial()` + `genLaserBolt()`, `genGlowSprite()`, `genSparkSprite()` — all in `src/render/materials.js` / `src/assets/proceduralTextures.js` | Glowing engine, city lights on the dark side, the laser bolt, explosion and exhaust glows |
| **S1** | Ship scene graph ≥ 3 levels with animated parts | `src/scene/Ship.js` → `Ship` (constructor), `Ship.update()`, `Ship.sceneGraphDepth()` | Console prints depth 6; the flame flickers and lengthens with speed, the front-wing flap tilts when climbing or diving |
| **S2a** | Intro fly-in: piecewise Bézier, C¹ at the joints, ends behind the ship | `src/cameras/IntroCam.js` → `IntroCam`; `src/math/Bezier.js` → `PiecewiseBezier.fromKnots()`, `PiecewiseBezier.maxJointError()` | The fly-in after pressing SPACE; console prints the joint error (≈ 0) |
| **S2b** | Chase camera: position and look-at trail the ship along Béziers (`t += dt / T`) | `src/cameras/ChaseCam.js` → `TrailFollower`, `ChaseCam`; `src/math/Bezier.js` → `makeC1Curve()` | The default view; it lags slightly behind sideways steering |
| **S2c** | Second view (cockpit), transition along a Bézier defined in the ship's local frame; C¹ rebuild `P1 = P0 + v·T/3` | `src/cameras/ViewSwitch.js` → `ViewSwitch.toggle()`, `ViewSwitch.update()` | Press V; press it again mid-transition to see the rebuild stay smooth |
| S2 | Hand-written cubic Bézier maths (de Casteljau and Bernstein) | `src/math/Bezier.js` → `deCasteljau()`, `bernstein()`, `bezierDerivative()`, `CubicBezier` | Drives every game camera |
| **S3** | Star as light source, PBR metallic–roughness materials, day/night boundary on the planet | `src/render/materials.js` → `SUN_DIR`, `createPlanetMaterial()`; `src/IstanbulGPRunner.js` → `init()` (the `DirectionalLight`) | The planet's lit side, its terminator, and city lights appearing only on the dark side |
| **S4** | God mode: G stops the game clock (dt = 0, rendering continues), free camera, G flies back along a Bézier then resumes | `src/cameras/GodCam.js` → `GodCam`; `src/IstanbulGPRunner.js` → `enterGodMode()`, `beginGodReturn()`, `updateCamera()`; `src/core/Clock.js` → `Clock` | Press G while playing |
| **3.3 ①** | **Instancing** | `src/scene/Asteroids.js` → `Asteroids` (one `InstancedMesh`, per-instance matrix and colour via `setColorAt`) | The whole asteroid field is one draw call; every asteroid has its own size, tint, tumble |
| **3.3 ②** | **Multi-pass post-processing**: bloom + red hit flash | `src/render/post.js` → `PostFX`; `src/IstanbulGPRunner.js` → `updateGame()` (calls `hitFlash()`), `renderFrame()` | Glow on lasers, flames, particles and city lights; the screen flashes red when an asteroid hits the ship |
| **3.3 ③** | **Particle effects**: simulation pool + GPU-instanced layers | `src/render/particles.js` → `ParticleSystem`, `ParticlePool`, `BillboardLayer`, `DebrisLayer`, `RateAccumulator` | Fireball, sparks and tumbling debris on every kill; engine exhaust trail |
| TSL | Required TSL effect | `src/render/tsl/sphUV.js` (T2) and the planet shader nodes in `src/render/materials.js` → `createPlanetMaterial()` (night mask, atmosphere rim, ocean gloss) | The planet |

Presentation extra (not one of the graded techniques): `src/scene/WinCar.js` → `WinCar` — on the win screen the planet turns
Istanbul Park toward the ship and the ship transforms into an F1 car that drives down onto the circuit.
It only hides/shows the ship and adds its own meshes; it does not change any game logic, collision or camera code.

## Project structure

```
index.html  package.json  vite.config.js  README.md  ASSETS.md
report/                  report.md, video-checklist.md, figures/, screenshots/
src/
  main.js                boot
  IstanbulGPRunner.js    main game class: loop, states, collisions, win/lose
  core/                  Clock.js (dt, pause = dt 0), Input.js, GameState.js
  math/                  Bezier.js, Collision.js
  scene/                 Ship.js, Asteroids.js, Planet.js, Sky.js, Laser.js, WinCar.js
  cameras/               IntroCam.js, ChaseCam.js, ViewSwitch.js, GodCam.js
  render/                materials.js, post.js, particles.js, tsl/sphUV.js
  assets/                proceduralTextures.js (all textures are generated here)
  hud/                   HUD.js
```

## Assets

**Generated in code — no external assets.** Every texture (planet, night lights, sky, rock, crater and carbon normal maps,
ship livery, roughness/metalness map, engine emissive map, particle and laser sprites) is produced at start-up by
`src/assets/proceduralTextures.js` from noise functions, Canvas 2D drawing and raw pixel buffers. Geometry is built from
Three.js primitives. No images, models, sounds or fonts are downloaded or bundled, so there are no third-party licences.
The only external runtime dependencies are Three.js (MIT licence) and Vite (MIT licence). The race number and team text on
the livery are rasterised from the browser's installed system font at run time (nothing is distributed). The crescent-and-star
is a generic geometric shape drawn in code. See `ASSETS.md`.

## Reused code

None. All code in this repository was written for this project. The spherical mapping, Bézier maths, camera code, collision
tests and particle system are my own implementations; the lab and Week 9 code were not copied.

## AI use
| Tool | What I asked | What I kept / changed |
|---|---|---|
| Claude (Anthropic) | To implement the project step by step from the brief and from a detailed specification I wrote (architecture, hard rules, the three chosen techniques, procedural-only assets, and theme). The work was split into phases: skeleton → game loop → cameras and scene graph → textures and effects → theme, README, and report. | I used Claude primarily as the project's engineer. I structured the collaboration so that Claude acted as the implementation lead while I acted as the client, reviewer, and tester. I provided the requirements, decided on the architecture, selected the class name `IstanbulGPRunner`, chose the project theme, and selected the three additional techniques. After each phase, I reviewed the results, tested the implementation, and requested specific changes where necessary, such as fixing the chase-camera jitter and ensuring the planet remained fully procedural. No implementation was accepted without my review and approval. |
| DeepSeek | To assist with planning, prompt design, and testing throughout the development process. I intentionally did not provide the complete project files, as I wanted it to focus on reviewing requirements and helping me verify behaviour rather than generating the entire solution independently. | I used DeepSeek as a product-management and quality-assurance assistant. It helped me break the project into manageable phases, suggested ways to communicate requirements more effectively to Claude, and generated test scenarios and verification steps for completed features. After Claude produced each implementation phase, I tested the result using these checks and reported the outcomes. Based on those test results, DeepSeek helped me formulate improved requirements and prompts for the next development phase. This created an iterative workflow in which Claude handled implementation, DeepSeek supported planning and testing, and I remained responsible for all decisions, reviews, testing, and final integration of the project. |

## Known limitations

- Needs a WebGPU-capable browser (current Chrome or Edge); no other browser is supported.
- During the win animation the camera stays where it was (camera code is unchanged), so the landing car becomes small.
- The planet spins slowly; at the end of a typical run Istanbul Park has rotated away from the ship, which is why the win
  animation first turns the planet back toward it.