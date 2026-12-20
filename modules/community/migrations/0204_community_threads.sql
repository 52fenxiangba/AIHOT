CREATE TABLE IF NOT EXISTS community_threads (
  id text PRIMARY KEY,
  user_id text NOT NULL REFERENCES community_users(id) ON DELETE CASCADE,
  title text NOT NULL,
  body text NOT NULL,
  category text NOT NULL DEFAULT 'discussion',
  pinned boolean NOT NULL DEFAULT false,
  deleted_at timestamptz,
  reply_count integer NOT NULL DEFAULT 0,
  last_reply_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
