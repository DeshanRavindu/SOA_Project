FROM node:18-alpine
WORKDIR /app

# Install dependencies first (better cache)
COPY package*.json ./
RUN npm ci --omit=dev || npm i --omit=dev

# Copy source
COPY . .

EXPOSE 4001
CMD ["node", "server.js"]


