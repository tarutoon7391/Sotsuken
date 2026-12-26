// クラス一覧 — 担当：W5（デザイン：docs/design/04_クラス一覧。2カラム案＝左にクラス、右に選んだクラスの中身）
// API：GET /classes ／ 右側は GET /classes/:id, GET /classes/:id/lessons, 先生のみ GET /classes/:id/members（どれも既存）
//      作成 POST /classes ／ 参加 POST /classes/join
import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { DEFAULTS, LESSON_STATUS, LIMITS, ROLES } from '@sotsuken/shared/constants';
import { get, post } from '../../api/client.js';
import RequireLogin, { useCurrentUser } from '../../components/shared/RequireLogin.jsx';
import AppHeader from '../../components/shared/AppHeader.jsx';
import Chalkboard from '../../components/shared/Chalkboard.jsx';
import useToast from '../../components/shared/useToast.jsx';
import useEscape from '../../components/shared/useEscape.js';
import { formatDateTime, formatJoinCode } from '../../components/shared/format.js';
import { APP_NAME } from '../auth/PasswordInput.jsx';
import './classes.css';

/** 右側に並べる「これからの授業」「最近の授業」の件数 */
const PREVIEW_LESSON_COUNT = 3;

/** 授業画面のパス（先生は teach、生徒は learn） */
export function lessonPath(lessonId, role) {
  return `/lessons/${lessonId}/${role === ROLES.TEACHER ? 'teach' : 'learn'}`;
}

/** 最初に選ぶクラス：URL の ?class= → 授業中のクラス → 先頭 */
function pickInitialClass(classes, wantedId) {
  if (!classes.length) return null;
  const wanted = classes.find((c) => String(c.id) === String(wantedId));
  if (wanted) return wanted.id;
  const live = classes.find((c) => c.live_lesson_id);
  return (live || classes[0]).id;
}

export default function ClassListPage() {
  return (
    <RequireLogin>
      <ClassListBody />
    </RequireLogin>
  );
}

