// UI 確認用コピーのデモデータ。起動のたびに全テーブルを空にして入れ直す（スクショを毎回同じにするため）。
// 本番では絶対に呼ばない：start.js（PREVIEW_MODE=1 のときだけ動く）からしか require しない。
// デモユーザーのパスワードは起動ごとの乱数（誰も知らない）。入るのは /__preview/login/<login_id> だけ。
const crypto = require('crypto');
const path = require('path');
const bcrypt = require('bcrypt');

const ROOT = path.resolve(__dirname, '../..');
const { getPool } = require(path.join(ROOT, 'server/src/db/pool'));

const TEACHER = { login_id: 'demo_teacher', name: '田中 美咲' };
const OTHER_TEACHER = { login_id: 'demo_teacher2', name: '山本 健一' };
const STUDENTS = [
  '青木 陽向', '石田 蓮', '上野 さくら', '大西 湊', '加藤 結衣',
  '木村 大翔', '小林 葵', '斉藤 悠真', '清水 凛', '高橋 樹',
  '中村 美月', '西田 颯太',
].map((name, i) => ({ login_id: `demo_student${i + 1}`, name }));

// クラスと授業（days は何日前か。status が ended のものだけ出席・理解度・質問・チャットを入れる）
const CLASSES = [
  {
    name: '情報処理 2年A組', join_code: 'KM7P2XQ4', teacher: 0, members: 12,
    tags: ['アルゴリズム', 'データベース', 'テスト対策'],
    lessons: [
      { title: '第13回 SQLの結合（JOIN）', status: 'preparing', tags: ['データベース'] },
      { title: '第12回 SQLの基本（SELECT）', status: 'ended', days: 3, tags: ['データベース'], rounds: ['SELECT文の書き方', 'WHEREでの絞り込み', '並べ替えと集計'] },
      { title: '第11回 探索アルゴリズム', status: 'ended', days: 7, tags: ['アルゴリズム'], rounds: ['線形探索', '二分探索'] },
      { title: '第10回 整列アルゴリズム', status: 'ended', days: 10, tags: ['アルゴリズム'], rounds: ['バブルソート', 'クイックソート'] },
      { title: '第9回 中間テストの解説', status: 'ended', days: 14, tags: ['テスト対策'], rounds: ['大問1〜2', '大問3〜4'] },
    ],
  },
  {
    name: 'プログラミング基礎（Java）', join_code: 'T4WH9RBN', teacher: 0, members: 9,
    tags: ['Java', '演習'],
    lessons: [
      { title: '第8回 配列とfor文', status: 'ended', days: 2, tags: ['Java', '演習'], rounds: ['配列の宣言', '拡張for文'] },
      { title: '第7回 条件分岐', status: 'ended', days: 9, tags: ['Java'], rounds: ['if文', 'switch文'] },
    ],
  },
  {
    name: 'ネットワーク演習', join_code: 'D8YJ3FSA', teacher: 0, members: 6,
    tags: ['TCP/IP'],
    lessons: [
      { title: '第5回 IPアドレスとサブネット', status: 'ended', days: 5, tags: ['TCP/IP'], rounds: ['IPアドレスの構造', 'サブネットマスク'] },
    ],
  },
  {
    name: 'キャリアデザイン', join_code: 'R6VN5CEG', teacher: 1, members: 12,
    tags: ['面接'],
    lessons: [
      { title: '第4回 自己PRの書き方', status: 'ended', days: 6, tags: ['面接'], rounds: ['強みの見つけ方'] },
    ],
  },
];

const QUESTIONS = ['ここの書き方は試験でも同じですか？', 'もう一度、最初の例を見せてほしいです', null, '別のやり方でも正解になりますか？'];
const CHATS = ['よろしくお願いします', '画面、見えています', 'いまの所、もう一度お願いします', 'できました！', 'ありがとうございました'];

function daysAgo(days, hour, min = 0) {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() - days);
  d.setUTCHours(hour, min, 0, 0);
  return d;
}

