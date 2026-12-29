FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY web ./web
COPY scripts ./scripts
RUN mkdir /data && chown node:node /data
# It starts as root only to take over a new volume at /data, then runs as the user "node" (1000).
ENV NODE_ENV=production IN_CONTAINER=1 RUN_AS_UID=1000 HOST=0.0.0.0 DATABASE_PATH=/data/clash.db
EXPOSE 8788
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
