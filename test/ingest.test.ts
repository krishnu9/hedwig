import { describe, expect, it } from "vitest";
import { checkUrl, extractJob, isPublicIp, linkedInJobId, readJobLink, type FetchPage } from "@/lib/jobs/ingest";

const long = "You will build freight routing services with TypeScript. ".repeat(8);
const page = (body: string, over = {}) => ({ status: 200, location: null, type: "text/html", body, ...over });

describe("private addresses", () => {
  it.each(["127.0.0.1", "10.1.2.3", "172.16.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:10.0.0.1", "64:ff9b::a00:1"])("%s is refused", (ip) => expect(isPublicIp(ip)).toBe(false));
  it.each(["8.8.8.8", "2606:4700::1111"])("%s is allowed", (ip) => expect(isPublicIp(ip)).toBe(true));
  it.each(["http://localhost/x", "http://127.0.0.1", "http://2130706433/", "http://0x7f.1/", "http://[::1]/", "http://[::ffff:169.254.169.254]/", "http://db.internal/", "http://intranet/", "file:///etc/passwd", "ftp://a.com", "http://a.com:5432", "http://u:p@a.com", "nonsense"])("%s is refused", (u) => expect(() => checkUrl(u)).toThrow());
  it("refuses a redirect to a private address without following it", async () => {
    const asked: string[] = [];
    const get: FetchPage = async (u) => { asked.push(u.href); return page("", { status: 302, location: "http://169.254.169.254/latest" }); };
    await expect(readJobLink("https://jobs.example.com/1", get)).rejects.toThrow(/private/);
    expect(asked).toHaveLength(1);
  });
  it("gives up on endless redirects", () => expect(readJobLink("https://a.example.com", async () => page("", { status: 302, location: "/again" }))).rejects.toThrow(/too many/));
});

describe("reading postings", () => {
  it("prefers embedded job data", () => {
    const ld = { "@graph": [{ "@type": "JobPosting", title: "Router", hiringOrganization: { name: "Fernhill" }, description: `&lt;p&gt;${long}&lt;/p&gt;&lt;ul&gt;&lt;li&gt;Kafka&lt;/li&gt;&lt;/ul&gt;` }] };
    const t = extractJob(`<html><body><nav>Menu</nav><script type="application/ld+json">${JSON.stringify(ld)}</script></body></html>`);
    expect(t).toMatch(/^Router\nFernhill/); expect(t).toContain("• Kafka"); expect(t).not.toMatch(/Menu|<p>/);
  });
  it("falls back to the main text without scripts or menus", () => {
    const t = extractJob(`<html><body><header>Sign in</header><main><h1>Router</h1><p>${long}</p><script>steal()</script></main></body></html>`);
    expect(t).toContain("Router"); expect(t).not.toMatch(/steal|Sign in/);
  });
  it("reads a public LinkedIn page", () => {
    expect(extractJob(`<html><body><h1 class="top-card-layout__title">Router</h1><div class="show-more-less-html__markup"><p>${long}</p></div><p>Similar jobs</p></body></html>`)).not.toContain("Similar");
  });
  it("finds the job in LinkedIn links", () => {
    expect(linkedInJobId(new URL("https://www.linkedin.com/jobs/view/senior-dev-at-x-4455904267?trk=a"))).toBe("4455904267");
    expect(linkedInJobId(new URL("https://uk.linkedin.com/jobs/search/?currentJobId=4455904267"))).toBe("4455904267");
    expect(linkedInJobId(new URL("https://notlinkedin.com/jobs/view/4455904267"))).toBeNull();
  });
  it.each([429, 999, 403])("asks for a paste when LinkedIn answers %s", (status) => expect(readJobLink("https://www.linkedin.com/jobs/view/4455904267", async () => page("", { status }))).rejects.toThrow(/LinkedIn did not.*paste/i));
  it("asks for a paste at the LinkedIn sign-in wall", () => expect(readJobLink("https://www.linkedin.com/jobs/view/4455904267", async () => page("", { status: 302, location: "https://www.linkedin.com/authwall?x" }))).rejects.toThrow(/LinkedIn did not/));
  it("asks for a paste when the page has no description", () => expect(readJobLink("https://a.example.com", async () => page("<html><body>Loading</body></html>"))).rejects.toThrow(/No job description/));
});

it("survives a hostile, deeply nested page", async () => {
  const t = Date.now();
  await expect(readJobLink("https://a.example.com", async () => page("<div>".repeat(200_000)))).rejects.toThrow();
  expect(Date.now() - t).toBeLessThan(10_000);
});
