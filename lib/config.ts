import { config } from "@/ledger.config";

// The shape of ledger.config.ts: the few things that differ from one person to the next.
export type Settings = {
  /** Bank descriptions that mark a paycheck, matched against the lowercased text. */
  paycheck: RegExp | null;
  /** Bank descriptions for moves between your own accounts that Plaid can't tell apart from spending. */
  ownTransfers: RegExp | null;
  /** Categorize what rules and Plaid can't with Claude, through the Vercel AI Gateway. Off: those land in Needs a look. */
  ai: { enabled: boolean; about: string; hints: string[] };
  /** The monthly Sheet page (a personal export, not part of the shared template). */
  sheet?: boolean;
};

/** These settings are for anyone not listed in `people`. */
export type LedgerConfig = Settings & {
  /** Shown to search engines and link previews. */
  description: string;
  /** Settings for particular people, by sign-in email (lowercase). */
  people?: Record<string, Settings>;
};

export { config };

export function settingsFor(email: string | null | undefined): Settings {
  return (email && config.people?.[email.toLowerCase()]) || config;
}
