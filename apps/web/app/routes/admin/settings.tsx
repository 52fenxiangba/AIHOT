import { ADMIN, SITE } from "@aihot/site";
import { useRef, useState } from "react";
import type { Route } from "./+types/settings";
import type { AdminSettings } from "@aihot/contracts/admin";
import { DEFAULT_RANKING_PANEL, DEFAULT_SIDE_PANEL, RANKING_TABS, SIDE_PANEL_MODES, type ContactImageSlot, type MakerProfile, type RankingPanelSettings, type RankingTab } from "@aihot/contracts/site";
import { adminGet } from "../../lib/admin.server";
import { useAdminAction } from "../../features/admin/action";
import { bj, num } from "../../features/admin/format";
import { AdminPage, Badge, Button, Card, DataTable, Field, Input, ReasonDialog, Select, Textarea } from "../../features/admin/ui";
import { toast } from "../../features/admin/toast";


type DomesticProxy = { enabled: boolean; address: string; username: string; hasPassword: boolean; domains: string[] };

function DomesticProxyForm({ initial }: { initial: DomesticProxy }) {
  const { run, pending } = useAdminAction();
  const node = initial.address ? new URL(initial.address) : null;
  return <form className="space-y-4" onSubmit={async event => {
    event.preventDefault();
    const form = event.currentTarget;
    const fields = new FormData(form);
    const payload = { ...Object.fromEntries(fields), enabled: fields.has("enabled") };
    if (await run("PUT", "/api/admin/settings/domestic-proxy", payload, {
      label: "domestic-proxy", success: "国内代理已保存，下次采集生效",
    })) {
      const password = form.elements.namedItem("password");
      if (password instanceof HTMLInputElement) password.value = "";
    }
  }}>
    <label className="flex items-center gap-2"><input type="checkbox" name="enabled" defaultChecked={initial.enabled} />启用国内代理</label>
    <div className="grid gap-3 sm:grid-cols-[1fr_2fr_1fr]">
      <Field label="协议"><Select name="protocol" defaultValue={node?.protocol.slice(0, -1) ?? "socks5"}>
        <option value="socks5">SOCKS5</option><option value="http">HTTP</option><option value="https">HTTPS</option>
      </Select></Field>
      <Field label="代理 IP"><Input name="host" required placeholder="代理服务器 IP" defaultValue={node?.hostname ?? ""} /></Field>
      <Field label="端口"><Input name="port" type="number" min={1} max={65535} required defaultValue={node?.port || (node?.protocol === "https:" ? 443 : node ? 80 : 1080)} /></Field>
    </div>
    <p className="text-ui-caption-lg text-ink-3">SOCKS5 请填写 IPv4 地址。使用宿主机 SSH 隧道时填写容器可达的网关地址。</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <Field label="账号（选填）"><Input name="username" autoComplete="off" defaultValue={initial.username} /></Field>
      <Field label="密码" hint="更换地址或账号时重填密码。清空账号并留空密码可取消认证。">
        <Input type="password" autoComplete="new-password" name="password" placeholder={initial.hasPassword ? "留空保留原密码" : "无需认证可留空"} />
      </Field>
    </div>
    <Field label="使用代理的域名" hint="启用后 .cn 自动走国内代理，其他国内域名每行一个，包含子域名。未匹配的采集请求优先直连。">
      <Textarea name="domains" defaultValue={initial.domains.join("\n")} />
    </Field>
    <Button type="submit" tone="primary" busy={!!pending}>保存国内代理</Button>
    <p className="text-ui-caption-lg text-ink-3">保存后到「信源」预览抓取，检查目标网站能否访问。</p>
  </form>;
}

export async function loader({ request }: Route.LoaderArgs) {
  const [proxy, settings, r2] = await Promise.all([adminGet<DomesticProxy>(request, "/api/admin/settings/domestic-proxy"), adminGet<AdminSettings>(request, "/api/admin/settings"), adminGet<{account:string;bucket:string;domain:string;configured:boolean}>(request,"/api/admin/settings/r2")]);
  return {...settings,r2,proxy};
}

export const meta: Route.MetaFunction = () => [{ title: `设置 · ${SITE.name} 后台` }];

