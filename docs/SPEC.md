# Kamakura-Kōkō-mae Crossing No.1 — shared build spec

A photoreal, real-time **Three.js r187 (WebGPU renderer + TSL)** first-person scene of 鎌倉高校前1号踏切
(the famous Enoden level crossing at the foot of a slope, Route 134 and Sagami Bay behind it) at
**golden hour in mid-December** — low sun (≈6.5° elevation) from the WSW over the sea and Enoshima.
Several people build parts in parallel. Read this whole file before writing code.

Project root (= server root): the folder containing this `docs/` folder. Use absolute paths in shell commands.

## 1. Running & checking your work

* A static server is ALREADY running: `http://localhost:8123/` (do NOT start another one, do not kill it).
* Preview harness: `http://localhost:8123/dev.html?m=<module>[,<module>…]&cam=x,y,z&look=x,y,z`
  * `m` = module paths under `src/` without `.js`, e.g. `m=props/crossing` or `m=world/near,props/crossing`.
  * `cam`/`look` camera position / target, `fov` (deg, default 60), `exp` exposure (default 1),
    `t=SECONDS` simulate `update(dt,t)` up to t then freeze (deterministic), `frames=N` frames before capture,
    `sunaz`/`sunel` sun override, `gallery=1` material gallery, `noground=1` hide placeholder ground.
  * Any other query param reaches modules as `ctx.params.get('name')` (e.g. `warn=1`).
  * If `world/near` is not loaded, a crude placeholder ground (slope road, crossing deck, track, Route 134,
    seawall, beach, sea) is drawn so you can judge your work in context.
* Screenshot (headless Chrome, real GPU, WebGPU):
  ```
  node tools/shot.mjs --url "http://localhost:8123/dev.html?m=props/crossing&cam=8,2,-9&look=0,1.5,0" --out /ABS/PATH/name.jpg --w 1280 --h 720
  ```
  It prints page console errors/warnings and `__info` (backend, drawCalls, triangles…). Then LOOK at the
  image with your image-reading tool. Iterate until it looks right. Save shots under your own scratch folder
  (e.g. a `shots/<your-package>/` subfolder).
* Do not use the interactive Browser pane (another person uses it). Use `tools/shot.mjs`.

## 2. World layout — `src/config.js` is the single source of truth

Read `src/config.js` fully. Summary (metres, +Y up):

* **+X = east** along the track (toward Shichirigahama/Kamakura), **−X = west** (station at x≈−150…−222, Koshigoe, Enoshima).
* **+Z = south** (Route 134, beach, sea), **−Z = north** (up the slope).
* Origin = crossing centre, **y = 0 = rail top / crossing surface** (≈ 10 m above sea level). `SEA_LEVEL = −10`.
* Looking down the slope toward the sea (camera facing +Z): **east (+X) is on the LEFT, west (−X) on the RIGHT**.
  The sun (`sunDirection()` ≈ (−0.77, 0.11, 0.62)) and Enoshima (≈ x −1880, z +1042) are ahead-RIGHT.
  Shadows therefore fall toward +X/−Z (back-left, toward a viewer on the slope). Long shadows (6 m object → ~55 m shadow).
* **Track**: single track along X at z = 0, gauge 1.067, rail top y = 0, sleepers top y = −0.155, ballast bed
  top half-width 1.35, toe half-width 2.05 at y = −0.45. Catenary poles on the NORTH side at z = −2.75.
  Contact wire y = 5.0, messenger y = 5.9. Station platform on the NORTH side, x ∈ [−222, −150], z ∈ [−4.6, −1.55], top y = 0.95.
* **Crossing deck**: x ∈ [−5.2, 5.2], z ∈ [−2.15, 2.15] at y = 0. Warning devices + barriers at NE corner (4.15, −3.05)
  facing north (toward −Z) and SW corner (−4.15, 3.05) facing south (+Z). Zebra crosswalk on the slope road
  z ∈ [−6.4, −3.4]; stop line z = −7.0.
