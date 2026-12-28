import "server-only";
import { timingSafeEqual } from "node:crypto";
import { betterAuth } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { db } from "@/db";
import * as schema from "@/db/schema";
import { AI } from "@/lib/ai/config";

function inviteOk(given: string | null | undefined) {
  const want = process.env.INVITE_CODE;
  if (!want) return false; // no code configured means sign-up is closed
  const a = Buffer.from(given ?? ""), b = Buffer.from(want);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const auth = betterAuth({
  database: drizzleAdapter(db, { provider: "pg", schema }),
  emailAndPassword: { enabled: true, minPasswordLength: 10 },
  rateLimit: { enabled: process.env.NODE_ENV === "production" && !process.env.E2E, window: 60, max: 60, storage: "database" },
  telemetry: { enabled: false },
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      if (!ctx.path.startsWith("/sign-up")) return;
      if (!inviteOk(ctx.headers?.get("x-invite-code"))) {
        throw new APIError("FORBIDDEN", { message: "That invite code is not right. Ask the person who runs this app for it." });
      }
      // A personal Claude plan may only serve its owner, so a copy that runs on one has a single account.
      if (AI.mode === "cli" && (await db.select({ id: schema.user.id }).from(schema.user).limit(1)).length) {
        throw new APIError("FORBIDDEN", { message: "This copy runs on one person's Claude plan and already has its account. Sign in instead." });
      }
    }),
  },
  plugins: [nextCookies()],
});

/** Looked up once per request, however many parts of the page ask. */
export const currentUser = cache(async () => {
  const s = await auth.api.getSession({ headers: await headers() });
  return s?.user ?? null;
});
export async function requireUser() {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  return u;
}
