# Hedwig, the resume tailor

Upload one resume, or several for different kinds of roles. For each job, pick the resume to start from, paste the description or a link and get a resume written for it, checked by six judges, as Word and PDF.

## What it looks like

The person, the job and the scores are made up, from the app's sample mode.

**The finished resume.** Six judges score it, and you download it as Word or PDF.

![The finished resume with the six judges' scores beside a preview of the page](docs/screenshots/result.png)

**Before writing, it asks about gaps.** Anything you do not confirm stays off the resume. You also pick the look here.

![Questions about skills the job asks for, and a choice of five layouts](docs/screenshots/job-questions.png)

**Your facts.** Your upload becomes a list you can correct, and each tailored line comes from it.

![Experience from an uploaded resume as lines that can be edited or removed](docs/screenshots/profile.png)

## Run it on your own computer, with your Claude plan

This uses the Claude account signed in to Claude Code on your computer. No API key is needed.

You need [Claude Code](https://claude.com/claude-code), Node 22, Docker, LibreOffice and poppler. On a Mac with Homebrew: `brew install node@22 poppler` and `brew install --cask libreoffice docker`.

First time only:

1. Sign in to Claude: `claude auth login`
2. Copy `.env.example` to `.env`. Fill in `BETTER_AUTH_SECRET` and choose any `INVITE_CODE`. Leave `AI_MODE=cli`.
3. `npm install`
4. `npm run db:up`, which starts the database in Docker
5. `npm run db:migrate`

After that, whenever you want to use it, start Docker and run:

```bash
npm run db:up && npm run dev
```

Open http://localhost:3000. The first time, sign up with your invite code. Stop the app with Ctrl+C.

For everyday use, the production version is faster and uses less memory. Build it once after each update, then start it:

```bash
npm run build
npm run db:up && npm run serve
```

- Calls count towards your Claude plan's usage limits. A job description takes 2 calls, and a tailored resume usually 6 to 18.
- The app is reachable only from your computer and allows one account. Anthropic does not permit serving other people through a personal plan. To share or host it, use `AI_MODE=live` with a Gemini API key.
- An `ANTHROPIC_API_KEY` in your environment is ignored in this mode.
- The worker runs outside Docker because a container cannot use your computer's Claude sign-in.

## Run it with Docker and a Gemini API key

Copy `.env.example` to `.env` and fill in `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `INVITE_CODE` and `GEMINI_API_KEY` (see [Gemini key and models](#gemini-key-and-models)). Then:

```bash
docker compose up --build
```

Open http://localhost:3000 and sign up with your invite code. It answers only on this machine. On a server, put a reverse proxy with HTTPS in front and set `BETTER_AUTH_URL` to its public https address. If the proxy runs elsewhere, set `APP_BIND` to the address to listen on.

## Gemini key and models

With `AI_MODE=live`, answers come from the Gemini API. Make a key at https://aistudio.google.com/apikey and set it as `GEMINI_API_KEY`. Turn on billing for the key's project: on the free plan Google uses what you send, here people's resumes, to improve its products, and the request limits are low.

| Setting | Used for | Default |
| --- | --- | --- |
| `GEMINI_READ_MODEL` | Turning resumes and job postings into data | `gemini-3.5-flash-lite` |
| `GEMINI_WRITE_MODEL` | Writing and revising the resume | `gemini-helium` |
| `GEMINI_JUDGE_MODEL` | Comparing the job with the facts, and the judges | `gemini-helium` |

Any model works that supports structured output and the thinking levels low, medium and high. Restart or redeploy after a change.

## Host it on Vercel

`vercel.json` describes everything. Pushing to `main` deploys it.

- **Website:** Next.js. The build applies database migrations, in production only.
- **Background work:** a Vercel queue in place of the worker, because the free plan stops an always-on worker after some days. One call may take 5 minutes there, so a tailored resume is made one step per call.
- **PDFs and previews:** LibreOffice in the container from `converter/`, which only the website can reach.
- **Database:** Neon, added under Storage in the Vercel project. It sets `DATABASE_URL`.

Settings to add in the project, for Production: `AI_MODE=live`, `GEMINI_API_KEY`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` (the site's https address) and `INVITE_CODE`. Previews of pull requests have no database, so they only show that the build works.

## Keep it running

- **Settings** are checked at the start. If one is missing or wrong, the program says which and stops.
- **Health:** `GET /api/health` answers 200 when the database can be reached and 503 when not. `"worker": false` means nothing is processing uploads and jobs.
- **Logs** go to standard output, one JSON object per line in Docker (`LOG_FORMAT=json`). Values from failed queries are left out, because they can hold resume text.
- **Restarts:** the worker gets 20 seconds to finish. Work it could not finish starts over at the next start, or about two minutes after a crash.
- **Backup**, and restore into an empty database:

```bash
docker compose exec -T db pg_dump -U resume -Fc resume > backup.dump
docker compose exec -T db pg_restore -U resume -d resume --clean --if-exists < backup.dump
```

  For the database started with `npm run db:up`, add `-f docker-compose.local.yml` after `docker compose`.
- **Update:** make a backup, get the new code, then `docker compose up -d --build`. Without Docker: stop the app, `npm ci`, `npm run db:migrate`, `npm run build`, and start it.


## Run it for development

Needs Node 22, Postgres 16 (`npm run db:up` starts one in Docker), LibreOffice Writer and poppler (`pdftoppm`).

```bash
npm install
```

```bash
npm run db:migrate
```

```bash
npm run dev
```

`npm run dev` starts the website and the worker. Set `AI_MODE=sample` to work without an AI: answers are then canned, and the first draft contains a planted false claim so you can watch the judges catch it.

| Command | Does |
| --- | --- |
| `npm test` | Rules, settings, link reading, file output and the steps of a run (needs a `resume_test` database, migrated) |
| `npm run lint`, `npm run typecheck` | Static checks |
| `npm run build`, then `npm run e2e` | The whole app in a browser (needs a `resume_test` database, migrated) |
| `npm run set-password -- person@example.com` | New password for someone who forgot theirs (the app sends no email) |
| `npm run previews` | Redraws template thumbnails |

CI runs all of these on every pull request, and builds the Docker image.

## How a resume is made

1. **Resumes.** Each upload becomes a named resume with its own contact details and a list of facts, each with an id. You correct it. Skills you confirm while tailoring are shared by all your resumes.
2. **Job.** One agent lists the requirements; another compares them with the facts of the resume you picked and asks about gaps.
3. **Draft.** The writer cites a fact for every line. Employers, titles, dates and degrees are printed from that resume, so the model cannot change them.
4. **Judges.** Truthfulness, ATS parsing, keyword match, recruiter, hiring manager, writing quality. They work separately.
5. **Revision.** Failed findings go back to the writer, twice at most. A version that fails on truthfulness is never kept; if none passes, the rejected lines are removed.

The rules are in `src/lib/ai/judging.ts`, the prompts in `src/lib/ai/agents/`, the loop in `src/lib/pipeline.ts`, the model names in `src/lib/ai/config.ts`, and the ways of reaching Gemini and Claude in `src/lib/ai/providers/`.

## Limits worth knowing

- No score guarantees passing an employer's ATS. Products differ and do not publish how they rank.
- LinkedIn usually blocks automated reading. The app tries the public page once and otherwise asks you to paste. It does not log in or work around blocks.
- Original layout needs a Word upload. PDFs work with the templates.
- Resume and job text is sent to Google with `AI_MODE=live`; the terms of the paid or free Gemini plan apply. With `AI_MODE=cli` it is sent to Anthropic, and your Claude account's privacy settings apply.
