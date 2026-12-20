// Small site-wide facts for the web shell (e.g. the changelog red-dot anchor).
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import type { ChangelogResponse, SiteMeta } from "@aihot/contracts/site";
import { REPO_ROOT } from "../config.ts";

let changelogCache: { stamp: string; data: ChangelogResponse } | undefined;

/** Changelog is published as a data file of the site (site/changelog.json), newest first. */
export function loadChangelog(): ChangelogResponse {
  const file = path.join(REPO_ROOT, "site/changelog.json");
  const stat = statSync(file, { bigint: true });
  const stamp = [stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join(":");
  if (changelogCache?.stamp !== stamp) {
    changelogCache = { stamp, data: JSON.parse(readFileSync(file, "utf8")) as ChangelogResponse };
  }
  return changelogCache.data;
}

export function siteMeta(): SiteMeta {
  return { changelogVersion: loadChangelog().latestVersion };
}
