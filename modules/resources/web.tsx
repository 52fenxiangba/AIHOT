import type { WebModule } from "@aihot/web/modules";
import { IconBolt, IconCalendar, IconChart, IconCode, IconDownload, IconGithub, IconGrid } from "@aihot/web/components/icons";
import { RESOURCE_PAGES } from "./module.ts";

const icons = { "release-watch": IconGithub, "resource-watch": IconGrid, "event-plan": IconCalendar, "api-budget": IconChart, "project-insights": IconChart, "resource-search": IconGrid, "release-calendar": IconCalendar, tools: IconGrid, projects: IconGithub, leaderboard: IconChart, "codex-reset": IconBolt, events: IconCalendar, downloads: IconDownload, skills: IconCode, monitor: IconBolt };
const links = RESOURCE_PAGES.map(({ path, title }) => ({ to: `/${path}`, label: title, icon: icons[path] }));

export const resourcesWeb: WebModule = {
  name: "resources",
  sidebar: { section: "工具与开源", items: links.filter(l => ["/resource-search","/resource-watch","/tools","/projects","/project-insights","/release-calendar","/release-watch","/skills"].includes(l.to)),
    groups: [
      { section: "模型", items: links.filter(l => ["/leaderboard","/codex-reset","/api-budget","/downloads"].includes(l.to)) },
      { section: "活动与福利", items: links.filter(l => ["/events","/event-plan","/monitor"].includes(l.to)) },
    ] },
  tools: links.map(({ icon: Icon, ...link }) => ({ ...link, icon: <Icon size={20} /> })),
};
