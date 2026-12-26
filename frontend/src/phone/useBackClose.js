// Makes the phone's back button close the top layer (viewer, sheet) instead of
// leaving the site. There is no router: each open layer owns one history entry, whose
// state records how many layers were open: { phoneLayer: 1 }, { phoneLayer: 2 }...
import { useEffect, useRef } from "react";

const layers = [];      // open layers, bottom first: { close }
let travelling = false; // a history.go() of ours hasn't landed yet
let scheduled = false;
let listening = false;

const entryDepth = () => window.history.state?.phoneLayer || 0;

// Brings the history in line with the open layers. It compares rather than counts, so
// several layers closing at once make one jump, and an entry with no layer behind it
// (left by a reload, or reached with Forward) is stepped back over.
function sync() {
  scheduled = false;
  if (travelling) return; // onPopState calls again
  const extra = entryDepth() - layers.length;
  if (extra > 0) {
    travelling = true;
    window.history.go(-extra);
  }
  for (let depth = entryDepth() + 1; depth <= layers.length; depth++) {
    window.history.pushState({ phoneLayer: depth }, "");
  }
}

// Deferred past the current render, so StrictMode's open-close-open is one open.
function scheduleSync() {
  if (!listening) {
    listening = true;
    window.addEventListener("popstate", onPopState);
    // The grid positions itself; the browser would undo that on every close.
    window.history.scrollRestoration = "manual";
  }
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(sync);
}

function onPopState() {
  if (travelling) travelling = false;
  else while (layers.length > entryDepth()) layers.pop().close();
  sync();
}

// Call it from something that is mounted from page load at least once, so that a
// reload with a layer open is tidied up.
export function useBackClose(open, onClose) {
  const onCloseRef = useRef(onClose);
  useEffect(() => { onCloseRef.current = onClose; });

  useEffect(() => {
    scheduleSync();
    if (!open) return;
    const layer = { close: () => onCloseRef.current() };
    layers.push(layer);
    return () => {
      const i = layers.indexOf(layer);
      if (i < 0) return; // the back button closed it
      layers.splice(i, 1);
      scheduleSync();
    };
  }, [open]);
}
