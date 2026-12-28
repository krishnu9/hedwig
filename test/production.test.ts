import { DrizzleQueryError } from "drizzle-orm";
import JSZip from "jszip";
import { describe, expect, it, vi } from "vitest";
import { readEnv } from "@/lib/env";
import { describeError, log } from "@/lib/log";
import { openDocx } from "@/lib/resume/docx-xml";

const good = { NODE_ENV: "production", DATABASE_URL: "postgres://a:b@db:5432/x", BETTER_AUTH_SECRET: "x".repeat(44), BETTER_AUTH_URL: "http://localhost:3000", INVITE_CODE: "hello", AI_MODE: "cli" };

describe("settings", () => {
  it("accepts a complete set", () => expect(readEnv(good, "web")).toEqual({ problems: [], warnings: [] }));
  it.each<[string, object, RegExp]>([
    ["a missing database", { DATABASE_URL: "" }, /DATABASE_URL is not set/],
    ["a wrong database address", { DATABASE_URL: "localhost" }, /DATABASE_URL must look like/],
    ["a missing secret", { BETTER_AUTH_SECRET: undefined }, /BETTER_AUTH_SECRET is not set/],
    ["a short secret", { BETTER_AUTH_SECRET: "short" }, /shorter than 32/],
    ["a missing address", { BETTER_AUTH_URL: "" }, /BETTER_AUTH_URL is not set/],
    ["a misspelt mode", { AI_MODE: "Live" }, /AI_MODE is "Live"/],
    ["the API without a key", { AI_MODE: "live" }, /ANTHROPIC_API_KEY/],
    ["the Claude sign-in on Vercel, where there is none", { VERCEL: "1" }, /On Vercel, use live/],
  ])("refuses %s", (_, change, message) => {
    const { problems } = readEnv({ ...good, ...change }, "web");
    expect(problems).toHaveLength(1);
    expect(problems[0]).toMatch(message);
  });
  it("asks the worker only for what it uses", () => expect(readEnv({ DATABASE_URL: good.DATABASE_URL }, "worker").problems).toEqual([]));
  it("warns about plain http on a public address", () => {
    expect(readEnv({ ...good, BETTER_AUTH_URL: "http://resumes.example.com" }, "web").warnings[0]).toMatch(/not https/);
  });
});

describe("log", () => {
  it("leaves the values of a failed query out", () => {
    const e = new DrizzleQueryError("insert into facts values ($1)", ["Jordan Avery earned 90k"], new Error("connection reset"));
    expect(e.message).toContain("Jordan"); // the reason for this rule
    const text = JSON.stringify(describeError(e));
    expect(text).not.toContain("Jordan");
    expect(text).toContain("insert into facts");
    expect(text).toContain("connection reset");
  });
  it("writes one JSON object per line when asked", () => {
    vi.stubEnv("LOG_FORMAT", "json");
    const out = vi.spyOn(console, "error").mockImplementation(() => {});
    log.error("It broke", new Error("why"), { run: "r1" });
    expect(JSON.parse(out.mock.calls[0]![0] as string)).toMatchObject({ level: "error", message: "It broke", run: "r1", error: "why" });
    vi.unstubAllEnvs(); out.mockRestore();
  });
});

describe("Word files", () => {
  it("stops unpacking a file that is far larger than it says", async () => {
    const zip = new JSZip();
    zip.file("word/document.xml", `<a>${" ".repeat(30_000_000)}</a>`);
    const file = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
    expect(file.length).toBeLessThan(100_000);
    // Claims to hold 10 bytes, in the local header and in the directory.
    file.writeUInt32LE(10, 22);
    file.writeUInt32LE(10, file.lastIndexOf(Buffer.from("PK\x01\x02", "latin1")) + 24);
    await expect(openDocx(file)).rejects.toThrow("document too large");
  });
});
