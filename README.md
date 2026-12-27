# Resume Tailor

Upload one resume, or several for different kinds of roles. For each job, pick the resume to start from, paste the description or a link and get a resume written for it, checked by six judges, as Word and PDF.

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

- Calls count towards your Claude plan's usage limits. A job description takes 2 calls, and a tailored resume usually 6 to 18.
- The app is reachable only from your computer and allows one account. Anthropic does not permit serving other people through a personal plan. To share or host it, use `AI_MODE=live` with an API key.
- An `ANTHROPIC_API_KEY` in your environment is ignored in this mode.
- The worker runs outside Docker because a container cannot use your computer's Claude sign-in.

## Run it with Docker and an API key

Copy `.env.example` to `.env` and fill in `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `INVITE_CODE` and `ANTHROPIC_API_KEY`. Then:

```bash
docker compose up --build
```

Open http://localhost:3000 and sign up with your invite code. On a server, put it behind HTTPS and set `BETTER_AUTH_URL` to its public address.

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

`npm run dev` starts the website and the worker. Set `AI_MODE=sample` to work without Claude: answers are then canned, and the first draft contains a planted false claim so you can watch the judges catch it.

| Command | Does |
| --- | --- |
| `npm test` | Rules, link reading and file output |
| `npm run build`, then `npm run e2e` | The whole app in a browser (needs a `resume_test` database, migrated) |
| `npm run set-password -- person@example.com` | New password for someone who forgot theirs (the app sends no email) |
| `npm run previews` | Redraws template thumbnails |

## How a resume is made

1. **Resumes.** Each upload becomes a named resume with its own contact details and a list of facts, each with an id. You correct it. Skills you confirm while tailoring are shared by all your resumes.
2. **Job.** One agent lists the requirements; another compares them with the facts of the resume you picked and asks about gaps.
3. **Draft.** The writer cites a fact for every line. Employers, titles, dates and degrees are printed from that resume, so the model cannot change them.
4. **Judges.** Truthfulness, ATS parsing, keyword match, recruiter, hiring manager, writing quality. They work separately.
5. **Revision.** Failed findings go back to the writer, twice at most. A version that fails on truthfulness is never kept; if none passes, the rejected lines are removed.

The rules are in `src/lib/ai/judging.ts`, the prompts in `src/lib/ai/agents/`, the loop in `src/lib/pipeline.ts`, the model name in `src/lib/ai/config.ts`, and the two ways of reaching Claude in `src/lib/ai/providers/`.

## Limits worth knowing

- No score guarantees passing an employer's ATS. Products differ and do not publish how they rank.
- LinkedIn usually blocks automated reading. The app tries the public page once and otherwise asks you to paste. It does not log in or work around blocks.
- Original layout needs a Word upload. PDFs work with the templates.
- Resume and job text is sent to Anthropic. With an API key, the model used requires 30-day data retention. With `AI_MODE=cli`, your Claude account's privacy settings apply.