function ClassListBody() {
  const { user } = useCurrentUser();
  const isTeacher = user.role === ROLES.TEACHER;
  const [searchParams, setSearchParams] = useSearchParams();
  const [classes, setClasses] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [dialog, setDialog] = useState(null); // 'create' | 'join' | { created }
  const [toast, showToast] = useToast();

  const wantedId = searchParams.get('class');
  const selectedId = classes ? pickInitialClass(classes, wantedId) : null;

  function load() {
    get('/classes')
      .then((rows) => setClasses(rows || []))
      .catch((err) => setLoadError(err.message));
  }
  useEffect(load, []);

  function select(id) {
    setSearchParams({ class: String(id) }, { replace: true });
  }

  const openCreate = () => setDialog('create');
  const openJoin = () => setDialog('join');

  return (
    <div className="app classes-page class-list-page">
      <AppHeader kicker={APP_NAME} title="クラス一覧" user={user}>
        {user.is_admin && <Link className="btn btn-secondary btn-sm" to="/admin/users">ユーザー管理</Link>}
      </AppHeader>

      <main className="app-main">
        {loadError && <div className="form-alert" role="alert">{loadError}</div>}
        {!classes && !loadError && <p className="muted">読み込み中…</p>}

        {classes && classes.length === 0 && (
          isTeacher ? (
            <div className="empty">
              <h4>最初のクラスを作成しましょう</h4>
              <p>クラスを作ると参加コードが発行されます。生徒にコードを伝えると、そのクラスに参加できます。</p>
              <button className="btn btn-primary btn-lg" onClick={openCreate}>＋ クラスを作成</button>
            </div>
          ) : (
            <div className="empty">
              <h4>先生から参加コードをもらって参加しましょう</h4>
              <p>参加コードは「ABCD-2345」のような {DEFAULTS.JOIN_CODE_LENGTH} 桁の英数字です。先生に聞いてみてください。</p>
              <button className="btn btn-primary btn-lg" onClick={openJoin}>参加コードで参加</button>
            </div>
          )
        )}

        {classes && classes.length > 0 && (
          <div className="cl-layout">
            <aside className="cl-sidebar" aria-label="クラス">
              <div className="cl-sidebar-head">
                <h6 className="section-label">クラス <span className="count">{classes.length}</span></h6>
                {isTeacher ? (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={openCreate}>＋ 作成</button>
                ) : (
                  <button type="button" className="btn btn-ghost btn-sm" onClick={openJoin}>＋ 参加</button>
                )}
              </div>
              <ul className="cl-list">
                {classes.map((c) => {
                  const selected = c.id === selectedId;
                  return (
                    <li key={c.id}>
                      <button
                        type="button"
                        className={`cl-item${selected ? ' is-selected' : ''}`}
                        aria-current={selected ? 'true' : undefined}
                        onClick={() => select(c.id)}
                      >
                        <span className="cl-item-main">
                          <span className="cl-item-name">{c.name}</span>
                          <span className="cl-item-sub">
                            {c.live_lesson_id ? '授業中' : isTeacher ? '' : c.teacher.name}
                          </span>
                        </span>
                        {c.live_lesson_id && <span className="dot dot-live" aria-label="授業中" />}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </aside>

            {selectedId && (
              <ClassPreview
                key={selectedId}
                classId={selectedId}
                user={user}
                onCopied={() => showToast('参加コードをコピーしました')}
              />
            )}
          </div>
        )}
      </main>

      {dialog === 'create' && (
        <CreateClassDialog
          onClose={() => setDialog(null)}
          onCreated={(created) => {
            setDialog({ created });
            if (created.id) select(created.id);
            load();
          }}
        />
      )}
      {dialog && dialog.created && (
        <CreatedDialog created={dialog.created} onClose={() => setDialog(null)} onCopied={() => showToast('参加コードをコピーしました')} />
      )}
      {dialog === 'join' && (
        <JoinDialog
          onClose={() => setDialog(null)}
          onJoined={(joined) => {
            setDialog(null);
            showToast(joined && joined.name ? `「${joined.name}」に参加しました` : 'クラスに参加しました');
            if (joined && joined.id) select(joined.id);
            load();
          }}
        />
      )}
      {toast}
    </div>
  );
}

/** 右側：選んだクラスの中身（黒板にクラス名・これからの授業、その下に参加コード・クラス詳細への入口・最近の授業） */
function ClassPreview({ classId, user, onCopied }) {
  const isTeacher = user.role === ROLES.TEACHER;
  const [cls, setCls] = useState(null);
  const [lessons, setLessons] = useState(null);
  const [error, setError] = useState('');
  const [studentCount, setStudentCount] = useState(null); // 先生だけ。取れなければ出さない

  useEffect(() => {
    if (!isTeacher) return undefined;
    let alive = true;
    // 人数は黒板の補足なので、取れなくても画面は出す（メンバー一覧は先生のみの API）
    get(`/classes/${classId}/members`)
      .then((rows) => {
        if (alive && Array.isArray(rows)) setStudentCount(rows.filter((m) => m.role === ROLES.STUDENT).length);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [classId, isTeacher]);

  useEffect(() => {
    let alive = true;
    Promise.all([get(`/classes/${classId}`), get(`/classes/${classId}/lessons`)])
      .then(([c, rows]) => {
        if (!alive) return;
        setCls(c);
        setLessons(rows || []);
      })
      .catch((err) => alive && setError(err.message));
    return () => {
      alive = false;
    };
  }, [classId]);

  if (error) return <section className="cl-detail"><div className="form-alert" role="alert">{error}</div></section>;
  if (!cls || !lessons) return <section className="cl-detail"><p className="muted">読み込み中…</p></section>;

  const live = lessons.find((l) => l.status === LESSON_STATUS.LIVE) || null;
  const planned = lessons.filter((l) => l.status === LESSON_STATUS.PREPARING).slice(0, PREVIEW_LESSON_COUNT);
  const done = lessons.filter((l) => l.status === LESSON_STATUS.ENDED).slice(0, PREVIEW_LESSON_COUNT);

  function copyCode() {
    if (navigator.clipboard) navigator.clipboard.writeText(formatJoinCode(cls.join_code)).catch(() => {});
    onCopied();
  }

  // 黒板の2行目：先生には生徒の人数、生徒には先生の名前
  let boardSub = '';
  if (!isTeacher) boardSub = `${cls.teacher.name} 先生`;
  else if (studentCount !== null) boardSub = `生徒 ${studentCount}人`;

  return (
    <section className="cl-detail" aria-label={cls.name}>
      {/* 黒板：クラス名と、これからの授業 */}
      <Chalkboard className="cl-board">
        <div className="cl-board-inner">
          <h3 className="cl-board-name">{cls.name}</h3>
          <p className="cl-board-sub">{boardSub}</p>
          <div className="cl-board-next">
            {cls.live_lesson_id ? (
              <p className="cl-board-note">ただいま授業中</p>
            ) : planned.length > 0 ? (
              <>
                <p className="cl-board-label">これからの授業</p>
                <ul className="cl-board-list">
                  {planned.map((l) => <li key={l.id}>{l.title}</li>)}
                </ul>
              </>
            ) : (
              <p className="cl-board-note">これからの授業は、まだありません</p>
            )}
          </div>
        </div>
      </Chalkboard>

      {/* 参加コード（先生のみ）と、クラス詳細への入口。授業中は「入室する」が主役なので控えめにする */}
      <div className="cl-actions">
        {isTeacher && cls.join_code && (
          <div className="join-code">
            <span className="join-code-label">参加コード</span>
            <span className="join-code-value">{formatJoinCode(cls.join_code)}</span>
            <button type="button" className="btn btn-secondary btn-sm" onClick={copyCode}>コピー</button>
          </div>
        )}
        <div className="cl-actions-right">
          {isTeacher && !cls.live_lesson_id && <span className="small muted">授業の作成・開始はクラス詳細から</span>}
          <Link className={`btn ${cls.live_lesson_id ? 'btn-secondary' : 'btn-primary'}`} to={`/classes/${cls.id}`}>
            クラス詳細を開く →
          </Link>
        </div>
      </div>

      {cls.live_lesson_id && (
        <div className="card cl-live">
          <div className="cl-live-main">
            <span className="live-tag"><span className="dot dot-live" />授業中</span>
            <h4>{live ? live.title : '開催中の授業'}</h4>
            {live && live.started_at && <span className="small muted">{formatDateTime(live.started_at)} 開始</span>}
          </div>
          <Link className="btn btn-primary btn-lg" to={lessonPath(cls.live_lesson_id, user.role)}>入室する</Link>
        </div>
      )}

      <div className="cl-block">
        <h6 className="section-label">最近の授業</h6>
        {done.length === 0 ? (
          <p className="small muted">まだ終わった授業はありません</p>
        ) : (
          <ul className="cl-rows">
            {done.map((l) => {
              const cells = (
                <>
                  <span className="cl-row-when small muted">{formatDateTime(l.started_at)}</span>
                  <span className="cl-row-title">{l.title}</span>
                  {l.material_count > 0 && <span className="cl-row-side small muted">資料 {l.material_count}件</span>}
                  {isTeacher && <span className="cl-row-go small">結果を見る →</span>}
                </>
              );
              return (
                <li key={l.id} className="cl-row-item">
                  {/* 先生は行を押すと授業結果へ（結果の画面は先生のみ）。生徒は表示だけ */}
                  {isTeacher ? (
                    <Link className="cl-row" to={`/lessons/${l.id}/result`}>{cells}</Link>
                  ) : (
                    <div className="cl-row">{cells}</div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}

function CreateClassDialog({ onClose, onCreated }) {
  useEscape(onClose);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return setError('クラス名を入力してください');
    if (trimmed.length > LIMITS.CLASS_NAME_MAX) return setError(`クラス名は${LIMITS.CLASS_NAME_MAX}文字以内にしてください`);
    setBusy(true);
    try {
      const res = await post('/classes', { name: trimmed });
      onCreated({ ...res, name: trimmed });
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog" role="dialog" aria-labelledby="dlgCreateTitle" onSubmit={submit} noValidate>
        <div className="dialog-title" id="dlgCreateTitle">クラスを作成</div>
        <div className="field">
          <label htmlFor="className">クラス名</label>
          <input
            className={`input${error ? ' is-error' : ''}`}
            id="className"
            placeholder="例：2年A組・数学"
            autoComplete="off"
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          {error && <div className="field-error">{error}</div>}
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>キャンセル</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>作成</button>
        </div>
      </form>
    </div>
  );
}

function CreatedDialog({ created, onClose, onCopied }) {
  useEscape(onClose);
  function copy() {
    if (navigator.clipboard) navigator.clipboard.writeText(formatJoinCode(created.join_code)).catch(() => {});
    onCopied();
  }
  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="dialog" role="dialog" aria-labelledby="dlgCreatedTitle">
        <h6 className="section-label" style={{ margin: 0 }}>✓ クラスを作成しました</h6>
        <div className="dialog-title" id="dlgCreatedTitle">{created.name}</div>
        <div className="dialog-body">生徒にこの参加コードを伝えてください。クラス詳細からいつでも確認できます。</div>
        <div className="join-code">
          <span className="join-code-value">{formatJoinCode(created.join_code)}</span>
          <button type="button" className="btn btn-secondary" onClick={copy}>コピー</button>
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-primary" onClick={onClose}>閉じる</button>
        </div>
      </div>
    </div>
  );
}

function JoinDialog({ onClose, onJoined }) {
  useEscape(onClose);
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e) {
    e.preventDefault();
    const value = code.trim(); // 大文字小文字はサーバーの判定に任せる（変換しない）
    if (!value) return setError('参加コードを入力してください');
    setBusy(true);
    try {
      // 404/400 はこの場でメッセージを出す（エラー画面へ飛ばさない）
      const joined = await post('/classes/join', { join_code: value }, { redirect: false });
      onJoined(joined);
    } catch (err) {
      setError(
        err.status === 404 || err.status === 400 ? '参加コードが違います。先生に確認してください' : err.message
      );
      setBusy(false);
    }
  }

  return (
    <div className="dialog-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <form className="dialog" role="dialog" aria-labelledby="dlgJoinTitle" onSubmit={submit} noValidate>
        <div className="dialog-title" id="dlgJoinTitle">参加コードで参加</div>
        <div className="dialog-body">先生からもらった参加コードを入力してください。</div>
        <div className="field">
          <label htmlFor="joinCode">参加コード</label>
          <input
            className={`input input-code${error ? ' is-error' : ''}`}
            id="joinCode"
            maxLength={DEFAULTS.JOIN_CODE_LENGTH + 1}
            placeholder="ABCD-2345"
            autoComplete="off"
            spellCheck="false"
            autoFocus
            value={code}
            onChange={(e) => setCode(e.target.value.replace(/[^A-Za-z0-9-]/g, ''))}
          />
          {error && <div className="field-error">{error}</div>}
        </div>
        <div className="dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onClose}>キャンセル</button>
          <button type="submit" className="btn btn-primary" disabled={busy}>参加する</button>
        </div>
      </form>
    </div>
  );
}
