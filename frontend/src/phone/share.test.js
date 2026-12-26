import { canShareFile, isShareBroken, prepareShare, shareName } from "./share";

afterEach(() => vi.unstubAllGlobals());

test.each([
  ["scan", { origin: "scan", original_filename: "1980s_0119_a.JPG" }, "1980s_0119_a.jpg"],
  ["HEIC digital", { origin: "digital", original_filename: "IMG_0601.HEIC" }, "IMG_0601.jpg"],
  ["slide", { origin: "slide", magazine_id: 3, slide_in_mag: 7, notes: "Card: 'Zion Park'" },
    "Mag03_Slide07_Zion-Park.jpg"],
  ["name without an extension", { origin: "scan", original_filename: "scan 12" }, "scan 12.jpg"],
  ["no detail", undefined, "photo-42.jpg"],
  ["no file name in the detail", { origin: "digital", original_filename: null }, "photo-42.jpg"],
])("shareName: %s", (_, detail, want) => expect(shareName(detail, { id: 42 })).toBe(want));

test("prepareShare wraps the image as a named JPEG file", async () => {
  vi.stubGlobal("fetch", async () => new Response("bytes"));
  const file = await prepareShare("/api/display/a.JPG", "a.jpg");
  expect([file.name, file.type, await file.text()]).toEqual(["a.jpg", "image/jpeg", "bytes"]);
});

test("prepareShare rejects an error response rather than sharing it", async () => {
  vi.stubGlobal("fetch", async () => new Response("gone", { status: 404 }));
  await expect(prepareShare("/api/display/a.JPG", "a.jpg")).rejects.toThrow("404");
});

test("prepareShare stops when aborted", async () => {
  vi.stubGlobal("fetch", (_, { signal }) => new Promise((_, reject) => {
    signal.addEventListener("abort", () => reject(signal.reason));
  }));
  const abort = new AbortController();
  const file = prepareShare("/api/display/a.JPG", "a.jpg", abort.signal);
  abort.abort();
  await expect(file).rejects.toThrow(expect.objectContaining({ name: "AbortError" }));
});

test.each([
  ["AbortError", false],
  ["InvalidStateError", false],
  ["NotAllowedError", true],
  ["TypeError", true],
])("isShareBroken: %s", (name, want) => expect(isShareBroken({ name })).toBe(want));

test("canShareFile asks the browser, and is false where it cannot be asked", () => {
  vi.stubGlobal("navigator", {});
  expect(canShareFile("f")).toBe(false);
  vi.stubGlobal("navigator", { canShare: ({ files }) => files[0] === "f" });
  expect([canShareFile("f"), canShareFile("g")]).toEqual([true, false]);
});
