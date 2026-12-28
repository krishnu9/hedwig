"use client";
import type { Route } from "next";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Nav({ signedIn }: { signedIn: boolean }) {
  const path = usePathname();
  const links: [Route, string][] = signedIn ? [["/applications", "Applications"], ["/profile", "Profile"], ["/account", "Account"]] : [["/sign-in", "Sign in"], ["/sign-up", "Sign up"]];
  const here = (href: string) => path.startsWith(href) || (href === "/applications" && path.startsWith("/runs"));
  return (
    <header className="bar">
      <nav className="container bar__in" aria-label="Main">
        <Link className="bar__mark" href="/">Hedwig</Link>
        {links.map(([href, label], i) => <Link key={href} className={i === (signedIn ? 2 : 0) ? "bar__link bar__link--end" : "bar__link"} href={href} aria-current={here(href) ? "page" : undefined}>{label}</Link>)}
      </nav>
    </header>
  );
}
