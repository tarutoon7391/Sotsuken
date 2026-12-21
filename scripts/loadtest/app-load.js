// アプリ側（Railway：REST + Socket.IO + MySQL）の長時間テスト・人数の限界テスト。
// 先生1人と生徒 N 人のボットが、本物の授業と同じ API・イベントで出席・チャット・理解リアクション・確認ボタン・
// 質問・一時退出・回線の瞬断を繰り返し、遅延・失敗・切断を1分ごとに記録する。
//
// 使い方（先に setup.js でアカウントを作る。README.md 参照）
//   長時間：node scripts/loadtest/app-load.js --base https://... --mode soak --students 40 --duration 90m
//   限界　：node scripts/loadtest/app-load.js --base https://... --mode ramp --steps 10,20,40,60,80,100 --step-duration 5m
//
// 結果は scripts/loadtest/results/ に CSV（1分ごと）と JSON（まとめ）で出る。
const fs = require('fs');
const path = require('path');
const { CLIENT_EVENTS, SERVER_EVENTS } = require('@sotsuken/shared/socket-events');
const { UNDERSTANDING_TYPES } = require('@sotsuken/shared/constants');
const {
  PREFIX, parseArgs, parseDuration, sleep, rand, pick,
  Stats, apiClient, connectSocket, emitAck, loadAccounts, ensureResultsDir,
} = require('./lib');

const args = parseArgs(process.argv.slice(2));
const BASE = String(args.base || 'http://localhost:3000').replace(/\/+$/, '');
const MODE = args.mode === 'ramp' ? 'ramp' : 'soak';
const OPT = {
  students: Number(args.students || 40),
  duration: parseDuration(args.duration, 90 * 60000),
  steps: String(args.steps || '10,20,40,60,80,100').split(',').map(Number).filter((n) => n > 0),
  stepDuration: parseDuration(args['step-duration'], 5 * 60000),
  perSecond: Math.min(Number(args['per-second'] || 5), 20), // 1秒あたりの入室人数
  chatPerMin: Number(args['chat-per-min'] || 20),           // クラス全体の生徒チャット件数／分
  roundEvery: parseDuration(args['round-every'], 10 * 60000),
  attentionEvery: parseDuration(args['attention-every'], 15 * 60000),
  questionEvery: parseDuration(args['question-every'], 5 * 60000),
  awayEvery: parseDuration(args['away-every'], 20 * 60000),
  blipEvery: parseDuration(args['blip-every'], 15 * 60000),
  reportEvery: parseDuration(args['report-every'], 60000),
  maxP95: Number(args['max-p95'] || 1500), // ramp の打ち切り：チャットが先生に届くまでの p95（ms）
  noStop: !!args['no-stop'],
};

// ---- 計測（区間 cur と全体 all の両方に記録する）
const cur = new Stats();
const all = new Stats();
const M = {
  addLatency(n, ms) { cur.addLatency(n, ms); all.addLatency(n, ms); },
  inc(n, k = 1) { cur.inc(n, k); all.inc(n, k); },
};
const disconnectReasons = {};

// 負荷をかける側（このプロセス）が詰まっていないかの目安：イベントループの遅れ
let loopLagMax = 0;
{
  let last = performance.now();
  setInterval(() => {
    const now = performance.now();
    loopLagMax = Math.max(loopLagMax, now - last - 500);
    last = now;
  }, 500).unref();
}

const acc = loadAccounts();
if (acc.base !== BASE) {
  console.error(`.accounts.json は ${acc.base} 用です（--base ${BASE} と違う）`);
  process.exit(1);
}

const T = apiClient(BASE, M);
let lessonId = null;
let teacherSock = null;
const bots = []; // { idx, user, api, sock, away, blipping, joined }
const chatSent = new Map(); // seq → { t0, expected, got, fromIdx }
let chatSeq = 0;
let stopping = false;
const timers = [];
const startedAt = Date.now();

const connected = () => bots.filter((b) => b.sock && b.sock.connected);

