import { splitBlocks } from "./Grid";

const photos = (n) => Array.from({ length: n }, (_, id) => ({ id }));

test("splits a long heading into blocks that keep their list positions", () => {
  const blocks = splitBlocks({ photos: photos(130), start: 7 });
  expect(blocks.map((b) => [b.start, b.photos.length])).toEqual([[7, 60], [67, 60], [127, 10]]);
  expect(blocks.flatMap((b) => b.photos)).toEqual(photos(130));
});
test("only the last block of a heading may end mid-row", () =>
  splitBlocks({ photos: photos(200), start: 0 }).slice(0, -1)
    .forEach((b) => expect(b.photos.length % 3).toBe(0)));
