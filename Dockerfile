# Playwright Dockerfile for running tests with UI mode accessible from host
FROM node:24-bookworm

# System deps + Xvfb/VNC/noVNC for headed + live browser view
RUN apt-get update && apt-get install -y \
    xvfb \
    xauth \
    x11-utils \
    x11vnc \
    novnc \
    websockify \
    procps \
    libnss3 \
    libnspr4 \
    libatk1.0-0 \
    libatk-bridge2.0-0 \
    libcups2 \
    libdrm2 \
    libdbus-1-3 \
    libxkbcommon0 \
    libxcomposite1 \
    libxdamage1 \
    libxfixes3 \
    libxrandr2 \
    libgbm1 \
    libasound2 \
    libpango-1.0-0 \
    libatspi2.0-0 \
    libxshmfence1 \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

COPY package*.json ./

RUN npm ci

ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright

RUN npx playwright install --with-deps chromium

COPY docker-entrypoint.sh /app/docker-entrypoint.sh
RUN chmod +x /app/docker-entrypoint.sh

COPY . .

# Non-root runtime (IaC: Missing User Instruction) — node image provides UID 1000
RUN mkdir -p /ms-playwright \
  && chown -R node:node /app /ms-playwright

USER node

EXPOSE 3002 6080 6081 6082 6083 6084 9323

ENV CI=false
ENV NODE_ENV=development
ENV PORT=3002
ENV DISPLAY=:99
ENV LIVE_VIEW_PORT_BASE=6080
ENV LIVE_VIEW_POOL_SIZE=5
ENV VNC_PORT_BASE=5900
ENV LIVE_VIEW_ENABLED=true

CMD ["/bin/bash", "/app/docker-entrypoint.sh"]
