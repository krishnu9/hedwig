import ipaddr from "ipaddr.js";
import { parseHTML } from "linkedom";
import { lookup as dnsLookup } from "node:dns";
import type { LookupFunction } from "node:net";
import { Agent, ProxyAgent, fetch, type Dispatcher } from "undici";
import { UserError } from "@/lib/ai/errors";

const MAX_BYTES = 3_000_000, TIMEOUT = 15_000, MAX_HOPS = 5;
export const MIN_CHARS = 200, MAX_CHARS = 40_000;
const PASTE = "Open the posting, copy its text, and paste it here instead.";

/** Only ordinary public internet addresses. */
export function isPublicIp(ip: string): boolean {
  try {
    const a = ipaddr.process(ip); // unwraps IPv4 inside IPv6
    if (a.range() !== "unicast") return false;
    return true;
  } catch { return false; }
}

export function checkUrl(raw: string): URL {
  let u: URL;
  try { u = new URL(raw); } catch { throw new UserError("That does not look like a web address."); }
  if (u.protocol !== "https:" && u.protocol !== "http:") throw new UserError("Only http and https links can be read.");
  if (u.username || u.password || (u.port && u.port !== "80" && u.port !== "443")) throw new UserError(`That link cannot be read. ${PASTE}`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  const local = /(^|\.)(localhost|local|internal|lan|home|intranet)$/i.test(host.replace(/\.$/, "")) || !/[.:]/.test(host);
  if (local || (ipaddr.isValid(host) && !isPublicIp(host))) throw new UserError("That link points to a private address, so it was not opened.");
  return u;
}

// The address is checked at connection time, so a name cannot pass the check and then resolve elsewhere.
const guarded: LookupFunction = (host, opts, cb) => {
  dnsLookup(host, { ...opts, all: true }, (err, list) => {
    if (err) return cb(err, "", 0);
    const all = list as unknown as { address: string; family: number }[];
    if (!all.length || all.some((a) => !isPublicIp(a.address))) return cb(Object.assign(new Error("private address"), { code: "EPRIVATE" }), "", 0);
    if (opts.all) (cb as unknown as (e: null, l: typeof all) => void)(null, all);
    else cb(null, all[0]!.address, all[0]!.family);
  });
};
let dispatcher: Dispatcher | undefined;
const outbound = () => (dispatcher ??= process.env.JOB_FETCH_PROXY
  ? new ProxyAgent(process.env.JOB_FETCH_PROXY) // that proxy then decides which hosts are reachable
  : new Agent({ connect: { lookup: guarded, timeout: TIMEOUT } }));

export type FetchPage = (url: URL) => Promise<{ status: number; location: string | null; type: string; body: string }>;

const fetchPage: FetchPage = async (url) => {
  const res = await fetch(url, {
    dispatcher: outbound(), redirect: "manual", signal: AbortSignal.timeout(TIMEOUT),
    headers: { "user-agent": "Mozilla/5.0 (compatible; ResumeTailor/1.0)", accept: "text/html,text/plain;q=0.9", "accept-language": "en" },
  });
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (res.body && res.status < 300) for await (const c of res.body) {
    size += c.byteLength;
    if (size > MAX_BYTES) throw new UserError(`That page is too large to read. ${PASTE}`);
    chunks.push(c);
  } else await res.body?.cancel();
  return { status: res.status, location: res.headers.get("location"), type: res.headers.get("content-type") ?? "", body: Buffer.concat(chunks).toString("utf8") };
};

export function linkedInJobId(u: URL): string | null {
  if (!/(^|\.)linkedin\.com$/i.test(u.hostname)) return null;
  return /\/jobs\/view\/(?:[^/?]*-)?(\d{6,})/.exec(u.pathname)?.[1] ?? /^\d{6,}$/.exec(u.searchParams.get("currentJobId") ?? "")?.[0] ?? null;
}

/** Reads a job posting from a link. Every failure tells the user what to do instead. */
export async function readJobLink(raw: string, get: FetchPage = fetchPage): Promise<string> {
  let url = checkUrl(raw.trim());
  const isLinkedIn = /(^|\.)linkedin\.com$/i.test(url.hostname);
  if (isLinkedIn) {
    const id = linkedInJobId(url);
    if (!id) throw new UserError("That LinkedIn link does not point to a single job. Open the job, then copy its link, or paste the description.");
    url = new URL(`https://www.linkedin.com/jobs/view/${id}`);
  }
  const blocked = isLinkedIn ? `LinkedIn did not let the app read this job. ${PASTE}` : `That site did not let the app read the page. ${PASTE}`;
  for (let hop = 0; hop <= MAX_HOPS; hop++) {
    let page: Awaited<ReturnType<FetchPage>>;
    try { page = await get(url); } catch (e) {
      if (e instanceof UserError) throw e;
      const cause = (e as { cause?: { code?: string } }).cause;
      if (cause?.code === "EPRIVATE") throw new UserError("That link points to a private address, so it was not opened.");
      throw new UserError(`The page could not be reached. ${PASTE}`);
    }
    if (page.status >= 300 && page.status < 400 && page.location) {
      url = checkUrl(new URL(page.location, url).href);
      if (/authwall|\/login|\/signup|checkpoint/i.test(url.pathname)) throw new UserError(blocked);
      continue;
    }
    if (page.status === 404 || page.status === 410) throw new UserError("That job page no longer exists. The posting may have closed.");
    if (page.status !== 200) throw new UserError(blocked);
    if (page.type && !/html|text\/plain/i.test(page.type)) throw new UserError(`That link is a file, not a web page. ${PASTE}`);
    const text = /text\/plain/i.test(page.type) ? page.body.trim() : extractJob(page.body);
    if (text.length < MIN_CHARS) throw new UserError(`No job description was found on that page. ${PASTE}`);
    return text.slice(0, MAX_CHARS);
  }
  throw new UserError(`That link redirects too many times. ${PASTE}`);
}

const BLOCK = new Set(["P", "DIV", "LI", "UL", "OL", "BR", "H1", "H2", "H3", "H4", "H5", "H6", "SECTION", "ARTICLE", "TR", "TABLE", "DT", "DD"]);
function toText(node: Node): string {
  let out = "";
  const walk = (n: Node) => {
    if (n.nodeType === 3) { out += (n.textContent ?? "").replace(/\s+/g, " "); return; }
    const tag = (n as Element).tagName?.toUpperCase();
    if (tag === "SCRIPT" || tag === "STYLE" || tag === "NOSCRIPT" || tag === "TEMPLATE" || tag === "SVG") return;
    const block = tag && BLOCK.has(tag);
    if (block) out += "\n";
    if (tag === "LI") out += "• ";
    n.childNodes.forEach(walk);
    if (block) out += "\n";
  };
  walk(node);
  return out.split("\n").map((l) => l.replace(/\s+/g, " ").trim()).filter((l) => l && l !== "•").join("\n");
}
const htmlToText = (html: string) => toText(parseHTML(`<!doctype html><html><body>${html}</body></html>`).document.body);

type Ld = Record<string, unknown>;
function findPosting(v: unknown, depth = 0): Ld | null {
  if (!v || typeof v !== "object" || depth > 6) return null;
  if (Array.isArray(v)) { for (const x of v) { const f = findPosting(x, depth + 1); if (f) return f; } return null; }
  const o = v as Ld;
  if ([o["@type"]].flat().includes("JobPosting")) return o;
  return findPosting(o["@graph"], depth + 1);
}

/** Real pages nest a few dozen levels. Absurd nesting makes HTML parsing crawl, so it is refused up front. */
function tooDeep(html: string): boolean {
  let depth = 0;
  for (const m of html.matchAll(/<(\/?)([a-z][a-z0-9-]*)/gi)) {
    if (/^(br|img|input|meta|link|hr|source|wbr|area|base|col|embed|param|track|p|li|td|tr|th|dt|dd|option|path|circle|rect|use)$/i.test(m[2]!)) continue;
    depth = m[1] ? Math.max(0, depth - 1) : depth + 1;
    if (depth > 2000) return true;
  }
  return false;
}

export function extractJob(html: string): string {
  if (tooDeep(html)) return "";
  const { document } = parseHTML(html);
  for (const s of Array.from(document.querySelectorAll('script[type="application/ld+json"]'))) {
    let data: unknown;
    try { data = JSON.parse(s.textContent ?? ""); } catch { continue; }
    const p = findPosting(data);
    if (typeof p?.description !== "string") continue;
    // Some sites escape the HTML inside the JSON a second time.
    const raw = /&lt;\w/.test(p.description) ? htmlToText(p.description) : p.description;
    const org = p.hiringOrganization as Ld | string | undefined;
    const extra = [p.qualifications, p.skills, p.responsibilities].filter((x): x is string => typeof x === "string").map(htmlToText);
    const text = [p.title, typeof org === "string" ? org : org?.name, htmlToText(raw), ...extra].filter(Boolean).join("\n");
    if (text.length >= MIN_CHARS) return text;
  }
  const pick = (sel: string) => { const e = document.querySelector(sel); return e ? toText(e as unknown as Node) : ""; };
  const linkedIn = pick(".show-more-less-html__markup");
  if (linkedIn) return [pick(".top-card-layout__title"), pick(".topcard__org-name-link"), linkedIn].filter(Boolean).join("\n");
  document.querySelectorAll("nav, header, footer, aside, form, [role=navigation]").forEach((e) => e.remove());
  const main = pick("main") || pick("article");
  return main.length >= MIN_CHARS ? main : document.body ? toText(document.body as unknown as Node) : "";
}
