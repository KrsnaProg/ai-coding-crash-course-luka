import { describe, it, expect } from "vitest";
import { formatWatchTime } from "./utils";

describe("formatWatchTime", () => {
  it("shows whole minutes up to 120 minutes", () => {
    expect(formatWatchTime(2700)).toBe("45 min");
    expect(formatWatchTime(7200)).toBe("120 min");
  });

  it("switches to hours once past 120 minutes, even by under half a minute", () => {
    expect(formatWatchTime(7224)).toBe("2.0 h");
    expect(formatWatchTime(45000)).toBe("12.5 h");
  });
});
