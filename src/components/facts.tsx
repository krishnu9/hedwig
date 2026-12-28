"use client";
import { useId, useState } from "react";
import { deleteFact, saveFact } from "@/app/actions";
import type { Fact, FactKind } from "@/lib/resume/types";
import { ActionForm, Confirm, Field } from "./forms";

const isEntry = (k: FactKind) => k === "experience" || k === "project" || k === "education";
const NAMES: Record<FactKind, [string, string]> = {
  experience: ["Job title", "Employer"], project: ["Project", "Detail"], education: ["Degree", "School"],
  bullet: ["Line", ""], skill: ["Skill", ""], certification: ["Certification", ""], summary: ["Summary", ""],
};

function Inputs({ kind, fact }: { kind: FactKind; fact?: Fact }) {
  const [text, org] = NAMES[kind];
  const id = useId();
  if (isEntry(kind)) return (
    <div className="grid2">
      <Field label={text} name="text" defaultValue={fact?.text} autoFocus required />
      <Field label={org} name="org" defaultValue={fact?.meta.org} />
      <Field label="Start" name="start" placeholder="Mar 2021" defaultValue={fact?.meta.start} />
      <Field label="End" name="end" placeholder="Present" defaultValue={fact?.meta.end} />
      <Field label="Location" name="location" defaultValue={fact?.meta.location} />
    </div>
  );
  if (kind === "skill" || kind === "certification") return (
    <div className="grid2">
      <Field label={text} name="text" defaultValue={fact?.text} autoFocus required />
      {kind === "skill" && <Field label="Group" name="group" placeholder="Languages" defaultValue={fact?.meta.group} />}
    </div>
  );
  return <div className="field"><label htmlFor={id}>{text}</label><textarea className="input" id={id} name="text" rows={3} defaultValue={fact?.text} autoFocus required /></div>;
}

/** One fact with its actions. A skill can be a chip, which opens for editing when pressed. */
export function FactRow({ fact, childCount = 0, chip }: { fact: Fact; childCount?: number; chip?: boolean }) {
  const [editing, setEditing] = useState(false);
  const [back, setBack] = useState(false); // after editing, the keyboard returns to the button that opened it
  const edit = (on: boolean) => { setEditing(on); setBack(true); };
  const remove = <Confirm label="Remove" question={fact.source === "confirmed" ? "Remove this from all your resumes?" : childCount ? `Remove this and its ${childCount} lines?` : "Remove this?"} yes="Remove" action={() => deleteFact(fact.id)} />;
  if (editing) return (
    <ActionForm action={saveFact} submit="Save" busy="Saving" quiet onDone={() => edit(false)} after={<><button type="button" className="link" onClick={() => edit(false)}>Cancel</button>{chip && remove}</>}>
      <input type="hidden" name="id" value={fact.id} />
      <Inputs kind={fact.kind} fact={fact} />
    </ActionForm>
  );
  if (chip) return <button type="button" className="chip" autoFocus={back} onClick={() => edit(true)} aria-label={`Edit ${fact.text}`}>{fact.text}</button>;
  const { org, location, start, end, group, note, check } = fact.meta;
  const sub = isEntry(fact.kind) ? [org, location, [start, end].filter(Boolean).join(" to ")].filter(Boolean).join(", ") : note ? `You said: ${note}` : group;
  return (
    <div className="fact">
      <div>
        <div className={isEntry(fact.kind) ? "fact__head" : undefined}>{fact.text}</div>
        {sub && <div className="quiet">{sub}</div>}
        {check && <span className="tag tag--check">Not found word for word in your file, please check</span>}
        {fact.source === "confirmed" && <span className="tag">Confirmed by you, for all your resumes</span>}
      </div>
      <div className="fact__acts">
        <button type="button" className="link" autoFocus={back} onClick={() => edit(true)} aria-label={`Edit ${fact.text}`}>Edit</button>
        {remove}
      </div>
    </div>
  );
}

export function AddFact({ profileId, kind, parentId, label }: { profileId: string; kind: FactKind; parentId?: string; label: string }) {
  const [open, setOpen] = useState(false);
  if (!open) return <button type="button" className="link" onClick={() => setOpen(true)}>{label}</button>;
  return (
    <ActionForm action={saveFact} submit="Add" busy="Adding" quiet onDone={() => setOpen(false)} after={<button type="button" className="link" onClick={() => setOpen(false)}>Cancel</button>}>
      <input type="hidden" name="profileId" value={profileId} />
      <input type="hidden" name="kind" value={kind} />
      {parentId && <input type="hidden" name="parentId" value={parentId} />}
      <Inputs kind={kind} />
    </ActionForm>
  );
}
