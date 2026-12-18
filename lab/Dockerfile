FROM node:24-bookworm-slim
WORKDIR /app
COPY backend/package*.json backend/
COPY lab/package*.json lab/
RUN npm --prefix backend ci --omit=dev && npm --prefix lab ci --omit=dev
COPY backend/src backend/src
COPY backend/connector backend/connector
COPY lab/app.js lab/run.js lab/
USER node
CMD ["node","lab/run.js"]
