FROM zensical/zensical:latest AS build
WORKDIR /docs
COPY zensical.toml .
COPY docs ./docs
RUN zensical build --clean

FROM nginx:alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /docs/site /usr/share/nginx/html
EXPOSE 80
