# Putting it online for good

For an evening with friends you do not need any of this: `pnpm party --online` is enough. This is how the maintainer's own copy is hosted, and what to change to host yours.

Everything is on Cloudflare. A Worker serves the site, and the room server runs in one container behind it. The container starts when somebody opens a room or searches, and stops five minutes after the last visitor has gone. The first person in after that waits a few seconds more than usual.

```bash
pnpm release   # build both and publish them together
```

Containers need Cloudflare's Workers Paid plan. Publishing also needs Docker, or something that works like it, running on your computer to package the server. Nothing runs on your computer afterwards.

To host your own, change these:

- `deploy/wrangler.jsonc`: the Worker's name, routes and zones. Each hostname needs a proxied DNS record in its zone.
- `deploy/worker.js`: the address at the top, and any older ones that should lead to it

How big the container is, and how long it stays up, are at the top of `deploy/worker.js`. Limits on visitors and rooms are in `apps/server/src/limits.ts` and `apps/server/src/rooms.ts`.

Rooms live in the container's memory. Publishing ends every open room, because a browser and a server with different worlds refuse to share one. Cloudflare may also restart the container now and then, with the same effect.

The room server is an ordinary Node program, so any computer that stays on can run it instead: `pnpm --filter @somewhere/server bundle`, then `node apps/server/dist/index.js`. Set `SOMEWHERE_SITE` to the built site, `apps/web/dist`, and it serves that too.
