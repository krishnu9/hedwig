import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { expect, test, type Page } from "@playwright/test";
import { extractText, getDocumentProxy } from "unpdf";
import { SAMPLE_JOB, sampleDocx } from "../test/fixtures";

mkdirSync(".tmp/shots", { recursive: true });
const shot = (p: Page, name: string) => p.screenshot({ path: `.tmp/shots/${name}.png`, fullPage: true });
const mail = (n: string) => `${n}-${Date.now()}@example.com`;
async function signUp(p: Page, email: string, code = "e2e-code") {
  await p.goto("/sign-up");
  await p.getByLabel("Your name").fill("Jordan Avery");
  await p.getByLabel("Email").fill(email);
  await p.getByLabel("Password").fill("a-long-password");
  await p.getByLabel("Invite code").fill(code);
  await p.getByRole("button", { name: "Create account" }).click();
}

test("sign-up needs the invite code, also when the API is called directly", async ({ page, request }) => {
  await signUp(page, mail("x"), "wrong");
  await expect(page.getByText("invite code is not right")).toBeVisible();
  const r = await request.post("/api/auth/sign-up/email", { data: { email: mail("y"), password: "a-long-password", name: "Y" }, headers: { origin: "http://localhost:3100" } });
  expect(r.status()).toBe(403);
});

test("signed-out visitors reach nothing", async ({ page, request }) => {
  await page.goto("/profile");
  await expect(page).toHaveURL(/sign-in/);
  expect((await request.get("/api/runs/x/file?format=pdf")).status()).toBe(404);
});

test("health check reports the database and the worker", async ({ request }) => {
  await expect.poll(async () => (await request.get("/api/health")).json()).toEqual({ ok: true, database: true, worker: true });
});

test("pages carry a script policy that the app itself keeps to", async ({ page }) => {
  const blocked: string[] = [];
  page.on("console", (m) => { if (/Content Security Policy/i.test(m.text())) blocked.push(m.text()); });
  const r = await page.goto("/sign-in");
  expect(r!.headers()["content-security-policy"]).toMatch(/script-src 'self' 'nonce-[^']+' 'strict-dynamic';/);
  expect(r!.headers()).not.toHaveProperty("x-powered-by");
  expect(await page.evaluate(() => { const s = document.createElement("div"); s.innerHTML = "<img src=x onerror='window.hacked=1'>"; document.body.append(s); return new Promise((ok) => setTimeout(() => ok("hacked" in window), 300)); })).toBe(false);
  blocked.length = 0; // that one was meant to be blocked
  await signUp(page, mail("policy"));
  await expect(page.getByRole("heading", { name: "Start with your current resume" })).toBeVisible();
  expect(blocked).toEqual([]);
});

test("a password can be changed, which signs out other devices", async ({ page, browser }) => {
  const email = mail("password");
  const signIn = async (p: Page, password: string) => { await p.goto("/sign-in"); await p.getByLabel("Email").fill(email); await p.getByLabel("Password").fill(password); await p.getByRole("button", { name: "Sign in" }).click(); };
  await signUp(page, email);
  await expect(page.getByRole("heading", { name: "Start with your current resume" })).toBeVisible();
  const other = await (await browser.newContext()).newPage();
  await signIn(other, "a-long-password");
  await expect(other.getByRole("heading", { name: "No applications yet" })).toBeVisible();
  const change = async (current: string) => { await page.getByLabel("Current password").fill(current); await page.getByLabel("New password").fill("another-password"); await page.getByRole("button", { name: "Change password" }).click(); };
  await page.goto("/account");
  await change("wrong-password");
  await expect(page.getByText("The current password is not right.")).toBeVisible();
  await change("a-long-password");
  await expect(page.getByText("Saved.")).toBeVisible();
  await shot(page, "13-account");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Account", exact: true })).toBeVisible();
  await other.goto("/account");
  await expect(other).toHaveURL(/sign-in/);
  await signIn(other, "another-password");
  await expect(other.getByRole("heading", { name: "No applications yet" })).toBeVisible();
});

