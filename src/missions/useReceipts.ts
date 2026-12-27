import { useEffect, useState } from "react";
import { fetchMissionReceipt } from "./client";
import type { ReceiptRead } from "../strategy/goalCard";

// Receipts of completed missions, for the truth words (UX-003). Read once per mission per session:
// a completed mission's receipt only changes when a review lands, and the mission's own detail view
// still reads it fresh.
const cache = new Map<string, ReceiptRead>();

function read(id: string): Promise<ReceiptRead> {
  return fetchMissionReceipt(id)
    .then((r): ReceiptRead => (r.state === "ready" ? { state: "ready", outcome: r.value.outcome, reason: r.value.outcome === "successful" ? null : (r.value.reasons[0] ?? null) } : { state: "error" }))
    .catch((): ReceiptRead => ({ state: "error" }));
}

/** Receipts for these mission ids (pass only completed ones). Missing ids read as loading. */
export function useReceipts(ids: readonly string[]): Record<string, ReceiptRead> {
  const key = ids.join(",");
  const [got, setGot] = useState<Record<string, ReceiptRead>>(() => Object.fromEntries(ids.flatMap((id) => (cache.has(id) ? [[id, cache.get(id)!]] : []))));
  useEffect(() => {
    let live = true;
    for (const id of key ? key.split(",") : []) {
      const hit = cache.get(id);
      if (hit) {
        setGot((g) => (g[id] === hit ? g : { ...g, [id]: hit }));
        continue;
      }
      void read(id).then((r) => {
        if (r.state === "ready") cache.set(id, r);
        if (live) setGot((g) => ({ ...g, [id]: r }));
      });
    }
    return () => {
      live = false;
    };
  }, [key]);
  return got;
}
