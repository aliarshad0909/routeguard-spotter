/**
 * The 3D truck, drawn as a MapLibre custom layer.
 *
 * It renders into the map's **own** WebGL context rather than stacking a
 * second canvas, so there is one context, one depth buffer and one render
 * loop. The map stays the clock: MapLibre calls `render` with the current
 * view-projection matrix and the truck is positioned in Mercator space.
 *
 * Everything in here is loaded on demand. Nothing in this module is imported
 * by the default 2D bundle; `loadTruckLayer()` dynamically imports three.js
 * and the GLB loader, so a user who never opens the simulation never pays for
 * them.
 */
import type { CustomLayerInterface, Map as MapLibreMap } from "maplibre-gl";
import { MercatorCoordinate } from "maplibre-gl";
import type * as THREE_NS from "three";

import type { RoutePosition } from "@/types";

export { TRUCK_LAYER_ID } from "./constants";
import { TRUCK_LAYER_ID } from "./constants";

const MODEL_URL = `${import.meta.env.BASE_URL}assets/models/truck/routeguard-truck.glb`;
const SHADOW_URL = `${import.meta.env.BASE_URL}assets/models/truck/routeguard-truck-shadow.png`;

/**
 * On-screen length the rig aims for, in CSS pixels.
 *
 * The model is built at true scale (23.2 m), which at the follow zoom is only
 * a few pixels. Rather than hand-tuning a scale per zoom level - which drifts
 * out of step the moment the camera changes - the exaggeration is derived from
 * the ground resolution so the truck keeps a constant, readable size on screen,
 * the same convention transit maps use for vehicle markers.
 */
const TARGET_SCREEN_LENGTH_PX = 120;

/** Overall vehicle length in metres (tractor + trailer), from the manifest. */
const MODEL_LENGTH_M = 23.2;

/** Ground resolution in metres per CSS pixel at a given zoom and latitude. */
export function metresPerPixel(zoom: number, latitude: number): number {
  return (
    (156543.03392 * Math.cos((latitude * Math.PI) / 180)) / Math.pow(2, zoom)
  );
}

/**
 * How much to exaggerate the model so it reads at `zoom`.
 *
 * Clamped at 1 so the truck is never drawn smaller than life, and capped so
 * that zooming far out does not stretch it across several states.
 */
export function exaggerationFor(zoom: number, latitude: number): number {
  const desired =
    (TARGET_SCREEN_LENGTH_PX * metresPerPixel(zoom, latitude)) / MODEL_LENGTH_M;
  return Math.min(Math.max(desired, 1), 600);
}

/** Tire radius in metres, from the asset manifest. */
const WHEEL_RADIUS_M = 0.52;
/** Shadow plane size in metres, from the asset manifest. */
const SHADOW_SIZE_M: readonly [number, number] = [28, 6];
const SHADOW_OFFSET_X = -2.855;

export interface TruckLayerHandle {
  readonly layer: CustomLayerInterface;
  /** Place the truck. `distanceMiles` drives wheel rotation. */
  setPosition(position: RoutePosition): void;
  /** Hide without removing, so re-entry does not reload the model. */
  setVisible(visible: boolean): void;
  /** Release geometries, materials and textures. */
  dispose(): void;
  readonly triangles: number;
  readonly drawCalls: number;
}

/**
 * Build the truck layer. Resolves once the model is loaded and optimised.
 *
 * `signal` aborts an in-flight load when the user leaves simulation before the
 * model arrives, so nothing is added to a map that has moved on.
 */
