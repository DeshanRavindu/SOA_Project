FROM node:18-alpine
WORKDIR /app

COPY package*.json ./
RUN npm ci --omit=dev || npm i --omit=dev

COPY . .

EXPOSE 4010
CMD ["node", "server.js"]


