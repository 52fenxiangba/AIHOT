import { useEffect } from "react";
import type { AccountPlace } from "@aihot/web/modules";
import { Link } from "@aihot/web/lib/link";
import { IconChevronRight, IconUser } from "@aihot/web/components/icons";
import { logoutAccount, refreshSession, startAutoSync, syncNow, useAuthState } from "./client.ts";

export function CommunityBoot() {
  useEffect(() => {
    void refreshSession();
    startAutoSync();
  }, []);
  return null;
}

export function AccountSlot({ place }: { place: AccountPlace }) {
  const { loaded, user, syncing, syncError } = useAuthState();

  if (place === "menu") {
    if (!loaded || !user) {
      return (
        <Link to="/login" className="flex min-h-10 items-center gap-2.5 px-3 text-ui-label font-medium text-ink transition-colors hover:bg-bg-sunk touch:min-h-11">
          <IconUser size={15} className="text-ink-3" />
          <span className="flex-1">登录 / 注册</span>
          <IconChevronRight size={14} className="text-ink-4" />
        </Link>
      );
    }
    return (
      <div className="px-3 py-2 text-ui-label">
        <div className="truncate font-semibold text-ink">{user.displayName}</div>
        <div className="truncate text-ui-caption text-ink-4">{user.email}</div>
        <div className="mt-1.5 flex items-center gap-3 text-ui-caption-lg">
          <Link to="/settings" className="text-accent hover:underline">账户设置</Link>
          <button type="button" onClick={() => void logoutAccount()} className="text-ink-3 hover:text-ink">退出登录</button>
        </div>
      </div>
    );
  }

  if (place === "me") {
    return (
      <li>
        <Link
          viewTransition
          to={user ? "/settings" : "/login?return=/more"}
          className="flex min-h-[56px] items-center gap-3 px-4 text-ui-body-lg font-medium text-ink transition-colors active:bg-bg-sunk lg:hover:bg-bg-sunk"
        >
          <span className="text-ink-3"><IconUser size={20} /></span>
          <span className="flex-1 min-w-0 truncate">{user ? user.displayName : "登录"}</span>
          <span className="text-ui-body-sm font-normal text-ink-4 truncate">
            {user ? user.email : "换设备不丢收藏和卡册"}
          </span>
          <IconChevronRight size={16} className="text-ink-4 shrink-0" />
        </Link>
      </li>
    );
  }

  if (place === "starred") {
    if (!user) {
      return (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-tile border border-line bg-surface px-4 py-2.5 text-ui-caption-lg text-ink-3">
          <span>登录后收藏和福利卡册会自动同步到每台设备；不登录也照常能用。</span>
          <Link to="/login?return=/starred" className="font-medium text-accent hover:underline">去登录 →</Link>
        </div>
      );
    }
    return (
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-tile border border-line bg-surface px-4 py-2.5 text-ui-caption-lg text-ink-3">
        <span>已登录 <strong className="text-ink">{user.email}</strong> · {syncing ? "正在同步…" : syncError ? `同步异常：${syncError}` : "跨设备同步已开启"}</span>
        <button type="button" onClick={() => void syncNow()} disabled={syncing} className="font-medium text-accent hover:underline disabled:opacity-50">
          立即同步
        </button>
      </div>
    );
  }

  return user ? (
    <p className="text-ui-caption text-ink-4">已开启云端卡册同步（{user.email}）</p>
  ) : null;
}
