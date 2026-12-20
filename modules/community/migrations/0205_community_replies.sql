CREATE TABLE IF NOT EXISTS community_replies (
  id text PRIMARY KEY,
  thread_id text NOT NULL REFERENCES community_threads(id) ON DELETE CASCADE,
  user_id text NOT NULL REFERENCES community_users(id) ON DELETE CASCADE,
  body text NOT NULL,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
