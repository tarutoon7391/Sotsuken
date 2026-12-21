// 負荷テスト用のアカウントとクラスを作る（API 経由。DB は直接さわらない）。
// 使い方：node scripts/loadtest/setup.js --base https://... --students 100
//   - 先生1人（lt_t_…）と生徒 N 人（lt_s_001…）を /api/register で作り、クラスを1つ作って全員を参加させる
//   - ログイン情報は scripts/loadtest/.accounts.json に保存（.gitignore 済み。コミットしない）
//   - すでに .accounts.json があれば、足りない生徒だけ追加する（人数を増やすとき用）
// パスワードはこの実行で乱数から作る。本物のユーザーのパスワードは使わない。
const crypto = require('crypto');
const fs = require('fs');
const { PREFIX, ACCOUNTS_FILE, parseArgs, apiClient } = require('./lib');

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const base = String(args.base || 'http://localhost:3000').replace(/\/+$/, '');
  const total = Number(args.students || 40);
  if (!Number.isInteger(total) || total < 1 || total > 500) throw new Error('--students は 1〜500 の整数です');

  let acc;
  if (fs.existsSync(ACCOUNTS_FILE)) {
    acc = JSON.parse(fs.readFileSync(ACCOUNTS_FILE, 'utf8'));
    if (acc.base !== base) throw new Error(`.accounts.json は ${acc.base} 用です。別のサーバーに作るなら先に cleanup.js で消すか、ファイルを退避してください`);
    console.log(`既存のアカウント（生徒 ${acc.students.length} 人）に追加します`);
  } else {
    const run = crypto.randomBytes(3).toString('hex');
    acc = { base, run, password: crypto.randomBytes(12).toString('base64url'), teacher: null, classId: null, joinCode: null, students: [] };
  }
  const save = () => fs.writeFileSync(ACCOUNTS_FILE, JSON.stringify(acc, null, 2), { mode: 0o600 });

  // 先生とクラス
  const T = apiClient(base);
  if (!acc.teacher) {
    const loginId = `${PREFIX}t_${acc.run}`;
    const r = await T('POST', '/register', { name: '負荷テスト先生', login_id: loginId, password: acc.password, role: 'teacher' });
    if (r.status !== 201) throw new Error(`先生の登録に失敗: ${r.status} ${JSON.stringify(r.data)}`);
    acc.teacher = { id: r.data.id, login_id: loginId };
    save();
  } else {
    const r = await T('POST', '/login', { login_id: acc.teacher.login_id, password: acc.password });
    if (r.status !== 200) throw new Error(`先生のログインに失敗: ${r.status}`);
  }
  if (!acc.classId) {
    const r = await T('POST', '/classes', { name: `${PREFIX}負荷テスト ${acc.run}` });
    if (r.status !== 201) throw new Error(`クラス作成に失敗: ${r.status} ${JSON.stringify(r.data)}`);
    acc.classId = r.data.id;
    acc.joinCode = r.data.join_code;
    save();
  }

  // 生徒（少しずつ作る。bcrypt があるので一気に投げるとサーバーの CPU が跳ねる）
  for (let i = acc.students.length + 1; i <= total; i += 1) {
    const num = String(i).padStart(3, '0');
    const loginId = `${PREFIX}s_${acc.run}_${num}`;
    const S = apiClient(base);
    let r = await S('POST', '/register', { name: `生徒${num}`, login_id: loginId, password: acc.password, role: 'student' });
    if (r.status !== 201) throw new Error(`生徒${num} の登録に失敗: ${r.status} ${JSON.stringify(r.data)}`);
    const id = r.data.id;
    r = await S('POST', '/classes/join', { join_code: acc.joinCode });
    if (r.status !== 200 && r.status !== 201) throw new Error(`生徒${num} のクラス参加に失敗: ${r.status}`);
    acc.students.push({ id, login_id: loginId });
    save();
    if (i % 10 === 0) console.log(`生徒 ${i}/${total} 人`);
  }
  console.log(`完了：先生1人・生徒${acc.students.length}人・クラスID ${acc.classId}（${ACCOUNTS_FILE}）`);
}

main().catch((e) => { console.error('setup 失敗:', e.message || e); process.exit(1); });
