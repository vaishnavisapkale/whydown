# One Dockerfile for all demo services.
# docker-compose.yml says which one to build through the SERVICE argument.
FROM node:22-alpine
RUN corepack enable
WORKDIR /app

ARG SERVICE

# Copy only the files that list dependencies first. Docker caches each step,
# so editing source code doesn't trigger a new install.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json ./
COPY demo/shared/package.json demo/shared/
COPY demo/${SERVICE}/package.json demo/${SERVICE}/
# The "..." means: this package plus the workspace packages it depends on.
RUN pnpm install --frozen-lockfile --filter "@demo/${SERVICE}..."

# Now copy the source and compile TypeScript to JavaScript.
COPY demo/shared demo/shared
COPY demo/${SERVICE} demo/${SERVICE}
RUN pnpm --filter "@demo/${SERVICE}..." build
WORKDIR /app/demo/${SERVICE}

# Run as the unprivileged user that the node image provides, not as root.
USER node
CMD ["node", "dist/index.js"]
