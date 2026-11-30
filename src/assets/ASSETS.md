# ASSETS

**All assets are generated in code. No external or downloaded assets are used, so there are no third-party asset licences.**
Original work for this project (written with AI assistance — see README, "AI use"). Generators: `src/assets/proceduralTextures.js`;
colour-space and filtering set-up: `src/render/materials.js`.

| Asset | Used for | How it is made | Colour space |
|---|---|---|---|
| Planet albedo 4096×2048 | T2: planet colour; stylised Istanbul Park circuit, "Bosphorus" strait + Golden Horn, city blocks, baked clouds | 1024×512 3D-noise terrain upscaled + Canvas2D vector detail | sRGB |
| Planet night lights 2048×1024 | T6: emissive map (city lights, glowing circuit) | Canvas2D dots + glowing path | sRGB |
| Sky 4096×2048 | T3: sky sphere (teal/amber nebula, stars, crescent moon + star) | 3D-noise nebula + 9000 stars + Canvas2D | sRGB |
| Rock albedo 512×256 | T1: asteroids | noise + crater shading | sRGB |
| Crater normal map 512×256 | T4: asteroids | crater height field → normals | linear (data) |
| Ship livery 1024×512 | T1: ship hull and nose (red/white, yellow accents, "405", crescent emblem, text) | Canvas2D | sRGB |
| Ship roughness/metalness 256×256 | T6: non-colour use on the hull (G = roughness, B = metalness) | generated per pixel | linear (data) |
| Carbon weave 128×128 + normal map | T1/T4: wings and F1 car wings | weave height function | sRGB / linear |
| Engine emissive 256×128 | T6: emissive map on the engine | rings + vent slots | sRGB |
| Glow and spark sprites 128×128 | T6 (alpha): particles, win flash | radial gradients | sRGB (alpha) |
| Laser bolt 64×256 | T6 (alpha): laser | per-pixel core + halo | sRGB (alpha) |
| Background-planet maps 512×256 (×3) | decorative distant planets: amber gas giant, ice world, rust world | `genBackdropPlanet()`: banded or mottled noise on the sphere | sRGB |
| Geometry | ship, F1 car, asteroids, planet, background planets, sky sphere | Three.js primitives (capsule, cone, box, cylinder, icosphere, torus) + vertex displacement | — |

Notes
- Text on the livery (race number, team name) is rasterised from the browser's installed system font at run time; no font file is distributed.
- Software dependencies: Three.js 0.187.0 (MIT), Vite (MIT).
- Reused code: none.