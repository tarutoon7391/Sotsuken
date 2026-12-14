// 理解リアクションのビジネスロジック — 担当：W2（v4.7 で区切りに対応）
// 集計の定義（docs/03 v4.7）：
// - 区切り（understanding_rounds）：先生がタイトルを付けて発動する。1授業に開いている区切りは最大1つ。
//   新しい区切りを発動すると開いている区切りは自動で締める。授業終了でも締める。
// - 生徒は開いている区切りがあるときだけリアクションを送れる（round_id を付けて保存）。
// - current：開いている区切りの「各生徒の最新1件」を数える（区切りが無ければ 0 件）
// - rounds ：区切りごとの「各生徒の最新1件」の集計。授業結果画面でタイトルごとに見せる
// - totals ：その授業の全リアクションの件数（区切りに関係なく数える）
const { ERROR_CODES, LESSON_STATUS, UNDERSTANDING_TYPES, LIMITS } = require('@sotsuken/shared/constants');
const { SERVER_EVENTS } = require('@sotsuken/shared/socket-events');
const { query, transaction } = require('../db/pool');
const { ApiError } = require('../middleware/error');
const { emitToLesson, emitToTeachers } = require('../sockets/io');

const TYPES = Object.values(UNDERSTANDING_TYPES);
const NOT_LIVE_MESSAGE = '授業は開催中ではありません';
const NO_ROUND_MESSAGE = '理解度の確認はまだ始まっていません';
// 区切り導入前（round_id が NULL）の記録をまとめて見せるときのタイトル
const NO_ROUND_TITLE = '区切りなし';

function emptyCounts() {
  return Object.fromEntries(TYPES.map((t) => [t, 0]));
}

function toIso(d) {
  return d ? new Date(d).toISOString() : null;
}

/** DB の行 → UnderstandingRound */
function toRound(r) {
  if (!r) return null;
  return { id: r.id, title: r.title, started_at: toIso(r.started_at), ended_at: toIso(r.ended_at) };
}

/** 開いている区切り（UnderstandingRound | null） */
async function getOpenRound(lessonId) {
  const rows = await query(
    `SELECT id, title, started_at, ended_at
       FROM understanding_rounds
      WHERE lesson_id = ? AND ended_at IS NULL
      ORDER BY id DESC
      LIMIT 1`,
    [lessonId]
  );
  return toRound(rows[0]);
}

/** 開いている区切りの集計 { understood, confused, again, total } */
async function getCurrent(lessonId) {
  const rows = await query(
    `SELECT t.type, COUNT(*) AS cnt
       FROM (
         SELECT r.type,
                ROW_NUMBER() OVER (PARTITION BY r.user_id ORDER BY r.created_at DESC, r.id DESC) AS rn
           FROM understanding_reactions r
           JOIN understanding_rounds ur ON ur.id = r.round_id
          WHERE ur.lesson_id = ? AND ur.ended_at IS NULL
       ) t
      WHERE t.rn = 1
      GROUP BY t.type`,
    [lessonId]
  );
  const counts = emptyCounts();
  let total = 0;
  for (const r of rows) {
    counts[r.type] = Number(r.cnt);
    total += Number(r.cnt);
  }
  return { ...counts, total };
}

/** 授業全体の送信回数 { understood, confused, again } */
async function getTotals(lessonId) {
  const rows = await query(
    'SELECT type, COUNT(*) AS cnt FROM understanding_reactions WHERE lesson_id = ? GROUP BY type',
    [lessonId]
  );
  const counts = emptyCounts();
  for (const r of rows) counts[r.type] = Number(r.cnt);
  return counts;
}

/** 区切りごとの集計（UnderstandingRoundSummary[]。発動順。区切り導入前の記録があれば先頭に「区切りなし」） */
async function getRounds(lessonId) {
  const [rounds, counts] = await Promise.all([
    query(
      'SELECT id, title, started_at, ended_at FROM understanding_rounds WHERE lesson_id = ? ORDER BY id',
      [lessonId]
    ),
    query(
      `SELECT t.round_id, t.type, COUNT(*) AS cnt
         FROM (
           SELECT r.round_id, r.type,
                  ROW_NUMBER() OVER (PARTITION BY r.round_id, r.user_id ORDER BY r.created_at DESC, r.id DESC) AS rn
             FROM understanding_reactions r
            WHERE r.lesson_id = ?
         ) t
        WHERE t.rn = 1
        GROUP BY t.round_id, t.type`,
      [lessonId]
    ),
  ]);

  // round_id（NULL は 'none'）→ { understood, confused, again, total }
  const byRound = new Map();
  for (const c of counts) {
    const key = c.round_id == null ? 'none' : Number(c.round_id);
    if (!byRound.has(key)) byRound.set(key, { ...emptyCounts(), total: 0 });
    const n = Number(c.cnt);
    byRound.get(key)[c.type] = n;
    byRound.get(key).total += n;
  }

  const list = rounds.map((r) => ({ ...toRound(r), ...(byRound.get(r.id) || { ...emptyCounts(), total: 0 }) }));
  if (byRound.has('none')) {
    list.unshift({ id: null, title: NO_ROUND_TITLE, started_at: null, ended_at: null, ...byRound.get('none') });
  }
  return list;
}

/** GET /lessons/:id/understanding（先生） */
async function getSummary(lessonId) {
  const [current, totals, round, rounds] = await Promise.all([
    getCurrent(lessonId),
    getTotals(lessonId),
    getOpenRound(lessonId),
    getRounds(lessonId),
  ]);
  return { current, totals, round, rounds };
}

