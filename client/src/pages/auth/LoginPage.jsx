// ログイン — 担当：W5（デザイン：docs/design/01_ログイン）
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { post } from '../../api/client.js';
import AuthBoard from './AuthBoard.jsx';
import PasswordInput from './PasswordInput.jsx';
import './auth.css';

export default function LoginPage() {
  const navigate = useNavigate();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!loginId.trim() || !password) {
      setError('ログインIDとパスワードを入力してください');
      return;
    }
    setBusy(true);
    setError('');
    try {
      // 401 はこの画面でメッセージを出すので自動遷移しない
      await post('/login', { login_id: loginId.trim(), password }, { redirect: false });
      navigate('/classes', { replace: true });
    } catch (err) {
      if (err.status === 401) setError('ログインIDまたはパスワードが違います');
      else if (err.status === 400) setError('入力内容を確認してください');
      else setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="app auth-app">
      <main className="login-split">
        {/* 左：黒板（アプリ名と今日の日付。飾りなので操作するものは置かない） */}
        <AuthBoard note="きょうも、いっしょに学ぼう。" />

        {/* 右：ログインフォーム */}
        <div className="login-side">
          <div className="auth-panel">
            <h2 className="auth-title">ログイン</h2>

            <form className="form" onSubmit={handleSubmit} noValidate>
              {error && <div className="form-alert" role="alert">{error}</div>}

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
                  onChange={(e) => {
                    setLoginId(e.target.value);
                    setError(''); // 入力を直したらエラー表示を消す
                  }}
                  aria-invalid={error ? 'true' : undefined}
                />
              </div>

              <div className="field">
                <label htmlFor="password">パスワード</label>
                <PasswordInput
                  id="password"
                  autoComplete="current-password"
                  value={password}
                  onChange={(v) => {
                    setPassword(v);
                    setError('');
                  }}
                  invalid={!!error}
                />
              </div>

              <button className="btn btn-primary btn-block btn-lg btn-login" type="submit" disabled={busy}>
                {busy ? 'ログイン中…' : 'ログイン'}
              </button>
            </form>

            <p className="auth-switch">
              はじめての方は <Link to="/register">会員登録</Link>
            </p>
          </div>
        </div>
      </main>
    </div>
  );
}
