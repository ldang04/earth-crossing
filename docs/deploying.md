# Putting it online for good

For an evening with friends you do not need any of this: `pnpm party --online` is enough. This is how the maintainer's own copy is hosted, and what to change to host yours.

Everything is on Cloudflare. A Worker serves the site, and the room server runs in one container behind it. The container starts when somebody opens a room or searches, and stops five minutes after the last visitor has gone. The first person in after that waits a few seconds more than usual.

Merging to `main` publishes both. Cloudflare's Workers Builds watches the branch and runs `pnpm release`, which builds the site and the room server and publishes them together.

Containers need Cloudflare's Workers Paid plan. To publish from your own computer instead, run `pnpm release` there with Docker, or something that works like it, running to package the server.

To host your own, change these:

- `deploy/wrangler.jsonc`: the Worker's name, routes and zones. Each hostname needs a proxied DNS record in its zone.
- `deploy/worker.js`: the address at the top, and any older ones that should lead to it

For automatic publishing, connect your repository to the Worker under **Settings → Builds**. Leave the build command empty, set the deploy command to `pnpm release`, and turn preview builds off. Its API token also needs the **Containers: Edit** permission.

How big the container is, and how long it stays up, are at the top of `deploy/worker.js`. Limits on visitors and rooms are in `apps/server/src/limits.ts` and `apps/server/src/rooms.ts`.

Rooms live in the container's memory. Publishing ends every open room, because a browser and a server with different worlds refuse to share one. Cloudflare may also restart the container now and then, with the same effect.

The room server is an ordinary Node program, so any computer that stays on can run it instead: `pnpm --filter @somewhere/server bundle`, then `node apps/server/dist/index.js`. Set `SOMEWHERE_SITE` to the built site, `apps/web/dist`, and it serves that too.
