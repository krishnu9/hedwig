"use client";
import { createAuthClient } from "better-auth/react";
import type { Result } from "@/app/actions";
import { ActionForm, Field } from "./forms";

const client = createAuthClient();

/* Sent straight to the sign-in service, not through a server action: an action would redraw this page with the sign-in that was just replaced. */
async function change(_: Result, form: FormData): Promise<Result> {
  // Not trimmed: a space can be part of a password.
  const r = await client.changePassword({ currentPassword: String(form.get("current") ?? ""), newPassword: String(form.get("new") ?? ""), revokeOtherSessions: true });
  if (!r.error) return { ok: true };
  return { error: r.error.code === "INVALID_PASSWORD" ? "The current password is not right." : r.error.message ?? "The password could not be changed. Try again." };
}

export function PasswordForm() {
  return (
    <ActionForm action={change} submit="Change password" busy="Changing" quiet>
      <Field label="Current password" name="current" type="password" autoComplete="current-password" required />
      <Field label="New password" name="new" type="password" autoComplete="new-password" minLength={10} help="At least 10 characters" required />
    </ActionForm>
  );
}
