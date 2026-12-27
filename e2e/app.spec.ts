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
  await expect(page.getByRole("heading", { name: "Your profile" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Mentored 3 engineers")).toBeVisible();
  await shot(page, "2-profile");

  // Correct a line
  await page.getByRole("button", { name: /^Edit Mentored 3/ }).click();
  await page.getByLabel("Line", { exact: true }).fill("Mentored 4 engineers through their first on-call rotations.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Mentored 4 engineers")).toBeVisible();

  // Links to private addresses are refused before anything is fetched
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
  await page.getByLabel("Look").selectOption("technical");
  const pdf = await get("Download PDF");
  const text = (await extractText(await getDocumentProxy(new Uint8Array(pdf.body)), { mergePages: true })).text;
  expect(text).toContain("Mentored 9 engineers on call."); expect(text).toContain("Kubernetes");

  // Another account sees none of it
  const run = page.url(), job = (await page.getByRole("link", { name: "Back to the job" }).getAttribute("href"))!;
  const other = await (await browser.newContext()).newPage();
  await signUp(other, mail("other"));
  await expect(other.getByRole("heading", { name: "Start with your current resume" })).toBeVisible();
  for (const u of [run, job]) { await other.goto(u); await expect(other.getByText("Nothing here")).toBeVisible(); }
  const id = run.split("/").pop();
  for (const u of ["file?format=pdf", "preview?layout=modern", "events"]) expect((await other.request.get(`/api/runs/${id}/${u}`)).status()).toBe(404);

  // The confirmed skill is remembered; the daily limit holds
  await page.goto("/profile");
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
  for (const u of ["/applications", "/profile", job, run, "/account"]) {
    await page.goto(u);
    expect(await page.evaluate(() => document.documentElement.scrollWidth), u).toBeLessThanOrEqual(375);
  }
  await page.goto(run); await page.waitForTimeout(1500); await shot(page, "7-phone");

  // Deleting the account ends it
  await page.goto("/account");
  await page.getByLabel("Type your account email").fill(email);
  await page.getByRole("button", { name: "Delete my account" }).click();
  await expect(page).toHaveURL(/sign-up/);
  expect(errors).toEqual([]);
});
