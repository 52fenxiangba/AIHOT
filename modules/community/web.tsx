import type { WebModule } from "@aihot/web/modules";
import { IconMessage } from "@aihot/web/components/icons";
import { L } from "@aihot/web/lib/i18n";
import { AccountSlot, CommunityBoot } from "./web/AccountSlot.tsx";
import { currentEmail } from "./web/client.ts";

export const communityWeb: WebModule = {
  name: "community",
  account: AccountSlot,
  signedInEmail: currentEmail,
  sidebar: {
    sectionKey: "content",
    section: L("内容", "News"),
    items: [{ to: "/community", label: L("讨论区", "Community"), icon: IconMessage }],
  },
  tools: [{ to: "/community", label: L("讨论区", "Community"), icon: <IconMessage size={20} /> }],
  root: {
    Bottom: CommunityBoot,
  },
};
