FROM node:24-bookworm-slim AS frontend-build
WORKDIR /app/frontend
COPY frontend/package*.json ./
RUN npm ci
COPY frontend/index.html frontend/postcss.config.cjs frontend/vite.config.mjs frontend/tsconfig.json ./
COPY frontend/src ./src
COPY frontend/scripts/build-connectors.cjs ./scripts/build-connectors.cjs
COPY backend/connector /app/backend/connector
COPY backend/src/diagnostics /app/backend/src/diagnostics
COPY backend/src/security/secrets.js /app/backend/src/security/secrets.js
COPY deploy/aws/relay-reader.template.json /app/deploy/aws/relay-reader.template.json
RUN npm run build

FROM node:24-bookworm-slim AS backend-dependencies
WORKDIR /app/backend
COPY backend/package*.json ./
RUN npm ci --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app/backend
COPY --from=backend-dependencies /app/backend/node_modules ./node_modules
COPY --from=frontend-build /app/frontend/dist /app/frontend/dist
COPY backend/src ./src
COPY backend/scripts ./scripts
COPY backend/package.json ./package.json
RUN install -d -m 0700 -o node -g node /app/backups
USER node
ENV PORT=5000 BIND=0.0.0.0
EXPOSE 5000
CMD ["node","src/server.js"]
