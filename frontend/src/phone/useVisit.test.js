import { describe, expect, it } from "vitest";
import { isVisitDue, VISIT_GAP_MS } from "./useVisit";

describe("isVisitDue", () => {
  const last = Date.UTC(2026, 11, 26, 8);

  it("waits four hours", () => {
    expect(VISIT_GAP_MS).toBe(4 * 60 * 60 * 1000);
  });

  it("is not due at or within the gap", () => {
    expect(isVisitDue(last, last)).toBe(false);
    expect(isVisitDue(last, last + VISIT_GAP_MS)).toBe(false);
  });

  it("is due once more than the gap has passed", () => {
    expect(isVisitDue(last, last + VISIT_GAP_MS + 1)).toBe(true);
    expect(isVisitDue(last, last + 3 * 24 * 60 * 60 * 1000)).toBe(true);
  });
});
