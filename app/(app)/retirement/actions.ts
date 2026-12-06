"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { TAX_KINDS } from "@/lib/ledger";

export async function setTaxTreatment(id: string, value: string) {
  const { db } = await requireUser();
  if (!(TAX_KINDS as readonly string[]).includes(value)) throw new Error(`Unknown tax treatment: ${value}`);
  const { error } = await db.from("accounts").update({ tax_treatment: value }).eq("id", id).eq("bucket", "retirement");
  if (error) throw error;
  revalidatePath("/retirement", "layout");
}
