# Stage 1: install dependencies
FROM node:22-alpine AS builder
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev

# Stage 2: final image
FROM node:22-alpine
WORKDIR /app
COPY --from=builder /app/node_modules ./node_modules
COPY package.json tracing.js app.js swagger.js ./
COPY config/ ./config/
COPY routes/ ./routes/
COPY models/ ./models/
RUN mkdir logs && chown node:node logs
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s CMD node -e "require('http').get('http://localhost:3001/health', r => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"
USER node
CMD ["node", "-r", "./tracing.js", "app.js"]
