CREATE TABLE post_cloud_pictures (
  article_id text PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE,
  public_url text,
  source_url text,
  next_attempt timestamptz NOT NULL DEFAULT now()
);
