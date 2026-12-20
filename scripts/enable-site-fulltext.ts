import { sql, closeDb } from "@aihot/backend/db";
try {
  await sql.begin(async tx => {
    const marker = await tx`INSERT INTO settings(key,value,updated_by) VALUES ('site.fulltext-rollout-98','true'::jsonb,'deploy') ON CONFLICT(key) DO NOTHING RETURNING key`;
    if(!marker.length)return;
    await tx`INSERT INTO site_fulltext_enabled_0196 SELECT id FROM sources WHERE NOT site_fulltext ON CONFLICT DO NOTHING`;
    const rows=await tx`UPDATE sources SET site_fulltext=true WHERE NOT site_fulltext RETURNING id`;
    console.log("Enabled on-site original text for",rows.length,"sources");
  });
} finally {await closeDb();}
