export const Check = () => (
  <svg width="20" height="20" viewBox="0 0 20 20" role="img" aria-label="Passed"><circle cx="10" cy="10" r="9" fill="var(--color-accent)" /><path d="M6 10.5l2.6 2.5L14 7.5" fill="none" stroke="var(--color-accent-ink)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>
);
export const Open = ({ label = "Not passed" }: { label?: string }) => (
  <svg width="20" height="20" viewBox="0 0 20 20" role="img" aria-label={label}><circle cx="10" cy="10" r="8" fill="none" stroke="var(--color-muted)" strokeWidth="1.8" /><path d="M10 6v5M10 13.6v.2" stroke="var(--color-ink-2)" strokeWidth="1.8" strokeLinecap="round" /></svg>
);
