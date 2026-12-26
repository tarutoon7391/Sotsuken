// 黒板（ログイン・会員登録の左側に置く飾り）— アプリ名と今日の日付を出す。操作するものは置かない
import { APP_NAME } from './PasswordInput.jsx';

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土'];
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/** 黒板の右上に出す今日の日付（日本時間）。例：12月26日（土） */
export function boardDateLabel(now = new Date()) {
  const jst = new Date(now.getTime() + JST_OFFSET_MS);
  return `${jst.getUTCMonth() + 1}月${jst.getUTCDate()}日（${WEEKDAYS[jst.getUTCDay()]}）`;
}

/**
 * props:
 *  - note: 黄色いチョークで書く一文
 *  - compact: 幅が狭いときに黒板を低くする（入力欄が多い会員登録用）
 */
export default function AuthBoard({ note, compact = false }) {
  return (
    <section className={compact ? 'login-board is-compact' : 'login-board'}>
      <p className="board-date">{boardDateLabel()}</p>
      <div className="board-inner">
        <h1 className="board-name">{APP_NAME}</h1>
        <p className="board-tagline">授業のための、ライブ授業アプリ</p>
        {note && <p className="board-note">{note}</p>}
      </div>
      <div className="board-tray" aria-hidden="true"><i /><i /><i /></div>
    </section>
  );
}
