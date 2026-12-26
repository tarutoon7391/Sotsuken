// 黒板（飾り）— 右上に今日の日付、下にチョーク受け。中に書くものは children で渡す
// props: { className?: string, children: ReactNode }
// 色・書体は broadsheet.css の黒板用の変数（--color-board ほか・--font-chalk）。見た目は app.css の .chalkboard
import { formatBoardDate } from './format.js';

export default function Chalkboard({ className = '', children }) {
  return (
    <div className={`chalkboard ${className}`.trim()}>
      <p className="chalkboard-date">{formatBoardDate()}</p>
      {children}
      <div className="chalkboard-tray" aria-hidden="true"><i /><i /><i /></div>
    </div>
  );
}
