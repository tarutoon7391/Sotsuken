// 線のアイコン（絵文字の代わり）。色は文字色（currentColor）、大きさは size で決める
// props: { size?: number, className?: string }
// 使い方：<CalendarIcon /> 12/23(水) 10:00 … 文字の横に置くと自動で少し下げてそろえる（app.css の .line-icon）
function Base({ size = 14, className = '', children }) {
  return (
    <svg
      className={`line-icon ${className}`.trim()}
      viewBox="0 0 16 16"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={size >= 32 ? 1 : 1.4}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function CalendarIcon(props) {
  return <Base {...props}><rect x="2" y="3" width="12" height="11" rx="1.5" /><path d="M2 6.5h12M5.5 1.5v3M10.5 1.5v3" /></Base>;
}
export function ClockIcon(props) {
  return <Base {...props}><circle cx="8" cy="8" r="6" /><path d="M8 4.5V8l2.5 1.5" /></Base>;
}
export function CheckCircleIcon(props) {
  return <Base {...props}><circle cx="8" cy="8" r="6" /><path d="m5.3 8.2 1.9 1.9 3.6-3.9" /></Base>;
}
export function ClipIcon(props) {
  return <Base {...props}><path d="M13 7.5 8 12.5a3 3 0 0 1-4.2-4.2l5.4-5.4a2 2 0 0 1 2.8 2.8L6.7 11a1 1 0 0 1-1.4-1.4L10 5" /></Base>;
}
export function BellIcon(props) {
  return <Base {...props}><path d="M4 11V7.5a4 4 0 0 1 8 0V11l1.2 1.5H2.8L4 11Z" /><path d="M6.6 14a1.5 1.5 0 0 0 2.8 0" /></Base>;
}
export function UploadIcon(props) {
  return <Base {...props}><path d="M8 10.5V2.5M5 5.5l3-3 3 3M2.5 10.5v2a1 1 0 0 0 1 1h9a1 1 0 0 0 1-1v-2" /></Base>;
}
export function HandIcon(props) {
  return (
    <Base {...props}>
      <path d="M5.5 8.5V3.6a1 1 0 0 1 2 0V7.5M7.5 7.5V2.6a1 1 0 0 1 2 0v4.9M9.5 7.5V3.6a1 1 0 0 1 2 0v5.9" />
      <path d="M5.5 8.5 4.6 7.4a1 1 0 0 0-1.6 1.2l2 3.4a4 4 0 0 0 3.4 2h.6a3.5 3.5 0 0 0 3.5-3.5V6.4a1 1 0 0 0-1-1" />
    </Base>
  );
}
export function FileIcon(props) {
  return <Base {...props}><path d="M9.5 1.5h-5a1 1 0 0 0-1 1v11a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-9l-3-3Z" /><path d="M9.5 1.5v3h3" /></Base>;
}
export function SearchIcon(props) {
  return <Base {...props}><circle cx="7" cy="7" r="4.5" /><path d="m10.5 10.5 3.5 3.5" /></Base>;
}
export function LockIcon(props) {
  return <Base {...props}><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></Base>;
}
export function BlockIcon(props) {
  return <Base {...props}><circle cx="8" cy="8" r="6" /><path d="m3.8 3.8 8.4 8.4" /></Base>;
}
