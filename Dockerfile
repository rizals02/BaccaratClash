FROM node:22-slim
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY web ./web
COPY scripts ./scripts
RUN mkdir /data && chown node /data
USER node
ENV HOST=0.0.0.0 DATABASE_PATH=/data/clash.db
EXPOSE 8788
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
