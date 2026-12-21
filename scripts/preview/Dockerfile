# UI 確認用コピー（Railway の sotsuken-ui-preview）専用のイメージ。本番では使わない。
# 本番の Dockerfile との違い：LibreOffice を入れない（ビルドを速くする）／起動口が scripts/preview/start.js
FROM node:20-bookworm-slim

WORKDIR /app

COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY client/package.json client/
RUN npm ci

COPY . .
RUN npm run build

ENV NODE_ENV=production
EXPOSE 3000

CMD ["node", "scripts/preview/start.js"]
