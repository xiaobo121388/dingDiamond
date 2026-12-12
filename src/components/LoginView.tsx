import { useState } from 'react';
import { Globe, KeyRound, Loader2, Moon, ShieldCheck, Sparkles, Sun } from 'lucide-react';
import type { RuntimePlatform } from '../types';
import { getRuntimeLabel, supportsOfficialWebViewLogin } from '../core/platform';
import { WindowControls } from './WindowControls';

interface LoginViewProps {
  runtime: RuntimePlatform;
  theme: 'light' | 'dark';
  loading: boolean;
  errorMsg: string | null;
  onToggleTheme: () => void;
  onOfficialLogin: () => Promise<void>;
  onCookieLogin: (rawCookie: string) => Promise<void>;
  onEnterDemo: () => void;
}

export function LoginView({
  runtime,
  theme,
  loading,
  errorMsg,
  onToggleTheme,
  onOfficialLogin,
  onCookieLogin,
  onEnterDemo,
}: LoginViewProps) {
  const canWebViewLogin = supportsOfficialWebViewLogin(runtime);
  const [mode, setMode] = useState<'webview' | 'cookie'>(canWebViewLogin ? 'webview' : 'cookie');
  const [cookieInput, setCookieInput] = useState('');

  const handleSubmitCookie = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cookieInput.trim() || loading) return;
    await onCookieLogin(cookieInput);
  };

  return (
    <div className="login-page">
      {runtime === 'tauri' && (
        <div className="login-win-bar" data-tauri-drag-region>
          <WindowControls />
        </div>
      )}
      <div className="login-shell">
        <button
          type="button"
          className="fl-icon-btn login-theme-btn"
          onClick={onToggleTheme}
          title="切换深色 / 浅色"
        >
          {theme === 'light' ? <Moon size={16} /> : <Sun size={16} />}
        </button>

        <img src="/icon.svg" alt="叮收益" className="login-hero-icon" />
        <h1 className="login-heading">叮收益</h1>
        <p className="login-tagline">
          轻量化网易我的世界开发者实时收益语音播报
          <br />
          <span style={{ opacity: 0.75 }}>{getRuntimeLabel(runtime)}</span>
        </p>

        <div
          className="mode-pills"
          style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', marginBottom: 16 }}
        >
          <button
            type="button"
            className={`mode-pill-btn ${mode === 'webview' ? 'active' : ''}`}
            style={{ justifyContent: 'center' }}
            onClick={() => setMode('webview')}
          >
            <Globe size={15} />
            官方网页登录
          </button>
          <button
            type="button"
            className={`mode-pill-btn ${mode === 'cookie' ? 'active' : ''}`}
            style={{ justifyContent: 'center' }}
            onClick={() => setMode('cookie')}
          >
            <KeyRound size={15} />
            Cookie 登录
          </button>
        </div>

        {mode === 'webview' ? (
          <div>
            <button
              type="button"
              className="fl-btn primary"
              style={{ width: '100%', padding: '12px 16px', fontSize: 14, borderRadius: 15 }}
              disabled={loading}
              onClick={onOfficialLogin}
            >
              {loading ? <Loader2 size={16} className="spin" /> : <Globe size={16} />}
              {loading ? '正在等待官方页面完成登录...' : '打开网易开发者平台登录'}
            </button>

            <div className="login-note">
              <div
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  fontWeight: 700,
                  color: 'var(--text)',
                  marginBottom: 4,
                }}
              >
                <ShieldCheck size={14} color="var(--primary)" />
                直连官方登录页，安全零中转
              </div>
              直接打开 <code>mcdev.webapp.163.com</code>，原生支持邮箱、手机验证码、网易账号管家与安全验证；登录成功后自动提取会话并关闭窗口。
              {!canWebViewLogin && (
                <div style={{ marginTop: 6, color: 'var(--warn-text)' }}>
                  当前处于浏览器预览环境，请切换至「Cookie 登录」或进入「演示模式」，或在 Windows / Android / iOS 客户端中使用一键网页登录。
                </div>
              )}
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmitCookie}>
            <textarea
              className="fl-input"
              rows={3}
              placeholder="粘贴完整 Cookie 字符串，或直接粘贴 NTES_SESS 的值..."
              value={cookieInput}
              onChange={(e) => setCookieInput(e.target.value)}
              disabled={loading}
            />
            <button
              type="submit"
              className="fl-btn primary"
              style={{ width: '100%', marginTop: 10, padding: '12px 16px', fontSize: 14, borderRadius: 15 }}
              disabled={loading || !cookieInput.trim()}
            >
              {loading ? <Loader2 size={16} className="spin" /> : <KeyRound size={16} />}
              {loading ? '正在验证开发者身份...' : '使用 Cookie 登录'}
            </button>

            <div className="login-note">
              <strong>获取步骤：</strong>
              <br />
              1. 浏览器登录 <code>mcdev.webapp.163.com</code>
              <br />
              2. F12 开发者工具 → Application → Cookies → 复制 <code>NTES_SESS</code> 的值粘贴即可。
            </div>
          </form>
        )}

        {errorMsg && (
          <div
            style={{
              marginTop: 12,
              padding: '10px 12px',
              borderRadius: 13,
              background: 'var(--danger-bg)',
              color: 'var(--danger)',
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {errorMsg}
          </div>
        )}

        <div className="login-divider">或者快速体验</div>

        <button
          type="button"
          className="fl-btn"
          style={{ width: '100%', padding: '11px 16px', borderRadius: 15 }}
          disabled={loading}
          onClick={onEnterDemo}
        >
          <Sparkles size={15} />
          进入演示模式（免登录体验播报与换算）
        </button>
      </div>
    </div>
  );
}
