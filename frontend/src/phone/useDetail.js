import { useCallback, useEffect, useState } from "react";
import { api } from "../api";

// A photo's detail lists its events by name; the filter needs their ids. The list is
// fetched once, by the first photo that has an event.
let eventIds = null; // Promise<Map<name, id>>
function loadEventIds() {
  eventIds ??= api.events().then((list) => new Map(list.map((e) => [e.name, e.id])));
  eventIds.catch(() => { eventIds = null; });
  return eventIds;
}

// The full record of photo `id`, fetched when it becomes current. Events come back as
// { name, id }. `detail` is undefined while loading; `failed` means something could not
// be fetched (`detail` may still be there, its events without ids). A response for a
// photo that is no longer current is dropped.
export function useDetail(id) {
  const [result, setResult] = useState(null); // { id, detail, failed }
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => { setResult(null); setAttempt((n) => n + 1); }, []);

  useEffect(() => {
    let wanted = true;
    const done = (detail, ids, failed) => wanted && setResult({
      id, failed,
      detail: detail && { ...detail, events: detail.events.map((name) => ({ name, id: ids?.get(name) })) },
    });
    api.photo(id).then(
      (detail) => (detail.events.length ? loadEventIds() : Promise.resolve(null)).then(
        (ids) => done(detail, ids, false),
        () => done(detail, null, true)
      ),
      () => done(undefined, null, true)
    );
    return () => { wanted = false; };
  }, [id, attempt]);

  const current = result?.id === id ? result : null;
  return { detail: current?.detail, failed: !!current?.failed, retry };
}
