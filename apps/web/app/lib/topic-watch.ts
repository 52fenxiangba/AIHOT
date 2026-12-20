import { useEffect, useMemo, useReducer, useState } from "react";
import type { TopicSummary } from "@aihot/contracts/site";
import { readRaw, writeRaw } from "./browser-storage";

const prefix = "aihot:topic-watch:";
export const topicVersion = (topic: TopicSummary) => topic.latest ? JSON.stringify([topic.latest.at, topic.latest.id ?? ""]) : "[]";

export function hasNewPick(topic: TopicSummary, baseline: string | undefined) {
  if (!baseline || !topic.latest || baseline === topicVersion(topic)) return false;
  try {
    const [at] = JSON.parse(baseline);
    return !at || Date.parse(topic.latest.at) >= Date.parse(at);
  } catch {
    return false;
  }
}

// Each topic has its own key so edits to different subscriptions in separate tabs are independent.
export function useTopicWatch(topics: TopicSummary[]) {
  const [ready, setReady] = useState(false);
  const [revision, refresh] = useReducer(n => n + 1, 0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const sync = (event: StorageEvent) => {
      if (event.key === null || event.key.startsWith(prefix)) refresh();
    };
    window.addEventListener("storage", sync);
    setReady(true);
    return () => window.removeEventListener("storage", sync);
  }, []);
  const seen = useMemo(() => {
    const values = new Map<string, string>();
    if (ready) for (const topic of topics) {
      const value = readRaw(prefix + topic.slug);
      if (value !== null) values.set(topic.slug, value);
    }
    return values;
  }, [topics, ready, revision]);
  function save(topic: TopicSummary, follow: boolean) {
    const ok = writeRaw(prefix + topic.slug, follow ? topicVersion(topic) : null);
    setFailed(!ok);
    if (ok) refresh();
  }
  return { ready, seen, save, failed };
}
