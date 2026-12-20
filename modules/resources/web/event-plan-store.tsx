import { useState } from "react";
import { createLocalStore } from "@aihot/web/lib/local-state";
import { buttonClass } from "@aihot/web/components/ui/Controls";

export type PlanEvent = { id: string; name: string; startDate: string; endDate: string; location: string };
export type SavedEvent = PlanEvent & { watched: boolean };
export function snapshot(e: PlanEvent): SavedEvent {
  return { id: e.id, name: e.name, startDate: e.startDate, endDate: e.endDate, location: e.location || "", watched: false };
}

export const planStore = createLocalStore<SavedEvent[]>("aihot-event-plan-v1", raw => {
  if (!Array.isArray(raw)) return [];
  return raw.filter(e => e && ["id","name","location","startDate","endDate"].every(k => typeof e[k] === "string"));
}, []);

export function addEvents(events: PlanEvent[]) {
  const current = planStore.fresh();
  const known = new Set(current.map(e => e.id));
  const extra = events.filter(e => !known.has(e.id)).map(snapshot);
  return !extra.length || planStore.save([...current, ...extra]);
}

export function AddPlanEvent({ event }: { event: PlanEvent }) {
  const selected = planStore.use().some(e => e.id === event.id);
  const [message, setMessage] = useState("");
  return <><button type="button" className={buttonClass("secondary","sm")} disabled={selected}
    onClick={() => setMessage(addEvents([event]) ? "" : "浏览器仅在本次访问保存")}>{selected ? "已加入参会计划" : "加入参会计划"}</button>
    {message && <span role="status">{message}</span>}</>;
}
