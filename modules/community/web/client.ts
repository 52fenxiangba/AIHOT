import { useSyncExternalStore } from "react";
import type { Entries, StarredItem } from "@aihot/contracts/sync";
import { getStarred, replaceStarred, watchStarred } from "@aihot/web/lib/local-state";

export interface ClientUser {
  id: string;
  email: string;
  displayName: string;
  hasPassword: boolean;
  role: string;
}

export interface AuthState {
  loaded: boolean;
  user: ClientUser | null;
  csrf: string | null;
  emailCodeEnabled: boolean;
  syncing: boolean;
  lastSyncedAt: string | null;
  syncError: string | null;
}

interface ClaimSyncValue {
  id: string;
  day: string;
  title: string;
  label: string;
}

interface SyncDoc {
  stars: Entries<StarredItem>;
  claims: Entries<ClaimSyncValue>;
}

const CLAIMS_KEY = "aihot-welfare-claims-v1";
const LOGIN_MODE_KEY = "aihot-login-mode-v1";
const SYNC_STAMPS_KEY = "aihot-sync-stamps-v1";

let state: AuthState = {
  loaded: false,
  user: null,
  csrf: null,
  emailCodeEnabled: false,
  syncing: false,
  lastSyncedAt: null,
  syncError: null,
};

const listeners = new Set<() => void>();
function emit() {
  for (const fn of listeners) fn();
}

function setState(patch: Partial<AuthState>) {
  state = { ...state, ...patch };
  emit();
}

export function useAuthState(): AuthState {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => state,
    () => ({ loaded: false, user: null, csrf: null, emailCodeEnabled: false, syncing: false, lastSyncedAt: null, syncError: null }),
  );
}

export function currentEmail(): string | null {
  return state.user?.email ?? null;
}

export function getPreferredLoginMode(): "code" | "password" {
  try {
    return localStorage.getItem(LOGIN_MODE_KEY) === "code" ? "code" : "password";
  } catch {
    return "password";
  }
}

export function setPreferredLoginMode(mode: "code" | "password") {
  try {
    localStorage.setItem(LOGIN_MODE_KEY, mode);
  } catch {
    // ignore storage failures
  }
}

export async function apiRequest<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("content-type")) headers.set("content-type", "application/json");
  if (init.method && init.method !== "GET" && init.method !== "HEAD" && state.csrf) {
    headers.set("x-csrf-token", state.csrf);
  }
  const res = await fetch(url, { ...init, headers, credentials: "same-origin" });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error((data as { error?: string }).error || `请求失败（HTTP ${res.status}）`);
  }
  return data as T;
}

let inflightRefresh: Promise<void> | null = null;
export async function refreshSession(): Promise<void> {
  if (inflightRefresh) return inflightRefresh;
  inflightRefresh = (async () => {
    try {
      const res = await fetch("/api/community/me", { credentials: "same-origin" });
      if (!res.ok) {
        setState({ loaded: true, user: null, csrf: null });
        return;
      }
      const data = (await res.json()) as { user: ClientUser | null; csrf: string | null; emailCodeEnabled: boolean };
      setState({ loaded: true, user: data.user, csrf: data.csrf, emailCodeEnabled: data.emailCodeEnabled });
      if (data.user) void syncNow();
    } catch {
      setState({ loaded: true });
    } finally {
      inflightRefresh = null;
    }
  })();
  return inflightRefresh;
}

export function applyAuthResult(data: { user: ClientUser; csrf: string }) {
  setState({ loaded: true, user: data.user, csrf: data.csrf, syncError: null });
  void syncNow();
}

export async function logoutAccount() {
  try {
    await apiRequest("/api/community/auth/logout", { method: "POST" });
  } finally {
    setState({ user: null, csrf: null, lastSyncedAt: null, syncError: null });
  }
}

