# Cost Snake on Cloud Run: one static HTML file served by nginx on $PORT (8080).
FROM nginx:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY index.html sw.js manifest.webmanifest icon-*.png /usr/share/nginx/html/