function ContactImage({ slot, label, src }: { slot: ContactImageSlot; label: string; src: string | null }) {
  const { run, pending } = useAdminAction();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex items-center gap-4">
      {src ? <img src={src} alt={label} className="size-28 rounded-card bg-white object-contain p-1.5 ring-1 ring-line" /> : <div className="flex size-28 shrink-0 items-center justify-center rounded-card bg-surface text-sm text-ink-4 ring-1 ring-line">未设置</div>}
      <div>
        <div className="text-ui-body-sm font-medium text-ink">{label}</div>
        <div className="mt-0.5 break-all font-mono text-ui-caption-md text-ink-4">{src}</div>
        <input
          ref={input}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="hidden"
          onChange={async (e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (!file) return;
            if (file.size > 2 * 1024 * 1024) return toast("图片最大 2MB", "error");
            const image = await new Promise<string>((resolve, reject) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.onerror = reject;
              reader.readAsDataURL(file);
            });
            await run("POST", "/api/admin/settings/contact-qr", { slot, image }, { label: `qr-${slot}`, success: `${label}已更换，关于页 5 分钟内更新` });
          }}
        />
        <Button className="mt-2" size="sm" busy={pending === `qr-${slot}`} onClick={() => input.current?.click()}>更换图片</Button>
      </div>
    </div>
  );
}

function MakerProfileForm({ profile }: { profile: MakerProfile | null }) {
  const { run, pending } = useAdminAction();
  return (
    <form className="space-y-4" onSubmit={async (event) => {
      event.preventDefault();
      const payload = Object.fromEntries(new FormData(event.currentTarget));
      await run("PUT", "/api/admin/settings/maker-profile", payload, { label: "maker-profile", success: "作者资料已保存，关于页 5 分钟内更新" });
    }}>
      <Field label="作者名称" hint="填写后会在「关于」页显示作者资料。清空本表所有字段并保存，可恢复站点默认文案。">
        <Input name="name" maxLength={60} defaultValue={profile?.name ?? ""} />
      </Field>
      <Field label="作者介绍" hint="每行显示为一段。">
        <Textarea name="intro" maxLength={2000} defaultValue={profile?.intro ?? ""} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="公众号卡片标题"><Input name="wechatTitle" maxLength={60} defaultValue={profile?.wechatTitle ?? ""} /></Field>
        <Field label="公众号卡片说明"><Textarea name="wechatNote" maxLength={200} defaultValue={profile?.wechatNote ?? ""} /></Field>
        <Field label="微信群卡片标题"><Input name="groupTitle" maxLength={60} defaultValue={profile?.groupTitle ?? ""} /></Field>
        <Field label="微信群卡片说明"><Textarea name="groupNote" maxLength={200} defaultValue={profile?.groupNote ?? ""} /></Field>
      </div>
      <Button type="submit" tone="primary" busy={pending === "maker-profile"}>保存作者资料</Button>
    </form>
  );
}

function RankingPanelForm({ initial }: { initial: RankingPanelSettings }) {
  const { run, pending } = useAdminAction();
  const [tabs, setTabs] = useState(initial.tabs);
  const [defaultTab, setDefaultTab] = useState(initial.defaultTab);
  const side = initial.side ?? DEFAULT_SIDE_PANEL;
  function toggle(tab: RankingTab) {
    const next = RANKING_TABS.filter(t => t === tab ? !tabs.includes(t) : tabs.includes(t));
    setTabs(next);
    if (!next.includes(defaultTab) && next[0]) setDefaultTab(next[0]);
  }
  return (
    <form className="space-y-4" onSubmit={async e => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      await run("PUT", "/api/admin/settings/home-ranking-panel", {
        title: data.get("title"), limit: Number(data.get("limit")), tabs, defaultTab,
        side: { mode: data.get("sideMode"), title: data.get("sideTitle"), limit: Number(data.get("sideLimit")) },
      }, { label: "ranking-panel", success: "首页榜单设置已保存" });
    }}>
      <Field label="榜单标题"><Input name="title" aria-label="榜单标题" required maxLength={30} defaultValue={initial.title} /></Field>
      <Field label="每榜显示条数"><Input name="limit" aria-label="每榜显示条数" type="number" min={1} max={5} required defaultValue={initial.limit} /></Field>
      <fieldset><legend className="text-ui-label">显示的榜单（至少一项）</legend>
        <div className="mt-2 flex flex-wrap gap-3">{RANKING_TABS.map(tab => <label key={tab} className="flex items-center gap-1.5">
          <input type="checkbox" checked={tabs.includes(tab)} onChange={() => toggle(tab)} />{tab}
        </label>)}</div>
      </fieldset>
      <Field label="默认打开"><Select aria-label="默认打开" value={defaultTab} disabled={!tabs.length} onChange={e => setDefaultTab(e.target.value as RankingTab)}>
        {tabs.map(tab => <option key={tab}>{tab}</option>)}
      </Select></Field>
      <fieldset className="space-y-3 border-t border-line pt-3">
        <legend className="text-ui-label font-semibold">桌面首页右栏</legend>
        <Field label="右栏内容"><Select name="sideMode" aria-label="右栏内容" defaultValue={side.mode}>
          {SIDE_PANEL_MODES.map(mode => <option key={mode}>{mode}</option>)}
        </Select></Field>
        <Field label="右栏标题"><Input name="sideTitle" aria-label="右栏标题" maxLength={30} placeholder="留空使用栏目名称" defaultValue={side.title} /></Field>
        <Field label="右栏条数"><Input name="sideLimit" aria-label="右栏条数" type="number" min={1} max={5} required defaultValue={side.limit} /></Field>
      </fieldset>
      <Button type="submit" tone="primary" disabled={!tabs.length} busy={pending === "ranking-panel"}>保存首页榜单</Button>
    </form>
  );
}

