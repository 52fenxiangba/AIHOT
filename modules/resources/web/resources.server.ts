import { RESET_TARGETS, resetDeadline } from "@aihot/contracts/quota-post";
import { beijingDate } from "@aihot/contracts/time";
import { apiGet } from "@aihot/web/lib/api.server";
import { purpose } from "./purpose.ts";
import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import type { PriceQuote } from "./catalog.ts";
import priceSeed from "../data/prices.json";
import downloads from "../data/downloads.json";
import events from "../data/events.json";
import tools from "../data/tools.json";
import skills from "../data/skills.json";
import monitor from "../data/monitor.json";
import projects from "../data/projects.json";
import rankings from "../data/leaderboard.json";
import models from "../data/model-details.json";
import methods from "../data/model-evaluations.json";

type Quota = {
  id: string;
  product: string;
  group: string;
  headline: string;
  valueLabel: string;
  valueDetail?: string;
  howTo?: string;
  modelsSummary?: string;
  validity?: string;
  terms: string[];
  url: string;
  available: boolean;
  models: string[];
  verifyDate: string;
  api: boolean;
  expiresOn: string | null;
};
type EpochModel = { slug: string; name: string; vendor: string; country?: string; released: string; openWeights: boolean; score: number; low: number | null; high: number | null; rank: number; results: Array<{ benchmark: string; version: string; value: number; source: string }> };
type PaperDeadline = { id: string; at: string | null; url: string; checked: string };
type AnnouncementPost = { id: string; author: string; publishedAt: string; stage?: string; text: string; originalText?: string; url: string };
type Announcement = {
  id: string | number;
  targetId: string;
  author?: string;
  kind: string;
  status: string;
  announcedAt: string;
  effectiveAt: string | null;
  expectedAt: string | null;
  scheduleLabel?: string | null;
  scope?: string;
  title?: string;
  sourceUrl: string;
  original?: string;
  translation?: string;
  lang?: string;
  posts?: AnnouncementPost[];
};
type ResetOutage = { postId: string; author: string; publishedAt: string; text: string; originalText?: string; url: string } | null;
type ResetHealth = { status?: string; lastAttemptAt?: string; lastCollectedAt?: string; lastVerifiedAt?: string } | null;
type ResetActivity = { id: string; author: string; publishedAt: string; text: string; originalText?: string; url: string } | null;
const prices: { sources: Partial<Record<"deepseek" | "openrouter", { items: PriceQuote[]; checkedAt: string }>> } = priceSeed;
const seed = {
  prices,
  announcements: {
    events: [] as Announcement[],
    checked: {} as Record<string, string>,
    xCheckedAt: null as string | null,
    openCheckedAt: null as string | null,
    outages: {} as Record<string, ResetOutage>,
    monitors: {} as Record<string, ResetHealth>,
    latestActivity: {} as Record<string, ResetActivity>,
  },
  deadlines: { items: [] as PaperDeadline[] },
  epoch: { items: [] as EpochModel[], count: 0, importedAt: "" },
  quotas: { offers: [] as Quota[] },
  downloads,
  events,
  tools,
  skills,
  monitor,
  projects,
  leaderboard: { ...rankings, models, methods },
};

type WithDirectRows<T extends { items: unknown[] }> = Omit<T, "items"> & { items: Array<T["items"][number] & { direct?: boolean }> };
type SkillRepo = { description?:string; zh?:string; id: number; repo: string; stars: number; created: string };
type MonitorOffer = Omit<Quota, "available" | "models"> & { available?: boolean; models?: string[] };
type Catalogs = Omit<typeof seed, "events" | "skills" | "tools" | "projects" | "downloads" | "monitor"> & {
  monitor: Omit<typeof monitor, "offers"> & { offers: MonitorOffer[] };
  events: Omit<typeof events, "items"> & { items: Array<(typeof events.items)[number] & { zh?:string; provider?: string; venueRegion?: string }> };
  skills: Omit<typeof skills, "items"> & {
    items: Array<(typeof skills.items)[number] & { description?:string; zh?:string; publisher?: string }>;
    board?: { date: string; rows: SkillRepo[]; growth: Array<SkillRepo & { gain: number }>; hasBaseline: boolean };
    newest?: { date: string; rows: SkillRepo[] };
  };
  projects: Omit<typeof projects, "items"> & { items: Array<WithDirectRows<typeof projects>["items"][number] & {
    zh?:string; description?: string | null; topics?: string[]; forks?: number | null; createdAt?: string | null;
    release?: { tag: string; published: string } | null;
    releaseHistory?: { tag: string; published: string }[];
  }> };
  downloads: Omit<WithDirectRows<typeof downloads>, "items"> & { items: Array<WithDirectRows<typeof downloads>["items"][number] & { revision?: string }> };
  tools: typeof tools & { notices?: Array<{ zh?:string; vendor: string; title: string; url: string; date: string }> };
};

const fileCache = new Map<string, { sig: string; data: unknown }>();

