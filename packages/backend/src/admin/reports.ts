import type { AdminReports, BeforeJson } from "@aihot/contracts/admin";
import { isReportKey, isReportKind, type ReportKind } from "@aihot/contracts/reports";
import { audit } from "../audit.ts";
import { sql } from "../db.ts";
import { enqueue, QUEUES } from "../jobs/queue.ts";
import { dueDaily, dueMonthly, dueWeekly } from "../reports/compose.ts";

const due = { daily: dueDaily, weekly: dueWeekly, monthly: dueMonthly };
const PAGE_SIZE = 30;
const bad = (message: string) => Object.assign(new Error(message), { statusCode: 400 });

export function requireReportKind(kind: string): ReportKind {
  if (!isReportKind(kind)) throw bad("请选择日报、周报或月报");
  return kind;
}

export async function reportsOverview(kind: ReportKind, page: number, issue?: string): Promise<BeforeJson<AdminReports>> {
  if (issue && !isReportKey(kind, issue)) throw bad("期刊编号格式不正确");
  const [issues, revisions] = await Promise.all([
    sql<BeforeJson<AdminReports["issues"]>>`
      SELECT key, issue_number AS "issueNumber", revision, generated_at AS "generatedAt"
      FROM reports WHERE kind = ${kind} ORDER BY key DESC
      LIMIT ${PAGE_SIZE + 1} OFFSET ${(page - 1) * PAGE_SIZE}`,
    issue ? sql<BeforeJson<NonNullable<AdminReports["history"]>["revisions"]>>`
      SELECT v.revision, v.generated_at AS "generatedAt", v.reason
      FROM reports r JOIN report_revisions v ON v.report_id = r.id
      WHERE r.kind = ${kind} AND r.key = ${issue}
      ORDER BY v.revision DESC` : [],
  ]);
  return { kind, page, issues: issues.slice(0, PAGE_SIZE), hasMore: issues.length > PAGE_SIZE, history: issue ? { key: issue, revisions } : null };
}

export async function reportRevision(kind: ReportKind, key: string, revision: number) {
  if (!isReportKey(kind, key) || !Number.isSafeInteger(revision) || revision < 1) throw bad("期刊或版本编号不正确");
  const [row] = await sql`
    SELECT r.kind, r.key, v.revision, v.generated_at AS "generatedAt", v.reason, v.content
    FROM reports r JOIN report_revisions v ON v.report_id = r.id
    WHERE r.kind = ${kind} AND r.key = ${key} AND v.revision = ${revision}`;
  return row ?? null;
}

export async function requestReportRegeneration(kind: ReportKind, key: unknown, reason: unknown, actor: string) {
  if (typeof key !== "string" || !isReportKey(kind, key)) throw bad("期刊编号格式不正确");
  if (key > due[kind]()) throw bad("这期期刊还未到出刊时间");
  if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 300) throw bad("请填写 1 至 300 字的操作原因");
  return sql.begin(async (tx) => {
    const jobId = await enqueue(QUEUES.regenerateReport, { kind, key, reason: reason.trim() }, { singletonKey: `${kind}:${key}` }, tx);
    if (!jobId) return { jobId: null };
    await audit(actor, "reports.regenerate.request", `report:${kind}:${key}`, reason.trim(), null, { jobId }, { db: tx });
    return { jobId };
  });
}
