// 負荷テストで作ったデータ（ログインIDが lt_ で始まるユーザーと、その先生のクラス以下）を DB から消す。
// 使い方：
//   DATABASE_URL=mysql://... node scripts/loadtest/cleanup.js          … 消える件数を表示するだけ（何も消さない）
//   DATABASE_URL=mysql://... node scripts/loadtest/cleanup.js --yes    … 実際に消す
// DATABASE_URL が無ければ .env の DATABASE_URL / MYSQL_URL を使う（server/src/config.js と同じ）。
// 消し方は server/src/services/admin-users.js の deleteUser と同じ順番（CASCADE が無い表から先に消す）。
const fs = require('fs');
const mysql = require('mysql2/promise');
const config = require('../../server/src/config');
const { PREFIX, ACCOUNTS_FILE, parseArgs } = require('./lib');

const LIKE = `${PREFIX.replace('_', '\\_')}%`; // 'lt\_%'（_ をワイルドカードにしない）

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = process.env.DATABASE_URL || config.databaseUrl;
  if (!url) throw new Error('DATABASE_URL がありません');
  const conn = await mysql.createConnection({ uri: url });
  try {
    const [users] = await conn.query('SELECT id, login_id, role FROM users WHERE login_id LIKE ?', [LIKE]);
    const ids = users.map((u) => u.id);
    const teachers = users.filter((u) => u.role === 'teacher').map((u) => u.id);
    let lessons = 0;
    if (teachers.length) {
      const [rows] = await conn.query(
        'SELECT COUNT(*) AS n FROM lessons l JOIN classes c ON c.id = l.class_id WHERE c.teacher_id IN (?)', [teachers]
      );
      lessons = rows[0].n;
    }
    console.log(`対象：ユーザー ${users.length} 人（先生 ${teachers.length}・生徒 ${users.length - teachers.length}）、授業 ${lessons} 件`);
    for (const u of users.slice(0, 5)) console.log(`  例: ${u.login_id}`);
    if (!users.length) return;
    if (!args.yes) { console.log('\n確認だけしました。消すときは --yes を付けて実行してください'); return; }

    await conn.beginTransaction();
    for (const t of ['chat_messages', 'files', 'questions', 'understanding_reactions', 'attention_responses', 'attendance', 'class_members']) {
      const col = t === 'files' ? 'uploader_id' : 'user_id';
      await conn.query(`DELETE FROM ${t} WHERE ${col} IN (?)`, [ids]);
    }
    if (teachers.length) await conn.query('DELETE FROM classes WHERE teacher_id IN (?)', [teachers]); // lessons 以下は CASCADE
    await conn.query('DELETE FROM users WHERE id IN (?)', [ids]);
    await conn.commit();
    // ログイン状態（express-session の sessions 表）も消す
    for (const id of ids) {
      await conn.query("DELETE FROM sessions WHERE JSON_EXTRACT(data, '$.user.id') = ?", [id]).catch(() => {});
    }
    if (fs.existsSync(ACCOUNTS_FILE)) fs.unlinkSync(ACCOUNTS_FILE);
    console.log('消しました');
  } catch (e) {
    await conn.rollback().catch(() => {});
    throw e;
  } finally {
    await conn.end();
  }
}

main().catch((e) => { console.error('cleanup 失敗:', e.message || e); process.exit(1); });
