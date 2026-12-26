// 表示用の整形（日時は UTC で受け取り、表示時だけ日本時間に変換する）
const TIME_ZONE = 'Asia/Tokyo';

/** ISO 文字列 → "14:05"（日本時間） */
export function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('ja-JP', { timeZone: TIME_ZONE, hour: '2-digit', minute: '2-digit' });
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 黒板の右上に出す今日の日付（日本時間）。例：12月26日（土） */
export function formatBoardDate(now = new Date()) {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  return `${jst.getUTCMonth() + 1}月${jst.getUTCDate()}日（${WEEKDAYS[jst.getUTCDay()]}）`;
}

/** ISO 文字列 → "10/7(水) 14:05"（日本時間） */
export function formatDateTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ja-JP', {
    timeZone: TIME_ZONE,
    month: 'numeric',
    day: 'numeric',
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** ISO 文字列 → 日本時間の日付だけの文字列（同じ日かどうかの比較用） */
function jstDateKey(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleDateString('ja-JP', { timeZone: TIME_ZONE });
}

/** 開始〜終了 → "12/23(水) 10:00〜11:30"（同じ日なら終了は時刻だけ・日本時間） */
export function formatDateRange(startIso, endIso) {
  const start = formatDateTime(startIso);
  const sameDay = !!start && jstDateKey(startIso) === jstDateKey(endIso);
  const end = sameDay ? formatTime(endIso) : formatDateTime(endIso);
  if (!start || !end) return start || end;
  return `${start}〜${end}`;
}

/** 秒 → "m:ss"（1時間以上は "h:mm:ss"） */
export function formatDuration(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

/** バイト数 → "1.2MB" など */
export function formatBytes(n) {
  const b = Number(n) || 0;
  if (b >= 1024 * 1024) return `${(b / 1024 / 1024).toFixed(1)}MB`;
  if (b >= 1024) return `${Math.round(b / 1024)}KB`;
  return `${b}B`;
}

/** 参加コード "ABCD2345" → "ABCD-2345"（表示用。入力のハイフンはサーバーが取り除く） */
export function formatJoinCode(code) {
  const s = String(code || '');
  return s.length === 8 ? `${s.slice(0, 4)}-${s.slice(4)}` : s;
}
