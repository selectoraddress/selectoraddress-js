# Compile le SDK et exporte dist/ sur l'hôte :
#   docker build --output dist .
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src ./src
RUN npm run build

FROM scratch
COPY --from=build /app/dist /
