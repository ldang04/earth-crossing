# The room server, already bundled by `pnpm --filter @somewhere/server bundle`. Nothing runs while this is built, so any
# computer can build it for Cloudflare's processors.
FROM node:22-slim
WORKDIR /app
COPY dist ./dist
# Two programs share its memory: the rooms, and the builder that prepares their streets.
ENV NODE_OPTIONS=--max-old-space-size=400
ENV NODE_ENV=production SOMEWHERE_SERVER_PORT=8790 SOMEWHERE_BEHIND_CLOUDFLARE=1
EXPOSE 8790
CMD ["node", "dist/index.js"]
