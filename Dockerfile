FROM node:24-bookworm-slim
WORKDIR /app
COPY --chown=node:node package.json product.js server.js ./
COPY --chown=node:node backend ./backend
COPY --chown=node:node migrations ./migrations
COPY --chown=node:node frontend ./frontend
COPY --chown=node:node seed ./seed
RUN mkdir /app/var && chown node:node /app/var
USER node
ENV HOST=0.0.0.0 PORT=3000 DEMO_MODE=false
EXPOSE 3000
CMD ["node","server.js"]
