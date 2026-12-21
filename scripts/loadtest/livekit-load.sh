#!/usr/bin/env bash
# 映像側（EC2 の LiveKit）の長時間テスト・人数の限界テスト。LiveKit 公式の lk CLI（lk perf load-test）を使う。
#
# 本物の授業の流れを2つのルームに分けて再現する（lk は「全員が全員を見る」形しか作れないため）：
#   ルームA「先生 → 生徒」：先生役1人が 720p 相当（simulcast あり）の映像と音声を出し、生徒 N 人が見る
#   ルームB「生徒 → 先生」：生徒 N 人が 320x240 相当（low・simulcast なし）の映像を出し、先生役1人が見る（5x5 表示＝最大25枚）
# 本物の授業のルーム（lessons.room_name）には入らない。ルーム名は lt- で始まる。
#
# 使い方（LIVEKIT_URL / LIVEKIT_API_KEY / LIVEKIT_API_SECRET を環境変数か .env に入れておく）
#   長時間：bash scripts/loadtest/livekit-load.sh soak 30 90m
#   限界　：bash scripts/loadtest/livekit-load.sh ramp "10 20 30 40 50" 3m
set -euo pipefail

cd "$(dirname "$0")/../.."
if [ -f .env ]; then
  # .env の LIVEKIT_* だけ読む（ほかの変数は触らない）
  while IFS='=' read -r k v; do
    case "$k" in LIVEKIT_URL|LIVEKIT_API_KEY|LIVEKIT_API_SECRET) [ -z "${!k:-}" ] && export "$k=${v%\"}" && export "$k=${!k#\"}";; esac
  done < <(grep -E '^LIVEKIT_(URL|API_KEY|API_SECRET)=' .env || true)
fi
: "${LIVEKIT_URL:?LIVEKIT_URL がありません}"
: "${LIVEKIT_API_KEY:?LIVEKIT_API_KEY がありません}"
: "${LIVEKIT_API_SECRET:?LIVEKIT_API_SECRET がありません}"
command -v lk >/dev/null || { echo "lk（LiveKit CLI）が入っていません。README.md の手順で入れてください"; exit 1; }

MODE="${1:-soak}"
OUT_DIR="scripts/loadtest/results"
mkdir -p "$OUT_DIR"
STAMP="$(date +%Y%m%d-%H%M%S)"

run_pair() {
  # $1=生徒の人数 $2=時間（例 90m） $3=ログのラベル
  local n="$1" dur="$2" label="$3"
  local log_a="$OUT_DIR/livekit-${label}-teacher-to-students.log"
  local log_b="$OUT_DIR/livekit-${label}-students-to-teacher.log"
  echo "=== 生徒 ${n} 人・${dur}（ログ：${log_a} / ${log_b}）"
  lk perf load-test --url "$LIVEKIT_URL" --api-key "$LIVEKIT_API_KEY" --api-secret "$LIVEKIT_API_SECRET" \
    --room "lt-a-${STAMP}-${n}" --identity-prefix "lt-a" \
    --video-publishers 1 --audio-publishers 1 --subscribers "$n" \
    --video-resolution high --num-per-second 5 --duration "$dur" > "$log_a" 2>&1 &
  local pid_a=$!
  lk perf load-test --url "$LIVEKIT_URL" --api-key "$LIVEKIT_API_KEY" --api-secret "$LIVEKIT_API_SECRET" \
    --room "lt-b-${STAMP}-${n}" --identity-prefix "lt-b" \
    --video-publishers "$n" --subscribers 1 --layout 5x5 \
    --video-resolution low --no-simulcast --num-per-second 5 --duration "$dur" > "$log_b" 2>&1 &
  local pid_b=$!
  local rc=0
  wait "$pid_a" || rc=$?
  wait "$pid_b" || rc=$?
  echo "--- 先生 → 生徒（最後の結果）"; tail -n 25 "$log_a"
  echo "--- 生徒 → 先生（最後の結果）"; tail -n 25 "$log_b"
  return $rc
}

case "$MODE" in
  soak)
    run_pair "${2:-30}" "${3:-90m}" "soak-${STAMP}"
    ;;
  ramp)
    for n in ${2:-10 20 30 40 50}; do
      run_pair "$n" "${3:-3m}" "ramp-${STAMP}-${n}" || { echo "${n} 人で失敗したので止めます"; exit 1; }
      sleep 30  # 前のステップの接続が抜けきるのを待つ
    done
    ;;
  *) echo "使い方: $0 soak <人数> <時間> | ramp \"<人数...>\" <1段の時間>"; exit 1 ;;
esac
