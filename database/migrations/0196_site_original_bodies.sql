CREATE TABLE site_article_bodies (
  article_id text PRIMARY KEY REFERENCES articles(id) ON DELETE CASCADE,
  revision integer NOT NULL,
  html text,
  next_attempt timestamptz NOT NULL
);
