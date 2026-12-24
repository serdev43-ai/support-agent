FROM node:24-alpine AS build
WORKDIR /app
COPY web/package.json web/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY web/ ./
RUN npm run build

FROM nginx:1.30-alpine
# The proxy in front of this container, if there is one: only it may name the real address of a visitor.
ENV TRUSTED_PROXY=127.0.0.1
COPY docker/real-ip.conf.template /etc/nginx/templates/real-ip.conf.template
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
