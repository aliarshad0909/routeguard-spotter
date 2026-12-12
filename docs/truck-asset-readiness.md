# Truck asset readiness

Assessment of `routeguard-truck.zip` for Phase 2 web rendering. Every figure
below was measured by parsing the GLB container directly, not read from the
asset's own README, so the two can be compared.

**Verdict: ready for web rendering as-is.** No blocking defect. The
optimisations listed are worthwhile but none are prerequisites.

## What shipped

| File | Size | Role |
| --- | --- | --- |
| `routeguard-truck.glb` | 367.1 KB | Full rig |
| `routeguard-truck-shadow.png` | 60.3 KB | Baked soft shadow, 2800x600 px (28 x 6 m) |
| `routeguard-truck.manifest.json` | 6.9 KB | Hubs, spin rule, shadow mapping, dimensions |
| `src/routeguard-truck.sculta` | 18.5 KB | Source; regenerates the GLB |
| `preview/*.png` | 303 KB | Three renders |

**There is no Blender file.** The source is Sculta 0.4.6 (`.sculta`), a
text format regenerated via `npx sculta-3d eval`. Nothing in the deliverable
requires Blender, but neither can it be opened in Blender without first
exporting; the GLB is the interchange format.

## Container and geometry

| Measure | Value |
| --- | --- |
| Container | valid glTF 2.0 binary, declared length matches file size |
| Chunks | JSON 46,476 B · BIN 329,376 B |
| Unique meshes | 41 (10,744 triangles — geometry memory) |
| **Rendered triangles** | **34,478 per frame, unbatched** |
| **Draw calls** | **124 per frame, unbatched** |
| Nodes | 137, of which 124 carry a mesh |
| Materials | 25, all used |
| Textures / images | **0** — every material is a solid colour |
| Animations / skins / cameras | 0 / 0 / 0 |
| Primitive modes | TRIANGLES only |
| Vertex attributes | POSITION, NORMAL (no UVs, no tangents, no vertex colours) |
| Extensions | `KHR_materials_emissive_strength`, **used but not required** |

The gap between 10,744 unique and 34,478 rendered triangles is instancing: 19
meshes are reused by more than one node. One tire mesh at 1,792 triangles is
drawn 8 times, one rim at 750 triangles 8 times.

Because `KHR_materials_emissive_strength` is in `extensionsUsed` but not
`extensionsRequired`, a renderer that does not implement it still loads the
model; headlights and markers simply lose their glow intensity.

### Cost by group

| Group | Rendered triangles | Draw calls | Share |
| --- | ---: | ---: | ---: |
| wheels | 23,208 | 20 | 67.3% |
| shadow | 4,746 | 26 | 13.8% |
| trailer | 3,616 | 48 | 10.5% |
| tractor | 2,908 | 30 | 8.4% |

## Dimensions, orientation and scale — verified

Computed by walking the scene graph and applying each node's full TRS matrix to
its accessor bounds, so the 180°-rotated right-side wheels are handled exactly
rather than approximated.

| Measure | Measured | README claims | |
| --- | --- | --- | --- |
| Vehicle length (tractor + trailer) | 23.202 m | 23.2 m | ✅ |
| Overall height | 4.110 m | 4.11 m | ✅ |
| Tractor width incl. mirrors | 3.200 m | 3.2 m | ✅ |
| Lowest vehicle point | y = 0.000 m | sits on ground | ✅ |
| Wheel hub height | y = 0.52 m | = tire radius 0.52 m | ✅ |

Units are metres, Y-up, +X is the direction of travel — matching the glTF
convention, so no import-time conversion is needed.

One caveat for anyone reading the raw bounds: the **whole-scene** box is
25.800 x 4.111 x 5.000 m, which does not match the README. That is correct
behaviour, not a discrepancy — the `shadow` group's falloff rings extend
deliberately beyond the vehicle. Measuring the tractor and trailer alone
reproduces the documented figures exactly.

## Wheel pivots and articulation

All 10 assemblies are present as 20 nodes (`_tire` + `_rim` per wheel):
2 steer singles, 8 duals.

* Every wheel node's translation places its origin at the hub, `y = 0.52`,
  equal to the tire radius — so rotation about the hub is correct with no
  pivot correction.
* Right-side nodes carry a quaternion rotation (180° about Y), which is why the
  manifest specifies rotating all ten about the **world** Z axis: their local Z
  points the opposite way.
* Rolling is `-d / 0.52` radians per `d` metres travelled.

**Trailer articulation is not rigged.** There is no joint, no skin and no
animation between tractor and trailer: `fifth_wheel` is static tractor
geometry, and the trailer is a sibling group, not a child. A turning rig must
therefore transform the two groups independently — straightforward, since both
are root-level nodes, but it is code to write, not data to read. For a vehicle
following a route polyline this is the expected arrangement.

## Materials

25 PBR metallic-roughness materials, no textures. 8 use `alphaMode: BLEND`,
all of them shadow geometry, accounting for 4,746 blended triangles. Blended
geometry needs depth sorting, which is the main reason to prefer the baked PNG.
Emissive materials are headlights, 5 amber roof markers, 2 tail lights and
3 rear ID lights.

Zero textures means negligible texture memory and no decode cost — the single
biggest reason this model is cheap to render despite its node count.

## Optimisation opportunities

Ranked by value. None blocks Phase 2.

1. **Hide the `shadow` group, use the PNG plane.** Removes 4,746 triangles and
   26 blended draw calls, and looks better: the geometry shadow renders as
   visible concentric steps in the supplied isometric render. The manifest
   gives the plane size and offset. *Largest single win.*
2. **Merge by material.** 124 draw calls for one vehicle is the real cost here,
   not the triangles. Merging static meshes that share a material collapses
   this toward ~25. Wheels must stay separate to spin.
3. **Instance the wheels.** 16 of the 20 wheel nodes are 2 meshes repeated;
   `InstancedMesh` renders them in 2 draw calls instead of 16.
4. **Compress.** 367 KB is acceptable uncompressed. Meshopt or Draco typically
   reaches 100–150 KB for geometry of this shape. Worth doing only if the model
   is fetched on a metered first paint.
5. **LOD for distant map views.** At map zoom the rig is a few pixels wide;
   the tires alone are 20,336 rendered triangles. A low-poly silhouette below a
   zoom threshold removes almost all per-frame cost.

## Quality notes

* The `ROUTEGUARD` wordmark is 2,640 triangles — 7.7% of the whole model's
  rendered geometry — and the manifest states it is generic `text3d`, not a
  logo file. It is also visibly blocky in the renders. If a real wordmark
  exists, swapping it to a texture on the trailer side would both look better
  and remove those triangles.
* Reported lint: 0 errors, 0 non-manifold edges, 0 boundary edges, 55
  intentional warnings. Not independently re-verified here; the triangle,
  material and node counts above were.
* No UV coordinates. Any future texturing — decals, dirt, a real wordmark —
  requires unwrapping in the source, not an edit to the GLB.

## Integration prerequisites for Phase 2

1. A 3D dependency, which Phase 1 deliberately does not install.
2. A loader for `KHR_materials_emissive_strength`, or acceptance of the
   fallback.
3. Wheel-spin and shadow code per the manifest's rules.
4. A decision on tractor/trailer articulation, which the asset does not supply.

`frontend/src/utils/routePosition.ts` already resolves a position and bearing
from a distance or an elapsed time, so driving the rig along a route needs no
change to the routing layer.
