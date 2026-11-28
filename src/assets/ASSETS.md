# ASSETS

Every asset is generated in code (no downloaded files, so no third-party licences).
Original work by the author with AI assistance (see README, AI use). Generators: `src/assets/proceduralTextures.js`.

| Asset | Used for | How it is made | Colour space |
|---|---|---|---|
| Planet albedo 4096x2048 | T2 planet colour, stylised Istanbul Park circuit, strait ("Bosphorus"), city blocks | 1024x512 3D-noise terrain upscaled + Canvas2D vector detail | sRGB |
| Planet night lights 2048x1024 | T6 emissive map (city lights, glowing circuit) | Canvas2D dots + glowing path | sRGB |
| Sky 4096x2048 | T3 sky sphere | 3D-noise nebula (teal/amber) + 9000 stars | sRGB |
| Rock albedo 512x256 | T1 asteroids | noise + crater shading | sRGB |
| Crater normal map 512x256 | T4 asteroids | crater height field -> normals | linear (data) |
| Ship livery 1024x512 | T1 ship hull/nose | Canvas2D (red, white stripe, "405") | sRGB |
| Ship roughness/metalness 256x256 | T6 non-colour use | generated per-pixel (G = roughness, B = metalness) | linear (data) |
| Carbon weave + normal 128x128 | T1/T4 wings | weave height function | sRGB / linear |
| Engine emissive 256x128 | T6 emissive | rings + vent slots | sRGB |
| Glow / spark sprites 128x128 | T6 alpha, particles | radial gradients | sRGB (alpha) |
| Laser bolt 64x256 | T6 alpha, laser | per-pixel core + halo | sRGB (alpha) |
