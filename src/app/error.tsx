"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return <main className="container page"><div className="stack page--narrow"><h1>This page did not load</h1><p>Your work is saved. Try again, and if it keeps happening tell the person who runs this app.</p><div><button type="button" className="btn btn--primary" onClick={reset}>Try again</button></div></div></main>;
}