// ---- ボットのイベント受信
function watchSocket(sock, who, bot) {
  sock.on('disconnect', (reason) => {
    if (stopping || reason === 'io client disconnect') return;
    if (bot && bot.blipping) return; // こちらで意図的に切った瞬断は数えない
    M.inc('unexpected_disconnect');
    disconnectReasons[reason] = (disconnectReasons[reason] || 0) + 1;
  });
  sock.io.on('reconnect', () => {
    M.inc(bot && bot.blipping ? 'blip_reconnect' : 'reconnect');
    if (bot) {
      const wasBlip = bot.blipping;
      bot.blipping = false;
      if (wasBlip && bot.blipAt) M.addLatency('blip_recover', performance.now() - bot.blipAt);
      // 切断で away になっているので戻る（409 は無視）
      bot.api('POST', `/lessons/${lessonId}/attendance/return`).catch(() => {});
    }
  });
  sock.io.on('reconnect_failed', () => M.inc('reconnect_failed'));
  sock.on(SERVER_EVENTS.CHAT_MESSAGE, (m) => {
    const hit = /#lt(\d+)\b/.exec(m && m.body ? m.body : '');
    if (!hit) return;
    const rec = chatSent.get(Number(hit[1]));
    if (!rec) return;
    const ms = performance.now() - rec.t0;
    if (who === 'teacher') M.addLatency('chat_to_teacher', ms);
    else if (bot && bot.idx !== rec.fromIdx) { M.addLatency('chat_fanout', ms); rec.got += 1; }
  });
}

function watchStudent(bot) {
  const { sock } = bot;
  watchSocket(sock, 'student', bot);
  sock.on(SERVER_EVENTS.UNDERSTANDING_ROUND, () => {
    // 区切りが来たら 2〜30 秒のうちに押す
    setTimeout(async () => {
      if (!sock.connected || stopping) return;
      const t0 = performance.now();
      const type = pick([UNDERSTANDING_TYPES.UNDERSTOOD, UNDERSTANDING_TYPES.UNDERSTOOD, UNDERSTANDING_TYPES.CONFUSED, UNDERSTANDING_TYPES.AGAIN]);
      const r = await emitAck(sock, CLIENT_EVENTS.UNDERSTANDING_SEND, { type });
      M.addLatency('understanding_ack', performance.now() - t0);
      if (r.error) M.inc(`ack_error ${r.error.code}`);
    }, rand(2000, 30000));
  });
  sock.on(SERVER_EVENTS.ATTENTION_CHECK, (c) => {
    if (!c || !c.check_id) return;
    M.inc('attention_received');
    setTimeout(async () => {
      if (stopping || bot.away) return;
      const r = await bot.api('POST', `/attention/${c.check_id}/respond`);
      if (r.status !== 204) M.inc(`attention_respond_${r.status}`);
    }, rand(1000, 20000));
  });
}

// ---- 入室（ログイン → Socket 接続）
async function joinStudent(i) {
  const user = acc.students[i];
  const api = apiClient(BASE, M);
  const bot = { idx: i, user, api, sock: null, away: false, blipping: false };
  const r = await api('POST', '/login', { login_id: user.login_id, password: acc.password }, 'POST /login');
  if (r.status !== 200) { M.inc('login_failed'); return null; }
  const t0 = performance.now();
  try {
    bot.sock = await connectSocket(BASE, api.cookie(), lessonId);
    M.addLatency('socket_connect', performance.now() - t0);
  } catch (e) {
    M.inc('connect_failed');
    return null;
  }
  watchStudent(bot);
  bots.push(bot);
  return bot;
}

async function addStudentsUpTo(n) {
  if (n > acc.students.length) throw new Error(`アカウントが足りません（${acc.students.length} 人）。setup.js --students ${n} で増やしてください`);
  const start = bots.length;
  const jobs = [];
  for (let i = start; i < n; i += 1) {
    jobs.push(joinStudent(i));
    if ((i - start + 1) % OPT.perSecond === 0) await sleep(1000);
  }
  await Promise.all(jobs);
  console.log(`入室：${connected().length}/${n} 人`);
}

// ---- 授業中の動き
function every(ms, fn) {
  const h = setInterval(() => { if (!stopping) fn().catch((e) => M.inc(`task_error ${e.message}`)); }, ms);
  timers.push(h);
}

