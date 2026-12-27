import Link from "next/link";
export default function NotFound() {
  return <main className="container page"><div className="stack page--narrow"><h1>Nothing here</h1><p>It may have been deleted, or it belongs to another account.</p><div><Link className="btn btn--primary" href="/applications">Go to applications</Link></div></div></main>;
}
