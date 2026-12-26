import { useState } from "react";
import { setUi, wouldBePhone } from "../shared/device";

// Small dropdown: a ghost button that reveals a panel; a full-screen backdrop
// closes it on outside-click, and clicking any item closes it too.
function Menu({ label, title, children }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="menu">
      <button className={`ghost ${open ? "on" : ""}`} title={title} onClick={() => setOpen((o) => !o)}>
        {label}
      </button>
      {open && (
        <>
          <div className="menu-backdrop" onClick={() => setOpen(false)} />
          <div className="menu-panel" onClick={() => setOpen(false)}>{children}</div>
        </>
      )}
    </div>
  );
}

const TO_PHONE_STYLE = {
  position: "fixed", left: "calc(12px + env(safe-area-inset-left))",
  bottom: "calc(12px + env(safe-area-inset-bottom))", zIndex: 30,
  minHeight: 44, boxShadow: "var(--shadow)",
};

export default function Header({ view, total, hasFilters, onView, onReset, mapOpen, onToggleMap,
                                admin, canEdit, isAdmin, onToggleAdmin,
                                onManageEvents, onManagePeople, onManagePlaces, onNameLocations, onReviewFaces, onRotationSweep, onCulled, onInbox, inboxCount = 0, onManageUsers, onShowUsage,
                                undoInfo, onUndo, dark, onToggleTheme,
                                userEmail, personName, isDev, devUsers }) {
  const undoLabel = undoInfo?.available
    ? `Undo: ${undoInfo.field} ${undoInfo.old ?? ""}${undoInfo.old && undoInfo.new ? " → " : ""}${undoInfo.new ?? ""}`.trim()
    : "Nothing to undo";
  return (
    <header className="header">
      <div className="brand">
        <span className="brand-mark">◳</span>
        <h1>Maegley Photo Album</h1>
      </div>

      <div className="header-center">
        <div className="seg">
          <button className={view === "gallery" ? "on" : ""} onClick={() => onView("gallery")}>All Photos</button>
          <button className={view === "rolls" ? "on" : ""} onClick={() => onView("rolls")}>Slide Photos</button>
          <button className={view === "scans" ? "on" : ""} onClick={() => onView("scans")}>Scanned Photos</button>
          <button className={view === "digital" ? "on" : ""} onClick={() => onView("digital")}>Digital Photos</button>
        </div>
        <span className="count">{total.toLocaleString()} photos</span>
      </div>

      <div className="header-right">
        {/* Only on a phone that chose the desktop layout: the way back. Pinned to the
            screen corner — this header is wider than a phone and clips what overflows. */}
        {wouldBePhone() && (
          <button className="ghost" onClick={() => setUi(null)} style={TO_PHONE_STYLE}>Phone version</button>
        )}
        <button className={`ghost ${mapOpen ? "on" : ""}`} onClick={onToggleMap} title="Toggle map">🗺 Map</button>
        {hasFilters && <button className="ghost" onClick={onReset}>Reset</button>}
        {canEdit && (
          <button className={`ghost ${admin ? "on" : ""}`} onClick={onToggleAdmin}
                  title={isAdmin ? "Toggle admin editing" : "Toggle tagging mode"}>
            ⚙ {isAdmin ? "Admin" : "Edit"}
          </button>
        )}
        {/* Vocabulary/users/usage/undo cascade across many photos (SPEC §10.5) —
            admin-only, grouped in one menu to keep the header uncluttered. */}
        {admin && isAdmin && (
          <Menu label={inboxCount ? `Manage ▾ (${inboxCount} new)` : "Manage ▾"} title="Inbox, vocabulary, users, usage, undo">
            <button className="menu-item" onClick={onInbox}>
              Inbox{inboxCount ? ` — ${inboxCount} new photo${inboxCount !== 1 ? "s" : ""}` : ""}…
            </button>
            <div className="menu-sep" />
            <div className="menu-label">Vocabulary</div>
            <button className="menu-item" onClick={onManageEvents}>Manage events</button>
            <button className="menu-item" onClick={onManagePeople}>Manage people</button>
            <button className="menu-item" onClick={onManagePlaces}>Manage places</button>
            <button className="menu-item" onClick={onNameLocations}>Name locations…</button>
            <button className="menu-item" onClick={onReviewFaces}>Review faces…</button>
            <button className="menu-item" onClick={onRotationSweep}>Rotation sweep…</button>
            <button className="menu-item" onClick={onCulled}>Culled photos…</button>
            <div className="menu-sep" />
            <div className="menu-label">Admin</div>
            <button className="menu-item" onClick={onManageUsers}>Manage users</button>
            <button className="menu-item" onClick={onShowUsage}>Usage stats</button>
            <button className="menu-item" onClick={onUndo} disabled={!undoInfo?.available} title={undoLabel}>
              ↶ Undo
            </button>
          </Menu>
        )}
        <button className="ghost" onClick={onToggleTheme} title={dark ? "Switch to light mode" : "Switch to dark mode"}>
          {dark ? "☀" : "☾"}
        </button>
        {userEmail && (
          <Menu label="👤" title={userEmail}>
            <div className="menu-label">{userEmail}</div>
            {personName && <div className="menu-label" style={{ fontWeight: "normal", opacity: 0.75 }}>{personName}</div>}
            <div className="menu-sep" />
            {isDev ? (
              devUsers.length > 0 && (
                <>
                  <div className="menu-label">Switch user</div>
                  {devUsers.map((u) => (
                    <a key={u.email}
                       className={`menu-item ${u.email === userEmail ? "check" : ""}`}
                       href={`/api/dev/switch?email=${encodeURIComponent(u.email)}`}>
                      <span>{u.display_name || u.email}</span>
                      <span style={{ fontSize: 10, opacity: 0.55, marginLeft: "auto" }}>{u.role}</span>
                    </a>
                  ))}
                </>
              )
            ) : (
              <a className="menu-item" href="/api/logout">Log out</a>
            )}
          </Menu>
        )}
      </div>
    </header>
  );
}
