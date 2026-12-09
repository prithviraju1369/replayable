# Built from the repository root (docker-compose.yml): the backend also serves site/ (the
# practice shop at /demo and the docs page at /docs).
FROM node:20-slim
WORKDIR /app
COPY backend/package.json ./
RUN npm install --omit=dev
COPY backend/src/ ./src/
COPY site/ /site/
EXPOSE 5001
CMD ["sh", "-c", "node src/db/migrate.js && node src/index.js"]
