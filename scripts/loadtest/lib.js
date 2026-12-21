// 負荷テスト用の共通部品（クッキー付き fetch・Socket 接続・計測の集計）。
// 本体のコードからは読まない。scripts/loadtest/ の中だけで使う。
const fs = require('fs');
const path = require('path');
const { io } = require('socket.io-client');
const { CONNECT_AUTH } = require('@sotsuken/shared/socket-events');

/** テスト用データの接頭辞。後片付けはこの接頭辞で消す（本物のユーザーと混ざらないように） */
const PREFIX = 'lt_';
const ACCOUNTS_FILE = path.join(__dirname, '.accounts.json');
const RESULTS_DIR = path.join(__dirname, 'results');

/** --key value / --flag の簡単な引数パーサ */
function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) out[key] = true;
    else { out[key] = next; i += 1; }
  }
  return out;
}

/** "90m" "30s" "1h" → ミリ秒 */
function parseDuration(s, fallbackMs) {
  if (s === undefined || s === true) return fallbackMs;
  const m = /^(\d+(?:\.\d+)?)(ms|s|m|h)?$/.exec(String(s));
  if (!m) throw new Error(`時間の書き方が不正です: ${s}（例 90m / 30s / 1h）`);
  const n = Number(m[1]);
  return n * { ms: 1, s: 1000, m: 60000, h: 3600000 }[m[2] || 'ms'];
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (min, max) => min + Math.random() * (max - min);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

/** 遅延・件数の集計（区間ごとに reset して使う） */
class Stats {
  constructor() { this.reset(); }
  reset() { this.lat = {}; this.count = {}; }
  addLatency(name, ms) { (this.lat[name] = this.lat[name] || []).push(ms); }
  inc(name, n = 1) { this.count[name] = (this.count[name] || 0) + n; }
  static summarize(values) {
    if (!values || values.length === 0) return null;
    const v = [...values].sort((a, b) => a - b);
    const q = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
    return { n: v.length, p50: Math.round(q(0.5)), p95: Math.round(q(0.95)), p99: Math.round(q(0.99)), max: Math.round(v[v.length - 1]) };
  }
  snapshot() {
    const lat = {};
    for (const [k, v] of Object.entries(this.lat)) lat[k] = Stats.summarize(v);
    return { latency: lat, count: { ...this.count } };
  }
}

/** 接続先が NO_PROXY に入っているか（localhost など） */
function bypassProxy(base) {
  const host = new URL(base).hostname;
  const list = String(process.env.NO_PROXY || process.env.no_proxy || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (['localhost', '127.0.0.1', '::1'].includes(host)) return true;
  return list.some((p) => (p.startsWith('.') || p.startsWith('*.') ? host.endsWith(p.replace(/^\*/, '')) : host === p));
}

/** HTTPS_PROXY があり https-proxy-agent が入っていれば、それ経由で WebSocket をつなぐ（無ければ直接） */
function proxyAgent(base) {
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (!proxy || bypassProxy(base)) return undefined;
  try {
    const { HttpsProxyAgent } = require('https-proxy-agent');
    return new HttpsProxyAgent(proxy);
  } catch {
    return undefined;
  }
}

/**
 * クッキー付きの API クライアント。呼ぶたびに遅延を stats に記録する（ラベルは "METHOD /path の形"）。
 * 失敗（ネットワーク・5xx）は例外にせず status 0 / 5xx で返す。
 */
function apiClient(base, stats) {
  let cookie = '';
  const call = async (method, p, body, label) => {
    const headers = { cookie };
    const init = { method, headers };
    if (body !== undefined) {
      headers['content-type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
    const t0 = performance.now();
    let status = 0;
    let data = null;
    try {
      const res = await fetch(base + '/api' + p, init);
      status = res.status;
      const set = res.headers.get('set-cookie');
      if (set) cookie = set.split(';')[0];
      const text = await res.text();
      try { data = text ? JSON.parse(text) : null; } catch { data = text; }
    } catch (err) {
      data = { error: { code: 'NETWORK', message: String(err && err.message) } };
    }
    const ms = performance.now() - t0;
    if (stats) {
      const name = label || `${method} ${p.replace(/\/\d+/g, '/:id')}`;
      stats.addLatency(`api ${name}`, ms);
      if (status === 0) stats.inc('api_network_error');
      else if (status >= 500) stats.inc('api_5xx');
      else if (status === 429) stats.inc('api_429');
    }
    return { status, data, ms };
  };
  call.cookie = () => cookie;
  return call;
}

/** 授業の Socket に接続（失敗したら reject） */
function connectSocket(base, cookie, lessonId, opts = {}) {
  return new Promise((resolve, reject) => {
    const s = io(base, {
      auth: { [CONNECT_AUTH.LESSON_ID]: lessonId },
      extraHeaders: { cookie },
      transports: ['websocket'],
      reconnection: opts.reconnection !== false,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 5000,
      timeout: 20000,
      agent: proxyAgent(base),
    });
    let lastError = '';
    const t = setTimeout(() => { s.close(); reject(new Error(`接続タイムアウト（${lastError || '応答なし'}）`)); }, 30000);
    s.once('connect', () => { clearTimeout(t); resolve(s); });
    s.on('connect_error', (e) => {
      lastError = e && e.message;
      if (opts.reconnection === false) { clearTimeout(t); reject(e); }
    });
  });
}

/** ack 付き emit（ms 以内に返らなければ { error: TIMEOUT }） */
function emitAck(socket, event, payload, ms = 10000) {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve({ error: { code: 'ACK_TIMEOUT' } }), ms);
    socket.emit(event, payload, (res) => { clearTimeout(t); resolve(res || {}); });
  });
}

function loadAccounts() {
  if (!fs.existsSync(ACCOUNTS_FILE)) {
    throw new Error(`${ACCOUNTS_FILE} がありません。先に node scripts/loadtest/setup.js を実行してください`);
  }
  return JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
}

function ensureResultsDir() {
  fs.mkdirSync(RESULTS_DIR, { recursive: true });
  return RESULTS_DIR;
}

module.exports = {
  PREFIX, ACCOUNTS_FILE, RESULTS_DIR,
  parseArgs, parseDuration, sleep, rand, pick,
  Stats, apiClient, connectSocket, emitAck, loadAccounts, ensureResultsDir,
};
