import { useRef, useState } from "react";
import type { FeedItemSummary } from "@aihot/contracts/site";
import { useT } from "../../lib/i18n";
import { Lightbox } from "../../components/ui/Lightbox";
import codeImg from "./post-images/code.jpg";
import hardwareImg from "./post-images/hardware.jpg";
import serverImg from "./post-images/server.jpg";

type Post = Pick<FeedItemSummary, "id" | "title" | "tags" | "category" | "summary" | "newsPicture"> & {
  x?: Pick<NonNullable<FeedItemSummary["x"]>, "media"> | null;
};

interface BrandCard {
  label: string;
  bg: string;
  re: RegExp;
}

// 31 家主流 AI 公司与产品品牌色卡，无原图且搜索配图不可用时零网络请求兜底
const BRAND_CARDS: BrandCard[] = [
  { label: "OpenAI", bg: "#10a37f", re: /\b(?:openai|chatgpt|gpt-[3456]|sora|codex)\b/i },
  { label: "Anthropic", bg: "#d97757", re: /\b(?:anthropic|claude)\b/i },
  { label: "Google", bg: "#1a73e8", re: /\b(?:google|gemini|deepmind|nano\s*banana)\b/i },
  { label: "Meta", bg: "#0668e1", re: /\b(?:meta|llama|muse)\b/i },
  { label: "DeepSeek", bg: "#4d6bfe", re: /\bdeepseek\b|深度求索/i },
  { label: "Qwen", bg: "#615ced", re: /\bqwen\b|通义千问|千问/i },
  { label: "NVIDIA", bg: "#76b900", re: /\bnvidia\b|英伟达/i },
  { label: "xAI", bg: "#18181b", re: /\b(?:xai|grok)\b/i },
  { label: "Hugging Face", bg: "#d97706", re: /hugging\s*face/i },
  { label: "智谱 GLM", bg: "#2563eb", re: /智谱|\b(?:zhipu|glm|z\.ai)\b/i },
  { label: "Kimi", bg: "#1e293b", re: /\bkimi\b|月之暗面/i },
  { label: "MiniMax", bg: "#e11d48", re: /\bminimax\b|海螺/i },
  { label: "字节跳动", bg: "#0f766e", re: /字节|豆包|\b(?:bytedance|seed|trae)\b/i },
  { label: "阿里巴巴", bg: "#ff6a00", re: /阿里|\balibaba\b/i },
  { label: "腾讯混元", bg: "#0052d9", re: /腾讯|混元|\bhunyuan\b/i },
  { label: "百度", bg: "#2932e1", re: /百度|文心|\bbaidu\b/i },
  { label: "小米", bg: "#ff6900", re: /小米|\b(?:xiaomi|mimo|mimimo)\b/i },
  { label: "Microsoft", bg: "#0078d4", re: /\b(?:microsoft|azure|copilot)\b|微软/i },
  { label: "Apple", bg: "#374151", re: /\b(?:apple|siri)\b|苹果/i },
  { label: "Amazon", bg: "#ff9900", re: /\b(?:amazon|aws|bedrock)\b|亚马逊/i },
  { label: "AMD", bg: "#ed1c24", re: /\bamd\b/i },
  { label: "Midjourney", bg: "#312e81", re: /\bmidjourney\b/i },
  { label: "Perplexity", bg: "#0e7490", re: /\bperplexity\b/i },
  { label: "Cursor", bg: "#0f172a", re: /\bcursor\b/i },
  { label: "Mistral", bg: "#ea580c", re: /\bmistral\b/i },
  { label: "Stability AI", bg: "#6d28d9", re: /\bstability\b/i },
  { label: "Runway", bg: "#059669", re: /\brunway\b/i },
  { label: "Suno", bg: "#7c3aed", re: /\bsuno\b/i },
  { label: "ElevenLabs", bg: "#334155", re: /\belevenlabs\b/i },
  { label: "Ollama", bg: "#1f2937", re: /\bollama\b/i },
  { label: "蚂蚁集团", bg: "#1677ff", re: /蚂蚁|百灵|\bant\s*group\b/i },
];

function matchBrandCard(post: Post): BrandCard | null {
  const haystack = [post.title, ...post.tags].join(" ");
  return BRAND_CARDS.find((b) => b.re.test(haystack)) ?? null;
}

export function topicImage(post: Post) {
  return "/api/site/items/" + encodeURIComponent(post.id) + "/picture";
}

