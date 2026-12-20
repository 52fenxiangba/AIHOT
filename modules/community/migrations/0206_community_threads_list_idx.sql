CREATE INDEX CONCURRENTLY IF NOT EXISTS community_threads_list_idx ON community_threads (pinned DESC, last_reply_at DESC) WHERE deleted_at IS NULL;
