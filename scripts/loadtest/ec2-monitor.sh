#!/usr/bin/env bash
# EC2（LiveKit を動かしているサーバー）の上で動かして、CPU・メモリ・通信量を10秒ごとに CSV に書く。
# 使い方（EC2 に SSH して）：bash ec2-monitor.sh > monitor-$(date +%Y%m%d-%H%M).csv   止めるときは Ctrl+C
#   cpu_pct   … CPU 使用率（全コア平均）
#   steal_pct … t3 の CPU クレジットを使い切ると上がる（ここが増えたら「クレジット切れで遅くなった」）
#   mem_used_mb / mem_avail_mb … メモリ（avail が 100MB を切ると危ない）
#   rx_mbps / tx_mbps … 受信・送信の通信量（tx は生徒に配っている映像の量）
#   lk_cpu / lk_mem … LiveKit のコンテナ（docker で動いていれば）
set -u
INTERVAL="${INTERVAL:-10}"
IFACE="${IFACE:-$(ip route show default 2>/dev/null | awk '{print $5; exit}')}"
read_cpu() { awk '/^cpu /{print $2+$3+$4+$5+$6+$7+$8+$9, $5+$6, $9}' /proc/stat; }   # 合計 待ち 盗まれ
read_net() { awk -v i="$IFACE:" '$1==i{print $2, $10}' /proc/net/dev; }
echo "time,cpu_pct,steal_pct,load1,mem_used_mb,mem_avail_mb,rx_mbps,tx_mbps,lk_cpu,lk_mem"
read -r t0 idle0 st0 < <(read_cpu); read -r rx0 tx0 < <(read_net)
while sleep "$INTERVAL"; do
  read -r t1 idle1 st1 < <(read_cpu); read -r rx1 tx1 < <(read_net)
  dt=$((t1 - t0)); [ "$dt" -le 0 ] && dt=1
  cpu=$(awk -v d="$dt" -v i="$((idle1 - idle0))" 'BEGIN{printf "%.1f", (1-i/d)*100}')
  steal=$(awk -v d="$dt" -v s="$((st1 - st0))" 'BEGIN{printf "%.1f", s/d*100}')
  rx=$(awk -v b="$((rx1 - rx0))" -v s="$INTERVAL" 'BEGIN{printf "%.2f", b*8/s/1e6}')
  tx=$(awk -v b="$((tx1 - tx0))" -v s="$INTERVAL" 'BEGIN{printf "%.2f", b*8/s/1e6}')
  load1=$(cut -d' ' -f1 /proc/loadavg)
  mem=$(awk '/MemTotal/{t=$2}/MemAvailable/{a=$2}END{printf "%d,%d", (t-a)/1024, a/1024}' /proc/meminfo)
  lk=","
  if command -v docker >/dev/null 2>&1; then
    lk=$(docker stats --no-stream --format '{{.Name}} {{.CPUPerc}} {{.MemUsage}}' 2>/dev/null | awk '/livekit/{gsub("%","",$2); print $2","$3; exit}')
    [ -z "$lk" ] && lk=","
  fi
  echo "$(date -u +%FT%TZ),$cpu,$steal,$load1,$mem,$rx,$tx,$lk"
  t0=$t1; idle0=$idle1; st0=$st1; rx0=$rx1; tx0=$tx1
done
