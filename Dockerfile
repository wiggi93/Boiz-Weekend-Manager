# The bundle is platform independent: build it once on the runner's own
# architecture. Under arm64 emulation this stage was slow and sometimes hung.
FROM --platform=$BUILDPLATFORM node:20-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
ENV VITE_BASE=/
ENV VITE_PB_URL=https://boiz-api.dr-disco.eu
RUN npm run build

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
HEALTHCHECK --interval=30s --timeout=5s --retries=3 CMD wget -q -O - http://localhost/ > /dev/null || exit 1
