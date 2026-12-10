# node:26.14.0-bookworm-slim, the newest Node.js line of CI (checks.yml).
FROM docker.io/library/node:26.14.0-bookworm-slim@sha256:c54438ba7af5c051f986abcbd084d07111a0c442343f3c27941806a4dddcb57c

# pnpm at the version of packageManager in package.json. Its own install script replaces the bin, a shell script
# without a shebang that `devcontainer exec` cannot run, with the native binary it pins at the same version.
RUN npm install --global --no-audit --no-fund pnpm@12.27.0

USER node
