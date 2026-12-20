// Share poster: the server-rendered poster (with a QR code to the article), to save or hand to the
// system share sheet. Loaded on demand from the article page; a bottom sheet on phones, centred above.
import { useEffect, useState } from "react";
import { SITE } from "@aihot/site";
import { Sheet } from "../../components/ui/Sheet";
import { IconDownload, IconShare } from "../../components/icons";
import { ogPath, useLocale, useT } from "../../lib/i18n";
import { inWeChat } from "./ReaderTools";

const formats = {
  portrait: { zh: "竖版海报", en: "Portrait", size: "1080×1440", layout: "aspect-[3/4] max-w-[min(360px,calc((88dvh-250px)*0.75))]" },
  square: { zh: "方形卡片", en: "Square", size: "800×800", layout: "aspect-square max-w-[min(360px,calc(88dvh-250px))]" },
  wide: { zh: "横版卡片", en: "Landscape", size: "1200×630", layout: "aspect-[1200/630] max-w-[min(460px,calc((88dvh-250px)*1.9))]" },
} as const;
type Format = keyof typeof formats;

export default function PosterSheet({ id, title, open, onClose }: { id: string; title: string; open: boolean; onClose: () => void }) {
  const [format, setFormat] = useState<Format>("portrait");
  const t = useT();
  const path = format === "portrait" ? `/og/posters/${id}.png` : `/og/items/${id}${format === "square" ? "-square" : ""}.png`;
  const src = ogPath(path, useLocale());
  return (
    <Sheet open={open} onClose={onClose} title={t("分享海报", "Share as image")} centered>
      <div role="group" aria-label={t("图片尺寸", "Image format")} className="mb-3 flex flex-wrap justify-center gap-1">
        {(Object.keys(formats) as Format[]).map(key => (
          <button key={key} type="button" aria-pressed={format === key} onClick={() => setFormat(key)}
            className="min-h-11 rounded-full px-3 text-ui-label text-ink-3 aria-pressed:bg-accent aria-pressed:text-accent-contrast">
            {t(formats[key].zh, formats[key].en)}
          </button>
        ))}
      </div>
      {open && <Preview key={src} src={src} title={title} format={format}
        filename={`${SITE.mcpPrefix}-${id}${format === "portrait" ? "" : "-" + format}.png`} />}
    </Sheet>
  );
}

function Preview({ src, title, filename, format }: { src: string; title: string; filename: string; format: Format }) {
  const t = useT();
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [canShareFile, setCanShareFile] = useState(false);
  // Saving and sharing wait for the poster: before it shows they would hand over a broken file.
  const ready = loaded && !failed;
  // WeChat cannot save downloads; there the image is long-pressed.
  const wechat = inWeChat();

  useEffect(() => {
    try {
      setCanShareFile(!!navigator.canShare?.({ files: [new File([], "p.png", { type: "image/png" })] }));
    } catch {
      setCanShareFile(false);
    }
  }, []);

  async function share() {
    try {
      const res = await fetch(src);
      if (!res.ok || !res.headers.get("content-type")?.startsWith("image/png")) { setFailed(true); return; }
      await navigator.share({ files: [new File([await res.blob()], filename, { type: "image/png" })], title });
    } catch {
      // cancelled or unsupported: saving stays available
    }
  }

  return (
      <div className="flex flex-col items-center px-5 sm:px-7">
        <div className={`relative w-full overflow-hidden rounded-card border border-line bg-bg-sunk ${formats[format].layout}`}>
          {!loaded && !failed && <div className="skeleton absolute inset-0 rounded-none" />}
          {failed ? (
            <p className="absolute inset-0 grid place-items-center px-6 text-center text-ui-label text-ink-3">{t("海报生成失败，请稍后再试。", "Couldn't create the image. Please try again later.")}</p>
          ) : (
            <img
              src={src}
              alt={t(`${title} · 分享海报`, `${title} · share image`)}
              className={`size-full object-contain transition-[opacity,scale] duration-(--dur-move) ${loaded ? "scale-100 opacity-100" : "scale-[0.985] opacity-0"}`}
              onLoad={() => setLoaded(true)}
              onError={() => setFailed(true)}
            />
          )}
        </div>
        <p className="mt-3 text-ui-caption-lg text-ink-3">
          {formats[format].size} ·{" "}
          {wechat ? t("长按图片保存或分享", "Long-press the image to save or share it.") : t("长按或右键图片可复制", "Long-press or right-click the image to copy it.")}
        </p>
        {(!wechat || canShareFile) && (
          <div className="mt-3 flex w-full max-w-[360px] gap-2">
            {!wechat && (
              <a
                href={ready ? src : undefined}
                download={filename}
                aria-disabled={ready ? undefined : true}
                className="press inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full bg-accent text-ui-body-sm font-medium text-accent-contrast hover:bg-accent-ink aria-disabled:pointer-events-none aria-disabled:opacity-40 lg:h-10 touch:h-11 sm:text-ui-label-lg"
              >
                <IconDownload size={15} />{t(" 保存图片", " Save image")}
              </a>
            )}
            {canShareFile && (
              <button type="button" onClick={share} disabled={!ready} className="press inline-flex h-11 flex-1 items-center justify-center gap-1.5 rounded-full border border-line-strong bg-surface text-ui-body-sm font-medium text-ink hover:border-ink-4 disabled:pointer-events-none disabled:opacity-40 lg:h-10 touch:h-11 sm:text-ui-label-lg">
                <IconShare size={15} />{t(" 分享", " Share")}
              </button>
            )}
          </div>
        )}
      </div>
  );
}
