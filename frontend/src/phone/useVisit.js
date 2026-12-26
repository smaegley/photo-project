// What is new since the last visit, and when a tab left in the background has been
// away long enough to count as a new visit (SPEC §16.7).
import { useEffect, useRef, useState } from "react";
import { api } from "../api";

export const VISIT_GAP_MS = 4 * 60 * 60 * 1000; // the server's VISIT_GAP
const NOTHING_NEW = { newSince: null, newCount: 0 };

export const isVisitDue = (lastCall, now) => now - lastCall > VISIT_GAP_MS;

// Records the visit on mount, and again when the tab returns after the gap, then
// calling `onFreshVisit`. A failed call just means nothing is new.
export function useVisit(onFreshVisit) {
  const [visit, setVisit] = useState(NOTHING_NEW);
  const lastCallRef = useRef(null); // ms; survives StrictMode's second effect run
  const onFreshRef = useRef(onFreshVisit);
  useEffect(() => { onFreshRef.current = onFreshVisit; });

  useEffect(() => {
    const record = () => {
      lastCallRef.current = Date.now();
      return api.visit().then(
        (r) => setVisit({ newSince: r.new_since, newCount: r.new_count }),
        () => setVisit(NOTHING_NEW)
      );
    };
    if (lastCallRef.current === null) record();
    const onVisibility = () => {
      if (document.visibilityState !== "visible" || !isVisitDue(lastCallRef.current, Date.now())) return;
      record().then(() => onFreshRef.current());
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  return visit;
}