async function studentChat() {
  const live = connected().filter((b) => !b.away);
  if (live.length === 0) return;
  const bot = pick(live);
  const seq = ++chatSeq;
  chatSent.set(seq, { t0: performance.now(), expected: connected().length - 1, got: 0, fromIdx: bot.idx });
  const t0 = performance.now();
  const r = await emitAck(bot.sock, CLIENT_EVENTS.CHAT_MESSAGE, { body: `負荷テストのチャット #lt${seq}` });
  M.addLatency('chat_ack', performance.now() - t0);
  if (r.error) M.inc(`ack_error ${r.error.code}`);
}

async function teacherRound() {
  const t0 = performance.now();
  const r = await emitAck(teacherSock, CLIENT_EVENTS.UNDERSTANDING_ROUND_START, { title: `区切り ${new Date().toISOString().slice(11, 16)}` });
  M.addLatency('round_start_ack', performance.now() - t0);
  if (r.error) M.inc(`ack_error ${r.error.code}`);
}

async function teacherAttention() {
  const r = await T('POST', `/lessons/${lessonId}/attention`, { timeout_sec: 60 });
  if (r.status !== 201) M.inc(`attention_start_${r.status}`);
  else M.inc('attention_started');
}

async function questionCycle() {
  const live = connected().filter((b) => !b.away);
  if (live.length === 0) return;
  const r = await pick(live).api('POST', `/lessons/${lessonId}/questions`, { body: '負荷テストの質問です', is_anonymous: Math.random() < 0.5 });
  if (r.status !== 201) { M.inc(`question_${r.status}`); return; }
  await sleep(30000);
  await T('PATCH', `/questions/${r.data.id}`, { status: 'answered' });
  await T('GET', `/lessons/${lessonId}/questions`);
}

async function awayCycle() {
  const live = connected().filter((b) => !b.away);
  const n = Math.max(1, Math.round(live.length * 0.1));
  const chosen = [...live].sort(() => Math.random() - 0.5).slice(0, n);
  await Promise.all(chosen.map(async (b) => {
    const r = await b.api('POST', `/lessons/${lessonId}/attendance/away`);
    if (r.status !== 200) { M.inc(`away_${r.status}`); return; }
    b.away = true;
    await sleep(rand(30000, 120000));
    const back = await b.api('POST', `/lessons/${lessonId}/attendance/return`);
    if (back.status !== 200) M.inc(`return_${back.status}`);
    b.away = false;
  }));
  await T('GET', `/lessons/${lessonId}/attendance`);
}

async function blipCycle() {
  // 回線が一瞬切れたのと同じ状態を作る（エンジンを閉じると socket.io-client が自動で入り直す）
  const live = connected();
  const n = Math.max(1, Math.round(live.length * 0.05));
  for (const b of [...live].sort(() => Math.random() - 0.5).slice(0, n)) {
    b.blipping = true;
    b.blipAt = performance.now();
    M.inc('blip');
    b.sock.io.engine.close();
  }
}

async function health() {
  const r = await T('GET', '/health', undefined, 'GET /health');
  if (r.status !== 200 || !r.data || r.data.db !== true) M.inc('health_ng');
}

// ---- 1分ごとの記録
const resultsDir = ensureResultsDir();
const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
const csvPath = path.join(resultsDir, `app-${MODE}-${stamp}.csv`);
const jsonPath = path.join(resultsDir, `app-${MODE}-${stamp}.json`);
const CSV_HEAD = 'time,elapsed_min,target,connected,teacher_connected,chat_teacher_p95,chat_fanout_p95,chat_missing,api_p95,api_max,api_5xx,api_network,unexpected_disc,reconnect,reconnect_failed,blip_recover_p95,ack_errors,health_p95,gen_loop_lag_max,gen_rss_mb';
fs.writeFileSync(csvPath, CSV_HEAD + '\n');
let target = 0;
const intervals = [];
let lastReportAt = 0;

function settleChatMissing() {
  const now = performance.now();
  let missing = 0;
  for (const [seq, rec] of chatSent) {
    if (now - rec.t0 < 15000) continue; // 15 秒待っても届かなければ「届かなかった」
    missing += Math.max(0, rec.expected - rec.got);
    chatSent.delete(seq);
  }
  if (missing) M.inc('chat_missing', missing);
}

