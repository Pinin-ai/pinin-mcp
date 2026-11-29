# syntax=docker/dockerfile:1
#
# The bridge is one file with no dependencies, so the image is a Node base and a
# copy. No npm install, no lockfile, no build step.
#
#   docker build -t pinin-mcp .
#   docker run -i --rm -e PININ_API_KEY=pnn_live_… pinin-mcp
#
# `-i` matters: stdio is the transport.
FROM node:22-alpine

ENV NODE_ENV=production \
    NPM_CONFIG_UPDATE_NOTIFIER=false

WORKDIR /app

COPY bin/ ./bin/
COPY package.json LICENSE README.md ./

# Never run a stdio server as root: it inherits nothing it needs and everything
# it should not have.
USER node

ENTRYPOINT ["node", "bin/pinin-mcp.mjs"]