function XSpend({ data }: { data: AdminSettings["xSpend"] }) {
  const { run, pending } = useAdminAction();
  const [limit,setLimit] = useState(data.cap?.toString() ?? "");
  const other = data.spent - data.authors.reduce((n,a) => n+a.usd,0);
  return <Card className="mt-5" title="X 采集费用 · SocialData">
    <div className="grid gap-4 sm:grid-cols-3">
      <div>今日估算 <strong>${data.spent.toFixed(4)}</strong></div>
      <div>风险预留 <strong>${data.held.toFixed(4)}</strong></div>
      <div>剩余预算 <strong>{data.cap === null ? "未设上限" : "$"+Math.max(0,data.cap-data.spent-data.held).toFixed(4)}</strong></div>
    </div>
    <form className="my-4 flex flex-wrap items-end gap-3" onSubmit={async e => {
      e.preventDefault();
      await run("PUT","/api/admin/settings/x-spend",{usd:limit === "" ? null : Number(limit)},{label:"x-spend",success:"X 每日预算已保存"});
    }}>
      <Field label="每日美元上限（北京时间零点重置）">
        <Input type="number" min="0" max="10000" step="0.0001" placeholder="留空不限，填 0 停止付费请求" value={limit} onChange={e=>setLimit(e.target.value)} />
      </Field>
      <Button type="submit" busy={pending==="x-spend"} tone="primary">保存预算</Button>
    </form>
    <p className="text-ui-caption text-ink-2">留空不限，填 0 暂停。搜索每页先预留 $0.01，空结果按可能收费预留。按返回作者计入重复帖，合并查询不重复分摊。超大响应可能超过预留，以服务商账单为准。</p>
    <details className="mt-3">
      <summary className="cursor-pointer">今日账号明细（{data.authors.length}） · 长文及未归属费用 ${Math.max(0,other).toFixed(4)}</summary>
      <div className="max-h-80 overflow-auto">
        <table className="w-full text-left text-ui-label"><thead><tr><th>账号</th><th>返回帖子</th><th>估算美元</th></tr></thead>
          <tbody>{data.authors.map(a=><tr key={a.name} className="border-t border-line"><td>{a.name}</td><td>{a.posts}</td><td>{a.usd.toFixed(4)}</td></tr>)}</tbody>
        </table>
      </div>
    </details>
  </Card>;
}

