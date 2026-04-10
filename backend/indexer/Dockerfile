# ── Build stage ────────────────────────────────────────────────────────────
FROM node:22-alpine AS build

WORKDIR /app

# Install deps with a clean cache layer. Copying the lockfile separately
# keeps npm install out of later rebuilds when only source changes.
COPY package.json package-lock.json* ./
RUN npm install --no-audit --no-fund

# Copy source + frozen IDL and compile.
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

# ── Runtime stage ──────────────────────────────────────────────────────────
FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production

# Install production deps only. We do this in the runtime stage (rather
# than copying node_modules from build) to keep the image small and free
# of dev tools.
COPY package.json package-lock.json* ./
RUN npm install --omit=dev --no-audit --no-fund

# Bring in the compiled output from the build stage. dist includes the
# frozen idl.json thanks to resolveJsonModule in tsconfig.
COPY --from=build /app/dist ./dist

# Run as the unprivileged `node` user that the official image ships.
USER node

# No HTTP port — the indexer is a background worker. Railway detects
# "no port exposed" and treats it as a worker service automatically.

CMD ["node", "dist/index.js"]
