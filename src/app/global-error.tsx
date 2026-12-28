"use client";
/** Replaces the whole page when even the layout fails, for example while the database is down. */
export default function GlobalError({ retry }: { retry: () => void }) {
  return (
    <html lang="en"><body style={{ fontFamily: "system-ui, sans-serif", maxWidth: "40rem", margin: "4rem auto", padding: "0 1rem", lineHeight: 1.5 }}>
      <title>Hedwig is not available</title>
      <h1>The app is not available right now</h1>
      <p>Your work is saved. Try again in a minute, and if it keeps happening tell the person who runs this app.</p>
      <button type="button" onClick={() => retry()}>Try again</button>
    </body></html>
  );
}