function staticFallback(post: Post) {
  const terms = [post.title, post.category, ...post.tags, post.summary].join(" ");
  if (/芯片|显卡|硬件|半导体|机器人|电路|chip|hardware|robot|gpu/i.test(terms)) return hardwareImg;
  if (/编程|代码|开源|开发|教程|软件|智能体|coding|github|software|agent|sdk|tutorial/i.test(terms)) return codeImg;
  return serverImg;
}

export function PostPicture({ post, detail = false, original }: { post: Post; detail?: boolean; original?: string }) {
  const t = useT();
  const [failed, setFailed] = useState<string[]>([]);
  const [open, setOpen] = useState<number | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const media = post.x?.media ?? [];
  const preferHosted = !!post.newsPicture?.hosted && !!post.newsPicture.cover && !failed.includes(post.newsPicture.cover);
  const photo = preferHosted ? undefined : media.find(m => m.kind === "image" && !failed.includes(m.url));
  const video = media.find(m => m.kind === "video" && !failed.includes(m.poster ?? m.url));
  const cover = post.newsPicture?.cover;
  const src = photo?.url ?? (cover && !failed.includes(cover) ? cover : null) ?? video?.poster ?? video?.url;
  const illustration = topicImage(post);
  const searchUrl = illustration;
  const searchFailed = !src && failed.includes(searchUrl);
  const brandCard = searchFailed ? matchBrandCard(post) : null;
  const logo = searchFailed && !brandCard && post.newsPicture?.logo && !failed.includes(post.newsPicture.logo) ? post.newsPicture.logo : null;
  const fallback = searchFailed && !brandCard && !logo ? staticFallback(post) : null;
  function retry() {
    const failedUrl = logo ?? src ?? searchUrl;
    setFailed(prev => prev.includes(failedUrl) ? prev : [...prev, failedUrl]);
  }
  if (brandCard) {
    return (
      <figure
        data-post-picture=""
        style={{ background: `linear-gradient(135deg, ${brandCard.bg}, #0f172a)` }}
        className={detail ? "mx-auto my-5 flex h-44 max-w-md items-center justify-center rounded-tile px-6 text-white" : "relative float-right ml-3 mt-2 flex h-20 w-28 items-center justify-center overflow-hidden rounded-control px-2 text-center text-white"}
      >
        <span className={detail ? "text-ui-title-3 font-bold tracking-tight" : "text-ui-caption-lg font-bold leading-tight tracking-tight"}>
          {brandCard.label}
        </span>
      </figure>
    );
  }
  const alt = src ? photo?.alt || t("原帖配图", "Post image") : logo ? t("来源图标", "Publisher icon") : t("主题配图", "Illustrative photo");
  if (logo) {
    return (
      <figure data-post-picture="" className={detail ? "my-5 flex justify-center" : "relative float-right ml-3 mt-2 flex h-20 w-28 items-center justify-center overflow-hidden rounded-control bg-bg-sunk"}>
        <img key={logo} src={logo} alt={alt} loading={detail ? "eager" : "lazy"} decoding="async" onError={retry}
          ref={el => { if (el?.complete && el.currentSrc && !el.naturalWidth) retry(); }}
          className={detail ? "size-16 rounded-control object-contain" : "size-10 rounded-control object-contain"} />
      </figure>
    );
  }
  const shown = fallback ?? src ?? searchUrl;
  const image = <img key={shown} src={shown} alt={alt}
    loading={detail ? "eager" : "lazy"} decoding="async" onError={fallback ? undefined : retry}
    ref={fallback ? undefined : el => { if (el?.complete && el.currentSrc && !el.naturalWidth) retry(); }}
    className={detail ? "mx-auto max-h-80 max-w-full rounded-tile object-contain" : "size-full object-cover"} />;
  const href = src && (photo?.fullUrl ?? (video && src === (video.poster ?? video.url) ? original : src));
  return <figure data-post-picture="" className={detail ? "my-5 text-center" : "relative float-right ml-3 mt-2 h-20 w-28 overflow-hidden rounded-control"}>
    {photo ? <button ref={trigger} type="button" className={detail ? "max-w-full" : "relative z-10 size-full"} aria-label={t("查看图片", "View image")} onClick={() => setOpen(0)}>{image}</button>
      : detail && href ? <a href={href} target="_blank" rel="noopener noreferrer">{image}</a> : image}
    {photo && open !== null && <Lightbox images={[{src: photo.fullUrl ?? photo.url, alt}]} index={open} onIndex={setOpen} onClose={() => setOpen(null)} origin={() => trigger.current} />}
    {!src && <figcaption className={detail ? "mt-1 text-ui-caption text-ink-4" : "absolute bottom-0 right-0 bg-black/65 px-1 text-[10px] text-white"}>{alt}</figcaption>}
  </figure>;
}
