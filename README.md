# Resume Tailor

Upload your resume once. For each job, paste the description or a link and get a resume written for it, checked by six judges, as Word and PDF.

## Run it with Docker

Copy `.env.example` to `.env` and fill in `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `INVITE_CODE` and `ANTHROPIC_API_KEY`. Then:

```bash
docker compose up --build
```

Open http://localhost:3000 and sign up with your invite code. On a server, put it behind HTTPS and set `BETTER_AUTH_URL` to its public address.

## Run it for development

Needs Node 22, Postgres 16, LibreOffice Writer and poppler (`pdftoppm`).

```bash
npm install
```

```bash
npm run db:migrate
```

```bash
npm run dev
```

`npm run dev` starts the website and the worker. Set `AI_MODE=sample` to work without a Claude key: answers are then canned, and the first draft contains a planted false claim so you can watch the judges catch it.

| Command | Does |
| --- | --- |
| `npm test` | Rules, link reading and file output |
| `npm run build`, then `npm run e2e` | The whole app in a browser (needs a `resume_test` database, migrated) |
| `npm run set-password -- person@example.com` | New password for someone who forgot theirs (the app sends no email) |
| `npm run previews` | Redraws template thumbnails |

## How a resume is made

1. **Profile.** The upload becomes a list of facts, each with an id. You correct it.
2. **Job.** One agent lists the requirements; another compares them with your facts and asks about gaps.
3. **Draft.** The writer cites a fact for every line. Employers, titles, dates and degrees are printed from your profile, so the model cannot change them.
4. **Judges.** Truthfulness, ATS parsing, keyword match, recruiter, hiring manager, writing quality. They work separately.
5. **Revision.** Failed findings go back to the writer, twice at most. A version that fails on truthfulness is never kept; if none passes, the rejected lines are removed.

The rules are in `src/lib/ai/judging.ts`, the prompts in `src/lib/ai/agents/`, the loop in `src/lib/pipeline.ts`, and the model name in `src/lib/ai/config.ts`.

## Limits worth knowing

- No score guarantees passing an employer's ATS. Products differ and do not publish how they rank.
- LinkedIn usually blocks automated reading. The app tries the public page once and otherwise asks you to paste. It does not log in or work around blocks.
- Original layout needs a Word upload. PDFs work with the templates.
- Resume and job text is sent to the Claude API. The model used requires 30-day data retention at Anthropic.
