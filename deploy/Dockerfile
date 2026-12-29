# FundRaiseo CRM V2 — Production Container (run 1 instance only; background jobs run in-process)
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json vite.config.ts build.mjs ./
COPY shared ./shared
COPY frontend ./frontend
COPY backend ./backend
COPY database ./database
RUN node build.mjs

FROM node:22-alpine AS run
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/ready ./ready
COPY --from=build /app/database ./database
COPY --from=build /app/package.json ./package.json
USER node
EXPOSE 4180
ENV PORT=4180
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4180)+'/api/hello').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "ready/server.mjs"]
