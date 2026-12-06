"use server";

import { headers } from "next/headers";
import { createClient } from "@/lib/supabase/server";

export type LoginState = { status: "idle" | "sent" | "error"; message?: string };

export async function sendMagicLink(_prev: LoginState, formData: FormData): Promise<LoginState> {
  const email = String(formData.get("email") ?? "").trim().toLowerCase();

  // Only the owner can sign in; don't reveal that to anyone else.
  if (!process.env.ALLOWED_EMAIL || email !== process.env.ALLOWED_EMAIL) {
    return { status: "sent" };
  }

  // Where the email's link returns to. Never trust the request's Origin outside local dev: a forged one could send
  // the sign-in code to someone else's site.
  const origin = process.env.NEXT_PUBLIC_SITE_URL
    ?? (process.env.VERCEL_ENV === "production" ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : null)
    ?? (process.env.VERCEL_URL ? `https://${process.env.VERCEL_URL}` : null)
    ?? (process.env.NODE_ENV === "development" ? (await headers()).get("origin") : null);
  if (!origin) return { status: "error", message: "Set NEXT_PUBLIC_SITE_URL to this site's address." };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: `${origin}/auth/callback` },
  });

  if (error) return { status: "error", message: error.message };
  return { status: "sent" };
}