* **Slope road**: carriageway x ∈ [−3, 3] (no centre line), west sidewalk x ∈ [−4.8, −3.0], east sidewalk x ∈ [3.0, 4.9],
  sidewalks raised 0.15. Surface height `slopeY(z)` (≈10 % grade, gentle near the crossing). Runs to z = −240.
* **Route 134**: y = −0.22; north strip z ∈ [2.15, 3.4] (+0.15); carriageway z ∈ [3.4, 12.0] (eastbound lane centre z 5.75,
  westbound z 9.65, yellow centre line z 7.7 — Japan drives on the LEFT); sea-side sidewalk z ∈ [12.0, 14.6] (+0.15);
  low concrete parapet z ∈ [14.6, 14.9], 0.8 m tall. Extends x ∈ [−1100, 1100].
* **Seawall / beach**: wall face from z 14.9 (top) down to z 19.2 at y = −6.9 (≈7 m drop!), concrete stairs to the beach at
  x ∈ [6.4, 8.6]; sand `beachY(z)` slopes to the waterline at z ≈ 40.5 (y = −10), then the sea bed shelves down.
* `groundY(x,z)` gives the public walkable surface height; `slopeY`, `beachY` for specific parts.

## 3. Module contract

```js
// src/<area>/<name>.js
export async function build(ctx) {
  const { THREE, TSL, cfg, geom, mat } = ctx;
  const root = new THREE.Group();
  ...
  return { root, update(dt, t) { /* optional per-frame animation */ }, /* optional extra API */ };
}
```
`ctx` fields:
* `THREE` = `three/webgpu` namespace, `TSL` = `three/tsl` namespace, `renderer`, `scene`, `camera`.
* `cfg` = `src/config.js` module, `geom` = `src/util/geom.js` (Batcher, catenaryPoints, wireGeometry, cylinderBetween,
  boxGeometryMeters, extrudeProfile, rng, canvasTexture), `mat(name, overrides?)` = shared material library.
* `sunDir` (Vector3 toward the sun), `params` (URLSearchParams), `loadTexture(url, {srgb, repeat})`.
* `addCollider(shape)` — solid obstacles for the walking player:
  `{type:'box', min:[x,y,z], max:[x,y,z]}` | `{type:'obb', center:[x,y,z], half:[hx,hy,hz], rotY}` | `{type:'cyl', x, z, r, y0, y1}`.
* `addWalkable(mesh)` — low-poly meshes the player can stand on (raycast down). May be invisible helpers (`visible=false`).
  Only for things you own that people walk on (roads, sidewalks, stairs, beach, platform).

Rules:
* Import three as `import * as THREE from 'three/webgpu'` / `from 'three/tsl'`, or just use `ctx.THREE`. Addons from `three/addons/…`.
* Do NOT add to `ctx.scene` directly; return everything under `root`. Do not modify `src/config.js`, `src/materials.js`,
  `src/util/geom.js`, `src/dev/*`, `tools/*` (shared; owned by the lead). Put helpers in your own files.
* No network assets, no external textures/models, no logos/trademarks (generic “江ノ島電鉄”-style livery is fine,
  but no company logo marks). Text on signs: render with canvas (`geom.canvasTexture`) using generic fonts.
* Deterministic: use `geom.rng(seed)` not `Math.random()` for layout.

## 4. Materials

Use the shared library for anything generic: `mat('asphalt')`. Names (see `src/materials.js`):
* World-space mapped (static only, no UVs needed): `asphalt asphalt-old asphalt-patch sidewalk paver concrete
  concrete-weathered stone-masonry block-wall ballast gravel sand soil grass plaster-white plaster-cream tile-beige
  siding roof-tile-dark roof-metal wood-old sleeper-concrete`
* Object-space / uv (safe on moving parts): `steel-galvanized steel-rusty paint-white-metal paint-yellow paint-black
  paint-orange paint-gray paint-green stripes-yb rail-head rail-steel rubber-black concrete-pole wire wire-copper
  insulator glass-clear glass-window mirror chrome plastic-white plastic-gray fabric-dark`