test("too large a file is refused before it is sent", async ({ page }) => {
  await signUp(page, mail("large"));
  await page.getByLabel("Resume file").setInputFiles({ name: "big.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(7 * 1024 * 1024) });
  await expect(page.getByText("That file is over 4 MB.")).toBeVisible();
});

test("starting or editing in two tabs at once happens only once", async ({ page, context }) => {
  await signUp(page, mail("twice"));
  await page.getByLabel("Resume file").setInputFiles({ name: "cv.docx", mimeType: "application/octet-stream", buffer: await sampleDocx() });
  await page.getByRole("button", { name: "Read my resume" }).click();
  await expect(page.getByRole("heading", { name: "Your resumes" })).toBeVisible({ timeout: 30_000 });
  await page.goto("/applications/new");
  await page.getByLabel("Job description or link").fill(SAMPLE_JOB);
  await page.getByRole("button", { name: "Read this job" }).click();
  await expect(page.getByRole("button", { name: "Tailor my resume" })).toBeVisible({ timeout: 30_000 });
  const job = page.url();
  const second = await context.newPage();
  await second.goto(job);
  const tabs = [page, second];
  await Promise.all(tabs.map((p) => p.getByRole("button", { name: "Tailor my resume" }).click()));
  await expect.poll(() => tabs.filter((p) => /\/runs\//.test(p.url())).length).toBeGreaterThan(0);
  await page.goto(job);
  await expect(page.locator("a[href^='/runs/']")).toHaveCount(1);
  const run = (await page.locator("a[href^='/runs/']").getAttribute("href"))!;
  for (const p of tabs) { await p.goto(run); await expect(p.getByText(/judges passed/)).toBeVisible({ timeout: 60_000 }); }
  for (const [i, p] of tabs.entries()) { await p.getByRole("button", { name: /^Edit: Mentored 3/ }).click(); await p.getByLabel("Line", { exact: true }).fill(`Mentored engineers, tab ${i}.`); }
  await Promise.all(tabs.map((p) => p.getByRole("button", { name: "Save line" }).click()));
  await expect.poll(async () => (await Promise.all(tabs.map((p) => p.getByText("changed in another tab").count()))).reduce((a, b) => a + b)).toBe(1);
});

test("from upload to download", async ({ page, browser }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const email = mail("jordan");
  await signUp(page, email);
  await expect(page.getByRole("heading", { name: "Start with your current resume" })).toBeVisible();
  await shot(page, "1-upload");

  // A wrong file is explained
  await page.getByLabel("Resume file").setInputFiles({ name: "cv.docx", mimeType: "application/octet-stream", buffer: Buffer.from("hello") });
  await page.getByRole("button", { name: "Read my resume" }).click();
  await expect(page.getByText("not a Word (.docx) or PDF")).toBeVisible();

  await page.getByLabel("Resume file").setInputFiles({ name: "cv.docx", mimeType: "application/octet-stream", buffer: await sampleDocx() });
  await page.getByRole("button", { name: "Read my resume" }).click();
  await expect(page.getByRole("heading", { name: "Your resumes" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "cv", exact: true }).click();
  await expect(page.getByText("Mentored 3 engineers")).toBeVisible();
  await shot(page, "2-profile");

  // Correct a line
  await page.getByRole("button", { name: /^Edit Mentored 3/ }).click();
  await page.getByLabel("Line", { exact: true }).fill("Mentored 4 engineers through their first on-call rotations.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Mentored 4 engineers")).toBeVisible();

  // Links to private addresses are refused before anything is fetched
  const resume = page.url();
  await page.getByRole("link", { name: "All resumes" }).click();
  await page.getByRole("link", { name: "Tailor to a job" }).click();
  await page.getByLabel("Job description or link").fill("http://169.254.169.254/latest/meta-data");
  await page.getByRole("button", { name: "Read this job" }).click();
  await expect(page.getByText("private address")).toBeVisible();
  await page.getByLabel("Job description or link").fill(SAMPLE_JOB);
  await page.getByRole("button", { name: "Read this job" }).click();

  // Gap questions
  await expect(page.getByRole("heading", { name: "Do you have these?" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("group", { name: /Kubernetes/ }).getByText("Yes, I have").click();
  await page.getByLabel("How you used Kubernetes").fill("Deployed the settlement service on it");
  await shot(page, "3-job");
  await page.getByRole("button", { name: "Tailor my resume" }).click();
  await expect(page.getByRole("heading", { name: "Tailoring your resume" })).toBeVisible();
  await expect(page.getByText("Truthfulness", { exact: true })).toBeVisible({ timeout: 30_000 });
  await shot(page, "4-progress");

  // The first sample draft holds a planted false claim; the judges catch it and a revision fixes it
  await expect(page.getByText("6 of 6 judges passed this resume after 2 drafts.")).toBeVisible({ timeout: 60_000 });
  await expect(page.getByText("47%")).toHaveCount(0);
  await expect(page.getByText("Kubernetes: Deployed the settlement service on it")).toBeVisible();
  await expect(page.getByAltText("Page 1 of the resume")).toBeVisible();
  await expect(page.getByText("Drawing the preview")).toHaveCount(0, { timeout: 30_000 });
  await shot(page, "5-result");

  const get = async (label: string) => { const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: label }).click()]); return { name: d.suggestedFilename(), body: readFileSync(await d.path()) }; };
  const word = await get("Download Word");
  expect(word.name).toBe("Jordan Avery Resume.docx"); expect(word.body.subarray(0, 2).toString()).toBe("PK");
  writeFileSync(".tmp/e2e-original.docx", word.body);

  // Edit by hand: an unsupported number is flagged, and the new text reaches the file
  await page.getByRole("button", { name: /^Edit: Mentored 4/ }).click();
  await page.getByLabel("Line", { exact: true }).fill("Mentored 9 engineers on call.");
  await page.getByRole("button", { name: "Save line" }).click();
  await expect(page.getByText("The number 9 is not in the facts behind this line.")).toBeVisible();
  await expect(page.getByText("You have edited this resume since")).toBeVisible();
  await page.getByRole("button", { name: "To correct, 1" }).click();
  await expect(page.locator(".lines > li:visible")).toHaveCount(1);
  await page.getByRole("button", { name: /^All / }).click();
  await page.getByLabel("Look").selectOption("technical");
  const pdf = await get("Download PDF");
  const text = (await extractText(await getDocumentProxy(new Uint8Array(pdf.body)), { mergePages: true })).text;
  expect(text).toContain("Mentored 9 engineers on call."); expect(text).toContain("Kubernetes");

  // Another account sees none of it
  const run = page.url(), job = (await page.getByRole("link", { name: "Back to the job" }).getAttribute("href"))!;
  const other = await (await browser.newContext()).newPage();
  await signUp(other, mail("other"));
  await expect(other.getByRole("heading", { name: "Start with your current resume" })).toBeVisible();
  for (const u of [run, job, resume]) { await other.goto(u); await expect(other.getByText("Nothing here")).toBeVisible(); }
  const id = run.split("/").pop();
  for (const u of ["file?format=pdf", "preview?layout=modern", "events"]) expect((await other.request.get(`/api/runs/${id}/${u}`)).status()).toBe(404);

  // The confirmed skill is remembered; the daily limit holds
  await page.goto(resume);
  await expect(page.getByText("Confirmed by you").first()).toBeVisible();
  for (let i = 0; i < 2; i++) {
    await page.goto(job); await page.getByRole("button", { name: "Tailor my resume" }).click();
    await expect(page.getByText(/judges passed/)).toBeVisible({ timeout: 60_000 });
  }
  await page.goto(job); await page.getByRole("button", { name: "Tailor my resume" }).click();
  await expect(page.getByText("limit of 3 tailored resumes")).toBeVisible();

  await page.goto("/applications"); await expect(page.getByRole("link", { name: "Resume ready" })).toBeVisible(); await shot(page, "6-list");

  // Phone width: nothing runs off the side
  await page.setViewportSize({ width: 375, height: 800 });
  for (const u of ["/applications", "/profile", resume, job, run, "/account"]) {
    await page.goto(u);
    await expect(page.locator("h1")).toBeVisible();
    // The page clips what runs past its edge, so its own width cannot tell; the parts inside can.
    expect(await page.evaluate(() => [...document.querySelectorAll("main *")].filter((e) => e.getBoundingClientRect().right > innerWidth + 1).map((e) => e.className || e.tagName)), u).toEqual([]);
  }
  await page.goto(run); await page.waitForTimeout(1500); await shot(page, "7-phone");

  // Deleting the account ends it
  await page.goto("/account");
  await page.getByLabel("Type your account email").fill(email);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(/sign-up/);
  expect(errors).toEqual([]);
});

test("two resumes stay apart and share confirmed skills", async ({ page, browser }) => {
  const FIRST = "Built a settlement service", SECOND = "Ran the PostgreSQL warehouse behind nightly finance reports.";
  const file = async (name: string, firstLine?: string) => ({ name, mimeType: "application/octet-stream", buffer: await sampleDocx({ firstLine }) });
  const upload = async (f: Awaited<ReturnType<typeof file>>, button: string) => { await page.getByLabel("Resume file").setInputFiles(f); await page.getByRole("button", { name: button }).click(); };
  const open = async (name: string) => { await page.goto("/profile"); await page.getByRole("link", { name, exact: true }).click(); await expect(page.getByRole("heading", { name, exact: true, level: 1 })).toBeVisible(); };
  const addJob = async (resume?: string) => {
    await page.goto("/applications/new");
    if (resume) await page.getByLabel("Resume to tailor from").selectOption({ label: resume });
    await page.getByLabel("Job description or link").fill(SAMPLE_JOB);
    await page.getByRole("button", { name: "Read this job" }).click();
    await expect(page.getByRole("heading", { name: "Tailoring from" })).toBeVisible({ timeout: 30_000 });
    return page.url();
  };
  const tailor = async () => { await page.getByRole("button", { name: "Tailor my resume" }).click(); await expect(page.getByText(/judges passed/)).toBeVisible({ timeout: 60_000 }); };
  await signUp(page, mail("two"));
  await upload(await file("Backend.docx"), "Read my resume");
  await expect(page.getByRole("link", { name: "Backend", exact: true })).toBeVisible({ timeout: 30_000 });

  // One resume: nothing to choose. The skill is confirmed under a position both resumes have.
  await page.goto("/applications/new");
  await expect(page.getByLabel("Resume to tailor from")).toHaveCount(0);
  const backendJob = await addJob();
  await page.getByRole("group", { name: /Kubernetes/ }).getByText("Yes, I have").click();
  await page.getByLabel("How you used Kubernetes").fill("Deployed the settlement service on it");
  await page.getByLabel("Where").selectOption({ label: "Senior Software Engineer, Northwind Pay" });
  await tailor();
  const backendRun = page.url();
  await expect(page.getByText("Written from Backend.")).toBeVisible();
  await expect(page.getByText(FIRST).first()).toBeVisible();

  // A second upload adds a resume, and a repeated name gets a number
  await page.goto("/profile");
  await upload(await file("Backend.docx", SECOND), "Add resume");
  await expect(page.getByRole("link", { name: "Backend 2", exact: true })).toBeVisible({ timeout: 30_000 });
  await shot(page, "8-resumes");
  await open("Backend 2");
  await expect(page.getByText(SECOND)).toBeVisible();
  await expect(page.getByText("You said: Deployed the settlement service on it")).toBeVisible();
  await page.getByLabel("Name of this resume").fill("backend");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByText("Another resume already has that name.")).toBeVisible();
  await page.getByLabel("Name of this resume").fill("Data");
  await page.getByRole("button", { name: "Save name" }).click();
  await expect(page.getByRole("heading", { name: "Data", exact: true })).toBeVisible();
  await page.getByLabel("Phone").fill("+1 415 555 0199");
  await page.getByRole("button", { name: "Save contact details" }).click();
  await expect(page.getByText("Saved.")).toBeVisible();
  await shot(page, "9-resume");
  await open("Backend");
  await expect(page.getByLabel("Phone")).toHaveValue("+1 415 555 0134");
  await expect(page.getByText(SECOND)).toHaveCount(0);

  // The other resume is used when picked, and suggested the next time
  const dataJob = await addJob("Data");
  await shot(page, "10-job");
  await tailor();
  const dataRun = page.url();
  await expect(page.getByText(SECOND).first()).toBeVisible();
  await expect(page.getByText(FIRST)).toHaveCount(0);
  await page.goto("/applications/new");
  await expect(page.getByLabel("Resume to tailor from").locator("option:checked")).toHaveText("Data");
  await page.goto("/applications");
  for (const name of ["Data", "Backend"]) await expect(page.getByRole("cell", { name, exact: true })).toBeVisible();
  await shot(page, "11-list");

  // Switching compares again and leaves the finished resume alone
  await page.goto(dataJob);
  await page.getByText("Use a different resume").click();
  await page.getByRole("button", { name: "Use this resume" }).click();
  await expect(page.getByRole("heading", { name: "Tailoring from Backend" })).toBeVisible({ timeout: 30_000 });
  await page.goto(dataRun);
  await expect(page.getByText("Written from Data.")).toBeVisible();

  // Replacing one file leaves the other resume and the shared skill alone
  await open("Data");
  await upload(await file("new.docx", "Moved the finance reports to Kafka."), "Replace file");
  await expect(page.getByText("Moved the finance reports to Kafka.")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(SECOND)).toHaveCount(0);
  await expect(page.getByText("You said: Deployed the settlement service on it")).toBeVisible();
  await open("Backend");
  await expect(page.getByText(FIRST)).toBeVisible();

  // Someone else can neither open this resume nor start a job from it
  const backend = page.url(), id = backend.split("/").pop()!;
  const other = await (await browser.newContext()).newPage();
  await signUp(other, mail("thief"));
  await expect(other.getByRole("heading", { name: "Start with your current resume" })).toBeVisible();
  await other.goto(backend); await expect(other.getByText("Nothing here")).toBeVisible();
  await other.goto("/profile");
  for (const name of ["Mine.docx", "Mine too.docx"]) {
    await other.getByLabel("Resume file").setInputFiles(await file(name));
    await other.getByRole("button", { name: /Read my resume|Add resume/ }).click();
    await expect(other.getByRole("link", { name: name.replace(".docx", ""), exact: true })).toBeVisible({ timeout: 30_000 });
  }
  await other.goto("/applications/new");
  await other.locator("#resume option").first().evaluate((o, v) => { (o as HTMLOptionElement).value = v; (o as HTMLOptionElement).selected = true; }, id);
  await other.getByLabel("Job description or link").fill(SAMPLE_JOB);
  await other.getByRole("button", { name: "Read this job" }).click();
  await expect(other.getByText("Choose which resume to use.")).toBeVisible();

  // Deleting a position keeps the skill confirmed under it; deleting the resume keeps what was made from it
  await page.getByRole("button", { name: "Remove", exact: true }).nth(1).click();
  await page.getByRole("button", { name: "Remove", exact: true }).nth(1).click();
  await expect(page.getByText("Northwind Pay")).toHaveCount(0);
  await expect(page.getByText("You said: Deployed the settlement service on it")).toBeVisible();
  await page.getByRole("button", { name: "Delete resume" }).click();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Your resumes" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Backend", exact: true })).toHaveCount(0);
  await open("Data");
  await expect(page.getByText("You said: Deployed the settlement service on it")).toBeVisible();
  await page.goto(backendJob);
  await expect(page.getByRole("heading", { name: "Choose a resume for this job" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Tailor my resume" })).toHaveCount(0);
  await shot(page, "12-deleted");
  await page.getByRole("button", { name: "Use this resume" }).click();
  await expect(page.getByRole("heading", { name: "Tailoring from Data" })).toBeVisible({ timeout: 30_000 });

  // The original layout still works after its resume is gone, including for a new edit
  await page.goto(backendRun);
  await page.getByRole("button", { name: /^Edit: Mentored 3/ }).click();
  await page.getByLabel("Line", { exact: true }).fill("Mentored engineers on call.");
  await page.getByRole("button", { name: "Save line" }).click();
  await expect(page.getByText("You have edited this resume since")).toBeVisible();
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Download PDF" }).click()]);
  expect((await extractText(await getDocumentProxy(new Uint8Array(readFileSync(await d.path()))), { mergePages: true })).text).toContain("Mentored engineers on call.");
});
