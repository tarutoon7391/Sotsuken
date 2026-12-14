-- 理解度の区切り（v4.7・2026-12-14 トーンさん要望）
-- 先生がタイトルを付けて区切りを発動し、その間の理解リアクションを区切りごとに集計する。
-- 授業結果画面でタイトルごとに わかった／わからない／もう一度 を見せる。
-- 既存の understanding_reactions は round_id = NULL（区切り導入前の記録）のまま残す。

CREATE TABLE understanding_rounds (
  id         INT          NOT NULL AUTO_INCREMENT PRIMARY KEY,
  lesson_id  INT          NOT NULL,
  title      VARCHAR(50)  NOT NULL,                      -- LIMITS.UNDERSTANDING_ROUND_TITLE_MAX
  started_at DATETIME     NOT NULL DEFAULT (UTC_TIMESTAMP()),
  ended_at   DATETIME     NULL,                          -- 開いている区切りは NULL。1授業に開いている区切りは最大1つ
  KEY idx_understanding_rounds_lesson (lesson_id, id),
  CONSTRAINT fk_understanding_rounds_lesson FOREIGN KEY (lesson_id) REFERENCES lessons (id) ON DELETE CASCADE
) ENGINE = InnoDB DEFAULT CHARSET = utf8mb4;

ALTER TABLE understanding_reactions
  ADD COLUMN round_id INT NULL AFTER user_id,
  ADD KEY idx_understanding_round (round_id, user_id),
  ADD CONSTRAINT fk_understanding_round FOREIGN KEY (round_id) REFERENCES understanding_rounds (id) ON DELETE CASCADE;