/** 授業が live でなければ 409 */
async function assertLive(lessonId) {
  const rows = await query('SELECT status FROM lessons WHERE id = ?', [lessonId]);
  if (!rows[0] || rows[0].status !== LESSON_STATUS.LIVE) {
    throw new ApiError(409, ERROR_CODES.CONFLICT, NOT_LIVE_MESSAGE);
  }
}

/** understanding:send（生徒）。開いている区切りに保存して先生に understanding:update */
async function send(lessonId, userId, type) {
  if (!TYPES.includes(type)) {
    throw new ApiError(400, ERROR_CODES.BAD_REQUEST, 'type は understood / confused / again のいずれかです');
  }
  // live の確認・開いている区切りの取得・記録を1文で行う
  const result = await query(
    `INSERT INTO understanding_reactions (lesson_id, user_id, round_id, type, created_at)
     SELECT l.id, ?, ur.id, ?, UTC_TIMESTAMP()
       FROM lessons l
       JOIN understanding_rounds ur ON ur.lesson_id = l.id AND ur.ended_at IS NULL
      WHERE l.id = ? AND l.status = ?
      ORDER BY ur.id DESC
      LIMIT 1`,
    [userId, type, lessonId, LESSON_STATUS.LIVE]
  );
  if (result.affectedRows === 0) {
    // live でないのか、区切りが無いのかを分けて返す
    await assertLive(lessonId);
    throw new ApiError(409, ERROR_CODES.CONFLICT, NO_ROUND_MESSAGE);
  }
  const current = await getCurrent(lessonId);
  emitToTeachers(lessonId, SERVER_EVENTS.UNDERSTANDING_UPDATE, current);
  return current;
}

/** 区切りのタイトルを検証して整える */
function normalizeTitle(title) {
  const t = typeof title === 'string' ? title.trim() : '';
  if (!t) throw new ApiError(400, ERROR_CODES.BAD_REQUEST, 'タイトルを入力してください');
  if ([...t].length > LIMITS.UNDERSTANDING_ROUND_TITLE_MAX) {
    throw new ApiError(
      400,
      ERROR_CODES.BAD_REQUEST,
      `タイトルは${LIMITS.UNDERSTANDING_ROUND_TITLE_MAX}文字以内で入力してください`
    );
  }
  return t;
}

/** 区切りの変化を全員に知らせ、先生には新しい集計（区切りが変わったので 0 件）を送る */
async function broadcastRound(lessonId, round) {
  emitToLesson(lessonId, SERVER_EVENTS.UNDERSTANDING_ROUND, { round });
  emitToTeachers(lessonId, SERVER_EVENTS.UNDERSTANDING_UPDATE, await getCurrent(lessonId));
}

/**
 * understanding:round_start（先生）。live 中のみ。開いている区切りを締めてから新しい区切りを発動する。
 * lessons.understanding_reset_at も発動時刻に更新する（先生画面の「発動から◯分」用）
 */
async function startRound(lessonId, title) {
  const t = normalizeTitle(title);
  const roundId = await transaction(async (conn) => {
    const [own] = await conn.execute('SELECT status FROM lessons WHERE id = ? FOR UPDATE', [lessonId]);
    if (!own[0] || own[0].status !== LESSON_STATUS.LIVE) {
      throw new ApiError(409, ERROR_CODES.CONFLICT, NOT_LIVE_MESSAGE);
    }
    await conn.execute(
      'UPDATE understanding_rounds SET ended_at = UTC_TIMESTAMP() WHERE lesson_id = ? AND ended_at IS NULL',
      [lessonId]
    );
    const [ins] = await conn.execute(
      'INSERT INTO understanding_rounds (lesson_id, title, started_at) VALUES (?, ?, UTC_TIMESTAMP())',
      [lessonId, t]
    );
    await conn.execute('UPDATE lessons SET understanding_reset_at = UTC_TIMESTAMP() WHERE id = ?', [lessonId]);
    return ins.insertId;
  });
  const rows = await query('SELECT id, title, started_at, ended_at FROM understanding_rounds WHERE id = ?', [roundId]);
  const round = toRound(rows[0]);
  await broadcastRound(lessonId, round);
  return round;
}

/** understanding:round_end（先生）。live 中のみ。開いている区切りが無ければ 409 */
async function endRound(lessonId) {
  await assertLive(lessonId);
  const result = await query(
    'UPDATE understanding_rounds SET ended_at = UTC_TIMESTAMP() WHERE lesson_id = ? AND ended_at IS NULL',
    [lessonId]
  );
  if (result.affectedRows === 0) throw new ApiError(409, ERROR_CODES.CONFLICT, '開いている区切りがありません');
  await broadcastRound(lessonId, null);
}

/** 授業終了時に開いている区切りを締める（lessons.endLesson のトランザクション内で呼ぶ。送信はしない） */
async function closeOpenRound(lessonId, conn) {
  await conn.execute(
    'UPDATE understanding_rounds SET ended_at = UTC_TIMESTAMP() WHERE lesson_id = ? AND ended_at IS NULL',
    [lessonId]
  );
}

module.exports = {
  getOpenRound,
  getCurrent,
  getTotals,
  getRounds,
  getSummary,
  send,
  startRound,
  endRound,
  closeOpenRound,
};
