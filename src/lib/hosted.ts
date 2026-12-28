/** Running on Vercel, where nothing runs between requests: its queue starts the background work, and a container makes the PDFs. */
export const HOSTED = !!process.env.VERCEL;
