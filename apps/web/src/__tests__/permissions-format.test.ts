import { describe, expect, it } from "vitest";
import { can } from "@/lib/permissions";
import { describeActivity, isOverdue, toInputDate } from "@/lib/format";

describe("permissions mirror", () => {
  it("matches the server matrix for key actions", () => {
    expect(can("AUDITOR", "task:create")).toBe(false);
    expect(can("AUDITOR", "audit:read")).toBe(true);
    expect(can("MEMBER", "project:create")).toBe(false);
    expect(can("PROJECT_MANAGER", "project:create")).toBe(true);
    expect(can("MEMBER", "task:delete")).toBe(false);
    expect(can("OWNER", "members:manage")).toBe(true);
    expect(can(null, "task:create")).toBe(false);
  });
});

describe("formatting helpers", () => {
  it("detects overdue only for unfinished tasks", () => {
    expect(isOverdue("2000-01-01", "TODO")).toBe(true);
    expect(isOverdue("2000-01-01", "DONE")).toBe(false);
    expect(isOverdue(null, "TODO")).toBe(false);
  });
  it("describes activity entries", () => {
    expect(describeActivity("task.updated", { changes: { status: { from: "TODO", to: "DONE" } } })).toBe("updated status To do → Done");
    expect(describeActivity("milestone.completed", { name: "Beta" })).toBe("completed milestone “Beta”");
  });
  it("converts dates for <input type=date>", () => {
    expect(toInputDate(new Date(2027, 0, 9))).toBe("2027-01-09");
    expect(toInputDate(null)).toBe("");
  });
});
