import { describe, expect, it } from "vitest";
import { freeName, placeShared } from "@/lib/profile";
import type { Fact } from "@/lib/resume/types";

const job = (id: string, text: string, org: string): Fact => ({ id, parentId: null, kind: "experience", source: "resume", text, meta: { org } });
const skill = (parentId: string | null, role?: Fact["meta"]["role"]): Fact => ({ id: "s", parentId, kind: "skill", source: "confirmed", text: "Kubernetes", meta: { note: "Ran it", role } });
const at = (own: Fact[], s: Fact) => placeShared(own, [s]).at(-1)!.parentId;

describe("skills shared between resumes", () => {
  const role = { kind: "experience" as const, text: "Engineer", org: "Northwind" };
  it("stays under its own position, even after that position was renamed", () => expect(at([job("a", "Senior Engineer", "Northwind")], skill("a", role))).toBe("a"));
  it("finds the same title and employer in another resume", () => expect(at([job("x", "Engineer", "Lumen"), job("b", "Engineer", "Northwind")], skill("a", role))).toBe("b"));
  it("goes to the general list when the employer differs", () => expect(at([job("x", "Engineer", "Lumen")], skill("a", role))).toBeNull());
  it("goes to the general list when it was never tied to a position", () => expect(at([job("a", "Engineer", "Northwind")], skill(null))).toBeNull());
});

it("numbers a resume name that is taken", () => {
  expect(freeName("Backend", [])).toBe("Backend");
  expect(freeName("backend", ["Backend", "Backend 2"])).toBe("backend 3");
  expect(freeName("  ", [])).toBe("My resume");
  expect(freeName("x".repeat(200), ["x".repeat(80)]).length).toBeLessThanOrEqual(80);
});