function BudgetRow({ b }: { b: AdminSettings["budgets"][number] }) {
  const { run, pending } = useAdminAction();
  const [v, setV] = useState({ perMinute: b.per_minute, perHour: b.per_hour, perDay: b.per_day });
  const [open, setOpen] = useState(false);
  const changed = v.perMinute !== b.per_minute || v.perHour !== b.per_hour || v.perDay !== b.per_day;
  return (
    <tr className="border-b border-line/70 last:border-0">
      <td className="px-3 py-2 font-mono text-ui-caption-lg">{b.service}</td>
      {(["perMinute", "perHour", "perDay"] as const).map((k) => (
        <td key={k} className="px-3 py-2">
          <Input type="number" min={0} className="!w-24 !py-1 text-right" value={v[k]} onChange={(e) => setV({ ...v, [k]: Number(e.target.value) })} />
        </td>
      ))}
      <td className="num px-3 py-2 text-right text-ink-3">{num(b.used_hour)} / {num(b.used_day)}</td>
      <td className="px-3 py-2 text-right">
        <Button size="sm" tone="primary" disabled={!changed} onClick={() => setOpen(true)}>保存</Button>
        <ReasonDialog
          open={open}
          title={`调整 ${b.service} 的请求上限`}
          description={`上限是付费请求的熔断：超过后请求暂停并按窗口重试。填 0 表示立即停用这个服务。${ADMIN?.budgetNote ?? ""}`}
          confirmLabel="保存"
          busy={pending === "budget"}
          onClose={() => setOpen(false)}
          onSubmit={async (reason) => (await run("PUT", `/api/admin/budgets/${encodeURIComponent(b.service)}`, { ...v, reason }, { label: "budget", success: "上限已更新" })) !== null}
        />
      </td>
    </tr>
  );
}

function TargetToggle({ t }: { t: AdminSettings["targets"][number] }) {
  const { run, pending } = useAdminAction();
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" tone={t.enabled ? "danger" : "primary"} onClick={() => setOpen(true)}>{t.enabled ? "停用" : "启用"}</Button>
      <ReasonDialog
        open={open}
        title={`${t.enabled ? "停用" : "启用"}：${t.note ?? t.key}`}
        description={t.enabled ? "停用后新的推送不再发往这个群。" : "启用时间会被记录：启用之前的内容不会补推。开发与彩排环境即使启用也不会真的发出。"}
        danger={t.enabled}
        confirmLabel={t.enabled ? "停用" : "启用"}
        busy={pending === "target"}
        onClose={() => setOpen(false)}
        onSubmit={async (reason) => (await run("POST", `/api/admin/notify-targets/${encodeURIComponent(t.key)}`, { enabled: !t.enabled, reason }, { label: "target", success: "已更新" })) !== null}
      />
    </>
  );
}

function FriendLinks({ initial }: { initial: NonNullable<AdminSettings["contact"]["friendLinks"]> }) {
  const { run, pending } = useAdminAction();
  const [links, setLinks] = useState(initial);
  return <form className="space-y-4" onSubmit={async event => {
    event.preventDefault();
    await run("PUT", "/api/admin/settings/friend-links", { links }, { label: "friend-links", success: "友情链接已保存" });
  }}>
    <fieldset disabled={!!pending} className="space-y-4">
      {links.map((link, i) => {
        function change(field: keyof typeof link, value: string) {
          setLinks(links.map((row, index) => index === i ? { ...row, [field]: value } : row));
        }
        return <div key={i} className="space-y-2 border-b border-line pb-4">
          <Field label="网站名称"><Input required maxLength={60} value={link.name} onChange={e => change("name", e.target.value)} /></Field>
          <Field label="网址"><Input type="url" placeholder="https://example.com" required maxLength={2048} value={link.url} onChange={e => change("url", e.target.value)} /></Field>
          <Field label="简介（选填）"><Input maxLength={160} value={link.description} onChange={e => change("description", e.target.value)} /></Field>
          <div className="flex gap-2">
            <Button type="button" size="sm" disabled={!i} onClick={() => {
              const next = [...links];
              next.splice(i - 1, 0, ...next.splice(i, 1));
              setLinks(next);
            }}>上移</Button>
            <Button type="button" size="sm" tone="danger" onClick={() => setLinks(links.filter((_, index) => index !== i))}>移除</Button>
          </div>
        </div>;
      })}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="button" disabled={links.length >= 100} onClick={() => setLinks([...links, { name: "", url: "", description: "" }])}>添加友链</Button>
        <Button type="submit" tone="primary" busy={!!pending}>保存友情链接</Button>
        <a href="/links" target="_blank" rel="noopener" className="text-accent">查看前台</a>
      </div>
    </fieldset>
  </form>;
}

