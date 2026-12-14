// クラス一覧（2カラム）：左のクラスを選ぶと右にそのクラスの中身が出ること
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { LESSON_STATUS, ROLES } from '@sotsuken/shared/constants';
import ClassListPage from './ClassListPage.jsx';

let currentUser = { id: 1, name: '鈴木', role: ROLES.TEACHER };
let classRows = [];

const TEACHER = { id: 1, name: '鈴木', icon_url: null };
const CLASSES = [
  { id: 10, name: '2年A組・英語', teacher: TEACHER, live_lesson_id: null },
  { id: 20, name: '2年A組・数学', teacher: TEACHER, live_lesson_id: 76 },
];
const DETAILS = {
  10: { id: 10, name: '2年A組・英語', teacher: TEACHER, join_code: 'ABCD2345', live_lesson_id: null },
  20: { id: 20, name: '2年A組・数学', teacher: TEACHER, join_code: 'EFGH6789', live_lesson_id: 76 },
};
const LESSONS = {
  10: [
    { id: 5, title: '関係代名詞', status: LESSON_STATUS.PREPARING, tags: [], started_at: null, ended_at: null, material_count: 0 },
    { id: 4, title: '現在完了の復習', status: LESSON_STATUS.ENDED, tags: [], started_at: '2026-12-11T01:00:00Z', ended_at: '2026-12-11T02:00:00Z', material_count: 2 },
  ],
  20: [
    { id: 76, title: '二次関数のグラフと平行移動', status: LESSON_STATUS.LIVE, tags: [], started_at: '2026-12-14T01:00:00Z', ended_at: null, material_count: 1 },
  ],
};

vi.mock('../../api/client.js', () => {
  const get = vi.fn((path) => {
    if (path === '/classes') return Promise.resolve(classRows);
    const m = path.match(/^\/classes\/(\d+)(\/lessons)?$/);
    if (m) return Promise.resolve(m[2] ? LESSONS[m[1]] : DETAILS[m[1]]);
    return Promise.resolve(null);
  });
  const ok = vi.fn(() => Promise.resolve({}));
  return { get, post: ok, put: ok, patch: ok, del: ok, upload: ok };
});
vi.mock('../../components/shared/RequireLogin.jsx', () => ({
  default: ({ children }) => children,
  useCurrentUser: () => ({ user: currentUser }),
}));

function renderPage(url = '/classes') {
  return render(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        <Route path="/classes" element={<ClassListPage />} />
      </Routes>
    </MemoryRouter>
  );
}

beforeEach(() => {
  currentUser = { id: 1, name: '鈴木', role: ROLES.TEACHER };
  classRows = CLASSES;
});
afterEach(cleanup);

describe('クラス一覧（2カラム）', () => {
  it('先生：最初は授業中のクラスが選ばれ、右に授業名・入室ボタン・参加コードが出る', async () => {
    renderPage();
    expect(await screen.findByRole('heading', { name: '二次関数のグラフと平行移動' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '入室する' })).toHaveAttribute('href', '/lessons/76/teach');
    expect(screen.getByText('EFGH-6789')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /2年A組・数学/ })).toHaveAttribute('aria-current', 'true');
  });

  it('左で別のクラスを選ぶと、右がそのクラスの中身に切り替わる', async () => {
    renderPage();
    await screen.findByRole('heading', { name: '二次関数のグラフと平行移動' });
    fireEvent.click(screen.getByRole('button', { name: /2年A組・英語/ }));
    expect(await screen.findByText('現在完了の復習')).toBeInTheDocument();
    expect(screen.getByText('関係代名詞')).toBeInTheDocument();
    expect(screen.getByText('ABCD-2345')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '入室する' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: /クラス詳細を開く/ })).toHaveAttribute('href', '/classes/10');
  });

  it('URL の ?class= で選ぶクラスを指定できる', async () => {
    renderPage('/classes?class=10');
    expect(await screen.findByText('現在完了の復習')).toBeInTheDocument();
  });

  it('生徒：参加コードは出さず、入室先は生徒画面', async () => {
    currentUser = { id: 2, name: '田中', role: ROLES.STUDENT };
    renderPage();
    expect(await screen.findByRole('link', { name: '入室する' })).toHaveAttribute('href', '/lessons/76/learn');
    expect(screen.queryByText('参加コード')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '＋ 参加' })).toBeInTheDocument();
  });

  it('クラスが0件なら案内だけを出す', async () => {
    classRows = [];
    renderPage();
    expect(await screen.findByText('最初のクラスを作成しましょう')).toBeInTheDocument();
  });
});
