# Putting it online for good

For an evening with friends you do not need any of this: `pnpm party --online` is enough. This is how the maintainer's own copy is hosted, and what to change to host yours.

The site is a Cloudflare Worker. Rooms and search run on an ordinary computer, reached through a Cloudflare Tunnel, so they work only while it is awake and online.

```bash
pnpm online    # room server and tunnel, until Ctrl+C
pnpm release   # build the site and publish it
```

To host your own, change these to a domain and a tunnel of yours:

- `deploy/wrangler.jsonc`: the Worker's name, routes and zones
- `deploy/worker.js`: the address at the top, and any older ones that should lead to it
- `deploy/tunnel.yml`: the tunnel ID and hostname

The tunnel needs `cloudflared` and its key in `~/.cloudflared`. Neither the key nor any login belongs in this repository. Limits are in `apps/server/src/limits.ts` and `apps/server/src/rooms.ts`.

After merging a place, or changing anything the server uses, publish and restart `pnpm online` together: a browser and a server with different worlds refuse to share a room. Restarting ends every open room.
