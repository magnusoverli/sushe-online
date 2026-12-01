# ----- Common base stage -----
# Shared setup for both builder and runtime stages
# This layer is cached and reused, saving ~8-9 seconds per build
ARG NODE_VERSION=26.13.0
ARG NPM_VERSION=12.2.2
FROM node:${NODE_VERSION}-trixie-slim@sha256:5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072 AS base

# Update npm to specific version (done once, inherited by both stages)
ARG NPM_VERSION
RUN npm install -g npm@${NPM_VERSION} --no-audit --no-fund \
    && node --version \
    && npm --version

WORKDIR /app

# ----- Build stage -----
FROM base AS builder

# Cache-busting arg - changes with each build to ensure fresh source code
ARG CACHE_BUST=1

# Copy package files, then install all dependencies (dev included)
COPY package*.json .npmrc ./
RUN npm ci --prefer-offline --no-audit --no-fund

# Copy the rest of the source and build assets
# The CACHE_BUST arg ensures this layer is never cached
RUN echo "Cache bust: ${CACHE_BUST}"
COPY . .
RUN npm run build

# Remove node_modules before copying to runtime
# Other dev-only files are handled conditionally during COPY
RUN rm -rf node_modules

# ----- Runtime stage -----
FROM base AS runtime

ARG BUILD_DATE
ARG VCS_REF
ARG VERSION=2.0.0
LABEL org.opencontainers.image.created="${BUILD_DATE}" \
      org.opencontainers.image.description="SuShe Online application" \
      org.opencontainers.image.revision="${VCS_REF}" \
      org.opencontainers.image.source="https://github.com/magnusoverli/sushe-online" \
      org.opencontainers.image.title="SuShe Online" \
      org.opencontainers.image.version="${VERSION}"

# Build arg to control whether to install dev dependencies (default: production only)
ARG INSTALL_DEV_DEPS=false

# Install only production dependencies  
COPY --chown=node:node package*.json .npmrc ./

# Install build-time dependencies, add repo, install pg client, then remove build-time deps
RUN apt-get update \
    && apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends curl ca-certificates gnupg \
    && install -d /usr/share/postgresql-common/pgdg \
    && curl --fail --show-error --silent --retry 4 --retry-all-errors \
        --connect-timeout 10 --max-time 30 \
        -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
        https://www.postgresql.org/media/keys/ACCC4CF8.asc \
    && . /etc/os-release \
    && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt ${VERSION_CODENAME}-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends postgresql-client-19 \
    && apt-get purge -y --auto-remove curl gnupg \
    && rm -rf /var/lib/apt/lists/* /usr/share/doc /usr/share/man

# Install dependencies - include dev dependencies only if INSTALL_DEV_DEPS=true
RUN if [ "$INSTALL_DEV_DEPS" = "true" ]; then \
      npm ci --prefer-offline --no-audit --no-fund; \
    else \
      npm ci --omit=dev --prefer-offline --no-audit --no-fund; \
    fi

# Copy application files and built assets from the builder stage
COPY --chown=node:node --from=builder /app ./

# Keep only deployed application files in the production image. Development
# builds retain the complete workspace for watch mode and in-container tests.
RUN if [ "$INSTALL_DEV_DEPS" != "true" ]; then \
      for path in /app/* /app/.[!.]* /app/..?*; do \
        [ -e "$path" ] || continue; \
        name="$(basename "$path")"; \
        case "$name" in \
          config|db|middleware|node_modules|public|routes|scripts|services|templates|utils|views|index.js|package.json|templates.js) ;; \
          *) rm -rf "$path" ;; \
        esac; \
      done; \
    fi

# Production starts directly with Node; do not ship npm's separate dependency
# tree (including advisories outside the application's package-lock audit).
RUN if [ "$INSTALL_DEV_DEPS" != "true" ]; then \
      node -e "const sharp = require('sharp'); process.stdout.write(sharp.versions.sharp + '\n')" \
      && rm -rf node_modules/tslib \
      && npm cache clean --force \
      && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx; \
    fi

# The image-only upgrade coordinator owns code and private deployment state;
# request handling and recovery run as separate unprivileged identities.
RUN chown -R root:root /app && chmod -R go-w /app

# Runtime configuration
ENV NODE_ENV=production
RUN mkdir -p /app/data /app/logs /recovery/uploads && \
    chown node:node /app/data /app/logs /recovery/uploads

# Node.js runtime optimizations
# - max-old-space-size: V8 heap limit (1GB)
# - enable-source-maps: Better error stack traces in production
# - max-semi-space-size: Larger young generation (64MB) reduces GC pause frequency
# - dns-result-order: Prefer IPv4 to avoid IPv6 fallback delays on external API calls
# - UV_THREADPOOL_SIZE: Increase libuv thread pool for better I/O concurrency
ENV NODE_OPTIONS="--max-old-space-size=1024 --enable-source-maps --max-semi-space-size=64 --dns-result-order=ipv4first"
ENV UV_THREADPOOL_SIZE=8

EXPOSE 3000

# Healthcheck using Node.js (no curl dependency needed)
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:3000/api/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

USER root
ENTRYPOINT ["node", "scripts/container-entrypoint.js"]

# Use exec form for better signal handling
CMD ["node", "index.js"]
