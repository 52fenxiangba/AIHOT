import { defineModule } from "@aihot/contracts/modules";

export const community = defineModule({
  name: "community",
  pages: [
    { path: "login", id: "community-login", file: "web/auth.tsx" },
    { path: "register", id: "community-register", file: "web/auth.tsx" },
    { path: "reset-password", id: "community-reset-password", file: "web/auth.tsx" },
    { path: "settings", id: "community-settings", file: "web/settings.tsx" },
    { path: "community", id: "community-index", file: "web/community.tsx" },
    { path: "community/new", id: "community-new", file: "web/community-new.tsx" },
    { path: "community/:id", id: "community-thread", file: "web/community-thread.tsx" },
  ],
  apiPaths: [/^\/api\/community(?:\/|$)/],
});
