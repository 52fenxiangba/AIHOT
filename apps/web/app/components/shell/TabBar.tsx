import { useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { useLocation, useRevalidator } from "react-router";
import { IntentLink } from "../ui/IntentLink";
import { IconGrid } from "../icons";
import { activeSidebarItem, sidebar, tabs, type TabKey } from "./nav";
import { noteScreen, rememberedTab, useScreen } from "./screens";
import { markBack } from "./transitions";
import { scrollBehavior } from "../../lib/motion";
import { useChangelogDot } from "./Sidebar";
import { refreshAsked } from "./Chrome";
import { pagePath, useLocale, useT } from "../../lib/i18n";

const subscribe = () => () => {};
const serverTab = () => null;
/**
 * The phone tab bar (below lg). A page lights the tab it declares; pages reached from several tabs keep
 * the tab the reader came from. Tapping the tab you are on goes back to its first screen (sliding back,
 * as the bar's back button does); on that screen it scrolls to the top, and at the top it reloads the
 * page's data. Articles bring their own toolbar instead.
 */
export function TabBar({ changelogVersion }: { changelogVersion: string | null }) {
  const screen = useScreen();
  const { pathname: address, key } = useLocation();
  // Tabs name the pages' paths; an English page's address carries /en in front.
  const pathname = pagePath(address);
  const revalidator = useRevalidator();
  const dot = useChangelogDot(changelogVersion);
  const last = useRef<TabKey | undefined>(undefined);
  const restored = useSyncExternalStore(subscribe, () => rememberedTab(key), serverTab);
  const locale = useLocale();
  const t = useT();
  const menu = useRef<HTMLDialogElement>(null);
  const items = tabs(locale);
  const requested = screen.tab ?? restored ?? last.current ?? screen.home;
  const inSection = screen.tab === "sections";
  const active = requested && !items.some((t) => t.key === requested) ? "featured" : requested;
  useLayoutEffect(() => {
    // Do not overwrite a saved entry with the server fallback before hydration reads this browser's tab.
    if (restored === null) return;
    last.current = active;
    const name = typeof screen.name === "function" ? screen.name(pathname) : screen.name;
    noteScreen(name === undefined ? undefined : t(name), key, active);
  }, [active, key, screen.name, restored, t, pathname]);
  if (screen.toolbar) return null;
  return (
    <>
    <nav
      aria-label={t("底部导航", "Tabs")}
      className="fixed inset-x-0 bottom-0 z-40 bg-surface/90 pb-[env(safe-area-inset-bottom)] pl-[env(safe-area-inset-left)] pr-[env(safe-area-inset-right)] shadow-[0_-1px_0_var(--line)] backdrop-blur-xl backdrop-saturate-150 lg:hidden"
    >
      <div className="mx-auto grid h-[50px] max-w-[640px]" style={{ gridTemplateColumns: `repeat(${items.length + 1}, minmax(0, 1fr))` }}>
        <button aria-current={inSection ? "location" : undefined} aria-haspopup="dialog" onClick={() => menu.current?.showModal()} className="flex flex-col items-center justify-center text-[0.75rem] text-ink-3 aria-[current=location]:font-semibold aria-[current=location]:text-accent"><IconGrid size={23}/>{t("栏目","Sections")}</button>
        {items.map((tab) => {
          const on = !inSection && tab.key === active;
          const Icon = tab.icon;
          return (
            <IntentLink
              key={tab.key}
              to={tab.to}
              aria-current={on ? "page" : undefined}
              viewTransition={on && pathname !== tab.to}
              onClick={(event) => {
                if (!on || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                if (pathname !== tab.to) return markBack();
                event.preventDefault();
                if (window.scrollY > 0) window.scrollTo({ top: 0, behavior: scrollBehavior() });
                else if (revalidator.state === "idle") {
                  refreshAsked.current = true;
                  void revalidator.revalidate();
                }
              }}
              className={`relative flex flex-col items-center justify-center gap-[2px] text-[0.75rem] transition-colors ${on ? "font-semibold text-accent" : "text-ink-3 active:text-ink"}`}
            >
              <Icon size={23} />
              <span>{t(tab.label)}</span>
              {dot && tab.changelog && <span className="absolute left-[calc(50%+9px)] top-[7px] size-1.5 rounded-full bg-hot" aria-label={t("有新的更新", "New updates")} />}
            </IntentLink>
          );
        })}
      </div>
    </nav>
      <dialog ref={menu} aria-label={t("站点菜单","Site menu")} className="fixed inset-y-0 left-0 right-auto m-0 h-dvh max-h-dvh w-64 overflow-y-auto border-r border-line bg-surface p-4 text-ink backdrop:bg-black/40">
        <button className="chip" onClick={() => menu.current?.close()}>{t("关闭菜单","Close menu")}</button>
        {sidebar(locale).map(group => <section key={group.key} className="mt-3 border-t border-line pt-2">
          {group.title && <h2 className="text-ui-caption text-ink-4">{t(group.title)}</h2>}
          {group.items.map(item => <IntentLink key={item.to} to={item.to} onClick={() => menu.current?.close()} aria-current={activeSidebarItem(group.items,pathname)?.to===item.to ? "page" : undefined} className="flex min-h-11 items-center gap-2 rounded-control px-2 aria-[current=page]:bg-accent-soft"><item.icon size={17}/>{t(item.label)}</IntentLink>)}
        </section>)}
      </dialog>
    </>
  );
}
