# The API for the mini projects (apps/api). Node runs the TypeScript sources
# directly, so there is no build step: install production dependencies and start.

FROM node:24-alpine
RUN npm install -g pnpm@12.4.2
WORKDIR /repo

# Download dependencies from the lockfile alone so this layer survives source edits.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch --prod

COPY package.json ./
COPY apps/api apps/api
RUN pnpm install --offline --frozen-lockfile --prod --filter ./apps/api

WORKDIR /repo/apps/api
ENV NODE_ENV=production HOST=0.0.0.0 PORT=4000
USER node
EXPOSE 4000
CMD ["node", "src/server.ts"]
