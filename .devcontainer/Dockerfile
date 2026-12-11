# node:24.24.0-bookworm-slim, the Node.js version of CI (checks.yml).
FROM docker.io/library/node:24.24.0-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8

# pnpm at the version of packageManager in package.json. Its own install script replaces the bin, a shell script
# without a shebang that `devcontainer exec` cannot run, with the native binary it pins at the same version.
RUN npm install --global --no-audit --no-fund pnpm@12.27.0

USER node
