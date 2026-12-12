# RouteGuard rig — semi-truck + 53 ft dry van

Modern aerodynamic US sleeper tractor in teal, a white 53 ft dry van with a subtle
teal ROUTEGUARD wordmark, 10 independently rotating wheel assemblies, and a soft
ground shadow. Built in Sculta 0.4.6 (MCP + CLI). Metres; GLB is glTF Y-up, +X forward.

## Files

| File | What |
|---|---|
| `routeguard-truck.glb` | Full rig, 376 KB, groups `tractor` / `trailer` / `wheels` / `shadow` |
| `routeguard-truck-shadow.png` | Baked soft shadow texture, 2800×600 (28 × 6 m) — recommended for web |
| `routeguard-truck.manifest.json` | Wheel hubs, spin rule, shadow plane mapping, dimensions |
| `src/routeguard-truck.sculta` | Source; regenerates the GLB byte-for-byte |
| `preview/routeguard-truck-iso.png` · `-side.png` · `-quad.png` | Renders |

```sh
npx -y sculta-3d eval --strict --scene --out routeguard-truck.glb src/routeguard-truck.sculta
```

## The four assets

| Asset | Nodes | Notes |
|---|---|---|
| Semi-truck | group `tractor` | Rounded nose, raked windshield, curved roof fairing, chassis skirts, chrome grille bars, headlights, 5 amber roof markers, mirrors. Wheelbase 6.65 m. |
| Cargo trailer | group `trailer` | 16.15 × 2.59 × 2.86 m van, 4.11 m (13′6″) overall. Aluminium rails and posts, aero side skirts, rear doors with lock rods, tail/ID lights, underride guard, sliding tandem, landing gear. Wordmark: 0.5 m tall, both sides. |
| Wheels | group `wheels` | 10 assemblies (2 steer singles, 8 duals). Each = `wheel_<pos>_<L|R>_tire` + `_rim`. |
| Ground shadow | group `shadow` + PNG | Geometry rings work anywhere; the PNG is the realistic one. |

## Spinning the wheels

Every `*_tire` / `*_rim` node's origin is its hub (y = 0.52) and its local Z is the axle.
For forward travel of `d` metres, rotate **both** nodes of each assembly by
`-d / 0.52` radians about the **world Z axis**:

```js
wheelNodes.forEach(n => n.rotateOnWorldAxis(Z_AXIS, -d / 0.52));
```

Use world Z for all ten. Right-side nodes are pre-rotated 180° about Y, so their local
Z points the other way. To drive one node per wheel, re-parent each `_rim` under its `_tire`.

## Shadow in WebGL

Hide the `shadow` group, then add a plane using the PNG:

```js
const s = new THREE.Mesh(new THREE.PlaneGeometry(28, 6).rotateX(-Math.PI / 2),
  new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false }));
s.position.set(-2.855, 0.002, 0);
```

## Geometry check

- Strict mode: all 29 parts + 37 instance prototypes watertight, 0 non-manifold, 0 boundary edges.
- Contact graph: unbroken load path — tires → shadow plane, rims ↔ tires, rims ↔ axles,
  axles → suspension → frame/slider, frame → cab, fifth wheel → trailer, landing gear → trailer.
- 55 lint warnings, all intentional: 19 parts seated into the cab body (lights, glass,
  mirrors, bumper, fairings, grille bars); 36 thin/long-by-nature items (decals, rails,
  posts, skirts, shadow planes).
