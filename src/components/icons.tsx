const box = { width: 20, height: 20, viewBox: "0 0 20 20" };
/* A label is read aloud; leave it out where the words beside the icon already say it. */
export const Check = ({ label }: { label?: string }) => (
  <svg {...box} role="img" aria-label={label} aria-hidden={!label}><circle cx="10" cy="10" r="9.5" fill="var(--color-mark)" /><path d="M6 10.4l2.7 2.6L14 7.4" fill="none" stroke="var(--color-ink)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Open = ({ label }: { label?: string }) => (
  <svg {...box} role="img" aria-label={label} aria-hidden={!label}><circle cx="10" cy="10" r="8.6" fill="none" stroke="var(--color-error)" strokeWidth="1.8" /><path d="M10 5.8v5M10 13.7v.2" stroke="var(--color-error)" strokeWidth="2" strokeLinecap="round" /></svg>
);
/** How much of a requirement is covered: part of it, or none. */
export const Partly = () => (
  <svg {...box} aria-hidden><circle cx="10" cy="10" r="8.6" fill="none" stroke="var(--color-ink)" strokeWidth="1.8" /><path d="M10 4.4a5.6 5.6 0 0 0 0 11.2z" fill="var(--color-ink)" /></svg>
);
export const Missing = () => (
  <svg {...box} aria-hidden><circle cx="10" cy="10" r="8.6" fill="none" stroke="var(--color-edge)" strokeWidth="1.8" /></svg>
);
/** Goes back to the writer: expected while a resume is being made, so not shown as an error. */
export const Again = () => (
  <svg {...box} role="img" aria-label="Needs work"><path d="M16.8 11.5A7 7 0 1 1 15 5.2l2 1.9M17.2 3v4.3h-4.3" fill="none" stroke="var(--color-ink)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
