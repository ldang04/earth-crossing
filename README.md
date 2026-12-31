# Planet Crossing

A private walk for two to four people, through a real place on Earth.

Dress a doll, search for any address, and share the room code. You explore together or apart, set out a birthday table in the street, and take home a postcard.

Every world is built live from OpenStreetMap when you arrive. Streets, footprints, walls, fences, water and terrain come from map data. Where somebody recorded a building's height, floor count, roof shape or colour, that is what you see. Trees, street lamps and benches stand where they are mapped, and generated ones only fill the rest. Shops appear only where a shop is mapped.

Each wall knows whether it faces the street, a neighbour it touches, the back or the side, and its windows, doors and awnings follow from that. Front doors face a street they can actually see, and no wall or fence is ever drawn across a door's way out. A colour or roof shape nobody recorded is borrowed from comparable buildings on the same side of the same street, never across a main road, railway or river. A roof colour is only borrowed between roofs of the same kind, flat or pitched. Where nothing nearby is recorded either, the street side gets one regional choice, so a row reads as a row, and a flat roof stays plaster or concrete rather than tile. Those choices are labelled defaults, not evidence. Facade details are styling, not a survey.

Where OpenStreetMap is missing buildings, their outlines come from [Overture Maps](https://overturemaps.org), which includes outlines that Microsoft and Google detected in aerial and satellite imagery. Those are real footprints, but most carry no height. Where a building's height is not recorded, it is taken from measured buildings of the same kind and similar size close by, preferably on the same side of the same street and never across a main road, railway or river, but only where enough of them are measured and they agree. Only measured heights are lent this way, never estimated or borrowed ones, and a recorded floor count still wins. Failing that, a height measured offline from satellite imagery is used where it passed held-out checks; then a height borrowed from similar buildings nearby that agree, never from a tower; then a modest default. Where no source has a building, none is invented.

Each building carries a record of every attribute it was drawn from, with its source, a confidence and whether it was observed, estimated, inferred or a default. Each chunk reports those counts as `evidence`.

## Run it

Needs Node.js 22+ and pnpm 10+. No API keys.

```bash
pnpm install
pnpm dev
```

Open http://localhost:5173. The room server and geocoder proxy run on port 8787.

## Put it online

The site is a Cloudflare Worker at https://planet-crossing.warrensandbox.fyi. Rooms and search run on your own computer, reached through a Cloudflare Tunnel, so they work only while it is awake and online.

```bash
pnpm online    # room server and tunnel, until Ctrl+C
pnpm release   # build the site and publish it
```

After changing anything the server uses, publish and restart `pnpm online` together: a browser and server with different generators refuse to share a room. Restarting ends every open room. The tunnel needs `cloudflared` and its key in `~/.cloudflared`; neither the key nor the login belongs in this repo. Addresses and limits are in `deploy/` and `apps/server/src/limits.ts`.

## Two-window recipe

1. Open http://localhost:5173. Make a doll, then tap one of the pictured places, or search for anywhere and pick a match.
2. Copy the room code from the top right, or open the room menu and copy the invite link.
3. Open a private window (a normal second tab works too). Type the code under **Have a room code?**, or paste the link.
4. The guest steps out of a portal about two metres from the host.
5. Press `B`, choose the table, click to place it, then put the cake on top.
6. Walk away from each other. Names at the edge of the screen show direction and distance.
7. Come back. The table is where you left it.
8. Stand by the cake and press `E` to blow out the candles.
9. Press `C` to set up the camera. The other window chooses **Join photo**, then the photographer presses the shutter. Both windows get the same postcard.

Good places to try: `Cortina d'Ampezzo`, `Hoi An, Vietnam`, `Grove Street, New York`, `Praça do Comércio, Lisbon`.

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` or arrows | Walk |
| `Shift` | Jog |
| Drag | Look around, from straight down to the sky |
| Scroll or pinch | Zoom, from first person to high over the roofs |
| `V` | Jump between near and far |
| `L` | Mouse lock: the mouse turns the view by itself, `Esc` frees it |
| Click or `P` | Point at something |
| `E` | Wave, or blow out and light candles |
| `G` | Pick from sixteen emotes. `1`-`9` play the first ones directly: happy, heart, surprised, blushing, sad, rain cloud, angry, sleepy, laugh |
| `/` or `Enter` | Say something: `Enter` sends, `Esc` goes back to walking |
| `B` | Decorate: pick a set (Birthday, Picnic, Stargazing, Camping), `1`-`5` choose, `R` rotate, `Enter` place, `Delete` put away |
| `N` | Day or night, for everyone in the room |
| `C` | Postcard camera |

Phones get a thumb stick and buttons for the same actions.

## Good to know

- Rooms live in the server's memory. They end when everyone leaves or the server restarts.
- A dropped connection keeps its place for 60 seconds. If the host leaves, a guest becomes host.
- Click the place name, top left, to go somewhere else: search for anywhere, or pick a suggested place. The host takes everyone along under the same room code, and decorations stay behind. A guest sets off alone into a new room.
- Walk off any edge and you land on whatever is below; there is no jump button and no harm in it. Steps and ramps are the only way back up. Ground too steep to stand on carries you down to ground that isn't. Water, walls and railings still stop you.
- Feet are heard on stone, grass or sand, quicker at a run. Friends within 14 metres are heard softly too. The room menu has a switch, "Little sounds", that turns every sound off.
- What you say appears in a bubble over your head for a few seconds, up to 120 characters. The room passes it to the people there and keeps nothing, so anyone who arrives later sees nothing earlier.
- Some emotes last until you walk away. In the postcard camera the same sheet gives you poses, and everyone's card comes out the same.
- The eye button, top right, has the camera settings: Classic or Follow, turning speed, inversion and mouse lock. They are remembered in your browser.
- A room holds up to 32 decorations, mixed from any set. Blankets can be walked on and have things set out on them. Campfires light and go out with `E`, like candles. Tables need ground flatter than 8 degrees, so steep streets refuse them.
- Anyone who may decorate can switch the room between day and night. The stars are the real ones over that place at ten in the evening, on today's date. The moon is only for light and is not where the real one is.
- Added outlines never cross a road or another building. Doubtful detections, specks and duplicates are left out.
- Mapped walls and fences open where a road or a mapped gate crosses them, and in front of any front door they stand across. A plot walled all round with no way in gets a gate in line with its door, at a driveway, or else nearest a road, all recorded as inferred.
- A building mapped as separate parts is drawn from its parts. A part held up off the ground leaves the ground under it walkable.
- Imagery heights are published offline (`apps/server/src/enrich/heights.ts`) and pinned when a room opens. Its `evaluate` step compares the Phase 1 fallback, the estimator, measured neighbours and the combination on masked measured heights, per place and with every place weighted equally; the neighbour rule is chosen on development places and judged once on fresh ones. Tiles are pinned so a late or missing tile is missing for everyone in the room. `SOMEWHERE_ENRICH=off` leaves them out. Candidate sources for the rest of the world are compared in `docs/enrichment-sources.md`.
- Outlines are cached in `apps/server/.cache`. It is safe to delete. If Overture cannot be reached, the room uses OpenStreetMap alone.
- Friends see the place name, never the house number you typed.

## Tests

```bash
pnpm lint
pnpm test        # geometry, placement rules, live map chunks, rooms
pnpm test:e2e    # two real browsers in four real places; needs a network connection
pnpm build

# With `pnpm dev` running, from apps/web:
npx tsx scripts/audit.mts "Jemaa el-Fnaa, Marrakesh"  # overlaps, and browser against server
node scripts/cost.mjs "Jemaa el-Fnaa, Marrakesh"      # time to first walk, p50/p95 frame time, triangles; then `off` leaves out added outlines, and a site URL measures another server
npx tsx scripts/inspect.mts "Jemaa el-Fnaa, Marrakesh" 40  # each nearby building's record and design, walls and gates
node scripts/views.mjs views.json out/ [siteUrl]        # photographs from fixed camera positions, for before and after
npx tsx scripts/trapped.mts                             # after changing a landmark: places someone could fall into and never leave
npx tsx scripts/doors.mts <alias>                       # walks out of every front door near an aliased place
```

`scripts/fixtures/views.json` names places by alias. The addresses live in `scripts/fixtures/places.local.json`, which is never committed.

For development studies, start the server with `SOMEWHERE_STUDY="hide=roofShape,wallColour"` to hide recorded fields, or `records=<name>` to add reference records from `apps/server/.cache/study/<name>.json` (`{"records": {"<Overture id>": {"roofShape": "hipped"}}}`). Rooms pin the study, and production ignores it. `SOMEWHERE_SERVER_PORT` and `SOMEWHERE_WEB_PORT` run a second copy beside the first.

## Layout

- `packages/shared`: movement, collision, placement rules, room protocol
- `packages/scenes`: turns map tiles into streets, buildings and planting, the same way on client and server
- `apps/server`: geocoder proxy and authoritative rooms
- `apps/web`: entry studio, world, decorating, postcard camera

## Attribution

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
- Extra building outlines, and walls and fences: [Overture Maps Foundation](https://overturemaps.org) (ODbL), including Microsoft ML Buildings (ODbL) and Google Open Buildings (CC BY 4.0)
- Building heights estimated from satellite imagery, where no map records one: [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/) (CC BY 4.0)
- Vector tiles © [OpenMapTiles](https://openmaptiles.org), hosted by [OpenFreeMap](https://openfreemap.org)
- Elevation: Mapzen / AWS Terrain Tiles (Terrarium), including SRTM, GMTED2010, ETOPO1 and 3DEP sources
- Stars: positions, brightness and colours from [Wikidata](https://www.wikidata.org) (CC0), written once by `apps/web/scripts/stars.mts`
- Search: [Photon](https://photon.komoot.io) on OpenStreetMap data
