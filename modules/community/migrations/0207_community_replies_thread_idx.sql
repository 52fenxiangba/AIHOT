CREATE INDEX CONCURRENTLY IF NOT EXISTS community_replies_thread_idx ON community_replies (thread_id, created_at ASC);
