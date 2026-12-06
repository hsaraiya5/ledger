import "server-only";
import { connection } from "next/server";
import { settingsFor } from "@/lib/config";
import { DEMO } from "@/lib/demo/mode";
import { createClient } from "@/lib/supabase/server";

/** The emails that can sign in: ALLOWED_EMAILS, comma-separated (ALLOWED_EMAIL still works for one person). */
export function isAllowed(email: unknown) {
  const list = (process.env.ALLOWED_EMAILS ?? process.env.ALLOWED_EMAIL ?? "").split(",").map((e) => e.trim().toLowerCase()).filter(Boolean);
  return typeof email === "string" && list.includes(email.toLowerCase());
}

/**
 * Server actions are public endpoints, so each one re-checks that the caller may sign in and passed the code step.
 * `db` acts as that person: the database only lets it see and change their own rows.
 */
export async function requireUser() {
  const db = await createClient();
  if (DEMO) return { userId: "demo", email: "demo", db };
  const { data } = await db.auth.getClaims();
  const claims = data?.claims;
  if (!claims || !isAllowed(claims.email) || claims.aal !== "aal2") throw new Error("Not signed in");
  return { userId: claims.sub, email: claims.email as string, db };
}

/** The signed-in person's settings; the defaults when signed out or in the demo. */
export async function mySettings() {
  if (DEMO) return settingsFor(null);
  await connection(); // who's signed in is only known per request
  const { data } = await (await createClient()).auth.getClaims();
  return settingsFor(data?.claims?.email as string | undefined);
}
