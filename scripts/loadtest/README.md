# 耐久テスト・負荷テスト（scripts/loadtest）

本番（Railway のアプリ・EC2 の LiveKit）に「1クラス分の人数で長時間」「人数を段階的に増やす」の2種類の負荷をかけて、
落ちないか・どこで苦しくなるかを測る道具。**本番に当てるので、授業や作業で使っていない時間に流す。**

| ファイル | 中身 |
|---|---|
| `setup.js` | テスト用の先生1人・生徒 N 人・クラス1つを API で作る（ログインIDは `lt_` で始まる） |
| `app-load.js` | アプリ側のテスト。先生と生徒のボットが授業の操作を繰り返し、1分ごとに遅延・失敗・切断を記録 |
| `livekit-load.sh` | 映像側のテスト。LiveKit 公式の `lk perf load-test` で偽の参加者を入れる |
| `ec2-monitor.sh` | EC2 の上で動かして CPU・メモリ・通信量を10秒ごとに CSV に書く |
| `cleanup.js` | `lt_` のユーザーとそのクラス・授業・チャットなどを DB から消す |

結果は `scripts/loadtest/results/` に出る（`.gitignore` 済み）。アカウント情報 `.accounts.json` もコミットしない。

## どこから流すか

トーンさんの PC から流す（Claude のクラウド環境からは本番のアプリにも LiveKit にもつながらない）。
映像側は1人ぶんごとに実際に映像を送受信するので、**流す PC の回線が先に詰まることがある**。
生徒30人で先生の映像を受けるだけで下り 50〜60Mbps くらい使う。結果が悪いときは「PC 側の詰まり」も疑う
（`app-load.js` は `gen_loop_lag_max`（流している側の詰まり）も記録している）。

## 準備

1. リポジトリ直下で `npm ci`（`socket.io-client` と `mysql2` を使う）
2. LiveKit CLI（`lk`）を公式手順で入れる：https://docs.livekit.io/reference/developer-tools/livekit-cli/ 。`lk --version` が出れば OK
3. `.env` に `LIVEKIT_URL` / `LIVEKIT_API_KEY` / `LIVEKIT_API_SECRET` が入っていること（Railway の web サービスの値と同じ）
4. テスト用アカウントを作る（ここで本番 DB に `lt_` のユーザーが増える）
   ```
   node scripts/loadtest/setup.js --base https://manabiba.up.railway.app --students 100
   ```

## 1. 長時間テスト（1クラス分で90分）

3つを同時に動かす（ターミナルを3つ開く）。

```
# EC2 に SSH して（ec2-monitor.sh を scp で送っておく）
bash ec2-monitor.sh > monitor-soak.csv

# アプリ側：生徒40人・90分
node scripts/loadtest/app-load.js --base https://manabiba.up.railway.app --mode soak --students 40 --duration 90m

# 映像側：生徒30人・90分
bash scripts/loadtest/livekit-load.sh soak 30 90m
```

ボットがする操作（間隔は引数で変えられる。`--chat-per-min` など）

| 操作 | 既定の頻度 |
|---|---|
| 入室（ログイン → Socket 接続、1秒5人ずつ） | 最初に全員 |
| 生徒のチャット | クラス全体で1分に20件 |
| 先生の理解度の区切り → 生徒が2〜30秒以内に押す | 10分ごと |
| 確認ボタン（60秒）→ 生徒が1〜20秒で応答 | 15分ごと |
| 質問 → 30秒後に先生が回答済みにする | 5分ごと |
| 1割の生徒が一時退出 → 30秒〜2分で戻る | 20分ごと |
| 5% の生徒の回線を一瞬切る（自動で入り直す） | 15分ごと |
| `/api/health` | 30秒ごと |

## 2. 人数の限界テスト

```
# アプリ側：10→20→40→60→80→100人、各5分。苦しくなったら自動で止まる
node scripts/loadtest/app-load.js --base https://manabiba.up.railway.app --mode ramp --steps 10,20,40,60,80,100 --step-duration 5m

# 映像側：10→20→30→40→50人、各3分
bash scripts/loadtest/livekit-load.sh ramp "10 20 30 40 50" 3m
```

アプリ側は各段で次のどれかが起きたら「苦しい」として止める（`--no-stop` で止めずに最後まで行く）。

- 想定外の切断が1件でもある
- ログイン・Socket 接続に失敗した人がいる
- API のエラー（5xx・通信失敗）が 1% を超える
- 生徒のチャットが先生に届くまでの p95 が 1500ms を超える（`--max-p95` で変更）

## 何を見るか

| 見るもの | どこで | 目安 |
|---|---|---|
| 想定外の切断・入り直せなかった数 | `app-load` の CSV（`unexpected_disc` / `reconnect_failed`） | 0 |
| チャットが届くまでの時間 | CSV の `chat_teacher_p95`（先生）・`chat_fanout_p95`（全員） | 1秒以内 |
| 届かなかったチャット | CSV の `chat_missing` | 0 |
| API の遅さ・エラー | CSV の `api_p95` / `api_5xx` / `api_network` | p95 500ms 以内・エラー0 |
| 瞬断からの戻り | CSV の `blip_recover_p95` | 数秒以内 |
| Railway の CPU・メモリ | Railway の画面の Metrics（web と MySQL）。90分で右肩上がりが続かないか | メモリが増え続けない |
| EC2 の CPU・メモリ・送信量 | `ec2-monitor.sh` の CSV | `mem_avail_mb` 100MB 以上、`steal_pct` が上がらない |
| 映像の受信品質 | `livekit-load.sh` のログの最後の表（パケットロス・受け取れたトラック数） | ロス 1% 未満・全トラック受信 |

## 費用のこと

- **EC2 の送信量**：先生の映像を生徒30人に配ると EC2 から出ていく通信は約 60Mbps で、90分だと約40GB。
  AWS は月100GB までの送信は無料で、それを超えた分は 1GB あたり 0.1 ドル少々かかる
- **CPU クレジット**：t3 は既定で「unlimited」なので、CPU を長く使い続けると少額の追加料金がかかることがある
- Railway は使った CPU・メモリの分だけかかる（チャットの通信は小さい）

## 後片付け

```
# 何が消えるかを表示するだけ
node scripts/loadtest/cleanup.js
# 本当に消す（本番 DB。Railway の MySQL の MYSQL_PUBLIC_URL を DATABASE_URL に入れて実行）
DATABASE_URL='mysql://...' node scripts/loadtest/cleanup.js --yes
```
