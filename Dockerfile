FROM node:22-alpine
RUN apk add --no-cache python3 py3-pip ffmpeg \
  && pip install --no-cache-dir --break-system-packages yt-dlp
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY src ./src
COPY public ./public
ENV PORT=3000
EXPOSE 3000
USER node
CMD ["node", "src/server.mjs"]
