import { useState } from "react";
import type { MetaFunction } from "react-router";
import { pageMeta } from "@aihot/web/lib/seo";
import { Link } from "@aihot/web/lib/link";
import { PhoneBar } from "@aihot/web/components/shell/PhoneBar";
import type { Screen } from "@aihot/web/components/shell/screens";
import { buttonClass } from "@aihot/web/components/ui/Controls";
import { apiRequest, logoutAccount, refreshSession, syncNow, useAuthState, type ClientUser } from "./client.ts";

export const handle: Screen = { tab: "me", name: "账户设置" };

export const meta: MetaFunction = () => pageMeta({ locale: "zh", title: "账户设置", description: "修改昵称、设置密码与管理跨设备云同步。", path: "/settings", noindex: true });

export default function SettingsPage() {
  const auth = useAuthState();
  const [displayName, setDisplayName] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);

  if (!auth.loaded) {
    return (
      <div className="mx-auto max-w-lg py-8">
        <PhoneBar back={{ to: "/more", label: "我的" }} title="账户设置" />
        <p className="text-ui-body text-ink-3">正在检查登录状态…</p>
      </div>
    );
  }

  if (!auth.user) {
    return (
      <div className="mx-auto max-w-lg py-8">
        <PhoneBar back={{ to: "/more", label: "我的" }} title="账户设置" />
        <div className="card space-y-4 p-6">
          <h1 data-page-title="" className="text-ui-heading-lg font-semibold text-ink">账户设置</h1>
          <p className="text-ui-body text-ink-3">登录后可修改昵称、设置密码，并在多设备间自动同步收藏和福利卡册。</p>
          <Link to="/login?return=/settings" className={buttonClass("primary", "md")}>去登录 / 注册</Link>
        </div>
      </div>
    );
  }

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setMsg(null);
    setBusy(true);
    try {
      const payload: Record<string, string> = {};
      if (displayName.trim()) payload.displayName = displayName.trim();
      if (newPassword) payload.newPassword = newPassword;
      if (!Object.keys(payload).length) {
        setMsg({ kind: "err", text: "请先填写要修改的昵称或新密码" });
        return;
      }
      await apiRequest<{ ok: boolean; user: ClientUser }>("/api/community/account", {
        method: "PATCH",
        body: JSON.stringify(payload),
      });
      await refreshSession();
      setNewPassword("");
      setDisplayName("");
      setMsg({ kind: "ok", text: payload.newPassword ? "资料与密码已保存，其他设备已自动退出。" : "昵称已更新。" });
    } catch (err) {
      setMsg({ kind: "err", text: err instanceof Error ? err.message : "保存失败" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-lg space-y-5 pb-12 pt-4">
      <PhoneBar back={{ to: "/more", label: "我的" }} title="账户设置" />
      <h1 data-page-title="" className="text-ui-heading-lg font-semibold text-ink">账户设置</h1>

      <section className="card space-y-3 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-ink">{auth.user.displayName}</div>
            <div className="text-ui-caption-lg text-ink-3">{auth.user.email}</div>
          </div>
          <button type="button" onClick={() => void logoutAccount()} className={buttonClass("secondary", "sm")}>
            退出登录
          </button>
        </div>
        <div className="border-t border-line pt-3 text-ui-caption-lg text-ink-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>
              云同步：{auth.syncing ? "正在同步…" : auth.syncError ? `异常（${auth.syncError}）` : auth.lastSyncedAt ? `最近同步 ${new Date(auth.lastSyncedAt).toLocaleTimeString("zh-CN")}` : "已就绪"}
            </span>
            <button type="button" onClick={() => void syncNow()} disabled={auth.syncing} className="font-medium text-accent hover:underline">
              立即同步收藏与卡册
            </button>
          </div>
        </div>
      </section>

      <form onSubmit={save} className="card space-y-4 p-5">
        <h2 className="text-ui-body-plus font-semibold text-ink">修改资料与密码</h2>
        <label className="block">
          <span className="text-ui-label font-medium text-ink">新昵称（当前：{auth.user.displayName}）</span>
          <input
            type="text"
            maxLength={30}
            placeholder="留空则保持不变"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
            className="mt-1 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-ui-body text-ink focus:border-accent"
          />
        </label>
        <label className="block">
          <span className="text-ui-label font-medium text-ink">{auth.user.hasPassword ? "修改密码（至少 8 位）" : "设置登录密码（至少 8 位）"}</span>
          <input
            type="password"
            minLength={8}
            maxLength={128}
            placeholder="留空则不修改密码"
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            className="mt-1 h-11 w-full rounded-control border border-line-strong bg-surface px-3 text-ui-body text-ink focus:border-accent"
          />
        </label>
        {msg && <p role="status" className={`rounded-control px-3 py-2 text-ui-label ${msg.kind === "ok" ? "bg-accent-soft text-accent" : "bg-hot-soft text-hot"}`}>{msg.text}</p>}
        <button type="submit" disabled={busy} className={buttonClass("primary", "md")}>
          {busy ? "保存中…" : "保存更改"}
        </button>
      </form>
    </div>
  );
}
