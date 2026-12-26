import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api";
import Sheet from "./Sheet";
import { fromDates, tapChip, yearChips } from "./years";

const TABS = [["people", "People"], ["dates", "Dates"], ["more", "More"]];

// Every tap applies at once, so `total` and `counts` (as in usePhotos) follow it, and
// the button at the bottom only closes the sheet. `total` is null while unknown.
export default function FilterSheet({ open, onClose, filters, counts, total, busy, onToggle, onYears }) {
  const [tab, setTab] = useState("people");
  const [query, setQuery] = useState("");
  const [wasOpen, setWasOpen] = useState(open);
  const { lists, failed, retry } = useLists(open);

  // Opens the same way every time.
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) { setTab("people"); setQuery(""); }
  }

  const switchTab = (id) => { setTab(id); setQuery(""); };
  const nameList = (kind) => (
    <NameList items={lists[kind]} counts={counts?.[kind]} selected={filters[kind]} query={query}
              onToggle={(item) => onToggle(kind, item.id, item.name)} />
  );

  return (
    <Sheet
      open={open} onClose={onClose} label="Filter photos" height="85%" scrollKey={`${tab}:${query}`}
      header={
        <div className="phone-filter-head">
          <div className="phone-tabs">
            {TABS.map(([id, label]) => (
              <button key={id} aria-pressed={tab === id} onClick={() => switchTab(id)}><span>{label}</span></button>
            ))}
          </div>
          {tab !== "dates" && (
            <Search value={query} onChange={setQuery}
                    label={tab === "people" ? "Search names" : "Search events and places"} />
          )}
        </div>
      }
      footer={
        <button className={`phone-show ${busy ? "busy" : ""}`} onClick={onClose}>
          {total === null ? "Show photos"
            : `Show ${total.toLocaleString()} ${total === 1 ? "photo" : "photos"}`}
        </button>
      }
    >
      {!lists && !failed && <p className="phone-filter-note">Loading…</p>}
      {!lists && failed && (
        <div className="phone-filter-note" role="alert">
          <p>Couldn’t load the filters.</p>
          <button className="phone-button" onClick={retry}>Try again</button>
        </div>
      )}
      {lists && tab === "people" && nameList("people")}
      {lists && tab === "dates" && (
        <Years groups={yearChips(lists.meta.year_min, lists.meta.year_max)}
               selected={fromDates(filters)} onYears={onYears} />
      )}
      {lists && tab === "more" && (
        <>
          <h3 className="phone-filter-heading">Events</h3>
          {nameList("events")}
          <h3 className="phone-filter-heading">Places</h3>
          {nameList("places")}
        </>
      )}
    </Sheet>
  );
}

// The names to choose from. Fetched each time the sheet opens, as a tab can stay alive
// for days; a failed refresh keeps the names already on hand.
function useLists(open) {
  const [lists, setLists] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => {
    setFailed(false);
    Promise.all([api.people(), api.events(), api.places(), api.photosMeta()])
      .then(([people, events, places, meta]) => setLists({ people, events, places, meta }))
      .catch(() => setFailed(true));
  }, []);
  useEffect(() => { if (open) load(); }, [open, load]);

  return { lists, failed, retry: load };
}

function Search({ value, onChange, label }) {
  const inputRef = useRef(null);
  return (
    <form className="phone-search" role="search" onSubmit={(e) => {
      e.preventDefault();
      inputRef.current.blur(); // the keyboard's Done key puts it away
    }}>
      <input ref={inputRef} type="text" value={value} onChange={(e) => onChange(e.target.value)}
             placeholder={label} aria-label={label} enterKeyHint="done"
             autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck="false" />
      {value && (
        <button type="button" aria-label="Clear search"
                onClick={() => { onChange(""); inputRef.current.focus(); }}>
          <svg width="12" height="12" viewBox="0 0 10 10" fill="none" stroke="currentColor"
               strokeWidth="1.5" strokeLinecap="round" aria-hidden="true">
            <path d="M1 1l8 8M9 1L1 9" />
          </svg>
        </button>
      )}
    </form>
  );
}

// Most photos first. `counts` is undefined while unknown: then nothing is greyed out,
// and the order is by photos in the whole library.
function NameList({ items, counts, selected, query, onToggle }) {
  const rows = useMemo(() => {
    const live = counts && new Map(counts.map((c) => [c.key, c.count]));
    const needle = query.trim().toLowerCase();
    return items
      .filter((item) => item.photo_count > 0 || selected.includes(item.id))
      .filter((item) => item.name.toLowerCase().includes(needle))
      .map((item) => ({ item, count: live ? live.get(String(item.id)) ?? 0 : null }))
      .sort((a, b) => (b.count ?? b.item.photo_count) - (a.count ?? a.item.photo_count));
  }, [items, counts, selected, query]);

  if (!rows.length) return <p className="phone-filter-note">No matches.</p>;
  return (
    <ul className="phone-names">
      {rows.map(({ item, count }) => {
        const on = selected.includes(item.id);
        return (
          <li key={item.id}>
            <button aria-pressed={on} disabled={count === 0 && !on} onClick={() => onToggle(item)}>
              <svg className="phone-check" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
                <rect x="1" y="1" width="20" height="20" rx="6" />
                {on && <path d="M6 11.5l3.4 3.4L16 8" />}
              </svg>
              <span>{item.name}</span>
              {count !== null && <small>{count.toLocaleString()}</small>}
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function Years({ groups, selected, onYears }) {
  const state = (chip) => {
    if (!selected || chip.from < selected.from || chip.to > selected.to) return "";
    return chip.from === selected.from || chip.to === selected.to ? "end" : "between";
  };
  return (
    <>
      <p className="phone-years-hint">Tap one year, or two for a range.</p>
      {groups.map(({ decade, chips }) => (
        <section key={decade} className="phone-years">
          <h3 className="phone-filter-heading">{decade}</h3>
          <div>
            {chips.map((chip) => (
              <button key={chip.label} className={state(chip)} aria-pressed={state(chip) !== ""}
                      onClick={() => onYears(tapChip(selected, chip))}>
                <span>{chip.label}</span>
              </button>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}