async function run() {
  const pool = getPool();
  if (!pool) throw new Error('DATABASE_URL が未設定');
  const conn = await pool.getConnection();
  try {
    // 1. 全テーブルを空にする（マイグレーションの記録だけ残す）
    const [tables] = await conn.query('SHOW TABLES');
    await conn.query('SET FOREIGN_KEY_CHECKS = 0');
    for (const row of tables) {
      const name = Object.values(row)[0];
      if (name === 'schema_migrations') continue;
      await conn.query('TRUNCATE TABLE ??', [name]);
    }
    await conn.query('SET FOREIGN_KEY_CHECKS = 1');

    // 2. ユーザー
    const hash = await bcrypt.hash(crypto.randomBytes(24).toString('hex'), 10);
    async function addUser(u, role, daysOld) {
      const [r] = await conn.execute(
        'INSERT INTO users (name, login_id, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)',
        [u.name, u.login_id, hash, role, daysAgo(daysOld, 0)]
      );
      return r.insertId;
    }
    const teacherIds = [await addUser(TEACHER, 'teacher', 90), await addUser(OTHER_TEACHER, 'teacher', 90)];
    const studentIds = [];
    for (const s of STUDENTS) studentIds.push(await addUser(s, 'student', 80));

    // 3. クラス・メンバー・タグ・授業
    let classNo = 0;
    for (const c of CLASSES) {
      classNo += 1;
      const [cr] = await conn.execute(
        'INSERT INTO classes (teacher_id, name, join_code, created_at) VALUES (?, ?, ?, ?)',
        [teacherIds[c.teacher], c.name, c.join_code, daysAgo(70 - classNo, 1)]
      );
      const classId = cr.insertId;
      const members = studentIds.slice(0, c.members);
      for (let i = 0; i < members.length; i += 1) {
        await conn.execute(
          'INSERT INTO class_members (class_id, user_id, joined_at) VALUES (?, ?, ?)',
          [classId, members[i], daysAgo(69 - classNo, 1, i)]
        );
      }
      const tagIds = {};
      for (const t of c.tags) {
        const [tr] = await conn.execute('INSERT INTO tags (class_id, name) VALUES (?, ?)', [classId, t]);
        tagIds[t] = tr.insertId;
      }

      let lessonNo = 0;
      for (const l of c.lessons) {
        lessonNo += 1;
        const ended = l.status === 'ended';
        const startedAt = ended ? daysAgo(l.days, 1, 0) : null;          // 10:00 JST
        const endedAt = ended ? daysAgo(l.days, 2, 30) : null;           // 11:30 JST
        const [lr] = await conn.execute(
          `INSERT INTO lessons (class_id, title, room_name, status, started_at, ended_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [classId, l.title, `preview-${classId}-${lessonNo}`, l.status, startedAt, endedAt,
            ended ? daysAgo(l.days + 1, 3) : daysAgo(0, 0)]
        );
        const lessonId = lr.insertId;
        for (const t of l.tags || []) {
          await conn.execute('INSERT INTO lesson_tags (lesson_id, tag_id) VALUES (?, ?)', [lessonId, tagIds[t]]);
        }
        if (!ended) continue;

        // 出席：ほぼ出席、1人だけ一時退出が長めの出席、1人欠課
        for (let i = 0; i < members.length; i += 1) {
          const absent = i === members.length - 1;
          const awaySec = absent ? 0 : (i % 5 === 3 ? 420 : (i % 4 === 1 ? 95 : 0));
          await conn.execute(
            `INSERT INTO attendance (lesson_id, user_id, status, joined_at, away_total_sec, updated_at, note)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
            [lessonId, members[i], absent ? 'absent' : 'present',
              absent ? null : daysAgo(l.days, 1, i % 3), awaySec, endedAt, null]
          );
        }

        // 理解度の区切りとリアクション
        let roundNo = 0;
        for (const title of l.rounds || []) {
          const rStart = daysAgo(l.days, 1, 15 + roundNo * 22);
          const rEnd = daysAgo(l.days, 1, 30 + roundNo * 22);
          const [rr] = await conn.execute(
            'INSERT INTO understanding_rounds (lesson_id, title, started_at, ended_at) VALUES (?, ?, ?, ?)',
            [lessonId, title, rStart, rEnd]
          );
          for (let i = 0; i < members.length - 1; i += 1) {
            const k = (i + roundNo * 2 + lessonNo) % 7;
            const type = k === 0 ? 'confused' : (k === 3 ? 'again' : 'understood');
            if (k === 5 && roundNo > 0) continue; // 押していない生徒も混ぜる
            await conn.execute(
              'INSERT INTO understanding_reactions (lesson_id, user_id, round_id, type, created_at) VALUES (?, ?, ?, ?, ?)',
              [lessonId, members[i], rr.insertId, type, rStart]
            );
          }
          roundNo += 1;
        }

        // 質問とチャット
        for (let i = 0; i < Math.min(QUESTIONS.length, members.length); i += 1) {
          await conn.execute(
            'INSERT INTO questions (lesson_id, user_id, body, is_anonymous, status, created_at) VALUES (?, ?, ?, ?, ?, ?)',
            [lessonId, members[(i * 2) % members.length], QUESTIONS[i], i === 1 ? 1 : 0,
              i === 3 ? 'open' : 'answered', daysAgo(l.days, 1, 20 + i * 12)]
          );
        }
        for (let i = 0; i < CHATS.length; i += 1) {
          await conn.execute(
            'INSERT INTO chat_messages (lesson_id, user_id, body, created_at) VALUES (?, ?, ?, ?)',
            [lessonId, i === 0 ? teacherIds[c.teacher] : members[(i * 3) % members.length], CHATS[i],
              daysAgo(l.days, 1, 2 + i * 15)]
          );
        }
      }
    }
  } finally {
    await conn.query('SET FOREIGN_KEY_CHECKS = 1').catch(() => {});
    conn.release();
  }
}

module.exports = { run };
