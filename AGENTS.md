# For coding agents

Planet Crossing is a shared walk through the real Earth. The world is generated from map data, and some places are built by hand.

**Asked to build, add or improve a place?** Read and follow [.claude/skills/build-a-place/SKILL.md](.claude/skills/build-a-place/SKILL.md) before doing anything else. It starts with questions for the person.

## Layout

- `packages/places`: one folder for each hand-built place. `kit.ts` is all a place may import.
- `packages/scenes`: turns map tiles into streets, buildings and planting, the same way in the browser and on the server. The shapes places are made of are in `src/landmarks`.
- `packages/shared`: movement, collision, room protocol, the catalog
- `apps/server`: rooms and search
- `apps/web`: doll studio, launcher, the world, postcards

## Commands

Needs Node.js 22+ and pnpm 10+. `pnpm dev` runs everything; `pnpm lint`, `pnpm test`, `pnpm build` and `pnpm check:places` have to pass.

## Rules

- `packages/places/.generated` and `apps/web/public/destinations` are written by `pnpm places`. Never edit or commit them.
- Browser and server build the same world separately. Anything random needs a fixed seed, and any change to generated geometry needs `GENERATOR_VERSION` raised in `packages/scenes/src/version.ts`.
- Never commit addresses, keys, photographs or `*.local.json`.
- `PLACES.md` is written after merges. Leave it out of a place's pull request.
- Ask the person before pushing, opening a pull request or posting an issue.