function report() {
  settleChatMissing();
  const snap = cur.snapshot();
  const apiAll = Object.entries(cur.lat).filter(([k]) => k.startsWith('api ')).flatMap(([, v]) => v);
  const apiSum = Stats.summarize(apiAll);
  const ackErrors = Object.entries(snap.count).filter(([k]) => k.startsWith('ack_error')).reduce((s, [, v]) => s + v, 0);
  const g = (k) => (snap.latency[k] ? snap.latency[k].p95 : '');
  const c = (k) => snap.count[k] || 0;
  const row = {
    time: new Date().toISOString(),
    elapsed_min: ((Date.now() - startedAt) / 60000).toFixed(1),
    target,
    connected: connected().length,
    teacher_connected: teacherSock && teacherSock.connected ? 1 : 0,
    chat_teacher_p95: g('chat_to_teacher'),
    chat_fanout_p95: g('chat_fanout'),
    chat_missing: c('chat_missing'),
    api_p95: apiSum ? apiSum.p95 : '',
    api_max: apiSum ? apiSum.max : '',
    api_5xx: c('api_5xx'),
    api_network: c('api_network_error'),
    unexpected_disc: c('unexpected_disconnect'),
    reconnect: c('reconnect'),
    reconnect_failed: c('reconnect_failed'),
    blip_recover_p95: g('blip_recover'),
    ack_errors: ackErrors,
    health_p95: g('api GET /health'),
    gen_loop_lag_max: Math.round(loopLagMax),
    gen_rss_mb: Math.round(process.memoryUsage().rss / 1048576),
  };
  fs.appendFileSync(csvPath, Object.values(row).join(',') + '\n');
  console.log(`[${row.elapsed_min}分] 接続 ${row.connected}/${target}  チャット→先生 p95 ${row.chat_teacher_p95}ms  全員へ p95 ${row.chat_fanout_p95}ms  未着 ${row.chat_missing}  API p95 ${row.api_p95}ms  5xx ${row.api_5xx}  想定外の切断 ${row.unexpected_disc}  ack エラー ${row.ack_errors}  生成側の詰まり ${row.gen_loop_lag_max}ms`);
  intervals.push({ ...row, detail: snap });
  cur.reset();
  loopLagMax = 0;
  lastReportAt = Date.now();
  return row;
}

// ---- 授業の準備・後片付け
async function prepareLesson() {
  const r0 = await T('POST', '/login', { login_id: acc.teacher.login_id, password: acc.password });
  if (r0.status !== 200) throw new Error(`先生のログインに失敗: ${r0.status}`);
  // 前回が途中で止まって live のまま残っていたら終わらせる（同じクラスで live は1つだけ）
  const list = await T('GET', `/classes/${acc.classId}/lessons`);
  for (const l of Array.isArray(list.data) ? list.data : []) {
    if (l.status === 'live') await T('POST', `/lessons/${l.id}/end`);
  }
  const r = await T('POST', `/classes/${acc.classId}/lessons`, { title: `${PREFIX}負荷テスト ${MODE} ${stamp}` });
  if (r.status !== 201) throw new Error(`授業の作成に失敗: ${r.status} ${JSON.stringify(r.data)}`);
  lessonId = r.data.id;
  const s = await T('POST', `/lessons/${lessonId}/start`);
  if (s.status !== 200) throw new Error(`授業の開始に失敗: ${s.status}`);
  teacherSock = await connectSocket(BASE, T.cookie(), lessonId);
  watchSocket(teacherSock, 'teacher', null);
  console.log(`授業 ${lessonId} を開始（${BASE}）`);
}

