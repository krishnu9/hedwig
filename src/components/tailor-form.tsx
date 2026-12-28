"use client";
import Image from "next/image";
import { useState } from "react";
import type { Result } from "@/app/actions";
import { ActionForm } from "./forms";

type Q = { skill: string; question: string };
type Look = { id: string; name: string; about: string };

function Gap({ q, i, roles, known }: { q: Q; i: number; roles: { id: string; label: string }[]; known: boolean }) {
  const [yes, set] = useState(false);
  if (known) return <div className="gap"><span><strong>{q.skill}</strong> </span><span className="tag">Confirmed by you</span></div>;
  return (
    <fieldset className="gap">
      <legend>{q.question}</legend>
      <div className="seg">
        <input type="radio" id={`g${i}y`} name={`gap.${i}`} value="yes" onChange={() => set(true)} /><label htmlFor={`g${i}y`}>Yes, I have</label>
        <input type="radio" id={`g${i}n`} name={`gap.${i}`} value="no" defaultChecked onChange={() => set(false)} /><label htmlFor={`g${i}n`}>No</label>
      </div>
      {yes && (
        <div className="grid2">
          <div className="field"><label htmlFor={`n${i}`}>How you used {q.skill}</label><input className="input" id={`n${i}`} name={`note.${i}`} placeholder="Ran 3 services on it for two years" required maxLength={400} /></div>
          <div className="field"><label htmlFor={`w${i}`}>Where</label>
            <select className="input" id={`w${i}`} name={`where.${i}`} defaultValue=""><option value="">Not tied to one position</option>{roles.map((r) => <option key={r.id} value={r.id}>{r.label}</option>)}</select>
          </div>
        </div>
      )}
    </fieldset>
  );
}

export function TailorForm({ action, questions, confirmed, roles, looks, canKeep }: {
  action: (p: Result, f: FormData) => Promise<Result>; questions: Q[]; confirmed: string[]; roles: { id: string; label: string }[]; looks: Look[]; canKeep: boolean;
}) {
  return (
    <ActionForm action={action} submit="Tailor my resume" busy="Starting" reach>
      {questions.length > 0 && (
        <section className="panel stack">
          <div><h2>Do you have these?</h2><p>The job asks for them and this resume does not mention them. A yes is saved for all your resumes. Anything left at no stays off the resume.</p></div>
          <div>{questions.map((q, i) => <Gap key={q.skill} q={q} i={i} roles={roles} known={confirmed.includes(q.skill)} />)}</div>
        </section>
      )}
      <section className="panel stack">
        <div><h2>How should it look?</h2><p>You can switch afterwards without starting over.</p></div>
        <div className="picks" role="radiogroup" aria-label="Resume look">
          <div className="pick">
            <input type="radio" id="l-original" name="layout" value="original" disabled={!canKeep} defaultChecked={canKeep} />
            <label htmlFor="l-original"><span className="pick__own">Your own Word file</span><strong>Original layout</strong>{canKeep ? "Your fonts, spacing and order, with new wording." : "Needs a Word upload. This one is a PDF."}</label>
          </div>
          {looks.map((l, i) => (
            <div className="pick" key={l.id}>
              <input type="radio" id={`l-${l.id}`} name="layout" value={l.id} defaultChecked={!canKeep && i === 1} />
              <label htmlFor={`l-${l.id}`}><Image src={`/templates/${l.id}.png`} alt={`${l.name} template`} width={680} height={880} sizes="(max-width: 480px) 50vw, 260px" /><strong>{l.name}</strong>{l.about}</label>
            </div>
          ))}
        </div>
      </section>
    </ActionForm>
  );
}
