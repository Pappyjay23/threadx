FROM node:22-slim AS builder
WORKDIR /app
ENV npm_config_audit=false \
    npm_config_fund=false
COPY package*.json tsconfig*.json ./
RUN npm ci
COPY . .
RUN npm run build

FROM node:22-slim AS runner
WORKDIR /app
ENV NODE_ENV=production \
    PORT=5001 \
    npm_config_audit=false \
    npm_config_fund=false

# Install only production dependencies, then drop root privileges.
COPY --from=builder /app/package*.json ./
RUN npm ci --omit=dev && npm cache clean --force && chown -R node:node /app/node_modules
COPY --from=builder --chown=node:node /app/dist ./dist

USER node
EXPOSE 5001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 5001) + '/ready').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "dist/server.js"]
