import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useBackClose } from "./useBackClose";

const CLOSE_MS = 220; // also in phone.css

// A panel that slides up from the bottom over a dimmed page. Closes by dragging it
// down, tapping outside, Escape, or the phone's back button (it calls useBackClose
// itself). `height` is any CSS height; without it the sheet fits its content. `header` and
// `footer` stay put while the children scroll; a new `scrollKey` scrolls those to the top.
export default function Sheet({ open, onClose, children, height, label, header, footer, scrollKey }) {
  const [present, setPresent] = useState(open); // stays true while sliding away
  const panelRef = useRef(null);
  const bodyRef = useRef(null);
  const keyboardArea = useKeyboardArea(present);
  if (open && !present) setPresent(true);

  useBackClose(open, onClose);

  useEffect(() => {
    if (!present) return;
    if (open) {
      panelRef.current.focus({ preventScroll: true });
      const onKey = (e) => { if (e.key === "Escape") onClose(); };
      window.addEventListener("keydown", onKey);
      return () => window.removeEventListener("keydown", onKey);
    }
    const panel = panelRef.current;
    panel.style.transition = `transform ${CLOSE_MS}ms ease-in`;
    panel.style.transform = "translateY(100%)";
    const timer = setTimeout(() => setPresent(false), CLOSE_MS);
    return () => {
      clearTimeout(timer);
      panel.style.transition = panel.style.transform = "";
    };
  }, [open, present, onClose]);

  // Touch events rather than pointer events: the list inside must scroll natively, and
  // only a non-passive touchmove can take the drag over when it is at its top.
  useEffect(() => {
    if (!open || !present) return;
    const panel = panelRef.current;
    let start = null;    // { x, y, t }
    let dragging = null; // null: not decided yet
    const springBack = () => {
      panel.style.transition = "transform .2s ease-out";
      panel.style.transform = "";
    };
    const onStart = (e) => {
      if (start && dragging) springBack(); // a second finger ends the drag
      const touch = e.touches[0];
      start = e.touches.length === 1 ? { x: touch.clientX, y: touch.clientY, t: e.timeStamp } : null;
      dragging = null;
    };
    const onMove = (e) => {
      if (!start) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      if (dragging === null && (dx || dy)) {
        const scrolled = bodyRef.current.contains(e.target) && bodyRef.current.scrollTop > 0;
        dragging = e.cancelable && !scrolled && dy > Math.abs(dx);
      }
      if (!dragging) return;
      e.preventDefault();
      panel.style.transition = "none";
      panel.style.transform = `translateY(${Math.max(dy, 0)}px)`;
    };
    const onEnd = (e) => {
      if (start && dragging) {
        const dy = e.changedTouches[0].clientY - start.y;
        const flicked = dy > 20 && dy / (e.timeStamp - start.t) >= 0.5;
        if (e.type === "touchend" && (dy >= 90 || flicked)) onClose();
        else springBack();
      }
      start = null;
    };
    panel.addEventListener("touchstart", onStart, { passive: true });
    panel.addEventListener("touchmove", onMove, { passive: false });
    panel.addEventListener("touchend", onEnd);
    panel.addEventListener("touchcancel", onEnd);
    return () => {
      panel.removeEventListener("touchstart", onStart);
      panel.removeEventListener("touchmove", onMove);
      panel.removeEventListener("touchend", onEnd);
      panel.removeEventListener("touchcancel", onEnd);
    };
  }, [open, present, onClose]);

  useLayoutEffect(() => {
    if (bodyRef.current) bodyRef.current.scrollTop = 0;
  }, [scrollKey]);

  if (!present) return null;
  return (
    <div className={`phone-sheet-layer ${open ? "" : "closing"} ${keyboardArea ? "keyboard" : ""}`}
         style={keyboardArea}>
      <div className="phone-sheet-backdrop" onClick={onClose} />
      <div className="phone-sheet" ref={panelRef} style={{ height }} tabIndex={-1}
           role="dialog" aria-modal="true" aria-label={label}>
        <div className="phone-sheet-grab" />
        {header}
        <div className="phone-sheet-body" ref={bodyRef}>{children}</div>
        {footer && <div className="phone-sheet-foot">{footer}</div>}
      </div>
    </div>
  );
}

// Where the page still shows while the on-screen keyboard is up, as { top, height };
// null without a keyboard. The keyboard covers fixed elements instead of resizing them,
// and iOS may also shift the page to bring the focused box into view.
function useKeyboardArea(active) {
  const [area, setArea] = useState(null);

  useEffect(() => {
    const vv = window.visualViewport;
    if (!active || !vv) return;
    const measure = () => {
      const covered = document.documentElement.clientHeight - vv.height;
      const keyboard = covered > 120 && vv.scale < 1.05; // not a toolbar, not a pinch-zoom
      setArea(keyboard ? { top: vv.offsetTop, height: vv.height } : null);
    };
    measure();
    vv.addEventListener("resize", measure);
    vv.addEventListener("scroll", measure);
    return () => {
      vv.removeEventListener("resize", measure);
      vv.removeEventListener("scroll", measure);
    };
  }, [active]);

  return area;
}
