"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState, useTransition } from "react";
import { editLine } from "@/app/actions";
import type { Progress as Steps } from "@/db/schema";
import { Check, Open } from "./icons";

export function Progress({ id, initial }: { id: string; initial: Steps }) {
  const [steps, set] = useState(initial);
  const router = useRouter();
  const [attempt, again] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new attempt opens a new connection
  useEffect(() => {
    let retry: ReturnType<typeof setTimeout> | undefined;
    const es = new EventSource(`/api/runs/${id}/events`);
    // The browser reconnects after a dropped connection, but gives up for good after an error page, such as during a restart.
    es.onerror = () => { if (es.readyState === EventSource.CLOSED) retry = setTimeout(() => again((n) => n + 1), 5000); };
    es.onmessage = (e) => {
      const d = JSON.parse(e.data) as { status: string; progress: Steps };
      set(d.progress);
      if (d.status === "done" || d.status === "failed") { es.close(); router.refresh(); }
    };
    return () => { es.close(); clearTimeout(retry); };
  }, [id, router, attempt]);
  return (
    <ol className="steps" aria-live="polite">
      {!steps.length && <li><span className="spin" /><span>Waiting to start</span></li>}
      {steps.map((s, i) => (
        <li key={i}>{s.state === "running" ? <span className="spin" /> : s.state === "done" && !s.note?.includes("needs work") ? <Check label="Done" /> : <Open label={s.state === "failed" ? "Stopped" : "Needs work"} />}<span>{s.step}</span><span className="quiet">{s.note ?? (s.state === "running" ? "working" : "")}</span></li>
      ))}
    </ol>
  );
}

export function Preview({ id, version, layouts, initial }: { id: string; version: string; layouts: { id: string; name: string }[]; initial: string }) {
  const [layout, setLayout] = useState(initial);
  const [pages, setPages] = useState(1);
  const [state, setState] = useState<"loading" | "ok" | "error">("loading");
  const src = (p: number) => `/api/runs/${id}/preview?layout=${layout}&page=${p}&v=${version}`;
  const change = (l: string) => { setLayout(l); setPages(1); setState("loading"); };
  const loaded = (p: number) => { if (p === 1) setState("ok"); if (p < 6) setPages((n) => (n === p ? p + 1 : n)); };
  // An image can finish before React attaches onLoad, so page 1 is also checked when it mounts.
  // biome-ignore lint/correctness/useExhaustiveDependencies: "loaded" only sets state, and a stable function keeps React from calling this on every render
  const first = useCallback((el: HTMLImageElement | null) => { if (el?.complete && el.naturalWidth) loaded(1); }, []);
  const file = (f: string) => `/api/runs/${id}/file?layout=${layout}&format=${f}`;
  return (
    <section className="proof" aria-label="Finished resume">
      <div className="proof__tools">
      <div className="field"><label htmlFor="look">Look</label>
        <select className="input" id="look" value={layout} onChange={(e) => change(e.target.value)}>{layouts.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}</select>
      </div>
      <a className="btn btn--primary" href={file("docx")} download>Download Word</a>
      <a className="btn" href={file("pdf")} download>Download PDF</a>
      </div>
      <p className="help" hidden={state === "ok"} role="status">{state === "loading" ? "Drawing the preview" : state === "error" ? "The preview could not be drawn. The downloads may still work." : ""}</p>
      <div className="proof__pages" hidden={state === "error"}>
      {Array.from({ length: pages }, (_, i) => i + 1).map((p) => (
        // biome-ignore lint/performance/noImgElement: drawn for the signed-in user only, so the image optimizer, which has no sign-in, cannot fetch it
        <img key={`${layout}-${version}-${p}`} className="sheet" src={src(p)} width={935} height={1210} alt={`Page ${p} of the resume`}
          ref={p === 1 ? first : undefined} hidden={p === 1 && state === "error"} onLoad={() => loaded(p)}
          onError={() => (p === 1 ? setState("error") : setPages(p - 1))} />
      ))}
      </div>
    </section>
  );
}

export function EditableLine({ runId, versionId, lineId, text, chip, warn, children }: { runId: string; versionId: string; lineId: string; text: string; chip?: boolean; warn?: boolean; children?: React.ReactNode }) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [back, setBack] = useState(false); // after editing, the keyboard returns to the button that opened it
  const [pending, start] = useTransition();
  const send = (t: string) => start(async () => { const r = await editLine(runId, versionId, lineId, t); if (r.error) setError(r.error); else setDraft(null); });
  const open = { type: "button" as const, autoFocus: back, onClick: () => { setError(""); setDraft(text); setBack(true); }, "aria-label": `Edit: ${text}` };
  if (draft === null && chip) return <button {...open} className={warn ? "chip chip--warn" : "chip"}>{text}</button>;
  if (draft === null) return <div className="fact"><div>{text}{children}</div><button {...open} className="link">Edit</button></div>;
  return (
    <div className="stack" style={{ gap: "var(--space-xs)" }}>
      <textarea className="input" aria-label="Line" value={draft} rows={3} autoFocus onChange={(e) => setDraft(e.target.value)} maxLength={1000} />
      <div className="row">
        <button type="button" className="btn" disabled={pending || !draft.trim()} aria-busy={pending} onClick={() => send(draft)}>Save line</button>
        <button type="button" className="link" disabled={pending} onClick={() => send("")}>Remove line</button>
        <button type="button" className="link" disabled={pending} onClick={() => setDraft(null)}>Cancel</button>
      </div>
      {error && <p className="help help--error" role="alert">{error}</p>}
    </div>
  );
}
