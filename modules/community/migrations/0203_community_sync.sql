CREATE TABLE IF NOT EXISTS community_sync_docs (
  user_id text PRIMARY KEY REFERENCES community_users(id) ON DELETE CASCADE,
  doc jsonb NOT NULL DEFAULT '{}'::jsonb,
  updated_at timestamptz NOT NULL DEFAULT now()
);
