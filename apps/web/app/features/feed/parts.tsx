// Small building blocks shared by feed items, detail pages and lists.
import { useRef, useState } from "react";
import type { FeedItemSummary, MediaView } from "@aihot/contracts/site";
import { IconBookmark, IconImage, IconPlay } from "../../components/icons";
import { SourceAvatar } from "../../components/ui/SourceAvatar";
import { Lightbox } from "../../components/ui/Lightbox";
import { Picture } from "../../components/ui/Picture";
import { toggleStar, useIsStarred } from "../../lib/local-state";
import { useT } from "../../lib/i18n";

/** The source's name, or, for X, avatar + display name + @handle. */
/** The text colour of a report: grey once this browser has opened it, so the unread ones stand out. */
export const readTone = (read: boolean, unread: string) => (read ? "text-ink-4" : unread);

/** The source name and, for X posts, a platform badge and any available author details. */
export function SourceLine({ item, className = "" }: { item: Pick<FeedItemSummary, "source" | "x" | "channel">; className?: string }) {
  if (item.channel !== "x") {
    return <span className={`min-w-0 truncate ${className}`}>{item.source.name}</span>;
  }

  const author = item.x;
  return (
    <span className={`flex min-w-0 items-center gap-1.5 ${className}`}>
      <span aria-label="X (Twitter)" className="inline-grid h-4 min-w-4 shrink-0 place-items-center rounded border border-current px-0.5 text-[10px] font-semibold leading-none">X</span>
      {author && <SourceAvatar name={author.authorName} avatarUrl={author.avatarUrl} avatarSrcSet={author.avatarSrcSet} size={16} />}
      <span className="truncate text-ink-3">{author?.authorName ?? item.source.name}</span>
      {author && <span className="hidden shrink-0 text-ink-4 min-[400px]:inline">@{author.handle}</span>}
    </span>
  );
}

/** Up to four media thumbnails, kept small in lists (the detail page shows them larger). Videos are stills. */
export function MediaThumbs({ media, className = "" }: { media: MediaView[]; className?: string }) {
  const t = useT();
  const [index, setIndex] = useState<number | null>(null);
  const [failedPreviews, setFailedPreviews] = useState(() => new Set<string>());
  const row = useRef<HTMLDivElement>(null);
  const imageItems = media.filter((m) => m.kind === "image");
  const images = imageItems.map((m) => ({ src: m.fullUrl ?? m.url, alt: m.alt }));
  const shown = media.slice(0, 4);
  if (shown.length === 0) return null;
  return (
    <>
    <div ref={row} className={`flex items-start gap-1.5 overflow-hidden ${className}`}>
      {shown.map((m, i) => {
        const Wrapper = m.kind === "image" ? "button" : "span";
        const imageIndex = m.kind === "image" ? imageItems.indexOf(m) : -1;
        const previewSrc = m.poster ?? m.url;
        const previewKey = JSON.stringify([previewSrc, m.srcSet]);
        const failed = failedPreviews.has(previewKey);
        const markFailed = () => setFailedPreviews((current) => current.has(previewKey) ? current : new Set(current).add(previewKey));
        return (
        <Wrapper key={`${m.url}#${i}`} {...(m.kind === "image" ? { type: "button" as const, "aria-label": t(`查看图片${m.alt ? `：${m.alt}` : ""}`, `View image${m.alt ? `: ${m.alt}` : ""}`), onClick: (e: React.MouseEvent) => { e.preventDefault(); e.stopPropagation(); setIndex(imageIndex); } } : {})} className={`relative aspect-[16/10] min-w-0 overflow-hidden rounded-control border border-line-soft bg-bg-sunk ${m.kind === "image" ? "z-10 cursor-zoom-in" : ""} ${shown.length === 1 ? "w-[240px]" : "w-[112px]"}`}>
          {failed ? (
            <span className="absolute inset-0 flex flex-col items-center justify-center text-center text-ui-caption text-ink-3">
              <IconImage size={20} aria-hidden="true" />
              {t("预览加载失败", "Preview unavailable")}
            </span>
          ) : (
            <Picture src={previewSrc} srcSet={m.srcSet} sizes={shown.length === 1 ? "240px" : "112px"} width={m.width ?? undefined} height={m.height ?? undefined} alt={m.alt ?? ""} loading="lazy" decoding="async" onError={markFailed}
              ref={img => { if (img?.complete && img.currentSrc && !img.naturalWidth) markFailed(); }}
              className="absolute inset-0 h-full w-full object-cover" />
          )}
          {m.kind === "video" && !failed && (
            <span className="absolute inset-0 grid place-items-center" aria-hidden="true">
              <span className="grid size-8 place-items-center rounded-full bg-black/55 text-white">
                <IconPlay size={12} className="ml-px" />
              </span>
            </span>
          )}
        </Wrapper>
      ); })}
    </div>
    <Lightbox images={images} index={index} onIndex={setIndex} onClose={() => setIndex(null)} origin={(i) => row.current?.querySelectorAll("button")[i]} />
    </>
  );
}

type Starrable = Pick<FeedItemSummary, "id" | "title" | "summary" | "source" | "publishedAt" | "score" | "selected">;

/** Whether an item is in this browser's 收藏, a toggle, and a counter that bumps when it is added. */
export function useStar(item: Starrable) {
  const on = useIsStarred(item.id);
  const [pulse, setPulse] = useState(0);
  const toggle = () => {
    const added = toggleStar({
      id: item.id, title: item.title, summary: item.summary, sourceName: item.source.name,
      publishedAt: item.publishedAt, score: item.score, aiSelected: item.selected,
    });
    if (added) setPulse((p) => p + 1);
  };
  return { on, toggle, pulse };
}

/** Bookmark toggle kept in this browser (收藏): 26px, or sized by `className`. */
export function StarButton({ item, className = "size-[26px]" }: { item: Starrable; className?: string }) {
  const { on, toggle, pulse } = useStar(item);
  const t = useT();
  const label = on ? t("取消收藏", "Remove from Saved") : t("收藏", "Save");
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        toggle();
      }}
      className={`relative z-10 inline-flex shrink-0 items-center justify-center rounded-control press ${on ? "text-accent" : "text-ink-4 hover:bg-bg-sunk hover:text-ink-2"} ${className}`}
    >
      <span key={pulse} className={`flex ${pulse ? "anim-bump" : ""}`}>
        <IconBookmark size={16} filled={on} />
      </span>
    </button>
  );
}
