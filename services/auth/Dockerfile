# syntax=docker/dockerfile:1
# Build stage: install production dependencies only.
FROM node:20-alpine AS build
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && mkdir -p node_modules

# Runtime stage: slim Alpine image, non-root user. Keeping build tooling
# out of this stage is what keeps the final image small.
FROM node:20-alpine AS runtime
ENV NODE_ENV=production \
    PORT=4001
WORKDIR /app
RUN addgroup -S appgroup && adduser -S appuser -G appgroup
COPY --from=build /app/node_modules ./node_modules
COPY package.json server.js ./
USER appuser
EXPOSE 4001
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4001/health || exit 1
CMD ["node", "server.js"]
