// UI 確認用コピー専用の起動口（本番では使わない。本番の起動口は server/src/index.js のまま）。
// やること：
//   1. マイグレーションを流す
//   2. デモデータを入れ直す（scripts/preview/seed.js があれば）
//   3. 確認用の入口（/__preview/...）を足してからサーバーを起動する
//      - /__preview/login/<login_id>?key=<PREVIEW_KEY>&to=/classes … デモユーザーでログイン済みにする
//      - /__preview/mock/...   … 画面案のモック（scripts/preview/mock/）
//      - /__preview/styles/... … client/src/styles の CSS（モックから読む）
// PREVIEW_MODE=1 と PREVIEW_KEY が両方ある環境でしか動かない（本番の環境変数には入れない）。
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

if (process.env.PREVIEW_MODE !== '1' || !process.env.PREVIEW_KEY) {
  console.error('scripts/preview/start.js は確認用コピー専用です（PREVIEW_MODE=1 と PREVIEW_KEY が必要）');
  process.exit(1);
}

const ROOT = path.resolve(__dirname, '../..');
const PREFIX = '/__preview/';

async function main() {
  execFileSync(process.execPath, [path.join(ROOT, 'server/src/db/migrate.js')], { stdio: 'inherit' });

  const express = require('express');
  const { query } = require(path.join(ROOT, 'server/src/db/pool'));

  // デモデータ（失敗してもサーバーは起動する。ログだけ出す）
  try {
    const seed = require('./seed');
    await seed.run();
    console.log('確認用のデモデータを入れ直しました');
  } catch (err) {
    console.error('デモデータの投入に失敗:', err.message);
  }

  // セッションのミドルウェアを包んで、確認用の入口を足す（app.js が読み込む前に差し替える）
  const sessionModule = require(path.join(ROOT, 'server/src/session'));
  const originalSession = sessionModule.sessionMiddleware;
  const mockStatic = express.static(path.join(__dirname, 'mock'));
  const styleStatic = express.static(path.join(ROOT, 'client/src/styles'));

  function serveUnder(prefix, handler, req, res) {
    req.url = req.url.slice(prefix.length - 1);
    handler(req, res, () => res.status(404).end());
  }

  async function previewLogin(req, res, url) {
    if (url.searchParams.get('key') !== process.env.PREVIEW_KEY) return res.status(403).end();
    const loginId = decodeURIComponent(url.pathname.slice((PREFIX + 'login/').length));
    const rows = await query('SELECT id, name, role FROM users WHERE login_id = ?', [loginId]);
    if (!rows.length) return res.status(404).end();
    const to = url.searchParams.get('to') || '/classes';
    const dest = to.startsWith('/') && !to.startsWith('//') ? to : '/classes';
    req.session.regenerate((err) => {
      if (err) return res.status(500).end();
      req.session.user = { id: rows[0].id, name: rows[0].name, role: rows[0].role };
      req.session.save((saveErr) => (saveErr ? res.status(500).end() : res.redirect(dest)));
    });
    return undefined;
  }

  sessionModule.sessionMiddleware = function previewSession(req, res, next) {
    originalSession(req, res, (err) => {
      if (err) return next(err);
      if (!req.url.startsWith(PREFIX)) return next();
      const url = new URL(req.url, 'http://preview.local');
      if (url.pathname.startsWith(PREFIX + 'mock/')) return serveUnder(PREFIX + 'mock/', mockStatic, req, res);
      if (url.pathname.startsWith(PREFIX + 'styles/')) return serveUnder(PREFIX + 'styles/', styleStatic, req, res);
      if (url.pathname.startsWith(PREFIX + 'login/')) {
        return previewLogin(req, res, url).catch(() => res.status(500).end());
      }
      return res.status(404).end();
    });
  };

  const config = require(path.join(ROOT, 'server/src/config'));
  const app = require(path.join(ROOT, 'server/src/app'));
  const { setupSockets } = require(path.join(ROOT, 'server/src/sockets'));
  const server = http.createServer(app);
  setupSockets(server, originalSession);
  // 定期ジョブ（欠課タイマーなど）は画面が勝手に変わるので、確認用では既定で動かさない
  if (process.env.PREVIEW_JOBS === '1') require(path.join(ROOT, 'server/src/jobs')).startJobs();

  server.listen(config.port, () => {
    console.log(`確認用コピー起動: ポート ${config.port}`);
  });
}

main().catch((err) => {
  console.error('確認用コピーの起動に失敗:', err);
  process.exit(1);
});
