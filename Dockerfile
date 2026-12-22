FROM node:24-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev
COPY server server
COPY public public
ENV DATA_DIR=/data NODE_ENV=production
RUN mkdir /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK CMD wget -qO- http://127.0.0.1:3000/api/healthz || exit 1
CMD ["node", "--disable-warning=ExperimentalWarning", "server/index.js"]
