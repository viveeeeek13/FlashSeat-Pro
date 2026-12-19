FROM node:22-alpine
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY public ./public
COPY *.ts schema.sql ./
USER node
CMD ["npm","start"]
