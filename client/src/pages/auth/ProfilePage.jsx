// プロフィール設定 — 担当：W5（デザイン：docs/design/03_プロフィール設定）
import { useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LIMITS, ROLES } from '@sotsuken/shared/constants';
import { post, put, upload } from '../../api/client.js';
import RequireLogin, { useCurrentUser } from '../../components/shared/RequireLogin.jsx';
import Avatar from '../../components/shared/Avatar.jsx';
import RoleBadge from '../../components/shared/RoleBadge.jsx';
import { formatBytes, formatTime } from '../../components/shared/format.js';
import { APP_NAME } from './PasswordInput.jsx';
import './auth.css';

const ICON_MIMES = ['image/png', 'image/jpeg'];

/** 鍵のアイコン（線画の SVG。絵文字は OS で見た目が変わるので使わない） */
function LockIcon() {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <rect x="5" y="11" width="14" height="10" rx="2" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </svg>
  );
}

/**
 * 授業での見え方（見本）。いま入力している表示名とアイコンで、授業中の画面にどう出るかを並べる。
 * - 先生：生徒側の映像枠（映像が出る前の表示）／チャット／画面右上
 * - 生徒：チャット／先生の出席一覧／画面右上
 * 見本なので押せるものは置かない。
 */
function ClassPreview({ user }) {
  const isTeacher = user.role === ROLES.TEACHER;
  const now = useMemo(() => formatTime(new Date().toISOString()), []);
  return (
    <aside className="me-preview" aria-label="授業での見え方（見本）">
      <h6 className="section-label">授業での見え方</h6>
      <p className="pv-hint">表示名を書き換えると、ここもすぐ変わります</p>

      {isTeacher && (
        <div className="pv-item">
          <span className="pv-cap">生徒の画面（映像が出る前）</span>
          <div className="pv-video">
            <span className="pv-video-label">先生の画面</span>
            <div className="pv-video-who">
              <div className="pv-video-face">{Array.from(user.name)[0]}</div>
              {user.name}（先生）
            </div>
          </div>
        </div>
      )}

      <div className="pv-item">
        <span className="pv-cap">チャット</span>
        <div className="pv-box">
          <div className={`msg${isTeacher ? ' is-teacher' : ''} is-mine`}>
            <div className="msg-head">
              <Avatar user={user} size={22} />
              <span className="name">{user.name}</span>
              <RoleBadge role={user.role} />
              <span className="time">{now}</span>
            </div>
            <div className="msg-body">{isTeacher ? 'それでは、授業を始めます。' : 'よろしくお願いします。'}</div>
          </div>
        </div>
      </div>

      {!isTeacher && (
        <div className="pv-item">
          <span className="pv-cap">先生の出席一覧</span>
          <div className="pv-box pv-line">
            <span className="person">
              <Avatar user={user} size={26} />
              <span className="person-name">{user.name}</span>
            </span>
            <span className="tag tag-accent">出席</span>
          </div>
        </div>
      )}

      <div className="pv-item">
        <span className="pv-cap">画面の右上</span>
        <div className="pv-box pv-line">
          <span className="person">
            <Avatar user={user} size={32} />
            <span className="person-name">{user.name}</span>
            <RoleBadge role={user.role} />
          </span>
        </div>
      </div>
    </aside>
  );
}

export default function ProfilePage() {
  return (
    <RequireLogin>
      <ProfileBody />
    </RequireLogin>
  );
}

