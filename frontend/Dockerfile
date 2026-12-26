# Tutti Frontend Dockerfile
# Multi-stage build: Node for building, nginx for serving
#
# NOTE: build this image from the repository ROOT as context, e.g.:
#   docker build -f frontend/Dockerfile .
# The package-lock.json lives in the workspace root, so the root context is
# required for `npm ci` to work.

# =============================================================================
# Stage 1: Build
# =============================================================================
FROM node:24-alpine AS builder

WORKDIR /app

# Build argument for API URL (can be overridden at build time)
ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL

# Copy workspace manifests (lockfile lives in the repo root)
COPY package.json package-lock.json ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/

# Reproducible install of frontend workspace dependencies
RUN npm ci --workspace=frontend --include-workspace-root=false

# Copy frontend source code
COPY frontend ./frontend

# Build the application
RUN npm run build --workspace=frontend

# =============================================================================
# Stage 2: Production (nginx)
# =============================================================================
FROM nginx:alpine AS production

LABEL org.opencontainers.image.title="Tutti Frontend"
LABEL org.opencontainers.image.description="Frontend for Tutti - Orchestra Music Management"
LABEL org.opencontainers.image.vendor="Tutti"
LABEL org.opencontainers.image.source="https://github.com/ruudsl/tutti"
LABEL org.opencontainers.image.licenses="MIT"

# Copy built application from builder stage
COPY --from=builder /app/frontend/dist /usr/share/nginx/html

# Copy nginx configuration
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf

# De hele container draait als gebruiker nginx, ook het hoofdproces; standaard
# start dat als root. Daarvoor moet nginx zijn pid en tijdelijke bestanden
# kunnen schrijven. De pagina's zelf blijven van root en zijn alleen leesbaar.
# Poort 80 mag: Docker staat lage poorten in een container toe zonder root.
RUN sed -i 's#^pid .*#pid /tmp/nginx.pid;#; /^user /d' /etc/nginx/nginx.conf && \
    chown -R nginx:nginx /var/cache/nginx && \
    chmod -R a+rX /usr/share/nginx/html

USER nginx

# Expose port
EXPOSE 80

# Health check
HEALTHCHECK --interval=30s --timeout=10s --start-period=5s --retries=3 \
    CMD wget --no-verbose --tries=1 --spider http://localhost:80/ || exit 1

# Start nginx
CMD ["nginx", "-g", "daemon off;"]
