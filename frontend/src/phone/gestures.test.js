import { clampPan, classifySwipe, fitSize, pinchTo, zoomAt } from "./gestures";

test.each([
  ["60 px left", { dx: -60, dy: 10, dt: 1000 }, "next"],
  ["60 px right", { dx: 60, dy: -10, dt: 1000 }, "prev"],
  ["a short fast flick left", { dx: -30, dy: 5, dt: 60 }, "next"],
  ["a short fast flick right", { dx: 30, dy: 5, dt: 60 }, "prev"],
  ["a short slow drag", { dx: -59, dy: 0, dt: 1000 }, null],
  ["90 px down", { dx: 20, dy: 90, dt: 1000 }, "close"],
  ["not far enough down", { dx: 0, dy: 89, dt: 1000 }, null],
  ["up", { dx: 0, dy: -200, dt: 200 }, null],
  ["a diagonal drag", { dx: -120, dy: 100, dt: 200 }, null],
  ["a swipe while zoomed", { dx: -200, dy: 0, dt: 200, zoomed: true }, null],
  ["a downward swipe while zoomed", { dx: 0, dy: 200, dt: 200, zoomed: true }, null],
])("classifySwipe: %s", (_, swipe, want) => {
  expect(classifySwipe({ zoomed: false, ...swipe })).toBe(want);
});

const view = { vw: 400, vh: 800 };

test("clampPan centres an image smaller than the viewport", () => {
  expect(clampPan({ x: 50, y: -70, scale: 1, ...view, iw: 400, ih: 300 })).toEqual({ x: 0, y: 0 });
});

test.each([
  ["left edge", { x: 999, y: 0 }, { x: 300, y: 0 }],
  ["right edge", { x: -999, y: 0 }, { x: -300, y: 0 }],
  ["top edge", { x: 0, y: 999 }, { x: 0, y: 200 }],
  ["bottom edge", { x: 0, y: -999 }, { x: 0, y: -200 }],
  ["within the edges", { x: 100, y: -50 }, { x: 100, y: -50 }],
])("clampPan: %s", (_, pan, want) => {
  // 400x480 at 2.5x is 1000x1200: 300 px over on each side, 200 px above and below.
  expect(clampPan({ ...pan, scale: 2.5, ...view, iw: 400, ih: 480 })).toEqual(want);
});

test("clampPan clamps only the axis that overflows", () => {
  expect(clampPan({ x: 999, y: 999, scale: 2, ...view, iw: 400, ih: 300 })).toEqual({ x: 200, y: 0 });
});

test("fitSize fits the whole image in the viewport", () => {
  expect(fitSize({ nw: 2000, nh: 1000, ...view })).toEqual({ iw: 400, ih: 200 });
  expect(fitSize({ nw: 1000, nh: 4000, ...view })).toEqual({ iw: 200, ih: 800 });
});

// Where a point of the image lands on screen, both measured from the centre.
const onScreen = (v, point) => ({ x: v.x + point.x * v.scale, y: v.y + point.y * v.scale });

test("zoomAt keeps the tapped point still", () => {
  const tap = { x: 80, y: -120 };
  expect(onScreen(zoomAt({ scale: 1, x: 0, y: 0 }, tap, 2.5), tap)).toEqual(tap);
});

test("pinchTo scales with the fingers and follows their midpoint", () => {
  const start = { view: { scale: 2, x: 30, y: 10 }, dist: 100, mid: { x: 50, y: 50 } };
  const v = pinchTo(start, { dist: 150, mid: { x: 70, y: 20 } });
  expect(v.scale).toBe(3);
  // The image point that was under the fingers is still under them.
  const point = { x: (50 - 30) / 2, y: (50 - 10) / 2 };
  expect(onScreen(v, point)).toEqual({ x: 70, y: 20 });
});

test("pinchTo stays within 1x and 5x", () => {
  const start = { view: { scale: 2, x: 0, y: 0 }, dist: 100, mid: { x: 0, y: 0 } };
  expect(pinchTo(start, { dist: 1000, mid: start.mid }).scale).toBe(5);
  expect(pinchTo(start, { dist: 1, mid: start.mid }).scale).toBe(1);
});
