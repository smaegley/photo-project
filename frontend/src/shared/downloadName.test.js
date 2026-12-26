import { buildDownloadName } from "./downloadName";
test("slide with card note", () => expect(buildDownloadName(
  { origin: "slide", magazine_id: 3, slide_in_mag: 7, notes: "Card: 'Grand Canyon, south rim'" }))
  .toBe("Mag03_Slide07_Grand-Canyon-south-rim.jpg"));
test("scan keeps its filename", () => expect(buildDownloadName(
  { origin: "scan", original_filename: "1980s_0119_a.JPG" })).toBe("1980s_0119_a.JPG"));
test("digital without a filename", () => expect(buildDownloadName({ origin: "digital" })).toBeNull());
test("no detail yet", () => expect(buildDownloadName(null)).toBeNull());
