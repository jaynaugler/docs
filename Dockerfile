FROM zensical/zensical:latest AS build
WORKDIR /docs
COPY zensical.toml .
COPY docs ./docs
COPY overrides ./overrides
RUN zensical build --clean

FROM nginxinc/nginx-unprivileged:alpine AS runner
COPY --chown=nginx:nginx nginx.conf /etc/nginx/conf.d/default.conf
COPY --chown=nginx:nginx security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build --chown=nginx:nginx /docs/site /usr/share/nginx/html
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/ >/dev/null || exit 1
