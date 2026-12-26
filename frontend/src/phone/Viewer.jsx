import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api } from "../api";
import { dateWords } from "./dateWords";
import { classifySwipe, clampPan, fitSize, pinchTo, zoomAt } from "./gestures";
import InfoSheet from "./InfoSheet";
import { canShareFile, isShareBroken, prepareShare, shareName } from "./share";
import { useDetail } from "./useDetail";

const TAP_SLOP = 10;       // px a finger may wander and still be a tap
const TAP_MS = 400;
const DOUBLE_TAP_MS = 280;
const DOUBLE_TAP_SCALE = 2.5;
const SLIDE_GAP = 20;      // px between neighbouring photos
const LOAD_AHEAD = 15;     // photos before the end of the loaded ones
const FIT = { scale: 1, x: 0, y: 0 };

// Full-screen photo: swipe sideways for the next, pinch or double-tap to zoom, swipe
// down to close. The previous and next photos are always in place either side, which
// also preloads them. Finger-following is written straight to the DOM, not rendered.
export default function Viewer({ photos, total, index, onIndex, onClose, onLoadMore, onFilter }) {
  const [controls, setControls] = useState(true);
  const [infoOpen, setInfoOpen] = useState(false);
  const [back, setBack] = useState(null); // { id, url } while showing a photo's back
  const [broken, setBroken] = useState({}); // photo id -> true if its picture failed to load

  const rootRef = useRef(null);
  const stageRef = useRef(null);
  const stripRef = useRef(null);
  const zoomRef = useRef(null);       // the current photo's zoomable box
  const viewRef = useRef(FIT);
  const pointersRef = useRef(new Map()); // pointerId -> { x, y } from the stage's centre
  const gestureRef = useRef(null);
  const lastTapRef = useRef(null);    // { x, y, t }
  const tapTimerRef = useRef(null);
  const closeTimerRef = useRef(null);
  const enterFromRef = useRef(0);     // px from its place that a new current photo starts

  const photo = photos[index];
  const backUrl = back?.id === photo.id ? back.url : null;
  const loaded = useDetail(photo.id);

  const onPictureResult = (id, ok) =>
    setBroken((prev) => (!!prev[id] === !ok ? prev : { ...prev, [id]: !ok }));

  // ---- drawing ----
  const setView = useCallback((view, animate) => {
    viewRef.current = view;
    const box = zoomRef.current;
    if (!box) return;
    box.style.transition = animate ? "transform .25s ease-out" : "none";
    box.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.scale})`;
  }, []);

  // Moves the row of photos; dragged down, it uncovers the grid.
  const setStrip = useCallback((x, y, animate) => {
    const time = animate ? ".25s ease-out" : "0s";
    stripRef.current.style.transition = `transform ${time}`;
    stripRef.current.style.transform = `translate(${x}px, ${y}px)`;
    rootRef.current.style.transition = `background-color ${time}`;
    rootRef.current.style.backgroundColor = `rgba(0, 0, 0, ${Math.max(1 - y / 500, 0)})`;
  }, []);

  const clampView = (view) => {
    const img = zoomRef.current.querySelector("img.full");
    if (!img?.naturalWidth) return FIT; // nothing to zoom (yet)
    const { clientWidth: vw, clientHeight: vh } = stageRef.current;
    const size = fitSize({ nw: img.naturalWidth, nh: img.naturalHeight, vw, vh });
    return { scale: view.scale, ...clampPan({ ...view, vw, vh, ...size }) };
  };

  // ---- moving between photos ----
  const go = (step, fromX = 0) => {
    const target = index + step;
    if (target < 0 || target >= photos.length) {
      if (target >= photos.length && target < total) onLoadMore();
      setStrip(0, 0, true);
      return;
    }
    setView(FIT);
    enterFromRef.current = fromX + step * (stageRef.current.clientWidth + SLIDE_GAP);
    onIndex(target);
  };

  // The new current photo starts where the finger left it and slides into place.
  useLayoutEffect(() => {
    setStrip(enterFromRef.current, 0, false);
    enterFromRef.current = 0;
    stripRef.current.getBoundingClientRect(); // apply that before animating from it
    setStrip(0, 0, true);
  }, [index, setStrip]);

  useEffect(() => {
    if (index >= photos.length - LOAD_AHEAD && photos.length < total) onLoadMore();
  }, [index, photos.length, total, onLoadMore]);

  const closeDownwards = () => {
    setStrip(0, stageRef.current.clientHeight, true);
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    closeTimerRef.current = setTimeout(onClose, still ? 0 : 200);
  };

  useEffect(() => {
    rootRef.current.focus({ preventScroll: true });
    const onResize = () => setView(FIT); // turning the phone
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      clearTimeout(tapTimerRef.current);
      clearTimeout(closeTimerRef.current);
    };
  }, [setView]);

  const onKeyDown = (e) => {
    if (infoOpen) return;
    if (e.key === "Escape") onClose();
    if (e.key === "ArrowLeft") go(-1);
    if (e.key === "ArrowRight") go(1);
  };

  // ---- touch ----
  const fromCentre = (e) => {
    const box = stageRef.current.getBoundingClientRect();
    return { x: e.clientX - box.left - box.width / 2, y: e.clientY - box.top - box.height / 2 };
  };

  const fingers = () => {
    const [a, b] = [...pointersRef.current.values()];
    return { dist: Math.hypot(a.x - b.x, a.y - b.y) || 1, mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 } };
  };

  // `afterPinch`: the finger left over from a pinch may pan, but not swipe or tap.
  const startDrag = (at, t, afterPinch) => {
    gestureRef.current = {
      type: "drag", at, t, afterPinch, moved: false, axis: null,
      view: viewRef.current,
      // Mid-slide, pick the row up from where it is.
      stripX: new DOMMatrixReadOnly(getComputedStyle(stripRef.current).transform).m41,
    };
  };

  const onPointerDown = (e) => {
    if (closeTimerRef.current || pointersRef.current.size === 2) return;
    stageRef.current.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, fromCentre(e));
    if (pointersRef.current.size === 1) {
      startDrag(fromCentre(e), e.timeStamp, false);
    } else {
      setStrip(0, 0, true);
      gestureRef.current = { type: "pinch", view: viewRef.current, ...fingers() };
    }
  };

  const onPointerMove = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    const at = fromCentre(e);
    pointersRef.current.set(e.pointerId, at);
    const g = gestureRef.current;

    if (g.type === "pinch") {
      setView(clampView(pinchTo(g, fingers())));
      return;
    }
    const dx = at.x - g.at.x;
    const dy = at.y - g.at.y;
    if (!g.moved && Math.hypot(dx, dy) < TAP_SLOP) return;
    g.moved = true;
    if (g.view.scale > 1) {
      setView(clampView({ ...g.view, x: g.view.x + dx, y: g.view.y + dy }));
    } else if (!g.afterPinch) {
      g.axis ??= Math.abs(dx) > Math.abs(dy) ? "x" : "y";
      if (g.axis === "x") {
        const atEnd = dx > 0 ? index === 0 : index === photos.length - 1;
        setStrip(g.stripX + (atEnd ? dx / 3 : dx), 0, false);
      } else {
        setStrip(g.stripX, Math.max(dy, 0), false);
      }
    }
  };

  const onPointerUp = (e) => {
    if (!pointersRef.current.delete(e.pointerId)) return;
    const g = gestureRef.current;

    if (g.type === "pinch") {
      const [left] = pointersRef.current.values();
      if (left) startDrag(left, e.timeStamp, true);
      return;
    }
    const at = fromCentre(e);
    const [dx, dy, dt] = [at.x - g.at.x, at.y - g.at.y, e.timeStamp - g.t];
    const zoomed = g.view.scale > 1;
    if (g.afterPinch || (zoomed && g.moved)) return;
    if (!g.moved) {
      setStrip(0, 0, true);
      if (dt < TAP_MS) onTap(at, e.timeStamp);
      return;
    }
    const swipe = classifySwipe({ dx, dy, dt: dt || 1, zoomed });
    if (swipe === "close") closeDownwards();
    else if (swipe) go(swipe === "next" ? 1 : -1, g.stripX + dx);
    else setStrip(0, 0, true);
  };

  // The phone took the touch over (a call, the system's own gesture).
  const onPointerCancel = (e) => {
    if (!pointersRef.current.delete(e.pointerId)) return;
    const [left] = pointersRef.current.values();
    if (left) startDrag(left, e.timeStamp, true);
    setStrip(0, 0, true);
  };

  const onTap = (at, t) => {
    clearTimeout(tapTimerRef.current);
    const last = lastTapRef.current;
    if (last && t - last.t < DOUBLE_TAP_MS && Math.hypot(at.x - last.x, at.y - last.y) < 40) {
      lastTapRef.current = null;
      const zoomed = viewRef.current.scale > 1;
      setView(zoomed ? FIT : clampView(zoomAt(FIT, at, DOUBLE_TAP_SCALE)), true);
      return;
    }
    lastTapRef.current = { ...at, t };
    tapTimerRef.current = setTimeout(() => setControls((shown) => !shown), DOUBLE_TAP_MS);
  };

  // ---- info sheet ----
  const openInfo = () => {
    if (loaded.failed) loaded.retry(); // opening the sheet is a new attempt
    setInfoOpen(true);
  };
  const closeInfo = useCallback(() => setInfoOpen(false), []);
  const flip = (url) => {
    setView(FIT);
    setBack(url && { id: photo.id, url });
    setInfoOpen(false); // it would cover what was asked for
  };

  return (
    <div className="phone-viewer" ref={rootRef} tabIndex={-1} onKeyDown={onKeyDown}
         role="dialog" aria-modal="true" aria-label="Photo">
      <div className="phone-stage" ref={stageRef} onPointerDown={onPointerDown} onPointerMove={onPointerMove}
           onPointerUp={onPointerUp} onPointerCancel={onPointerCancel}>
        <div className="phone-strip" ref={stripRef}>
          {[-1, 0, 1].map((offset) => {
            const p = photos[index + offset];
            if (!p) return null;
            const src = (offset === 0 && backUrl) || p.display_url;
            const isFront = src === p.display_url;
            return (
              <div key={p.id} className="phone-slide" aria-hidden={offset !== 0}
                   style={{ left: `calc(${offset} * (100% + ${SLIDE_GAP}px))` }}>
                <div className="phone-zoom" ref={offset === 0 ? zoomRef : null}>
                  <Picture key={src} src={src} thumb={isFront ? p.thumb_url : null}
                           alt={isFront ? p.caption || `Photo, ${dateWords(p)}` : "Back of the photo"}
                           onResult={isFront ? (ok) => onPictureResult(p.id, ok) : undefined} />
                </div>
              </div>
            );
          })}
        </div>
      </div>

      <div className={`phone-viewer-top ${controls ? "" : "hidden"}`}>
        <button aria-label="Back to the photos" onClick={onClose}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2"
               strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M15 4.5 7.5 12l7.5 7.5" /></svg>
        </button>
        <p role="status">
          {(index + 1).toLocaleString()} of {total.toLocaleString()}{backUrl && " · Back"}
        </p>
        <button aria-label="Photo details" onClick={openInfo}>
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
               strokeLinecap="round" aria-hidden="true">
            <circle cx="12" cy="12" r="9.5" /><path d="M12 11v5.5" /><path d="M12 7.5v.01" strokeWidth="2.6" />
          </svg>
        </button>
      </div>
      <div className={`phone-viewer-bottom ${controls ? "" : "hidden"}`}>
        {/* The file name needs the detail; without one there is still a plain name. */}
        {!broken[photo.id] && (
          <ShareButton key={photo.id} photo={photo}
                       name={loaded.detail || loaded.failed ? shareName(loaded.detail, photo) : null} />
        )}
      </div>

      <InfoSheet open={infoOpen} onClose={closeInfo} photo={photo} loaded={loaded} showingBack={!!backUrl}
                 onFlip={flip} onFilter={onFilter} />
    </div>
  );
}

// Share / Save (§16.6): the phone's share sheet where the browser can share files,
// otherwise a plain download link. Keyed by photo id, so it starts over for each one.
function ShareButton({ photo, name }) {
  const [way, setWay] = useState(null); // null while preparing, then "share" or "download"
  const fileRef = useRef(null);

  // Fetched ahead of the tap: the browser only allows share() directly in one.
  useEffect(() => {
    if (!name) return;
    const abort = new AbortController();
    setWay(null);
    prepareShare(photo.display_url, name, abort.signal).then(
      (file) => {
        if (abort.signal.aborted) return;
        fileRef.current = file;
        setWay(canShareFile(file) ? "share" : "download");
      },
      () => !abort.signal.aborted && setWay("download")
    );
    return () => abort.abort();
  }, [photo.display_url, name]);

  const log = () => api.logUsage("download", photo.source_file);
  const share = () => {
    navigator.share({ files: [fileRef.current] }).then(log, (e) => {
      if (isShareBroken(e)) setWay("download");
    });
  };

  if (way === "download") {
    return <a className="phone-share" href={photo.display_url} download={name} onClick={log}>Download</a>;
  }
  return (
    <button className="phone-share" onClick={share} disabled={!way}
            aria-label={way ? undefined : "Preparing the photo"}>
      {way ? "Share / Save" : <span className="phone-spinner" />}
    </button>
  );
}

// The grid's thumbnail stands in until the full picture arrives. `onResult` (optional) is
// told whether it did.
function Picture({ src, thumb, alt, onResult }) {
  const [state, setState] = useState("loading"); // "loading" | "loaded" | "failed"
  const [thumbFailed, setThumbFailed] = useState(false);
  if (state === "failed") return <p className="phone-photo-failed">Couldn’t load this photo</p>;
  return (
    <>
      {state === "loading" && thumb && !thumbFailed && (
        <img src={thumb} alt="" draggable={false} onError={() => setThumbFailed(true)} />
      )}
      <img className="full" src={src} alt={alt} draggable={false}
           onLoad={() => { setState("loaded"); onResult?.(true); }}
           onError={() => { setState("failed"); onResult?.(false); }} />
    </>
  );
}
