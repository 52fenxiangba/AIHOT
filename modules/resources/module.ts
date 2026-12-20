import { defineModule } from "@aihot/contracts/modules";

export const RESOURCE_PAGES = [
  { path: "resource-search", title: "AI 资源搜索" },
  { path: "resource-watch", title: "资源关键词追踪" },
  { path: "tools", title: "AI 工具库" },
  { path: "projects", title: "项目导航" },
  { path: "project-insights", title: "开源生态观察" },
  { path: "release-watch", title: "开源版本追踪" },
  { path: "release-calendar", title: "开源发布日历" },
  { path: "api-budget", title: "API 成本规划" },
  { path: "leaderboard", title: "模型榜" },
  { path: "codex-reset", title: "重置监控" },
  { path: "events", title: "AI 活动日历" },
  { path: "event-plan", title: "参会计划" },
  { path: "downloads", title: "模型下载" },
  { path: "skills", title: "Skill 精选" },
  { path: "monitor", title: "福利雷达" },
] as const;

export const resources = defineModule({
  name: "resources",
  pages: [
    ...RESOURCE_PAGES.map(({ path }) => ({ path, id: `resources-${path}`, file: `web/${path}.tsx` })),
    { path: "skills/github", id: "resources-skills-github", file: "web/skills.tsx" },
    { path: "projects/:slug", id: "resources-project-detail", file: "web/project-detail.tsx" },
    { path: "release-calendar/rss", id: "resources-release-feed", file: "web/release-feed.ts" },
    { path: "release-calendar/export", id: "resources-release-export", file: "web/release-export.ts" },
    { path: "leaderboard/epoch/:slug", id: "resources-epoch-model", file: "web/epoch-detail.tsx" },
    { path: "leaderboard/:slug", id: "resources-model-detail", file: "web/model-detail.tsx" },
    { path: "leaderboard/sources", id: "resources-evaluation-sources", file: "web/model-method.tsx" },
    { path: "leaderboard/rules", id: "resources-evaluation-rules", file: "web/model-method.tsx" },
    { path: "leaderboard/prices", id: "resources-model-prices", file: "web/model-prices.tsx" },
    { path: "antigravity-reset", id: "resources-antigravity-reset", file: "web/codex-reset.tsx" },
    { path: "claude-reset", id: "resources-claude-reset", file: "web/codex-reset.tsx" },
    { path: "grok-bot-reset", id: "resources-grok-bot-reset", file: "web/codex-reset.tsx" },
    { path: "free-tokens", id: "resources-free-tokens", file: "web/monitor.tsx" },
  ],
});
