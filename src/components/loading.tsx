/** Shown at once when a page is opened, until its data has been read. */
export function Loading() {
  return <main className="container page"><div className="row" role="status"><span className="spin" /> Loading</div></main>;
}
