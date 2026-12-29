# Why landmarks were not recognizable

Traces from the live map sources (`apps/server/src/enrich/landmarkTrace.mts`). In every case the generator did what it was told: the map either has no shape for the landmark, or has a shape the generator could only draw as a house.

| Landmark | What the sources hold | What the player saw |
| --- | --- | --- |
| Alma Mater, Columbia | A named point with no shape. A satellite detector also recorded the statue as a 5 × 4 m building (`4a05ae7c3040`) and a patch of lawn as a 16 × 13 m one (`92f4da332e52`). | A narrow house where the statue sits, and a brick house on the grass |
| Eiffel Tower | A full set of parts with heights: legs, two decks, shaft, tip at 330 m (`930b868b1163`). Also a duplicate detected building (`6d8223766793`). | The parts, filled in and given windows |
| Senbon Torii, Fushimi Inari | Points of interest only. No gates mapped within 60 m of the point checked. | Woodland paths with no gates |
| Tower of Pisa | One round outline (`a4626df57240`) and storeys at 13, 19, 25, 31, 36, 42, 48 and 56 m. No lean. | An upright round apartment block |
| Ahu Tongariki | The platform outline and scattered points for the moai. No buildings. | An empty field |
| Great Pyramid | An outline marked pyramidal, 138.8 m (`237cb317c51c`). | A flat-roofed block |

## What this means

1. **No general rule fixes these.** Better height or footprint evidence cannot produce a seated figure or a lattice.
2. **Some map parts are worth using.** Pisa's storeys and the Eiffel Tower's levels are good measurements for a hand-made scene.
3. **Detected buildings can be false.** Each scene lists the ones it replaces, so nothing else nearby is touched.

A scene is found by geographic position. Opening the coordinates directly, or walking in from elsewhere, gives the same landmark as the launcher.
