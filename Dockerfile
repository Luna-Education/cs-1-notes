# The notes site and activity API, for Coolify (or any Docker host).
#
# There's no build step: Node runs server/*.ts directly by stripping the
# types, so the image only needs the runtime packages and the source.
#
# Environment:
#   DB_URL      Postgres connection string (optional; without it answers are
#               checked but not saved). Migrations run on start.
#   CODAPI_URL  Codapi server for checking code (default: codapi.lunaghs.dev)
#   PORT        default 3000
#   PUBLIC_URL  the address students use, e.g. https://cs1.lunaghs.dev
#
# Canvas sign-in (LTI 1.3); off unless CANVAS_URL and LTI_CLIENT_ID are set:
#   CANVAS_URL          e.g. https://canvas.lunaghs.dev
#   LTI_CLIENT_ID       the Canvas developer key's client id
#   LTI_ISSUER          default https://canvas.instructure.com (Canvas's lti_iss)
#   LTI_DEPLOYMENT_IDS  optional comma-separated list to accept
#   LTI_PRIVATE_KEY     the tool's key, from `npm run lti:keygen`
FROM node:25-alpine

ENV NODE_ENV=production PORT=3000
WORKDIR /app

# Packages first, so code changes don't reinstall them.
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY server ./server
COPY activities ./activities
COPY docs ./docs

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT}/api/health" > /dev/null || exit 1

CMD ["node", "server/index.ts"]
