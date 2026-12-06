"use client";

import { useEffect, useState, useTransition } from "react";
import { startMfa, verifyMfa, type MfaState } from "./actions";

/** The second step of signing in: a code from an authenticator app (set up here the first time). */
export default function MfaPage() {
  const [state, setState] = useState<MfaState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    startMfa().then(setState, () => setError("Couldn't start two-step sign-in. Sign out and try again."));
  }, []);

  const submit = (form: FormData) => start(async () => {
    if (!state) return;
    const r = await verifyMfa(state.factorId, String(form.get("code") ?? ""));
    if (r?.error) setError(r.error);
  });

  return (
    <main className="login">
      <form action={submit} className="panel login-card">
        <span className="eyebrow">Ledger</span>
        <h1>{state?.status === "enroll" ? "Set up two-step sign-in" : "Enter your code"}</h1>
        {state?.status === "enroll" && (
          <>
            <p className="sentence">Scan this with an authenticator app (1Password, Google Authenticator, Authy). Scanning it on a second device too means losing your phone won&apos;t lock you out.</p>
            {/* eslint-disable-next-line @next/next/no-img-element -- an SVG data URL from Supabase */}
            <img className="mfa-qr" src={state.qr} alt="QR code for your authenticator app" width={180} height={180} />
            <p className="small muted">Can&apos;t scan? Enter this key: <code className="num">{state.secret}</code></p>
          </>
        )}
        {state && (
          <>
            <label className="f" htmlFor="code">
              6-digit code
              <input id="code" name="code" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" required autoFocus />
            </label>
            <button className="btn primary" type="submit" disabled={pending}>{pending ? "Checking…" : "Continue"}</button>
          </>
        )}
        {!state && !error && <p className="sentence">Loading…</p>}
        {error && <p className="small down">{error}</p>}
      </form>
      <form action="/auth/signout" method="post">
        <button className="signout" type="submit">Sign out</button>
      </form>
    </main>
  );
}
