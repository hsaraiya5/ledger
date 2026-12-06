"use server";

import { redirect } from "next/navigation";
import { isAllowed } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";

export type MfaState = { status: "enroll"; factorId: string; qr: string; secret: string } | { status: "verify"; factorId: string };

/** Signed in by email but not yet past the code: the only state these actions serve. */
async function emailSignedIn() {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  if (!isAllowed(data?.claims?.email)) throw new Error("Not signed in");
  return supabase;
}

/** Ask for a code if an authenticator is set up; otherwise start setting one up. */
export async function startMfa(): Promise<MfaState> {
  const supabase = await emailSignedIn();
  const { data, error } = await supabase.auth.mfa.listFactors();
  if (error) throw error;
  if (data.totp.length) return { status: "verify", factorId: data.totp[0].id };

  // A QR code from an earlier, unfinished setup can't be shown again, so start over.
  for (const f of data.all.filter((f) => f.factor_type === "totp" && f.status === "unverified")) {
    await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  // Supabase refuses this once a verified authenticator exists, unless the session already passed the code.
  const { data: e, error: eErr } = await supabase.auth.mfa.enroll({ factorType: "totp", friendlyName: "Authenticator" });
  if (eErr) throw eErr;
  return { status: "enroll", factorId: e.id, qr: e.totp.qr_code, secret: e.totp.secret };
}

export async function verifyMfa(factorId: string, code: string): Promise<{ error: string }> {
  const supabase = await emailSignedIn();
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code: code.replace(/\s/g, "") });
  if (error) return { error: "That code didn't work. Enter the one your app shows now." };
  // Someone new starts with the starting categories; does nothing for anyone who has some.
  const { error: seedErr } = await supabase.rpc("ensure_starting_categories");
  if (seedErr) console.error("Couldn't add starting categories", seedErr);
  redirect("/");
}