async function finish(reason) {
  if (stopping) return;
  stopping = true;
  timers.forEach(clearInterval);
  if (Date.now() - lastReportAt > 5000) report(); // 直前に記録したばかりなら空の行を足さない
  if (lessonId) await T('POST', `/lessons/${lessonId}/end`).catch(() => {});
  for (const b of bots) if (b.sock) b.sock.disconnect();
  if (teacherSock) teacherSock.disconnect();
  const summary = {
    mode: MODE, base: BASE, lesson_id: lessonId, reason,
    started_at: new Date(startedAt).toISOString(), ended_at: new Date().toISOString(),
    options: OPT, total: all.snapshot(), disconnect_reasons: disconnectReasons,
    steps: stepResults, intervals,
  };
  fs.writeFileSync(jsonPath, JSON.stringify(summary, null, 2));
  console.log(`\n終了（${reason}）\nCSV  ${csvPath}\nJSON ${jsonPath}`);
  if (MODE === 'ramp') {
    for (const s of stepResults) console.log(`  ${s.students}人: ${s.verdict}  チャット→先生 p95 ${s.chat_teacher_p95}ms / API p95 ${s.api_p95}ms / 想定外の切断 ${s.unexpected_disc}`);
  }
  process.exit(0);
}
process.on('SIGINT', () => finish('Ctrl+C で中断'));

// ---- 本体
const stepResults = [];

function startActivities() {
  every(60000 / OPT.chatPerMin, studentChat);
  every(5 * 60000, async () => { await emitAck(teacherSock, CLIENT_EVENTS.CHAT_MESSAGE, { body: '先生のチャット（負荷テスト）' }); });
  every(OPT.roundEvery, teacherRound);
  every(OPT.attentionEvery, teacherAttention);
  every(OPT.questionEvery, questionCycle);
  every(OPT.awayEvery, awayCycle);
  every(OPT.blipEvery, blipCycle);
  every(30000, health);
}

async function runSoak() {
  target = OPT.students;
  await addStudentsUpTo(OPT.students);
  startActivities();
  await teacherRound(); // 最初の区切り
  const end = Date.now() + OPT.duration;
  while (Date.now() < end && !stopping) {
    await sleep(OPT.reportEvery);
    report();
  }
  await finish('予定の時間が終わった');
}

async function runRamp() {
  startActivities();
  for (const n of OPT.steps) {
    target = n;
    await addStudentsUpTo(n);
    await teacherRound();
    const stepAll = new Stats();
    const stepStart = Date.now();
    while (Date.now() - stepStart < OPT.stepDuration && !stopping) {
      await sleep(OPT.reportEvery);
      const before = { lat: cur.lat, count: cur.count };
      for (const [k, v] of Object.entries(before.lat)) v.forEach((x) => stepAll.addLatency(k, x));
      for (const [k, v] of Object.entries(before.count)) stepAll.inc(k, v);
      report();
    }
    const s = stepAll.snapshot();
    const apiAll = Object.entries(stepAll.lat).filter(([k]) => k.startsWith('api ')).flatMap(([, v]) => v);
    const apiSum = Stats.summarize(apiAll) || { p95: 0, n: 0 };
    const errors = (s.count.api_5xx || 0) + (s.count.api_network_error || 0);
    const chatP95 = s.latency.chat_to_teacher ? s.latency.chat_to_teacher.p95 : null;
    const unexpected = s.count.unexpected_disconnect || 0;
    const failedJoin = (s.count.connect_failed || 0) + (s.count.login_failed || 0);
    const reasons = [];
    if (unexpected > 0) reasons.push(`想定外の切断 ${unexpected}`);
    if (failedJoin > 0) reasons.push(`入室失敗 ${failedJoin}`);
    if (apiSum.n && errors / apiSum.n > 0.01) reasons.push(`API エラー率 ${((errors / apiSum.n) * 100).toFixed(1)}%`);
    if (chatP95 !== null && chatP95 > OPT.maxP95) reasons.push(`チャット p95 ${chatP95}ms > ${OPT.maxP95}ms`);
    const verdict = reasons.length ? `苦しい（${reasons.join('・')}）` : '問題なし';
    stepResults.push({ students: n, verdict, chat_teacher_p95: chatP95, api_p95: apiSum.p95, unexpected_disc: unexpected, detail: s });
    console.log(`=== ${n}人：${verdict}`);
    if (reasons.length && !OPT.noStop) return finish(`${n}人で苦しくなったので止めた`);
  }
  await finish('全ステップ完了');
}

(async () => {
  console.log(`モード ${MODE}  ${BASE}`);
  await prepareLesson();
  if (MODE === 'soak') await runSoak();
  else await runRamp();
})().catch(async (e) => {
  console.error('中断:', e.message || e);
  await finish(`エラー: ${e.message}`);
});
