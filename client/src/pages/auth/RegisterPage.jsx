// 会員登録（ロール選択） — 担当：W5（デザイン：docs/design/02_会員登録）
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ERROR_CODES, LIMITS, ROLES } from '@sotsuken/shared/constants';
import { post } from '../../api/client.js';
import AuthBoard from './AuthBoard.jsx';
import PasswordInput from './PasswordInput.jsx';
import './auth.css';

// 上限は LIMITS（docs/04 §6）から読む
const LOGIN_ID_RE = new RegExp(LIMITS.LOGIN_ID_PATTERN);

const ROLE_CARDS = [
  { role: ROLES.TEACHER, title: '先生', desc: ['クラスを作って', '授業を配信する'] },
  { role: ROLES.STUDENT, title: '生徒', desc: ['参加コードでクラスに入って', '授業を受ける'] },
];

// 入力する前に見せておく条件（値は LIMITS から。直書きしない）
const LOGIN_ID_HINT = `半角英数字と _ . - で、${LIMITS.LOGIN_ID_MIN}〜${LIMITS.LOGIN_ID_MAX}文字`;
const PASSWORD_HINT = `${LIMITS.PASSWORD_MIN}文字以上`;

/** ロールのアイコン（線画の SVG。絵文字は OS で見た目が変わるので使わない） */
function RoleIcon({ role }) {
  return (
    <svg
      className="role-icon"
      width="40"
      height="40"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {role === ROLES.TEACHER ? (
        <>
          {/* 黒板の前に立つ人 */}
          <rect x="10" y="3" width="12" height="10" rx="1" />
          <path d="M13 6.5h6M13 9.5h4" />
          <circle cx="6" cy="12" r="2.5" />
          <path d="M1.5 21v-1a4.5 4.5 0 0 1 9 0v1" />
        </>
      ) : (
        <>
          {/* 学帽 */}
          <path d="M22 10v6" />
          <path d="M2 10l10-5 10 5-10 5z" />
          <path d="M6 12v5c3 3 9 3 12 0v-5" />
        </>
      )}
    </svg>
  );
}

/** UTF-8 のバイト数（bcrypt の上限 72 バイトの確認用） */
function byteLength(s) {
  return new TextEncoder().encode(s).length;
}

function validate({ name, loginId, password, passwordConfirm }) {
  const errors = {};
  const id = loginId.trim();
  if (!name.trim()) errors.name = '表示名を入力してください';
  else if (name.trim().length > LIMITS.NAME_MAX) errors.name = `表示名は${LIMITS.NAME_MAX}文字以内にしてください`;
  if (!id) errors.loginId = 'ログインIDを入力してください';
  else if (!LOGIN_ID_RE.test(id)) errors.loginId = 'ログインIDは半角英数字と _ . - で入力してください';
  else if (id.length < LIMITS.LOGIN_ID_MIN || id.length > LIMITS.LOGIN_ID_MAX)
    errors.loginId = `ログインIDは${LIMITS.LOGIN_ID_MIN}〜${LIMITS.LOGIN_ID_MAX}文字にしてください`;
  if (!password) errors.password = 'パスワードを入力してください';
  else if (password.length < LIMITS.PASSWORD_MIN) errors.password = `パスワードは${LIMITS.PASSWORD_MIN}文字以上にしてください`;
  else if (byteLength(password) > LIMITS.PASSWORD_MAX_BYTES) errors.password = 'パスワードが長すぎます';
  if (!passwordConfirm) errors.passwordConfirm = '確認用のパスワードを入力してください';
  else if (passwordConfirm !== password) errors.passwordConfirm = 'パスワードが一致しません';
  return errors;
}

