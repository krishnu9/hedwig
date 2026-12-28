"use client";
import { useState } from "react";

const FEW = 4;

/** What a job asks for. On a phone the list starts short, so the questions below it are not a long scroll away. */
export function Asks({ count, children }: { count: number; children: React.ReactNode }) {
  const [all, setAll] = useState(false);
  return (
    <>
      <ul className="asks" data-short={!all || undefined}>{children}</ul>
      {count > FEW && <button type="button" className="link asks__more" aria-expanded={all} onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${count}`}</button>}
    </>
  );
}
