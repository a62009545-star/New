FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000 DATA_DIR=/data
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts
COPY *.js ./
COPY public ./public
# Starts as root only to take ownership of the data disk, which hosts mount as
# root. The server then switches to this unprivileged user (node, 1000).
ENV RUN_AS=1000
EXPOSE 3000
CMD ["node", "server.js"]