export async function loadTruckLayer(
  map: MapLibreMap,
  options: { signal?: AbortSignal } = {},
): Promise<TruckLayerHandle> {
  const [THREE, { GLTFLoader }, { mergeGeometries }] = await Promise.all([
    import("three"),
    import("three/examples/jsm/loaders/GLTFLoader.js"),
    import("three/examples/jsm/utils/BufferGeometryUtils.js"),
  ]);

  if (options.signal?.aborted) throw new DOMException("aborted", "AbortError");

  const loader = new GLTFLoader();
  const gltf = await loader.loadAsync(MODEL_URL);
  if (options.signal?.aborted) throw new DOMException("aborted", "AbortError");

  const model = gltf.scene;

  // --- Optimisation ------------------------------------------------------
  //
  // The asset ships 124 mesh nodes. Three passes cut that down without
  // touching the file on disk, so the original stays pristine and the
  // optimisation is reproducible rather than baked into a derived binary.

  // 1. Drop the geometry shadow entirely. It is 4,746 triangles across 26
  //    blended draw calls and renders as visible concentric steps; the baked
  //    PNG below replaces it and looks considerably better.
  const geometryShadow = model.getObjectByName("shadow");
  geometryShadow?.removeFromParent();

  // 2. Collect the wheels before merging. They must stay independent to spin.
  const wheelNodes: THREE_NS.Mesh[] = [];
  model.traverse((child) => {
    const mesh = child as THREE_NS.Mesh;
    if (mesh.isMesh && /^wheel_/.test(mesh.name)) wheelNodes.push(mesh);
  });

  // 3. Merge the remaining static meshes by material. Draw calls, not
  //    triangles, are the real cost for a model of this shape.
  const staticByMaterial = new Map<THREE_NS.Material, THREE_NS.BufferGeometry[]>();
  const staticMeshes: THREE_NS.Mesh[] = [];
  model.traverse((child) => {
    const mesh = child as THREE_NS.Mesh;
    if (!mesh.isMesh) return;
    if (/^wheel_/.test(mesh.name)) return;
    staticMeshes.push(mesh);
  });

  for (const mesh of staticMeshes) {
    const material = mesh.material as THREE_NS.Material;
    const geometry = mesh.geometry.clone();
    mesh.updateWorldMatrix(true, false);
    geometry.applyMatrix4(mesh.matrixWorld);
    // Merging requires identical attribute sets; the asset is POSITION +
    // NORMAL throughout, but drop anything else defensively so a future
    // re-export with UVs cannot silently produce corrupt geometry.
    for (const name of Object.keys(geometry.attributes)) {
      if (name !== "position" && name !== "normal") geometry.deleteAttribute(name);
    }
    const bucket = staticByMaterial.get(material);
    if (bucket) bucket.push(geometry);
    else staticByMaterial.set(material, [geometry]);
  }

  const root = new THREE.Group();
  const disposables: Array<{ dispose(): void }> = [];

  for (const [material, geometries] of staticByMaterial) {
    const merged = geometries.length === 1 ? geometries[0] : mergeGeometries(geometries, false);
    if (!merged) continue;
    if (geometries.length > 1) for (const geometry of geometries) geometry.dispose();
    const mesh = new THREE.Mesh(merged, material);
    mesh.frustumCulled = false;
    root.add(mesh);
    disposables.push(merged);
  }

  // Re-attach the wheels at their world transforms, parented to the root.
  const wheels: THREE_NS.Mesh[] = [];
  for (const wheel of wheelNodes) {
    wheel.updateWorldMatrix(true, false);
    const matrix = wheel.matrixWorld.clone();
    wheel.removeFromParent();
    matrix.decompose(wheel.position, wheel.quaternion, wheel.scale);
    wheel.frustumCulled = false;
    root.add(wheel);
    wheels.push(wheel);
  }

  // --- Baked shadow ------------------------------------------------------
  const textureLoader = new THREE.TextureLoader();
  const shadowTexture = await textureLoader.loadAsync(SHADOW_URL);
  shadowTexture.colorSpace = THREE.SRGBColorSpace;
  const shadowGeometry = new THREE.PlaneGeometry(SHADOW_SIZE_M[0], SHADOW_SIZE_M[1]);
  shadowGeometry.rotateX(-Math.PI / 2);
  const shadowMaterial = new THREE.MeshBasicMaterial({
    map: shadowTexture,
    transparent: true,
    depthWrite: false,
    opacity: 0.75,
  });
  const shadowMesh = new THREE.Mesh(shadowGeometry, shadowMaterial);
  shadowMesh.position.set(SHADOW_OFFSET_X, 0.002, 0);
  shadowMesh.frustumCulled = false;
  root.add(shadowMesh);
  disposables.push(shadowGeometry, shadowMaterial, shadowTexture);

  // Count what we actually ended up drawing, for the diagnostics panel.
  let triangles = 0;
  let drawCalls = 0;
  root.traverse((child) => {
    const mesh = child as THREE_NS.Mesh;
    if (!mesh.isMesh) return;
    drawCalls += 1;
    const index = mesh.geometry.getIndex();
    const position = mesh.geometry.getAttribute("position");
    triangles += index ? index.count / 3 : (position?.count ?? 0) / 3;
  });

  // --- Scene -------------------------------------------------------------
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();

  // Model space is +X forward, Y up. A wrapper lets us set heading without
  // disturbing the model's own orientation.
  const heading = new THREE.Group();
  heading.add(root);
  scene.add(heading);

  // Lighting chosen to read on a bright basemap: a soft hemisphere fill so
  // nothing goes black, plus one directional key for form.
  scene.add(new THREE.HemisphereLight(0xffffff, 0x9aa7b4, 2.1));
  const key = new THREE.DirectionalLight(0xffffff, 2.4);
  key.position.set(-0.6, 1, 0.5);
  scene.add(key);

  let renderer: THREE_NS.WebGLRenderer | null = null;
  let visible = true;
  let current: RoutePosition | null = null;
  let lastDistanceMiles = 0;
  let wheelAngle = 0;

  const METRES_PER_MILE = 1609.344;
  const Z_AXIS = new THREE.Vector3(0, 0, 1);

  function applyWheelRotation(distanceMiles: number) {
    const delta = (distanceMiles - lastDistanceMiles) * METRES_PER_MILE;
    lastDistanceMiles = distanceMiles;
    if (!Number.isFinite(delta) || delta === 0) return;
    // Per the asset manifest: rotate both nodes of each assembly about the
    // WORLD z axis by -d / r. Right-side nodes are pre-rotated 180 degrees
    // about Y, so their local z points the other way and a local rotation
    // would spin them backwards.
    wheelAngle = -delta / WHEEL_RADIUS_M;
    for (const wheel of wheels) wheel.rotateOnWorldAxis(Z_AXIS, wheelAngle);
  }

  const layer: CustomLayerInterface = {
    id: TRUCK_LAYER_ID,
    type: "custom",
    renderingMode: "3d",

    onAdd(_map, gl) {
      renderer = new THREE.WebGLRenderer({
        canvas: _map.getCanvas(),
        context: gl,
        antialias: true,
      });
      // MapLibre owns the canvas and the draw buffer; three must not clear it
      // or resize it, or the basemap disappears underneath the model.
      renderer.autoClear = false;
    },

    render(_gl, args) {
      if (!renderer || !visible || !current) return;

      // `args` is the modern signature (a RenderArgs object); older typings
      // pass the matrix directly. Accept both so a maplibre minor upgrade
      // cannot blank the layer.
      const matrixArray =
        (args as unknown as { defaultProjectionData?: { mainMatrix: number[] } })
          ?.defaultProjectionData?.mainMatrix ?? (args as unknown as number[]);
      if (!matrixArray) return;

      const anchor = MercatorCoordinate.fromLngLat(
        { lng: current.longitude, lat: current.latitude },
        0,
      );
      const unitsPerMetre = anchor.meterInMercatorCoordinateUnits();
      const exaggeration = exaggerationFor(map.getZoom(), current.latitude);
      const scale = unitsPerMetre * exaggeration;

      // Mercator Y grows southward while the model's Y is up, hence the
      // negative Y scale and the X rotation that stands the model upright.
      const l = new THREE.Matrix4()
        .makeTranslation(anchor.x, anchor.y, anchor.z ?? 0)
        .scale(new THREE.Vector3(scale, -scale, scale))
        .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));

      camera.projectionMatrix = new THREE.Matrix4()
        .fromArray(matrixArray as number[])
        .multiply(l);

      renderer.resetState();
      renderer.render(scene, camera);
    },

    onRemove() {
      // The renderer shares MapLibre's canvas and context, so disposing it
      // here would tear down the map's own GL state. Resources are released
      // in `dispose()` instead.
      renderer = null;
    },
  };

  return {
    layer,
    get triangles() {
      return Math.round(triangles);
    },
    get drawCalls() {
      return drawCalls;
    },
    setPosition(position) {
      current = position;
      // Bearing is clockwise from north; the model faces +X. Negating and
      // offsetting aligns the two conventions.
      heading.rotation.set(0, THREE.MathUtils.degToRad(-position.bearing + 90), 0);
      applyWheelRotation(position.distanceMiles);
    },
    setVisible(next) {
      visible = next;
    },
    dispose() {
      visible = false;
      current = null;
      for (const resource of disposables) resource.dispose();
      for (const wheel of wheels) {
        wheel.geometry.dispose();
        const material = wheel.material as THREE_NS.Material | THREE_NS.Material[];
        if (Array.isArray(material)) material.forEach((entry) => entry.dispose());
        else material.dispose();
      }
      for (const [material] of staticByMaterial) material.dispose();
      renderer = null;
    },
  };
}
