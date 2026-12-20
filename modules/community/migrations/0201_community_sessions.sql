CREATE TABLE IF NOT EXISTS community_sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES community_users(id) ON DELETE CASCADE,
  csrf_token text NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