export default function SettingsAdmin({ loaderData: s }: Route.ComponentProps) {
  const { run, pending } = useAdminAction();
  return (
    <AdminPage title="设置" subtitle="不改代码即可替换的运营设置。每次修改都写入审计记录。">
      <div className="grid gap-5 xl:grid-cols-2">
        <Card title="国内采集代理"><DomesticProxyForm key={JSON.stringify(s.proxy)} initial={s.proxy} /></Card>
        <Card title="远程图床 · Cloudflare R2">
          <form className="space-y-4" onSubmit={async e => {
            e.preventDefault();
            const form = e.currentTarget;
            if (await run("PUT","/api/admin/settings/r2",Object.fromEntries(new FormData(form)),{label:"r2",success:"图床配置已保存，后台将自动处理帖子"})) form.reset();
          }}>
            <Field label="账户 ID"><Input name="account" required pattern="[0-9a-fA-F]{32}" defaultValue={s.r2.account}/></Field>
            <Field label="存储桶"><Input name="bucket" required defaultValue={s.r2.bucket}/></Field>
            <Field label="图片域名"><Input name="domain" required type="url" defaultValue={s.r2.domain}/></Field>
            <Field label="Access Key ID"><Input name="access" type="password" autoComplete="new-password" required={!s.r2.configured} placeholder={s.r2.configured?"留空保留已存值":""}/></Field>
            <Field label="Secret Access Key"><Input name="secret" type="password" autoComplete="new-password" required={!s.r2.configured} placeholder={s.r2.configured?"留空保留已存值":""}/></Field>
            <Button type="submit" busy={pending==="r2"}>保存图床设置</Button>
          </form>
        </Card>
        <Card title="首页榜单"><RankingPanelForm key={JSON.stringify(s.rankingPanel)} initial={s.rankingPanel ?? DEFAULT_RANKING_PANEL} /></Card>
        <Card title="友情链接"><FriendLinks key={JSON.stringify(s.contact.friendLinks)} initial={s.contact.friendLinks ?? []} /></Card>
        <Card title="关于页作者与联系卡片">
          <MakerProfileForm key={JSON.stringify(s.contact.maker)} profile={s.contact.maker ?? null} />
          <div className="mt-6 space-y-5 border-t border-line pt-5">
            <ContactImage slot="makerAvatar" label="作者头像" src={s.contact.makerAvatar} />
            <ContactImage slot="wechatQr" label="微信公众号二维码" src={s.contact.wechatQr} />
            <ContactImage slot="wechatGroupQr" label="微信群二维码" src={s.contact.wechatGroupQr} />
            <ContactImage slot="feishuQr" label="飞书群二维码" src={s.contact.feishuQr} />
          </div>
        </Card>
        <Card title="通知目的地" pad={false}>
          <DataTable
            rows={s.targets}
            rowKey={(t) => t.key}
            columns={[
              { key: "k", label: "目的地", render: (t) => <div><div className="font-medium text-ink">{t.note ?? t.key}</div><div className="font-mono text-ui-caption-md text-ink-4">{t.key} · {t.config_ref}</div></div> },
              { key: "e", label: "状态", render: (t) => (t.enabled ? <Badge tone="ok">启用于 {bj(t.enabled_at)}</Badge> : <Badge>停用</Badge>) },
              { key: "d", label: "7 天投递", align: "right", render: (t) => num(t.deliveries_7d) },
              { key: "a", label: "", align: "right", render: (t) => <TargetToggle t={t} /> },
            ]}
          />
        </Card>
      </div>
      <XSpend key={String(s.xSpend.cap)} data={s.xSpend} />
      <Card className="mt-5" title="付费请求上限" right={<span>已用：近 1 小时 / 近 24 小时</span>} pad={false}>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-ui-label">
            <thead>
              <tr className="border-b border-line text-left text-ui-caption text-ink-3">
                <th className="px-3 py-2 font-medium">服务</th>
                <th className="px-3 py-2 font-medium">每分钟</th>
                <th className="px-3 py-2 font-medium">每小时</th>
                <th className="px-3 py-2 font-medium">每天</th>
                <th className="px-3 py-2 text-right font-medium">已用</th>
                <th />
              </tr>
            </thead>
            <tbody>{s.budgets.map((b) => <BudgetRow key={`${b.service}-${b.updated_at}`} b={b} />)}</tbody>
          </table>
        </div>
      </Card>
    </AdminPage>
  );
}
