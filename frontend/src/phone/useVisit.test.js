import { beforeEach, describe, expect, it } from "vitest";
import { isVisitDue, VISIT_GAP_MS, visitTracker } from "./useVisit";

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

describe("visitTracker", () => {
  const ANSWER = { new_since: "2026-12-20T08:00:00", new_count: 5 };
  const HOURS = 60 * 60 * 1000;
  let time, online, answer, log, tracker;

  beforeEach(() => {
    time = 0;
    online = true;
    answer = () => Promise.resolve(ANSWER);
    log = [];
    tracker = visitTracker({
      now: () => time,
      isOnline: () => online,
      callVisit: () => { log.push("call"); return answer(); },
      onVisit: (r) => log.push(r),
      onFreshVisit: () => log.push("fresh"),
      reloadPage: () => log.push("reload"),
    });
  });

  const openThenLeave = async () => {
    await tracker.open();
    log.length = 0;
    time += 5 * HOURS;
  };
  const fail = () => Promise.reject(new TypeError("Load failed"));

  it("opening records the visit once, without a fresh start", async () => {
    await Promise.all([tracker.open(), tracker.open()]);
    expect(log).toEqual(["call", ANSWER]);
  });

  it("a failed call on opening does nothing, online or not", async () => {
    answer = fail;
    await tracker.open();
    expect(log).toEqual(["call"]);
  });

  it("coming back within the gap does nothing", async () => {
    await tracker.open();
    log.length = 0;
    time += 4 * HOURS;
    await tracker.comeBack();
    expect(log).toEqual([]);
  });

  it("coming back after the gap starts fresh before the answer arrives", async () => {
    await openThenLeave();
    const done = tracker.comeBack();
    expect(log).toEqual(["fresh", "call"]);
    await tracker.comeBack(); // another return while waiting
    await done;
    expect(log).toEqual(["fresh", "call", ANSWER]);
  });

  it("a failure while online reloads the page", async () => {
    await openThenLeave();
    answer = fail;
    await tracker.comeBack();
    expect(log).toEqual(["fresh", "call", "reload"]);
  });

  it("offline leaves everything alone, and the next return tries again", async () => {
    await openThenLeave();
    online = false;
    await tracker.comeBack();
    expect(log).toEqual([]);
    online = true;
    await tracker.comeBack();
    expect(log).toEqual(["fresh", "call", ANSWER]);
  });

  it("going offline during the call does not reload, and the next return tries again", async () => {
    await openThenLeave();
    answer = () => { online = false; return fail(); };
    await tracker.comeBack();
    expect(log).toEqual(["fresh", "call"]);
    online = true;
    answer = () => Promise.resolve(ANSWER);
    await tracker.comeBack();
    expect(log.slice(2)).toEqual(["fresh", "call", ANSWER]);
  });
});
