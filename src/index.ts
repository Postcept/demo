#!/usr/bin/env node
// Runs broken-refund scenarios through Postcept's verification engine over the
// public playground endpoints. No account. The ledger is example data. The
// receipts are really signed, with test:true in the signed body so a demo
// receipt can't pass as a live one.
//
//   npx @postcept/demo              run every scenario
//   npx @postcept/demo duplicate    run one
//   npx @postcept/demo --list       list scenarios

const API_URL = (process.env.POSTCEPT_API_URL || "https://api.postcept.com").replace(/\/$/, "");

interface Scenario {
  id: string;
  title: string;
  story: string;
}

interface Run {
  scenario: Scenario;
  claim: Record<string, unknown>;
  source_of_truth: Record<string, unknown>[];
  verification: {
    result: string;
    lifecycle: string;
    safe_to_claim_complete: boolean;
    claim_reason: string;
    postconditions: { name: string; status: string; detail: string }[];
    receipt: { id: string };
    contract: { name: string; version: string };
  } | null;
  unreachable: string | null;
}

const bold = (s: string) => `\x1b[1m${s}\x1b[0m`;
const dim = (s: string) => `\x1b[2m${s}\x1b[0m`;
const green = (s: string) => `\x1b[32m${s}\x1b[0m`;
const red = (s: string) => `\x1b[31m${s}\x1b[0m`;
const yellow = (s: string) => `\x1b[33m${s}\x1b[0m`;

function tone(result: string): (s: string) => string {
  if (result === "verified") return green;
  if (result === "incomplete") return yellow;
  return red;
}

async function getJson<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, init);
  if (!res.ok) throw new Error(`${path} -> HTTP ${res.status}`);
  return (await res.json()) as T;
}

function renderRun(run: Run): void {
  console.log(`\n${bold(run.scenario.title)}`);
  console.log(dim(run.scenario.story));
  console.log(
    `\n  Agent claim:      "Refund processed" · ${String(run.claim.refund_id)} · $120.00 USD`
  );
  if (run.source_of_truth.length === 0) {
    console.log(
      `  System of record: ${run.unreachable ? "unreachable" : "no matching refund exists"}`
    );
  } else {
    for (const r of run.source_of_truth) {
      const amount = ((r.amount_cents as number) / 100).toFixed(2);
      console.log(
        `  System of record: ${String(r.refund_id)} · $${amount} ${String(r.currency).toUpperCase()} · status=${String(r.status)}`
      );
    }
  }
  if (run.unreachable) {
    console.log(`  Postcept:         ${yellow("no verdict")}: ${run.unreachable}`);
    return;
  }
  const v = run.verification;
  if (!v) return;
  const paint = tone(v.result);
  console.log(`  Postcept:         ${paint(bold(v.result))} · lifecycle=${paint(v.lifecycle)}`);
  console.log(
    `  Safe to claim:    ${v.safe_to_claim_complete ? green("yes") : red(`no (${v.claim_reason})`)}`
  );
  for (const p of v.postconditions) {
    const mark = p.status === "passed" ? green("✓") : p.status === "failed" ? red("✗") : dim("-");
    console.log(`    ${mark} ${p.name.replace(/_/g, " ")}  ${dim(p.detail)}`);
  }
  console.log(
    dim(
      `  Receipt ${v.receipt.id} (signed, test:true) · contract ${v.contract.name}@${v.contract.version}`
    )
  );
}

async function main(): Promise<void> {
  const arg = process.argv[2];
  let scenarios: Scenario[];
  try {
    scenarios = await getJson<Scenario[]>("/v1/playground/scenarios");
  } catch (err) {
    console.error(
      `Could not reach the Postcept playground at ${API_URL} ` +
        `(${err instanceof Error ? err.message : String(err)}).\n` +
        "The API may be waking from a cold start. Try again in a few seconds."
    );
    process.exit(1);
  }

  if (arg === "--list" || arg === "-l") {
    for (const s of scenarios) console.log(`${bold(s.id.padEnd(22))} ${s.title}`);
    return;
  }

  const chosen = arg ? scenarios.filter((s) => s.id === arg) : scenarios;
  if (arg && chosen.length === 0) {
    console.error(`Unknown scenario "${arg}". Use --list to see them.`);
    process.exit(1);
  }

  console.log(bold("Postcept · the completion gap, live"));
  console.log(
    dim(
      "Every run below goes through the production verification engine. Only the\n" +
        "system-of-record ledger is synthetic. All values are example data."
    )
  );

  for (const scenario of chosen) {
    const run = await getJson<Run>("/v1/playground/verify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ scenario: scenario.id }),
    });
    renderRun(run);
  }

  console.log(
    `\n${dim("Verify any receipt above at https://postcept.com/verify. The signatures are real.")}`
  );
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});
