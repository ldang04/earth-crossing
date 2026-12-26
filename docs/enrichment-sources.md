# External evidence for neighbourhoods with no recorded architecture

Most of the world records an outline and nothing else: no wall colour, no roof shape, no material. This note lists
sources that could supply real evidence there, checked for commercial use. Licences were read on 26 December 2026; recheck
before shipping anything built on them.

How a source enters the world decides how it is labelled. Each one becomes facts in building records
(`packages/scenes/src/evidence.ts`) with a basis, a source and a confidence, so a viewer can always tell evidence from
a default. Everything runs offline into versioned tiles that rooms pin when they open, like the heights from Open
Buildings (`apps/server/src/enrich/`). Visitors never wait for any of it.

## Usable now

| Source | Licence | Coverage | What it can tell us | Granularity |
| --- | --- | --- | --- | --- |
| Google Open Buildings 2.5D Temporal | CC BY 4.0 | Africa south of the Sahara, South and Southeast Asia, Latin America. Not North Africa: Marrakesh has no pixels | Building height, 2016–2023 | Per building, about 4 m |
| Copernicus Sentinel-2 L2A (COGs on AWS, Earth Search STAC) | Copernicus terms: free, commercial use allowed, notice "Contains modified Copernicus Sentinel data" | Worldwide land, every 5 days | Roof colour of large roofs; the spread of roof colours in a neighbourhood (red tile, grey metal, pale concrete) | 10 m pixels: per building above about 300 m², per area below |
| GHSL GHS-BUILT-C (JRC, R2023A) | CC BY 4.0 | Worldwide | Settlement morphology classes (open low-rise, compact mid-rise, tall), residential or not | 10 m, neighbourhood scale |
| GHSL GHS-BUILT-H | CC BY 4.0 | Worldwide | Average building height | 100 m |
| Köppen-Geiger maps, Beck et al. 2023 | CC BY 4.0 | Worldwide | Climate class, which shifts roof pitch and flat-roof odds | 1 km |
| ESA WorldCover | CC BY 4.0 | Worldwide | Built-up, tree cover and bare ground, for street trees and plot greenery | 10 m |
| Overture base theme (already packed, `footprintTile.ts`) | ODbL (OpenStreetMap) | Wherever mapped | Individual trees, tree rows, street lamps, benches, gates | Per object |

## Usable where they exist, much richer

| Source | Licence | Coverage | Fields |
| --- | --- | --- | --- |
| 3D BAG (TU Delft, 3DGI) | CC BY 4.0, credit "© 3DBAG by tudelft3d and 3DGI" | Every building in the Netherlands | LoD2.2 roofs, measured heights |
| PLATEAU (MLIT) | CC BY 4.0 compatible (Public Data License 1.0) | About 300 Japanese municipalities | Measured height, floors, use, structure, LoD2 roofs in parts |
| German state LoD2 data (for example Bavaria, Berlin) | CC BY 4.0 or Data Licence Germany Zero 2.0, per state | Most of Germany | Roof shapes and heights |
| Vienna, Helsinki city models | CC BY 4.0 | Those cities | Roof models |
| EUBUCCO | ODbL, except the Prague (CC BY-SA) and Abruzzo (CC BY-NC) files, which must be left out | EU-27, Switzerland, Norway, UK | Height, floors, use, construction year |
| Panoramax (street-level imagery) | Per picture: Licence Ouverte 2.0 (IGN), or CC BY-SA 4.0 with derived data allowed under LO 2.0, CC BY 4.0 or ODbL | France mostly, growing | Facade colour, material, shutters, balconies through offline vision. Read each picture's licence; derived facts may be published, the pictures may not |

## Not usable

- Global Exposure Model (GEM): the open version is CC BY-NC-SA, non-commercial.
- GlobalBuildingAtlas: CC BY-NC.
- Google Street View, Google imagery and Google 3D Tiles: terms forbid it.
- Mapillary: investigation only. The images are CC BY-SA 4.0, and whether facts derived offline would carry share-alike is
  unresolved. Section 12 of the commercial terms is still unread, and coverage checks need a token.
- Sentinel-2 cloudless mosaics after 2016 (EOX): CC BY-NC-SA. Build our own composites from Sentinel-2 L2A instead.

## What this means for a neighbourhood with nothing recorded

What exists today, without new sources:

1. **The building's own shape.** Size, attachment to its neighbours, courtyards and parts are evidence of type. A narrow
   attached row is a terrace; a large free-standing plan is not a cottage.
2. **The same street side** (`packages/scenes/src/neighbourhood.ts`). Three comparable buildings with a recorded value lend it.
   Wall colour is sampled whole from one of them. Roof colour and shape take the most common value. A roof colour is
   only lent between roofs of the same kind, flat or pitched, and only once the roof's form is known.
3. **The blocks around,** within 120 m and never across a main road, a railway or water, with at least eight samples.

Heights follow the same street-side logic with stricter terms (`alikeHeights`). Only measured heights take part, never
estimates or borrowed values. Donors must share the building's recorded class, be within half to twice its footprint
area and within 80 m, and never sit across a main road, railway or water. Four on the same street side, or else six
around, must agree (middle half within 25% of the median, or 1.5 m), and measured buildings must make up at least 30% of
the comparable ones there. Where that holds, the borrowed height outranks a weak imagery estimate, unless the estimate
differs by more than 6 m and 50%; a recorded floor count still outranks both. The settings were chosen on 17
development places and validated once on 14 fresh ones (`apps/server/src/enrich/evaluate.ts`).
4. **Otherwise a default, labelled `default`.** It is chosen once per street side, so a row reads as one with the odd
   exception. A roof with no colour to borrow takes its default from its form: pitched roofs from the regional tiles,
   flat roofs from plaster and concrete tones. That makes the defaults coherent, but they are still not evidence, and the render modes and evidence counts
   show them as defaults.

What the sources above would add, in order of value for the miniature view from above:

1. **Roof colour from Sentinel-2** (worldwide, commercial). This is the first source that observes something about every
   neighbourhood. Per-building colour for large roofs, and a per-area distribution of roof colours for small ones, with
   basis `estimated`. It needs a COG reader for 16-bit, deflate and predictor 2 (`geotiff.ts` only handles float32 with
   predictor 3 today), a cloud-free median of about 6 summer scenes, and a calibration against recorded roof colours.
2. **Morphology from GHS-BUILT-C** (worldwide). Compact low-rise and open low-rise neighbourhoods get different roof and
   plot defaults. This is still a default, but chosen from observed settlement form rather than from the region.
3. **Climate from Köppen-Geiger.** Roof pitch and flat-roof odds follow rain and snow, not a continent.
4. **National 3D models** where they exist. These replace estimates with measurements.
5. **Facade evidence from licensed street-level imagery** (Panoramax LO 2.0 first), through offline vision. It writes
   persistent per-building records with the picture's licence and id as the source. It stays deterministic at runtime
   because the records are versioned tiles like the heights.

Persistent per-building records already have their interface: facts keyed by Overture GERS id, packed per tile, pinned
per room. A database later replaces the tile store, not the record shape.
