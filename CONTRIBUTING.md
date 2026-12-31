# Contributing

Thank you for wanting to add to this world.

## Build a place

The easy way is to ask your coding agent: "Build out the pyramids at Giza for me." It follows the [build-a-place skill](.claude/skills/build-a-place/SKILL.md). You can also follow that page by hand; it is written to be read.

1. **Look** at [PLACES.md](PLACES.md), [the places folder](packages/places) and the open "place" issues, so two people don't build the same thing.
2. **Claim it** with a "Claim a place" issue. A claim quiet for a month is free again.
3. **Build it** in one new folder, `packages/places/<id>/`. Touch nothing else, and it can be merged alongside anyone else's.
4. **Check it** with `pnpm check:places`, `pnpm lint`, `pnpm test` and `pnpm build`.
5. **Open a pull request** with the pictures it asks for.

Show friends any time with `pnpm party`. You don't have to wait for the merge.

### What gets merged

- **You'd know it without the label.** It has the things that make it that place and no other.
- **It is honest.** Real size, real position, sources listed, and guesses called guesses.
- **It fits.** Soft colours, simple shapes and the same materials as its neighbours.
- **It is good to be in.** A fine first view, somewhere to walk, and nowhere to get stuck.
- **It is light** enough for a phone.

### What does not

- Private homes, or anything that shows where a living person lives. Public places only.
- Photographs, traced pictures, downloaded models, scans, or anything from Google Maps, Earth or Street View.
- Data marked non-commercial or share-alike. The full list is in [the skill](.claude/skills/build-a-place/SKILL.md#3-gather-the-facts) and [the asset rules](docs/landmarks/assets.md).
- Places made to mock, advertise or hurt. Sites of grief and worship are welcome when they are built with care.

### Your story

Each place can carry a few words about what it means to the person who built it. They are shown in [PLACES.md](PLACES.md), and they are public for good. Write them yourself, leave out private details, or leave them blank.

## Change the game itself

Open an issue before anything large. Keep it in its own pull request, apart from any place. [How the world is made](docs/how-it-works.md) explains the engine and its tests. If you change generated geometry, raise `GENERATOR_VERSION`.

## How merging works

Nobody pushes to `main`. Every change is a pull request that passes the checks and is approved by a code owner, listed in [CODEOWNERS](.github/CODEOWNERS). A new push clears an earlier approval. If you are new here, the checks start once a maintainer lets them.

By contributing you agree that your work is under the [MIT licence](LICENSE) and that you had the right to share it. Everyone is expected to follow the [code of conduct](CODE_OF_CONDUCT.md).

## Security

Please report a security problem privately, through **Security → Report a vulnerability** on GitHub, not in an issue.