function readLocalClaimsRaw(): Record<string, unknown> {
  try {
    const raw = localStorage.getItem(CLAIMS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function readStamps(): Record<string, Record<string, number>> {
  try {
    const raw = localStorage.getItem(SYNC_STAMPS_KEY);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? (parsed as Record<string, Record<string, number>>) : {};
  } catch {
    return {};
  }
}

function writeStamps(stamps: Record<string, Record<string, number>>) {
  try {
    localStorage.setItem(SYNC_STAMPS_KEY, JSON.stringify(stamps));
  } catch {
    // ignore
  }
}

function buildLocalSyncDoc(now: number): SyncDoc {
  const stamps = readStamps();
  const starStamps = stamps.stars ?? {};
  const nextStarStamps: Record<string, number> = {};
  const stars: Entries<StarredItem> = {};
  for (const item of getStarred()) {
    const t = starStamps[item.id] ?? (Date.parse(item.savedAt) || now);
    stars[item.id] = { t, v: item };
    nextStarStamps[item.id] = t;
  }
  for (const [id, prevT] of Object.entries(starStamps)) {
    if (!stars[id]) {
      stars[id] = { t: now, v: null };
      nextStarStamps[id] = prevT;
    }
  }

  const rawClaims = readLocalClaimsRaw();
  const monthly = Array.isArray(rawClaims[":monthly-entries:"]) ? (rawClaims[":monthly-entries:"] as ClaimSyncValue[]) : [];
  const claimStamps = stamps.claims ?? {};
  const nextClaimStamps: Record<string, number> = {};
  const claims: Entries<ClaimSyncValue> = {};
  for (const [id, day] of Object.entries(rawClaims)) {
    if (id === ":monthly-entries:" || typeof day !== "string") continue;
    const entry = monthly.find((m) => m.id === id && m.day === day);
    const val: ClaimSyncValue = entry ?? { id, day, title: id, label: "" };
    const t = claimStamps[id] ?? (Date.parse(day) || now);
    claims[id] = { t, v: val };
    nextClaimStamps[id] = t;
  }
  for (const [id, prevT] of Object.entries(claimStamps)) {
    if (!claims[id]) {
      claims[id] = { t: now, v: null };
      nextClaimStamps[id] = prevT;
    }
  }

  writeStamps({ stars: nextStarStamps, claims: nextClaimStamps });
  return { stars, claims };
}

function applyMergedDoc(merged: SyncDoc) {
  const nextStars = Object.values(merged.stars)
    .flatMap((e) => (e.v ? [e.v] : []))
    .sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  const starStamps: Record<string, number> = {};
  for (const [k, e] of Object.entries(merged.stars)) starStamps[k] = e.t;
  suppressAutoSync = true;
  try {
    replaceStarred(nextStars);
    const nextClaims: Record<string, unknown> = {};
    const monthly: ClaimSyncValue[] = [];
    const claimStamps: Record<string, number> = {};
    for (const [k, e] of Object.entries(merged.claims)) {
      claimStamps[k] = e.t;
      if (e.v) {
        nextClaims[e.v.id] = e.v.day;
        monthly.push(e.v);
      }
    }
    if (monthly.length) nextClaims[":monthly-entries:"] = monthly;
    try {
      const serialized = JSON.stringify(nextClaims);
      const prev = localStorage.getItem(CLAIMS_KEY);
      if (prev !== serialized) {
        localStorage.setItem(CLAIMS_KEY, serialized);
        window.dispatchEvent(new StorageEvent("storage", { key: CLAIMS_KEY, newValue: serialized, storageArea: localStorage }));
      }
    } catch {
      // ignore storage failures
    }
    writeStamps({ stars: starStamps, claims: claimStamps });
  } finally {
    suppressAutoSync = false;
  }
}

let suppressAutoSync = false;
let syncPromise: Promise<boolean> | null = null;

export async function syncNow(): Promise<boolean> {
  if (!state.user) return false;
  if (syncPromise) return syncPromise;
  syncPromise = (async () => {
    setState({ syncing: true, syncError: null });
    try {
      const localDoc = buildLocalSyncDoc(Date.now());
      const merged = await apiRequest<SyncDoc>("/api/community/sync", {
        method: "POST",
        body: JSON.stringify(localDoc),
      });
      applyMergedDoc(merged);
      setState({ syncing: false, lastSyncedAt: new Date().toISOString(), syncError: null });
      return true;
    } catch (err) {
      setState({ syncing: false, syncError: err instanceof Error ? err.message : "同步失败" });
      return false;
    } finally {
      syncPromise = null;
    }
  })();
  return syncPromise;
}

let autoStarted = false;
let syncTimer: ReturnType<typeof setTimeout> | null = null;

export function startAutoSync() {
  if (autoStarted || typeof window === "undefined") return;
  autoStarted = true;
  if (!state.loaded) void refreshSession();
  const schedule = () => {
    if (suppressAutoSync || !state.user) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      void syncNow();
    }, 1500);
  };
  watchStarred(schedule);
  window.addEventListener("storage", (e) => {
    if (e.key === CLAIMS_KEY) schedule();
  });
}
