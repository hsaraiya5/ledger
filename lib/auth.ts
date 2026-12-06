import "server-only";
import { DEMO } from "@/lib/demo/mode";
import { createClient } from "@/lib/supabase/server";

/** Server actions are public endpoints, so each one re-checks that the caller is the owner and passed the code step. */
export async function requireOwner() {
  if (DEMO) return { userId: "demo" };
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const claims = data?.claims;
  if (!claims || !process.env.ALLOWED_EMAIL || claims.email !== process.env.ALLOWED_EMAIL || claims.aal !== "aal2") throw new Error("Not signed in");
  return { userId: claims.sub };
}
