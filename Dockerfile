FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY package*.json ./
RUN npm ci
COPY angular.json tsconfig.json ./
COPY scripts scripts
COPY src src
COPY public public
RUN npm run build
FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/dist/app/browser dist/app/browser
COPY --from=build /app/node_modules/jose node_modules/jose
COPY server server
COPY drizzle drizzle
RUN mkdir data && chown node:node data
USER node
ENV PORT=3000
EXPOSE 3000
CMD ["node","server/start.mjs"]
