import { useLoaderData } from "react-router";
import type { SiteContact } from "@aihot/contracts/site";
import { apiGet } from "../lib/api.server";
import { pageMeta } from "../lib/seo";
import { PhoneBar } from "../components/shell/PhoneBar";
import { IconExternal } from "../components/icons";

export const handle = { tab: "me", name: "友情链接" };
export const meta = () => pageMeta({ locale: "zh", title: "友情链接", path: "/links" });

export async function loader({ request }: { request: Request }) {
  const contact = await apiGet<SiteContact>("/api/site/contact", { signal: request.signal });
  return contact.friendLinks ?? [];
}

export default function LinksPage() {
  const links = useLoaderData<typeof loader>();
  return <div className="mx-auto max-w-5xl px-4 pb-16">
    <PhoneBar back={{ to: "/more", label: "我的" }} title="友情链接" />
    <h1 className="mb-6 mt-8 text-2xl font-bold text-ink">友情链接</h1>
    {!links.length && <p className="text-ink-3">暂无友情链接</p>}
    <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {links.map(link => <li key={link.url}>
        <a href={link.url} target="_blank" rel="noopener noreferrer"
          className="block h-full rounded-card border border-line bg-surface p-5 hover:border-accent focus-visible:outline-accent">
          <div className="flex items-center justify-between gap-2 font-semibold text-ink">
            <span className="break-all">{link.name}</span><IconExternal size={16} />
          </div>
          <p className="mt-1 break-all text-ui-caption-lg text-accent">{new URL(link.url).host}</p>
          {link.description && <p className="mt-3 break-words text-ui-body-sm text-ink-3">{link.description}</p>}
        </a>
      </li>)}
    </ul>
  </div>;
}
