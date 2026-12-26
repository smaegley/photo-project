// The viewer's touch arithmetic. A view is { scale, x, y }: the photo is scaled about
// its centre, then moved by x, y. Points are measured from the centre of the screen.

export const MAX_SCALE = 5;

const clamp = (n, min, max) => Math.min(Math.max(n, min), max);

// What a finished one-finger drag means. Distances in px, dt in ms.
export function classifySwipe({ dx, dy, dt, zoomed }) {
  if (zoomed) return null;
  const across = Math.abs(dx);
  const along = Math.abs(dy);
  if (across > 2 * along && (across >= 60 || across / dt >= 0.5)) return dx < 0 ? "next" : "prev";
  if (dy >= 90 && along > 2 * across) return "close";
  return null;
}

// The size of a photo (natural size nw x nh) fitted whole into the viewport.
export function fitSize({ nw, nh, vw, vh }) {
  const ratio = Math.min(vw / nw, vh / nh);
  return { iw: nw * ratio, ih: nh * ratio };
}

// Keeps a zoomed photo covering the screen: no edge can be dragged past the matching
// screen edge, and an axis that fits is centred. iw, ih: the photo's size at 1x.
export function clampPan({ x, y, scale, vw, vh, iw, ih }) {
  const axis = (pan, size, viewport) => {
    const spare = (size * scale - viewport) / 2;
    return spare > 0 ? clamp(pan, -spare, spare) : 0;
  };
  return { x: axis(x, iw, vw), y: axis(y, ih, vh) };
}

// `view` during a pinch that began as `start` ({ view, dist, mid }): scales with the
// distance between the fingers and keeps the same bit of photo under their midpoint.
export function pinchTo({ view, dist: startDist, mid: startMid }, { dist, mid }) {
  const scale = clamp((view.scale * dist) / startDist, 1, MAX_SCALE);
  const grown = scale / view.scale;
  return {
    scale,
    x: mid.x - (startMid.x - view.x) * grown,
    y: mid.y - (startMid.y - view.y) * grown,
  };
}

// `view` rescaled to `scale`, with whatever is at `point` staying there.
export function zoomAt(view, point, scale) {
  return pinchTo({ view, dist: view.scale, mid: point }, { dist: scale, mid: point });
}