export async function readResource<K extends keyof typeof seed>(name: K): Promise<Catalogs[K]> {
  const dir = process.env.RESOURCE_CACHE_DIR;
  if (dir) {
    const files = ["prices", "announcements", "deadlines", "epoch", "quotas", "events", "skills", "tools", "projects", "downloads"].includes(name) ? [name + "-official.json", name + ".json"] : [name + ".json"];
    for (const file of files) {
      const fullPath = join(dir, file);
      try {
        const info = await stat(fullPath, { bigint: true });
        const sig = `${info.mtimeNs}:${info.size}:${info.ino}:${info.ctimeNs}`;
        const hit = fileCache.get(fullPath);
        if (hit && hit.sig === sig) return hit.data as Catalogs[K];
        const data = JSON.parse(await readFile(fullPath, "utf8"));
        delete data.translations;
        if (
          name === "monitor" &&
          ((typeof data.source === "string" && /hot\.foxnan\.com/i.test(data.source)) ||
            (typeof data.importedAt === "string" && data.importedAt < seed.monitor.importedAt))
        ) {
          continue;
        }
        if (info.size >= 32768n) {
          if (fileCache.size >= 64) fileCache.delete(fileCache.keys().next().value!);
          fileCache.set(fullPath, { sig, data });
        }
        return data;
      }
      catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") console.error("resource cache", name, String(error)); }
    }
  }
  return (seed as Catalogs)[name];
}

let skillPreview: { expires: number; data: ReturnType<typeof loadHomeSkills> } | undefined;

export function homeSkills() {
  if (!skillPreview || skillPreview.expires <= Date.now()) {
    skillPreview = { expires: Date.now() + 30_000, data: loadHomeSkills() };
  }
  return skillPreview.data;
}

async function loadHomeSkills() {
  const { board } = await readResource("skills");
  return board ? { date: board.date, rows: board.rows.slice(0, 5).map(r => ({ repo:r.repo, stars:r.stars, zh:purpose(r.repo,r.zh,r.description) })) } : null;
}

export interface SourceAccount {
  count: number;
  lastFetchedAt?: string | null;
  sourceCount?: number;
  enabledCount?: number;
  recent: Array<{ author?: string; announcedAt?: string; title: string; url: string }>;
  events: Array<{
    id: string;
    targetId: string;
    author?: string;
    kind: string;
    status: string;
    announcedAt: string;
    sourceUrl: string;
    title: string;
    original?: string;
  }>;
}

export async function loadResetMonitorData() {
  const [monitorCatalog, quotas, direct, sourceAccounts] = await Promise.all([
    readResource("monitor"),
    readResource("quotas"),
    readResource("announcements"),
    apiGet<Record<string, SourceAccount>>("/api/site/quota-sources").catch(() => null),
  ]);

  const validTargets = new Set(RESET_TARGETS.map((t) => t.id));
  const postKey = (url: string) => url.match(/^https:\/\/(?:x|twitter)\.com\/\w+\/status\/(\d+)/i)?.[1] ?? url;
  const merged = new Map<string, Announcement>();

  for (const event of [...(seed.monitor.events as Announcement[]), ...(monitorCatalog.events as Announcement[]), ...(direct.events as Announcement[])]) {
    if (!validTargets.has(event.targetId)) continue;
    const key = postKey(event.sourceUrl);
    const old = merged.get(key);
    merged.set(key, {
      ...(old ?? {}),
      ...event,
      translation: event.translation || old?.translation,
      original: event.original || old?.original,
      scope: event.scope || old?.scope,
      posts: event.posts?.length ? event.posts : old?.posts,
    });
  }

  for (const account of Object.values(sourceAccounts ?? {})) {
    for (const e of account.events) {
      if (!validTargets.has(e.targetId)) continue;
      const key = postKey(e.sourceUrl);
      if (!merged.has(key)) {
        merged.set(key, {
          ...e,
          effectiveAt: e.status === "effective" ? e.announcedAt : null,
          expectedAt: null,
          original: e.original ?? e.title,
        });
      }
    }
  }

  for (const event of merged.values()) {
    if (event.kind === "reset" && event.status === "announced" && !event.expectedAt) {
      event.expectedAt = resetDeadline(event.original ?? "", event.announcedAt);
    }
  }
  const confirmedDays = new Set([...merged.values()]
    .filter(e => e.kind === "reset" && e.status === "effective" && !String(e.id).startsWith("resetnow-"))
    .map(e => e.targetId + beijingDate(e.effectiveAt ?? e.announcedAt)));
  for (const [key, event] of merged) {
    if (String(event.id).startsWith("resetnow-") && confirmedDays.has(event.targetId + beijingDate(event.announcedAt))) {
      merged.delete(key);
    }
  }
  return {
    monitorCatalog,
    quotas,
    today: beijingDate(new Date()),
    resetData: {
      targets: RESET_TARGETS,
      events: [...merged.values()],
      lastCheckedAt: monitorCatalog.lastCheckedAt,
      checked: direct.checked ?? {},
      xCheckedAt: direct.xCheckedAt ?? null,
      openCheckedAt: direct.openCheckedAt ?? null,
      outages: direct.outages ?? {},
      monitors: direct.monitors ?? {},
      latestActivity: direct.latestActivity ?? {},
      sourceAccounts,
    },
  };
}
