// 黒板（ログイン・会員登録の左側に置く飾り）— アプリ名と今日の日付を出す。操作するものは置かない
import { formatBoardDate } from '../../components/shared/format.js';
import { APP_NAME } from './PasswordInput.jsx';

/**
 * props:
 *  - note: 黄色いチョークで書く一文
 *  - compact: 幅が狭いときに黒板を低くする（入力欄が多い会員登録用）
 */
export default function AuthBoard({ note, compact = false }) {
  return (
    <section className={compact ? 'login-board is-compact' : 'login-board'}>
      <p className="board-date">{formatBoardDate()}</p>
      <div className="board-inner">
        <h1 className="board-name">{APP_NAME}</h1>
        <p className="board-tagline">授業のための、ライブ授業アプリ</p>
        {note && <p className="board-note">{note}</p>}
      </div>
      <div className="board-tray" aria-hidden="true"><i /><i /><i /></div>
    </section>
  );
}
