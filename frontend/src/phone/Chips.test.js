import { personLabels } from "./Chips";

test("first names while they are unique among the selected", () =>
  expect(personLabels(["Kate Maegley", "Ryan Maegley", "Tosca"])).toEqual(["Kate", "Ryan", "Tosca"]));
test("full names for those who share a first name", () =>
  expect(personLabels(["Steve Maegley", "Kate Maegley", "Steve Moebius"]))
    .toEqual(["Steve Maegley", "Kate", "Steve Moebius"]));
