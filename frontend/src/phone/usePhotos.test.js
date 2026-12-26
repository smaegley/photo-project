import { appendPage } from "./usePhotos";

const ids = (...list) => list.map((id) => ({ id }));

test("appends the next page in order", () =>
  expect(appendPage(ids(1, 2), ids(3, 4))).toEqual(ids(1, 2, 3, 4)));
test("drops photos that shifted onto the next page", () =>
  expect(appendPage(ids(1, 2, 3), ids(3, 4))).toEqual(ids(1, 2, 3, 4)));
