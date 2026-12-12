# RouteGuard map assets

Standalone SVG icons for the RouteGuard map. Plain vector paths only: no fonts,
images, scripts, styles or metadata. Open `preview.html` to review the set.

## Icons

| File | viewBox / size | Anchor |
|---|---|---|
| `icons/origin-pin.svg` | 0 0 32 40 · 32×40 | bottom centre (tip at 16, 38) |
| `icons/destination-pin.svg` | 0 0 32 40 · 32×40 | bottom centre (tip at 16, 38) |
| `icons/warning-severe.svg` | 0 0 24 24 · 24×24 | centre |
| `icons/weather-wind.svg` | 0 0 24 24 · 24×24 | centre |
| `icons/weather-rain.svg` | 0 0 24 24 · 24×24 | centre |
| `icons/weather-snow.svg` | 0 0 24 24 · 24×24 | centre |

Each file is under 500 bytes.

**Shared style:** a white halo outline on every icon keeps it readable on light,
mid and dark basemaps. Pins differ by glyph as well as colour (ring for the origin,
flag for the destination), so they still read in grayscale. Weather indicators share
one dark disc with an amber glyph. Rain (slanted drops) and snow (dots) share a cloud
shape, so render them at **20 px or larger** to keep them apart.

## Provisional palette

| Role | Hex |
|---|---|
| Route teal — origin pin | `#057378` |
| Route teal, dark — destination pin | `#023B3E` |
| Warning amber — severe triangle fill | `#F59E0B` |
| Warning red — severe triangle edge | `#B42318` |
| Weather badge — indicator disc | `#1E293B` |
| Weather glyph — indicator glyph | `#FBBF24` |
| Halo — outline on every icon | `#FFFFFF` |
| Ink — warning exclamation | `#1C1917` |

The icons are multi-colour, so they can't be recoloured at runtime as single-colour
(SDF) icons. Change the hex values in the files to update the palette.

## Future map-layer work (not standalone assets)

- **3D buildings:** MapLibre will extrude buildings at runtime from the basemap's
  vector building layer and its height attributes, shown only at close zoom. No
  building models are needed or included.
- **Terrain:** MapLibre will render terrain from a raster elevation (DEM) source
  chosen when the app is built. No terrain asset is included.
- **Marker rendering:** load these SVGs once as map images and draw them with symbol
  layers, rather than one DOM marker per route or weather point.
