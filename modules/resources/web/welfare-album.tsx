import { useRef, useState } from "react";
import { ToggleChip, buttonClass } from "@aihot/web/components/ui/Controls";
import { useT } from "@aihot/web/lib/i18n";
import { Link } from "@aihot/web/lib/link";
import { ExternalLink } from "./shared.tsx";
import type { ClaimOffer } from "./welfare-claims.ts";

type AlbumOffer = ClaimOffer & { product: string; url: string; available?: boolean };

const BADGE_PALETTES = [
  "from-teal-500 to-emerald-600 text-white",
  "from-sky-500 to-indigo-600 text-white",
  "from-amber-500 to-orange-600 text-white",
  "from-violet-500 to-purple-600 text-white",
  "from-rose-500 to-pink-600 text-white",
  "from-cyan-500 to-blue-600 text-white",
  "from-lime-600 to-green-700 text-white",
  "from-slate-600 to-zinc-700 text-white",
] as const;

export function productPalette(product: string): string {
  let hash = 0;
  for (let i = 0; i < product.length; i++) {
    hash = (hash * 31 + product.charCodeAt(i)) >>> 0;
  }
  return BADGE_PALETTES[hash % BADGE_PALETTES.length]!;
}

export function productInitial(product: string): string {
  const clean = product.trim();
  const ascii = clean.match(/[A-Za-z0-9]{1,2}/)?.[0];
  return ascii ? ascii.toUpperCase() : clean.slice(0, 1) || "AI";
}

export function WelfareAlbum({
  offers,
  today,
  claimed,
  onToggle,
  onSelectOffer,
}: {
  offers: AlbumOffer[];
  today: string;
  claimed: (id: string) => boolean;
  onToggle: (offer: ClaimOffer) => void;
  onSelectOffer?: (id: string) => void;
}) {
  const t = useT();
  const [expanded, setExpanded] = useState(false);
  const drag = useRef<{ y: number; top: number; moved: boolean } | null>(null);

  const groups = new Map<string, AlbumOffer[]>();
  let count = 0;
  for (const offer of offers) {
    if (offer.expiresOn && offer.expiresOn < today) continue;
    const group = groups.get(offer.product);
    if (group) group.push(offer);
    else groups.set(offer.product, [offer]);
    count++;
  }
  if (!count) return null;

  const entries = Array.from(groups, ([product, activities]) => {
    const litCount = activities.filter((o) => claimed(o.id)).length;
    return { product, activities, lit: litCount > 0, litCount };
  }).sort((a, b) => Number(b.lit) - Number(a.lit));

  const totalLit = entries.filter((e) => e.lit).length;

  return (
    <section
      aria-labelledby="album-title"
      className="flex min-w-0 flex-col justify-between rounded-card border border-line bg-surface p-4 sm:p-5"
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1">
          <h2 id="album-title" className="text-ui-body-plus font-bold text-ink">
            我的福利卡册
          </h2>
          <span className="text-ui-caption-lg text-ink-3">
            {groups.size} 张卡 · {count} 项活动
            {totalLit > 0 ? ` · 已点亮 ${totalLit} 张` : ""}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link to="/login?return=/monitor" className="text-ui-caption text-accent hover:underline">
            登录后跨设备不丢卡
          </Link>
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls="welfare-cards"
            className={buttonClass("secondary", "sm")}
            onClick={() => setExpanded(!expanded)}
          >
            {expanded ? "收起卡册" : "展开全部"}
          </button>
        </div>
      </div>

      {/* 活页打孔集邮底板 */}
      <div className="relative rounded-card border border-line bg-surface-2 p-2.5 pl-6">
        <div className="pointer-events-none absolute inset-y-3 left-2 flex flex-col justify-between" aria-hidden="true">
          <span className="h-2.5 w-2.5 rounded-full border border-line bg-bg" />
          <span className="h-2.5 w-2.5 rounded-full border border-line bg-bg" />
          <span className="h-2.5 w-2.5 rounded-full border border-line bg-bg" />
        </div>
        <div
          id="welfare-cards"
          className={expanded ? "" : "max-h-[17.5rem] overflow-y-auto select-none pr-1"}
          onDragStart={(e) => {
            if (!expanded) e.preventDefault();
          }}
          onPointerDown={(e) => {
            drag.current =
              !expanded && e.pointerType === "mouse" && e.button === 0
                ? { y: e.clientY, top: e.currentTarget.scrollTop, moved: false }
                : null;
          }}
          onPointerMove={(e) => {
            const start = drag.current;
            if (!start || e.buttons !== 1) return;
            const delta = e.clientY - start.y;
            if (!start.moved && Math.abs(delta) < 5) return;
            if (!start.moved) e.currentTarget.setPointerCapture(e.pointerId);
            start.moved = true;
            e.currentTarget.scrollTop = start.top - delta;
          }}
          onPointerCancel={() => {
            drag.current = null;
          }}
          onPointerLeave={() => {
            if (!drag.current?.moved) drag.current = null;
          }}
          onClickCapture={(e) => {
            if (drag.current?.moved && e.detail > 0) {
              e.preventDefault();
              e.stopPropagation();
            }
            drag.current = null;
          }}
        >
          <ul className="grid items-start gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {entries.map(({ product, activities, lit, litCount }) => (
              <li
                key={product}
                className={`rounded-card border px-3 py-2 transition ${
                  lit
                    ? "border-accent/60 bg-accent-soft/40 shadow-sm"
                    : "border-dashed border-line bg-surface hover:border-line-strong"
                }`}
              >
                <div className="mb-1 flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span
                      className={`grid h-6 w-6 shrink-0 place-items-center rounded-md bg-gradient-to-br text-[11px] font-bold ${
                        lit ? productPalette(product) : "from-zinc-200 to-zinc-300 text-zinc-700 dark:from-zinc-700 dark:to-zinc-800 dark:text-zinc-200"
                      }`}
                      aria-hidden="true"
                    >
                      {productInitial(product)}
                    </span>
                    <h3 className="truncate text-ui-body font-semibold text-ink">{product}</h3>
                  </div>
                  <span className="shrink-0 rounded-full bg-surface-2 px-1.5 py-0.5 text-[11px] font-medium text-ink-3">
                    {lit ? `已点亮 ${litCount}/${activities.length}` : activities.length > 1 ? `×${activities.length}` : "未收"}
                  </span>
                </div>
                <ul className="space-y-1">
                  {activities.map((o) => (
                    <li key={o.id} className="border-t border-line/60 pt-1 first:border-t-0 first:pt-0">
                      <a
                        className="block min-h-11 py-1 text-ui-caption-lg text-ink-3 hover:text-accent hover:underline"
                        href={"#offer-" + encodeURIComponent(o.id)}
                        onClick={() => onSelectOffer?.(o.id)}
                      >
                        <span className="block break-words text-ink-2">{o.headline}</span>
                        <span className="font-semibold text-accent">{o.valueLabel}</span>
                      </a>
                      <div className="flex flex-wrap items-center gap-x-3">
                        <ExternalLink href={o.url}>
                          {o.available === true ? t("查看官方额度说明", "Official quota details") : t("去领取", "Visit offer")}
                          <span className="sr-only"> · {o.headline}</span>
                        </ExternalLink>
                        <ToggleChip on={claimed(o.id)} onToggle={() => onToggle(o)}>
                          {claimed(o.id) ? t("撤销标记", "Undo claim mark") : t("标记已领", "Mark as claimed")}
                          <span className="sr-only"> · {o.headline}</span>
                        </ToggleChip>
                      </div>
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </section>
  );
}
