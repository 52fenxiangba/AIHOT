// What the site's modules add to the web pages (site/modules/index.ts).
import type { WebModule } from "@aihot/web/modules";

import { resourcesWeb } from "@aihot/resources/web";
import { communityWeb } from "../../modules/community/web.tsx";

export const WEB_MODULES: readonly WebModule[] = [resourcesWeb, communityWeb];
