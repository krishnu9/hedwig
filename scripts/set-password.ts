/** Sets a new password for someone who forgot theirs: npm run set-password -- person@example.com */
import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { and, eq } from "drizzle-orm";
import { account, db, pool, session, user } from "@/db";

const email = process.argv[2]?.toLowerCase() ?? "";
const [u] = await db.select().from(user).where(eq(user.email, email));
if (!u) { console.error("No account has that email."); process.exit(1); }
const password = randomBytes(12).toString("base64url");
await db.update(account).set({ password: await hashPassword(password) }).where(and(eq(account.userId, u.id), eq(account.providerId, "credential")));
await db.delete(session).where(eq(session.userId, u.id));
console.log(`New password for ${email}: ${password}\nThey were signed out everywhere.`);
await pool.end();