export default function RegisterPage() {
  const navigate = useNavigate();
  const [role, setRole] = useState('');
  const [name, setName] = useState('');
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [errors, setErrors] = useState({});
  const [alert, setAlert] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!role) return;
    const found = validate({ name, loginId, password, passwordConfirm });
    setErrors(found);
    setAlert('');
    if (Object.keys(found).length) return;

    setBusy(true);
    try {
      await post(
        '/register',
        { name: name.trim(), login_id: loginId.trim(), password, role },
        { redirect: false }
      );
      navigate('/classes', { replace: true });
    } catch (err) {
      if (err.code === ERROR_CODES.CONFLICT) {
        setErrors({ loginId: 'このログインIDは既に使われています' });
      } else {
        setAlert(err.message);
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app auth-app">
      <main className="login-split">
        {/* 左：黒板（ログイン画面と同じ形。幅が狭いときは低くする） */}
        <AuthBoard note="はじめまして。まずは登録から。" compact />

        {/* 右：登録フォーム */}
        <div className="login-side">
          <div className="auth-panel auth-panel-wide">
            <h2 className="auth-title">会員登録</h2>

            <form className="form" onSubmit={handleSubmit} noValidate>
              {alert && <div className="form-alert" role="alert">{alert}</div>}

              <div>
                <h6 className="section-label">あなたは</h6>
                <div className="role-grid" role="group" aria-label="ロールを選ぶ">
                  {ROLE_CARDS.map((c) => (
                    <button
                      key={c.role}
                      className="role-card"
                      type="button"
                      aria-pressed={role === c.role}
                      onClick={() => setRole(c.role)}
                    >
                      <RoleIcon role={c.role} />
                      <span className="role-text">
                        <span className="role-title">{c.title}</span>
                        <span className="role-desc">
                          {c.desc[0]}
                          <br />
                          {c.desc[1]}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
                <p className="role-help">
                  {role ? 'ロールは登録後に変更できません' : '先生か生徒を選んでください'}
                </p>
              </div>

              <div className="field">
                <label htmlFor="name">
                  表示名<span className="text-sub">（授業中に表示される名前）</span>
                </label>
                <input
                  className="input"
                  id="name"
                  type="text"
                  autoComplete="nickname"
                  placeholder="例：田中 ひなた"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  aria-invalid={errors.name ? 'true' : undefined}
                />
                <div className="field-error">{errors.name}</div>
              </div>

              <div className="field">
                <label htmlFor="loginId">ログインID</label>
                <input
                  className="input"
                  id="loginId"
                  type="text"
                  autoComplete="username"
                  autoCapitalize="off"
                  spellCheck="false"
                  placeholder="例：hinata"
                  value={loginId}
                  onChange={(e) => setLoginId(e.target.value)}
                  aria-invalid={errors.loginId ? 'true' : undefined}
                  aria-describedby="loginIdHint"
                />
                <div className="field-hint" id="loginIdHint">{LOGIN_ID_HINT}</div>
                <div className="field-error">{errors.loginId}</div>
              </div>

              {/* パスワードと確認は横に並べて縦を短くする（幅が狭いときは縦に戻す） */}
              <div className="field-row">
                <div className="field">
                  <label htmlFor="password">パスワード</label>
                  <PasswordInput
                    id="password"
                    autoComplete="new-password"
                    value={password}
                    onChange={setPassword}
                    invalid={!!errors.password}
                  />
                  <div className="field-hint">{PASSWORD_HINT}</div>
                  <div className="field-error">{errors.password}</div>
                </div>

                <div className="field">
                  <label htmlFor="passwordConfirm">パスワード（確認）</label>
                  <PasswordInput
                    id="passwordConfirm"
                    autoComplete="new-password"
                    value={passwordConfirm}
                    onChange={setPasswordConfirm}
                    invalid={!!errors.passwordConfirm}
                  />
                  <div className="field-hint">もう一度入力</div>
                  <div className="field-error">{errors.passwordConfirm}</div>
                </div>
              </div>

              <button className="btn btn-primary btn-block btn-lg" type="submit" disabled={!role || busy}>
                {busy ? '登録中…' : '登録してはじめる'}
              </button>
            </form>

            <p className="auth-switch">
              アカウントをお持ちの方は <Link to="/login">ログイン</Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
