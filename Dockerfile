FROM node:20-bookworm-slim

# Install FFmpeg and curl (for container healthcheck)
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg curl && rm -rf /var/lib/apt/lists/*

# Set working directory
WORKDIR /app

# Install dependencies cleanly
COPY package*.json ./
RUN npm ci

# Copy source files
COPY . .

# Build the Next.js application
RUN npm run build

# Expose HTTP (3000) and RTMP (1935) ports
EXPOSE 3000
EXPOSE 1935

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://localhost:3000/api/health || exit 1

# Start the custom Next.js + WebSocket + Node-Media-Server backend
CMD ["npm", "start"]
