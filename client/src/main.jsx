// React の起動口
import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import { APP_NAME } from './pages/auth/PasswordInput.jsx';
import './styles/broadsheet.css';
import './styles/app.css';

// ブラウザのタブに出す名前をアプリ名にそろえる
document.title = APP_NAME;

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
