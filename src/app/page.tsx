import { eq } from "drizzle-orm";
import { redirect } from "next/navigation";
import { db, profiles } from "@/db";
import { currentUser } from "@/lib/auth";

export default async function Home() {
  const u = await currentUser();
  if (!u) redirect("/sign-in");
  const [p] = await db.select({ id: profiles.userId }).from(profiles).where(eq(profiles.userId, u.id));
  redirect(p ? "/applications" : "/profile");
}
