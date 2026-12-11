FROM node:22-alpine

WORKDIR /app
COPY package.json ./
COPY src ./src

RUN mkdir -p /data && chown node:node /data

ENV HOST=0.0.0.0
ENV PORT=8787
ENV AGENT_HTTP_DATA_FILE=/data/relay.json

VOLUME ["/data"]
EXPOSE 8787

USER node
CMD ["node", "src/index.js"]
