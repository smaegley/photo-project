import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { dateWords } from "./dateWords";
import Sheet from "./Sheet";

// A photo's detail lists its events by name; the filter needs their ids. The list is
// fetched once, by the first photo that has an event.
let eventIds = null; // Promise<Map<name, id>>
function loadEventIds() {
  eventIds ??= api.events().then((list) => new Map(list.map((e) => [e.name, e.id])));
  eventIds.catch(() => { eventIds = null; });
  return eventIds;
}

async function loadDetail(id) {
  const detail = await api.photo(id);
  const ids = detail.events.length ? await loadEventIds() : null;
  return { ...detail, events: detail.events.map((name) => ({ name, id: ids.get(name) })) };
}

// The read-only details of `photo`. `onFlip` gets the URL of the back of the photo, or
// null for the front.
export default function InfoSheet({ open, onClose, photo, showingBack, onFlip, onFilter }) {
  const [result, setResult] = useState(null); // { id, detail } or { id, failed: true }
  const { detail, failed } = result?.id === photo.id ? result : {};

  const load = useCallback(() => {
    let wanted = true;
    setResult(null);
    loadDetail(photo.id).then(
      (d) => wanted && setResult({ id: photo.id, detail: d }),
      () => wanted && setResult({ id: photo.id, failed: true })
    );
    return () => { wanted = false; };
  }, [photo.id]);

  useEffect(() => { if (open) return load(); }, [open, load]);

  return (
    <Sheet open={open} onClose={onClose} label="Photo details">
      <dl className="phone-info">
        {/* The list already knows the date and caption, so these never wait. */}
        <Row label="Date">{dateWords(detail || photo)}</Row>
        {detail && (
          <>
            <Row label="People">
              <Links items={detail.people.map((p) => ({
                kind: "people", id: p.person_id, label: p.name, text: p.uncertain ? `${p.name}?` : p.name,
              }))} onFilter={onFilter} />
            </Row>
            <Row label="Place">
              <Links items={detail.place ? [{ kind: "places", id: detail.place.id, label: detail.place.name }] : []}
                     onFilter={onFilter} />
            </Row>
            <Row label="Events">
              <Links items={detail.events.map((e) => ({ kind: "events", id: e.id, label: e.name }))}
                     onFilter={onFilter} />
            </Row>
          </>
        )}
        <Row label="Caption">{photo.caption || "—"}</Row>
        {detail?.origin === "slide" && (
          <>
            {detail.notes && <Row label="Wendel’s notes">{detail.notes}</Row>}
            {detail.magazine_id && (
              <Row label="Slide">Mag {detail.magazine_id} · Slide {detail.slide_in_mag}</Row>
            )}
          </>
        )}
      </dl>
      {!detail && !failed && <p className="phone-info-status">Loading…</p>}
      {failed && (
        <div className="phone-info-status" role="alert">
          <p>Couldn’t load the details.</p>
          <button className="phone-button" onClick={load}>Try again</button>
        </div>
      )}
      {detail?.back_url && (
        <button className="phone-button phone-info-flip"
                onClick={() => onFlip(showingBack ? null : detail.back_url)}>
          {showingBack ? "Show front" : "Show back"}
        </button>
      )}
    </Sheet>
  );
}

const Row = ({ label, children }) => <div><dt>{label}</dt><dd>{children}</dd></div>;

// Names that filter the grid when tapped.
function Links({ items, onFilter }) {
  if (!items.length) return "—";
  return (
    <span className="phone-info-links">
      {items.map(({ kind, id, label, text = label }) => (
        <button key={label} disabled={id === undefined} onClick={() => onFilter({ kind, id, label })}>
          <span>{text}</span>
        </button>
      ))}
    </span>
  );
}
