# Builds everything the home server runs: the server, plus the web app once web/ exists.
FROM node:24-trixie-slim AS build
WORKDIR /src
COPY . .
RUN cd server && npm ci && npm run build && npm prune --omit=dev
RUN mkdir -p web/dist && if [ -f web/package.json ]; then cd web && npm ci && npm run build; fi

FROM node:24-trixie-slim
# mesa-va-drivers lets FFmpeg use an AMD graphics chip.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg mesa-va-drivers tini \
  && rm -rf /var/lib/apt/lists/*
WORKDIR /app/server
COPY --from=build /src/server/package.json ./
COPY --from=build /src/server/node_modules ./node_modules
COPY --from=build /src/server/dist ./dist
COPY --from=build /src/web/dist /app/web/dist
ENV NODE_ENV=production DATA_DIR=/data MEDIA_DIRS=/media INBOX_DIR=/media/Inbox
EXPOSE 8787
# The SETUP number in setup.sh. Raise both when a new version needs setup.sh to be run again, such as for a change to
# compose.yaml. Servers then ask for that instead of updating themselves.
LABEL com.ghinistreamy.setup=1
# Last, because it is different for every build.
ARG SERVER_VERSION
ENV SERVER_VERSION=$SERVER_VERSION
LABEL com.ghinistreamy.version=$SERVER_VERSION
ENTRYPOINT ["tini", "--"]
CMD ["node", "dist/main.js"]