* Variants: `mat('stripes-yb', { axis: 'x', period: 0.5 })`, `mat('paint-white-metal', { color: 0xf2f0ea })`,
  `mat('concrete', { side: THREE.DoubleSide })`. Variants are cached — call freely.
* The library is being upgraded with generated PBR textures in parallel — the API (names/options) stays the same.
  Build geometry with sensible normals and **UVs in metres** where you make your own textures.
* Own special materials are fine (emissive lamps, sign faces, decals, train livery, foliage cards): use
  `THREE.MeshStandardNodeMaterial` / `MeshPhysicalNodeMaterial` / `MeshBasicNodeMaterial` (node versions).
  `PCFSoftShadowMap` no longer exists. Avoid `onBeforeCompile` (not supported). TSL nodes (`colorNode`, `roughnessNode`,
  `normalNode`, `emissiveNode`, `positionNode`) are available for procedural effects.
* Lighting scale: sun DirectionalLight intensity ≈ 6 (warm), sky env ≈ 1. Lamps (crossing lights, headlights) use emissive
  with `emissiveIntensity` 15–80 so they bloom; lit interiors 2–5. Keep albedos physically plausible
  (asphalt ≈ 0.08–0.12, concrete ≈ 0.25–0.4, white paint ≈ 0.75, never pure 1.0 or 0.0).

## 5. Performance budget (the whole scene must run in real time on a laptop GPU)

* Merge static pieces per material with `geom.Batcher` (one draw call per material per module region).
  Use `THREE.InstancedMesh` for many identical things (sleepers, posts, bollards, leaves…).
* Per-package budgets (draw calls / triangles): near world ≤ 150 / 700k, track+south+distant ≤ 120 / 600k,
  crossing+overhead ≤ 90 / 350k, roadside ≤ 90 / 250k, vehicles ≤ 80 / 400k.
* `castShadow` only for things whose shadow matters (buildings, walls, poles, devices, train, cars — not wires, decals,
  tiny bolts, distant scenery). `receiveShadow = true` on almost everything near.
* Detail where the eye goes (within ~60 m of the crossing and the slope); simplify far away.
* Build time per module < ~1.5 s.

## 6. Look & realism goals

Photographic, not "CG clean". Everyday wear and seaside ageing: rust and salt bloom on metal, worn/patched asphalt,
faded/peeling paint markings, streaked concrete with algae at the base, dirty edges, slight irregularity
(nothing perfectly straight/aligned/clean). Real-world scale is crucial (door 2.0 m, step 0.17 m, curb 0.15 m,
utility pole ~12–14 m, crossing light lamps ~0.3 m dia., car 4.4 × 1.7 × 1.5 m, Enoden car ≈ 12.7 m × 2.45 m × 3.6 m body).
Matte (asphalt, ballast, concrete, sand) vs glossy (car paint, glass, rail heads, wet sand, the sea) contrast matters.

Reference photos r01 … r25 (gathered from the web during the build; not kept in this repo):
* r19, r25 — the classic view down the slope (east side: rough stone retaining wall with a beige tiled building and glass
  balcony rails on top; west side: sidewalk, curve mirror, hedge, relay box + signs; crossing painted yellow; zebra
  crosswalk; Route 134; low sea-side parapet with short posts; sea; many utility wires and one thick sagging black cable).
* r24 — at the crossing: raised barrier arms are tall vertical yellow/black poles, crossbuck (X) signs, red lamp pairs.
* r13, r21 — Enoden cars (cream upper body, green lower body and green roof band, grey roof with AC units, single-arm
  pantograph) passing the lowered barrier; catenary pole with cantilever bracket on the north side.
* r22 — looking east along the track: rough stone wall + building at the NE, ballast stained brown, yellow
  anti-trespass mats at the crossing edges, catenary pole, fence along the track.
* r06 — from the slope's west side looking SW: Enoshima on the horizon at the right, Route 134, sea-side sidewalk.
* Others (r01–r18, r20, r23) are more views of the same place — browse them.

## 7. Deliverable

Your module file(s) under your assigned paths, tested with screenshots from several angles, no console errors.
Finish with a short report: files, exported API, draw calls/triangles measured, known limitations.