function ProfileBody() {
  const navigate = useNavigate();
  const { user, setUser } = useCurrentUser();
  const [name, setName] = useState(user.name);
  const [nameError, setNameError] = useState('');
  const [iconError, setIconError] = useState('');
  const [message, setMessage] = useState('');
  const [busy, setBusy] = useState(false);
  const fileRef = useRef(null);
  // 表示名を変えたときだけ保存できるようにする（変えていないのに押せると、保存されたか分かりにくい）
  const dirty = name.trim() !== user.name;
  // 右の見本には、入力中の表示名をそのまま出す（空のときは今の名前）
  const previewUser = { ...user, name: name.trim() || user.name };

  async function handleIcon(e) {
    const file = e.target.files && e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setIconError('');
    if (!ICON_MIMES.includes(file.type)) {
      setIconError('JPG か PNG の画像を選んでください');
      return;
    }
    if (file.size > LIMITS.ICON_MAX_BYTES) {
      setIconError(`画像が大きすぎます（${formatBytes(LIMITS.ICON_MAX_BYTES)}まで）`);
      return;
    }
    const fd = new FormData();
    fd.append('icon', file);
    try {
      const { icon_url } = await upload('/me/icon', fd);
      setUser({ ...user, icon_url });
      setMessage('アイコンを変更しました');
    } catch (err) {
      setIconError(err.message);
    }
  }

  async function handleSave(e) {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return setNameError('表示名を入力してください');
    if (trimmed.length > LIMITS.NAME_MAX) return setNameError(`表示名は${LIMITS.NAME_MAX}文字以内にしてください`);
    setNameError('');
    setBusy(true);
    try {
      const me = await put('/me', { name: trimmed });
      setUser({ ...user, ...(me || { name: trimmed }) });
      setMessage('保存しました');
    } catch (err) {
      setNameError(err.message);
    } finally {
      setBusy(false);
    }
  }

  async function handleLogout() {
    try {
      await post('/logout', undefined, { redirect: false });
    } finally {
      navigate('/login', { replace: true });
    }
  }

  return (
    <div className="app auth-app">
      {/* 「戻る」リンクは他画面（クラス詳細）と同じくヘッダー左端に置く */}
      <header className="app-header">
        <Link className="hdr-back back-link" to="/classes" title="クラス一覧へ戻る">←<span className="back-text"> クラス一覧へ戻る</span></Link>
        <div className="hdr-left">
          <div className="hdr-kicker">{APP_NAME}</div>
          <div className="hdr-title">プロフィール設定</div>
        </div>
        <span className="hdr-spacer" />
        <Link className="person" to="/me" title="プロフィール設定">
          <Avatar user={user} size={32} />
          <span className="person-name">{user.name}</span>
          <RoleBadge role={user.role} />
        </Link>
      </header>

      <main className="me-main">
        <div className="me-wrap">
          {message && <div className="form-ok" role="status">{message}</div>}

          <div className="me-cols">
            {/* 左：設定 */}
            <div className="me-col-form">
              <form className="me-card" onSubmit={handleSave} noValidate>
                <section className="me-section">
                  <h6 className="section-label">アイコン</h6>
                  <div className="icon-row">
                    <Avatar user={user} size={72} />
                    <div className="icon-actions">
                      <input ref={fileRef} type="file" accept={ICON_MIMES.join(',')} hidden onChange={handleIcon} />
                      <button className="btn btn-secondary" type="button" onClick={() => fileRef.current.click()}>
                        画像を選ぶ
                      </button>
                      <div className="field-hint">JPG・PNG。{formatBytes(LIMITS.ICON_MAX_BYTES)}までです</div>
                      {iconError && <div className="field-error" role="alert">{iconError}</div>}
                    </div>
                  </div>
                </section>

                <section className="me-section">
                  <h6 className="section-label">表示名</h6>
                  <div className="field">
                    <input
                      className="input"
                      aria-label="表示名"
                      type="text"
                      autoComplete="nickname"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      aria-invalid={nameError ? 'true' : undefined}
                    />
                    <div className="field-error">{nameError}</div>
                  </div>
                </section>

                <section className="me-section">
                  <h6 className="section-label">ロール</h6>
                  <div className="role-row">
                    <RoleBadge role={user.role} />
                    <span className="role-note"><LockIcon /> ロールは登録後に変更できません</span>
                  </div>
                </section>

                <div className="me-actions">
                  <button className="btn btn-primary btn-save" type="submit" disabled={!dirty || busy}>
                    {busy ? '保存中…' : '保存'}
                  </button>
                </div>
              </form>

              {/* ログアウトは保存と押し間違えないよう、枠の外に区切って置く */}
              <div className="me-foot">
                {user.is_admin ? (
                  <Link className="btn btn-ghost btn-admin" to="/admin/users">ユーザー管理</Link>
                ) : (
                  <span />
                )}
                <button className="btn btn-secondary btn-logout" type="button" onClick={handleLogout}>
                  ログアウト
                </button>
              </div>
            </div>

            {/* 右：授業での見え方（見本） */}
            <ClassPreview user={previewUser} />
          </div>
        </div>
      </main>
    </div>
  );
}
