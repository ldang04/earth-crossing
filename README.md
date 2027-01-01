# Planet Crossing

Walk the real Earth with your friends, as little dolls.

![The opening screen: a doll in a red hat beside nine places to visit](docs/images/launcher.jpg)

Search for any address and the streets are built around you from open map data. Bring up to three friends with a room code, set out a birthday table in the road, watch the real stars come out, and take home a postcard. Some places are built by hand, by people who care about them. **You can build one too.**

## Play

Needs [Node.js](https://nodejs.org) 22+ and [pnpm](https://pnpm.io/installation) 10+. No accounts, no keys.

```bash
git clone https://github.com/ldang04/planetcrossing.git
cd planetcrossing
pnpm install
pnpm dev
```

Open http://localhost:5173, make a doll and pick a place.

## Play with friends

You do not need to wait for a merge or host anything. This works from any branch, including the place you just built.

| | |
| --- | --- |
| **Same Wi-Fi** | `pnpm party` |
| **Anywhere** | `pnpm party --online` (needs the free [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/); no account) |

It prints an address to send to your friends. You pick a place, then read them the room code from the top right. They type it under **Have a room code?** The party lasts until you press `Ctrl+C`. Friends only need a browser.

Everyone plays the copy on **your** computer, so nobody else has to download the branch.

## Build a place

Somewhere from your childhood, somewhere you once stood with your mouth open, or somewhere that is simply cool. If you have a coding agent such as Claude Code or Cursor, open this folder in it and say:

> Build out the pyramids at Giza for me.

The [build-a-place skill](.claude/skills/build-a-place/SKILL.md) takes it from there. Your agent asks what the place means to you, finds open data, models it, photographs it, compares it with the rest of the world and prepares a pull request. Your job is to know the place and be hard to please. Once it is merged, everyone can go there.

- [Places built so far](PLACES.md)
- [How to contribute, and the few rules](CONTRIBUTING.md)

## Controls

| Key | Action |
| --- | --- |
| `W` `A` `S` `D` or arrows | Walk |
| `Shift` | Jog, or ride faster |
| Drag | Look around, from straight down to the sky |
| Scroll or pinch | Zoom, from first person to high over the roofs |
| `V` | Jump between near and far |
| `L` | Mouse lock: the mouse turns the view by itself, `Esc` frees it |
| Click or `P` | Point at something |
| `E` | Wave, or blow out and light candles |
| `F` | Bring out a bike, a scooter or a bike for two, or hop off. `E` hops on one that is standing nearby |
| `G` | Pick from sixteen emotes. `1`-`9` play the first ones directly: happy, heart, surprised, blushing, sad, rain cloud, angry, sleepy, laugh |
| `/` or `Enter` | Say something: `Enter` sends, `Esc` goes back to walking |
| `B` | Decorate: pick a set (Birthday, Picnic, Stargazing, Camping), `1`-`5` choose, `R` rotate, `Enter` place, `Delete` put away |
| `N` | Day or night, for everyone in the room |
| `C` | Postcard camera |

Phones get a thumb stick and buttons for the same actions.

## Find your way around the code

| | |
| --- | --- |
| `packages/places` | One folder for each hand-built place |
| `packages/scenes` | Turns map tiles into streets, buildings and planting |
| `packages/shared` | Movement, collision, room protocol |
| `apps/web` | Doll studio, launcher, the world, postcards |
| `apps/server` | Rooms and search |

[How the world is made](docs/how-it-works.md) · [Putting it online for good](docs/deploying.md)

## Privacy

Rooms live in the server's memory and are gone when everyone leaves. Chat is passed on and never kept. Friends see a place's name, never the house number you typed. Searches go to [Photon](https://photon.komoot.io), or to OpenStreetMap's Nominatim if it does not answer.

## Credits

- Map data © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright)
- Extra building outlines, and walls and fences: [Overture Maps Foundation](https://overturemaps.org) (ODbL), including Microsoft ML Buildings (ODbL) and Google Open Buildings (CC BY 4.0)
- Building heights estimated from satellite imagery, where no map records one: [Google Open Buildings 2.5D Temporal](https://sites.research.google/gr/open-buildings/temporal/) (CC BY 4.0)
- Vector tiles © [OpenMapTiles](https://openmaptiles.org), hosted by [OpenFreeMap](https://openfreemap.org)
- Elevation: Mapzen / AWS Terrain Tiles (Terrarium), including SRTM, GMTED2010, ETOPO1 and 3DEP sources
- Stars: positions, brightness and colours from [Wikidata](https://www.wikidata.org) (CC0), written once by `apps/web/scripts/stars.mts`
- Search: [Photon](https://photon.komoot.io) on OpenStreetMap data

Code is under the [MIT licence](LICENSE). Map data keeps its own terms, mostly the [Open Database Licence](https://opendatacommons.org/licenses/odbl/), and the credit line in the game has to stay.
