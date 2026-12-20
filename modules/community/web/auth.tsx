import { useEffect, useState } from "react";
import { useLocation, useSearchParams, type MetaFunction } from "react-router";
import { SITE } from "@aihot/site";
import { pageMeta } from "@aihot/web/lib/seo";
import { Link, useNavigate } from "@aihot/web/lib/link";
import { PhoneBar } from "@aihot/web/components/shell/PhoneBar";
import type { Screen } from "@aihot/web/components/shell/screens";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import {
  apiRequest,
  applyAuthResult,
  getPreferredLoginMode,
  setPreferredLoginMode,
  useAuthState,
  type ClientUser,
} from "./client.ts";

export const handle: Screen = { tab: "me", name: "登录" };

export const meta: MetaFunction = ({ location }) => {
  const title = location.pathname === "/register" ? "注册" : location.pathname === "/reset-password" ? "找回密码" : "登录";
  return pageMeta({ locale: "zh", title, description: `登录 ${SITE.name}，跨设备同步收藏与福利卡册，并参与讨论区交流。`, path: location.pathname, noindex: true });
};

function safeReturn(raw: string | null): string {
  if (!raw || !raw.startsWith("/") || raw.startsWith("//")) return "/";
  return raw;
}

export default function AuthPage() {
  const { pathname } = useLocation();
  const [params] = useSearchParams();
  const navigate = useNavigate();
  const auth = useAuthState();
  const returnTo = safeReturn(params.get("return"));

  const isRegister = pathname === "/register";
  const isReset = pathname === "/reset-password";
  const [mode, setMode] = useState<"password" | "code" | "register">(isRegister ? "register" : "password");

  useEffect(() => {
    if (isRegister) setMode("register");
    else if (!isReset) setMode(auth.emailCodeEnabled && getPreferredLoginMode() === "code" ? "code" : "password");
  }, [isRegister, isReset, auth.emailCodeEnabled]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [code, setCode] = useState("");
  const [cooldown, setCooldown] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  if (auth.loaded && auth.user && !isReset) {
    return (
      <div className="mx-auto max-w-md py-8">
        <PhoneBar back={{ to: "/more", label: "我的" }} title="已登录" />
        <div className="card space-y-4 p-6">
          <h1 className="text-ui-heading-lg font-semibold text-ink">已登录：{auth.user.displayName}</h1>
          <p className="text-ui-body-sm text-ink-3">{auth.user.email}</p>
          <div className="flex flex-wrap gap-3">
            <Link to={returnTo} className={buttonClass("primary", "md")}>继续访问</Link>
            <Link to="/settings" className={buttonClass("secondary", "md")}>账户设置</Link>
          </div>
        </div>
      </div>
    );
  }

  async function sendCode(purpose: "login" | "reset") {
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      await apiRequest("/api/community/auth/send-code", {
        method: "POST",
        body: JSON.stringify({ email, purpose }),
      });
      setCooldown(60);
      setNotice("验证码已发送至邮箱，10 分钟内有效。");
    } catch (err) {
      setError(err instanceof Error ? err.message : "发送失败");
    } finally {
      setBusy(false);
    }
  }

  async function submitForm(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setNotice(null);
    setBusy(true);
    try {
      if (isReset) {
        await apiRequest("/api/community/auth/reset-password", {
          method: "POST",
          body: JSON.stringify({ email, code, newPassword: password }),
        });
        setNotice("密码已重置，其他设备已自动退出。请使用新密码登录。");
        navigate("/login");
        return;
      }
      if (mode === "register") {
        const res = await apiRequest<{ user: ClientUser; csrf: string }>("/api/community/auth/register", {
          method: "POST",
          body: JSON.stringify({ email, password, displayName: displayName.trim() || undefined }),
        });
        applyAuthResult(res);
        navigate(returnTo);
        return;
      }
      if (mode === "code") {
        setPreferredLoginMode("code");
        const res = await apiRequest<{ user: ClientUser; csrf: string }>("/api/community/auth/code-login", {
          method: "POST",
          body: JSON.stringify({ email, code }),
        });
        applyAuthResult(res);
        navigate(returnTo);
        return;
      }
      setPreferredLoginMode("password");
      const res = await apiRequest<{ user: ClientUser; csrf: string }>("/api/community/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      applyAuthResult(res);
      navigate(returnTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    } finally {
      setBusy(false);
    }
  }

  const pageTitle = isReset ? "找回密码" : mode === "register" ? "注册账号" : "登录";

  return (
    <div className="mx-auto max-w-md pb-12 pt-4">
      <PhoneBar back={{ to: "/more", label: "我的" }} title={pageTitle} />
      <div className="card p-6">
        <h1 data-page-title="" className="text-ui-heading-lg font-semibold text-ink">{pageTitle}</h1>
        <p className="mt-1.5 text-ui-body-sm text-ink-3">
          {isReset
            ? "通过邮箱验证码核验身份后设置新密码，重设后其他设备会自动退出。"
            : "收藏和福利卡册会同步到你登录的每台设备；不登录也照常能用。"}
        </p>

        {!isReset && (
          <div className="mt-4 flex flex-wrap gap-2 text-ui-label">
            <button
              type="button"
              onClick={() => { setMode("password"); setPreferredLoginMode("password"); setError(null); }}
              className={`rounded-control px-3 py-1.5 ${mode === "password" ? "bg-accent-soft font-semibold text-accent" : "text-ink-3 hover:bg-bg-sunk"}`}
            >
              密码登录
            </button>
            <button
              type="button"
              onClick={() => { setMode("register"); setError(null); }}
              className={`rounded-control px-3 py-1.5 ${mode === "register" ? "bg-accent-soft font-semibold text-accent" : "text-ink-3 hover:bg-bg-sunk"}`}
            >
              快速注册
            </button>
            {auth.emailCodeEnabled && (
              <button
                type="button"
                onClick={() => { setMode("code"); setPreferredLoginMode("code"); setError(null); }}
                className={`rounded-control px-3 py-1.5 ${mode === "code" ? "bg-accent-soft font-semibold text-accent" : "text-ink-3 hover:bg-bg-sunk"}`}
              >
                验证码登录
              </button>
            )}
          </div>
        )}

        {mode === "code" && !auth.emailCodeEnabled && !isReset && (
          <p className="mt-3 rounded-control bg-bg-sunk px-3 py-2 text-ui-caption-lg text-ink-3">
            当前站点尚未配置邮件验证码服务，请切换到「快速注册」或「密码登录」（注册只需邮箱和密码，无需验证邮件）。
          </p>
        )}

        <form onSubmit={submitForm} className="mt-5 space-y-4">
          <label className="block">
            <span className="text-ui-label font-medium text-ink">邮箱</span>
            <input
              type="email"
              required
              autoComplete="email"
              placeholder="name@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="mt-1 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-ui-body text-ink focus:border-accent"
            />
          </label>

          {mode === "register" && !isReset && (
            <label className="block">
              <span className="text-ui-label font-medium text-ink">昵称（选填）</span>
              <input
                type="text"
                maxLength={30}
                placeholder="默认取邮箱前缀"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-ui-body text-ink focus:border-accent"
              />
            </label>
          )}

          {(isReset || mode === "code") && (
            <div>
              <span className="text-ui-label font-medium text-ink">邮箱验证码</span>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  required
                  inputMode="numeric"
                  placeholder="6 位数字验证码"
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                  className="h-11 min-w-0 flex-1 rounded-control border border-line-strong bg-surface px-3 text-ui-body text-ink focus:border-accent"
                />
                <button
                  type="button"
                  disabled={busy || cooldown > 0 || !email.trim()}
                  onClick={() => void sendCode(isReset ? "reset" : "login")}
                  className={buttonClass("secondary", "md")}
                >
                  {cooldown > 0 ? `${cooldown}s` : "获取验证码"}
                </button>
              </div>
            </div>
          )}

          {(isReset || mode === "password" || mode === "register") && (
            <label className="block">
              <span className="text-ui-label font-medium text-ink">{isReset ? "新密码（至少 8 位）" : mode === "register" ? "设置密码（至少 8 位）" : "密码"}</span>
              <input
                type="password"
                required
                minLength={mode === "password" && !isReset ? 1 : 8}
                maxLength={128}
                autoComplete={mode === "register" || isReset ? "new-password" : "current-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-ui-body text-ink focus:border-accent"
              />
            </label>
          )}

          {error && <p role="alert" className="rounded-control bg-hot-soft px-3 py-2 text-ui-label text-hot">{error}</p>}
          {notice && <p role="status" className="rounded-control bg-accent-soft px-3 py-2 text-ui-label text-accent">{notice}</p>}

          <button type="submit" disabled={busy} className={`${buttonClass("primary", "md")} w-full`}>
            {busy ? "提交中…" : isReset ? "重设密码" : mode === "register" ? "注册并登录" : "登录"}
          </button>
        </form>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-ui-caption-lg text-ink-3">
          {!isReset ? <Link to="/reset-password" className="hover:text-accent">忘记密码？</Link> : <Link to="/login" className="hover:text-accent">返回密码登录</Link>}
          <span>
            <Link to="/terms" className="hover:text-ink">使用规则</Link> · <Link to="/privacy" className="hover:text-ink">隐私说明</Link>
          </span>
        </div>
      </div>
    </div>
  );
}
