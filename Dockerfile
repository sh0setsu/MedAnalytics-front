FROM nginx:alpine

COPY index.html styles.css *.js /usr/share/nginx/html/
COPY i18n/ /usr/share/nginx/html/i18n/

EXPOSE 80