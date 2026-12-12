/**
 * Values shared between the lazily-loaded 3D layer and its eager host.
 *
 * Kept in their own module so `TripSimulation` can reference the layer id
 * without statically importing `truckLayer`, which would defeat the dynamic
 * import and pull the loader into the default bundle.
 */
export const TRUCK_LAYER_ID = "rg-truck-3d";
