# One image for the three processes; docker-compose picks the command.
FROM node:24-slim
RUN corepack enable
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile && pnpm --filter @drawbridge/web build && chown -R node:node apps/web/.next
ENV NODE_ENV=production
USER node
CMD ["pnpm", "--filter", "@drawbridge/web", "start"]
