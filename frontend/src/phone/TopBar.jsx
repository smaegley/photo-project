import { useEffect, useState } from "react";
import { setUi } from "../shared/device";

// `total` is null while the count isn't known.
export default function TopBar({ total, sort, onToggleSort, activeFilters, onFilter }) {
  const newest = sort === "desc";
  return (
    <div className="phone-bar">
      <div className="phone-title">
        <h1>Maegley Photos</h1>
        <p role="status">
          {total === null ? "\u00a0" : `${total.toLocaleString()} ${total === 1 ? "photo" : "photos"}`}
        </p>
      </div>
      <button className="phone-pill phone-sort" onClick={onToggleSort}
              aria-label={newest ? "Newest first. Show oldest first" : "Oldest first. Show newest first"}>
        <span>{newest ? "↓ Newest" : "↑ Oldest"}</span>
      </button>
      {/* The count is a badge on the corner: the button keeps its width, the title its room. */}
      <button className={`phone-pill phone-filter ${activeFilters ? "on" : ""}`} onClick={onFilter}
              aria-haspopup="dialog" aria-label={activeFilters ? `Filter, ${activeFilters} on` : undefined}>
        <span>Filter</span>
        {activeFilters > 0 && <b aria-hidden="true">{activeFilters}</b>}
      </button>
      <Menu />
    </div>
  );
}

function Menu() {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <div className="phone-menu">
      <button className="phone-menu-button" aria-label="Menu" aria-expanded={open}
              onClick={() => setOpen(!open)}>
        <svg width="20" height="20" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true">
          <circle cx="4" cy="10" r="1.7" /><circle cx="10" cy="10" r="1.7" /><circle cx="16" cy="10" r="1.7" />
        </svg>
      </button>
      {open && (
        <>
          {/* Takes the outside tap, so closing the menu can't open the photo beneath. */}
          <div className="phone-menu-backdrop" onClick={() => setOpen(false)} />
          <div className="phone-menu-items">
            <button onClick={() => setUi("desktop")}>Desktop version</button>
            <a href="/api/logout">Sign out</a>
          </div>
        </>
      )}
    </div>
  );
}
