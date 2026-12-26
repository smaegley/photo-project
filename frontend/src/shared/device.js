// Which interface this device gets: the phone app or the desktop app.

export const UI_KEY = "ui"; // localStorage override: "phone" | "desktop"

// A touch device whose short side is under 500 px is a phone, in either
// orientation. An explicit override wins over the device.
export function choosePhone({ coarse, shortSide, override }) {
  if (override === "phone") return true;
  if (override === "desktop") return false;
  return coarse && shortSide < 500;
}

const traits = () => ({
  coarse: window.matchMedia("(pointer: coarse)").matches,
  shortSide: Math.min(window.screen.width, window.screen.height),
});

export function isPhone() {
  return choosePhone({ ...traits(), override: localStorage.getItem(UI_KEY) });
}

// What the device would get with no override.
export function wouldBePhone() {
  return choosePhone({ ...traits(), override: null });
}

// Store (or, with null, clear) the override and reload into that interface.
export function setUi(value) {
  if (value) localStorage.setItem(UI_KEY, value);
  else localStorage.removeItem(UI_KEY);
  window.location.reload();
}
