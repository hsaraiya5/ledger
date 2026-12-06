"use server";

import { headers } from "next/headers";
import { isAllowed } from "@/lib/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { status: "idle" | "sent" | "error"; message?: string };

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  // Only the allowed emails can sign in; don't reveal that to anyone else.
  if (!isAllowed(email)) {
    return { status: "sent" };
  }

  // Where the email's link returns to. Never trust the request's Origin outside local dev: a forged one could send
  // the sign-in code to someone else's site.
  const origin = process.env.NEXT_PUBLIC_SITE_URL
    ?? (process.env.VERCEL_ENV === "production" ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null)
    ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null)
    ?? (process.env.NODE_ENV === "development" ? (await headers()).get("origin") : null);
  if (!origin) return { status: "error", message: "Set NEXT_PUBLIC_SITE_URL to this site's address." };
  // Sign-ups are off in Supabase, so the first time an allowed email signs in, the server creates the account.
  const { error: createErr } = await createAdminClient().auth.admin.createUser({ email, email_confirm: true });
  if (createErr && createErr.code !== "email_exists") return { status: "error", message: createErr.message };

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: false },
  });

  if (error) return { status: "error", message: error.message };
  return { status: "sent" };
}
