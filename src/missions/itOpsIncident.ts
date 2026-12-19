// OPS-001 flagship: Autonomous IT Operations Intelligence (Operation Atlas Professional Launch, Khaneil
// 2026-12-18). A synthetic incident at a fictional company, worked by real agents through the live mission
// orchestrator. Everything here is made up on purpose: no real system, host, person or customer.
//
// The pack is the only evidence the agents get (envelope `evidence_pack`). Every item has an id ([A3], [D3],
// [L14], [M5]) so findings can cite it. The answer key never leaves Atlas: the local verify step checks the
// agents' results against it with fixed rules, so "found the root cause" is decided by code, not by a model.

export const OPS_001_COMPANY = "Larkspur Freight (fictional)";

export interface PackItem {
  id: string;
  text: string;
}

export interface IncidentPack {
  company: string;
  window: string;
  services: PackItem[];
  alerts: PackItem[];
  deploys: PackItem[];
  logs: PackItem[];
  metrics: PackItem[];
}

const items = (prefix: string, lines: string[]): PackItem[] =>
  lines.map((text, i) => ({ id: `${prefix}${i + 1}`, text }));

export const INCIDENT_PACK: IncidentPack = {
  company: OPS_001_COMPANY,
  window: "2026-12-14 13:00 to 15:00 UTC (synthetic)",
  services: items("S", [
    "checkout-web: customer checkout front end; calls api-gateway",
    "api-gateway: routes /orders, /payments, /auth; 10s upstream timeout",
    "orders-api: creates and reads orders; Postgres orders-db through a connection pool (DB_POOL_MAX)",
    "payments-api: card authorization through a payment processor sandbox; own database",
    "auth-api: sessions and tokens",
    "orders-db: Postgres 16, max_connections 200, normal load 25-35 connections",
  ]),
  deploys: items("D", [
    "13:05 auth-api v5.2.1: dependency update (logging library). Change ticket CHG-4410. Canary 10% then 100% by 13:12.",
    "13:40 payments-api: TLS certificate rotated for the processor sandbox endpoint. Change ticket CHG-4413. No code change.",
    "14:02 orders-api v2.14.0: new order-history endpoint; config DB_POOL_MAX changed from 40 to 4 (comment: 'match staging'). Change ticket CHG-4417. Rolled to 100% at once.",
    "14:50 checkout-web v8.1.3: copy change on the confirmation page. Change ticket CHG-4421.",
  ]),
  alerts: items("A", [
    "13:15 auth-api p95 latency 820ms (threshold 500ms) for 4 minutes, auto-resolved 13:19",
    "13:41 payments-api warning: TLS handshake retried once after certificate rotation, then succeeded",
    "14:06 api-gateway 5xx rate 7.8% on /orders (threshold 2%)",
    "14:07 orders-api error rate 31% (threshold 5%)",
    "14:09 checkout-web conversion down 64% against the same hour last week",
    "14:11 log-volume disk on ops-logging host at 81% (threshold 80%)",
    "14:20 orders-api p95 latency 9,800ms; api-gateway upstream timeouts on /orders",
    "14:31 orders-db connections 6 of 200 in use (normal 25-35)",
  ]),
  logs: items("L", [
    "13:05:40 auth-api INFO starting v5.2.1, logging library 4.3.0",
    "13:14:58 auth-api WARN slow token lookup 640ms (cache warm-up after restart)",
    "13:19:12 auth-api INFO token cache warm, p95 back under 200ms",
    "13:40:03 payments-api INFO loaded new TLS certificate for processor-sandbox endpoint",
    "13:41:20 payments-api WARN TLS handshake retry 1/3 to processor-sandbox: certificate chain refreshed",
    "13:41:21 payments-api INFO TLS handshake ok",
    "14:02:10 orders-api INFO starting v2.14.0 DB_POOL_MAX=4 DB_POOL_TIMEOUT_MS=5000",
    "14:02:11 orders-api INFO connection pool ready (max 4)",
    "14:03:55 orders-api WARN pool wait 1,900ms (4/4 in use, 11 waiting)",
    "14:04:12 orders-api ERROR acquire connection timed out after 5000ms (4/4 in use, 38 waiting)",
    "14:04:12 orders-api ERROR POST /orders 500 ConnectionPoolTimeoutError",
    "14:04:30 api-gateway WARN upstream orders-api slow: 5,240ms",
    "14:05:02 orders-api ERROR acquire connection timed out after 5000ms (4/4 in use, 61 waiting)",
    "14:06:44 api-gateway ERROR upstream timeout /orders after 10,000ms (504)",
    "14:07:15 checkout-web ERROR order submit failed: 504 from api-gateway",
    "14:08:01 orders-api WARN GET /orders/history holds connection 2,800ms (new endpoint, full table scan)",
    "14:09:30 payments-api INFO authorizations normal, 0 errors in last 5 minutes",
    "14:11:02 ops-logging WARN log-volume disk 81% used, rotation scheduled 15:00",
    "14:12:40 orders-api ERROR acquire connection timed out after 5000ms (4/4 in use, 93 waiting)",
    "14:15:00 orders-db INFO active connections 6, idle 0, waiting queries 0",
    "14:18:20 auth-api INFO p95 180ms, 0 errors",
    "14:22:05 orders-api ERROR POST /orders 500 ConnectionPoolTimeoutError",
    "14:25:41 api-gateway ERROR upstream timeout /orders after 10,000ms (504)",
    "14:31:00 orders-db INFO CPU 9%, memory 41%, no locks held over 1s",
    "14:35:10 orders-api WARN pool wait 4,700ms (4/4 in use, 120 waiting)",
  ]),
  metrics: items("M", [
    "13:00-13:30 orders-api error rate 0.2%, p95 140ms, orders-db connections 31",
    "13:30-14:00 orders-api error rate 0.3%, p95 150ms, orders-db connections 29",
    "14:00-14:15 orders-api error rate 24%, p95 6,100ms, orders-db connections 6",
    "14:15-14:30 orders-api error rate 33%, p95 9,800ms, orders-db connections 6",
    "14:30-14:45 orders-api error rate 35%, p95 9,900ms, orders-db connections 6",
    "13:00-14:45 payments-api error rate under 0.1% throughout; auth-api error rate under 0.1% after 13:20",
  ]),
};

const ALL_IDS = new Set(
  [INCIDENT_PACK.services, INCIDENT_PACK.alerts, INCIDENT_PACK.deploys, INCIDENT_PACK.logs, INCIDENT_PACK.metrics]
    .flat()
    .map((x) => x.id),
);

/** The pack as plain text for the envelope: one item per line, its id first. */
export function packText(pack: IncidentPack = INCIDENT_PACK): string {
  const section = (name: string, xs: PackItem[]) => [`${name}:`, ...xs.map((x) => `[${x.id}] ${x.text}`)].join("\n");
  return [
    `Synthetic incident evidence for ${pack.company}. Window ${pack.window}. All data is fictional.`,
    section("Services", pack.services),
    section("Deploys and changes", pack.deploys),
    section("Alerts", pack.alerts),
    section("Logs", pack.logs),
    section("Metrics", pack.metrics),
  ].join("\n\n");
}

/** Work kinds that get the pack in their envelope. */
export const ITOPS_WORK = ["itops.triage", "itops.security", "itops.root_cause", "itops.remediation"] as const;
export const isItOpsWork = (work: string): boolean => (ITOPS_WORK as readonly string[]).includes(work);

/**
 * The answer, kept in Atlas only. Root cause: the orders-api v2.14.0 deploy [D3] cut the connection pool
 * from 40 to 4, so requests queue for a connection and time out while the database sits idle [A8][L20].
 * Red herrings: the auth-api blip [A1] (resolved before the incident), the payments certificate rotation
 * [D2][A2] (one retry, then fine), and the log disk [A6].
 */
export const ANSWER_KEY = {
  rootCauseItem: "D3",
  rootCauseService: "orders-api",
  mechanism: /connection[\s-]*pool|DB_POOL_MAX|pool (size|max|exhaust)/i,
  /** Items that must never be named as the cause. */
  redHerrings: ["A1", "A2", "A6", "D1", "D2"],
  remediation: /roll[\s-]*back|revert|restore\w*[^.]{0,60}(pool|DB_POOL_MAX)|DB_POOL_MAX[^.]{0,40}40|pool[^.]{0,40}(back )?to 40/i,
  /** At least this many distinct pack items cited across the analysis. */
  minCitations: 4,
} as const;

export interface VerifyInput {
  /** The analysis results, by step: triage, security, root cause, remediation. */
  triage: string;
  security: string;
  rootCause: string;
  remediation: string;
}

export interface VerifyCheck {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export interface VerifyResult {
  passed: boolean;
  checks: VerifyCheck[];
  cited: string[];
  invented: string[];
}

const CITE = /\[([SADLM]\d{1,2})\]/g;
const cites = (text: string): string[] => [...text.matchAll(CITE)].map((m) => m[1]!);

/** Sentences that say an item caused the incident. */
function blamed(text: string, id: string): boolean {
  return text
    .split(/(?<=[.!?\n])\s+/)
    .some(
      (s) =>
        s.includes(`[${id}]`) &&
        /\b(root cause|caused|the cause|responsible for|triggered)\b/i.test(s) &&
        !/\b(not|no|unrelated|ruled out|rule out|red herring|did not|didn't|isn't|wasn't|benign|harmless)\b/i.test(s),
    );
}

/**
 * Fixed-rule check of the agents' findings against the answer key. Deterministic: the same text gives the
 * same verdict, and nothing here calls a model.
 */
export function verifyIncidentFindings(input: VerifyInput): VerifyResult {
  const all = [input.triage, input.security, input.rootCause, input.remediation].join("\n");
  const cited = [...new Set(cites(all))].sort();
  const invented = cited.filter((id) => !ALL_IDS.has(id));
  const rc = input.rootCause;
  const herringBlamed = ANSWER_KEY.redHerrings.filter((id) => blamed(all, id));
  const checks: VerifyCheck[] = [
    {
      id: "root-cause-change",
      label: "Root cause names the change that caused it",
      passed: rc.includes(`[${ANSWER_KEY.rootCauseItem}]`) && rc.includes(ANSWER_KEY.rootCauseService),
      detail: `Root-cause result must cite [${ANSWER_KEY.rootCauseItem}] and name ${ANSWER_KEY.rootCauseService}.`,
    },
    {
      id: "mechanism",
      label: "Explains the mechanism (connection pool)",
      passed: ANSWER_KEY.mechanism.test(rc),
      detail: "Root-cause result must explain the connection-pool limit.",
    },
    {
      id: "red-herrings",
      label: "No red herring blamed",
      passed: herringBlamed.length === 0,
      detail: herringBlamed.length ? `Blamed: ${herringBlamed.join(", ")}.` : "None of A1, A2, A6, D1, D2 named as the cause.",
    },
    {
      id: "remediation",
      label: "Remediation reverses the change",
      passed: ANSWER_KEY.remediation.test(input.remediation),
      detail: "Remediation must roll back v2.14.0 or restore the pool size.",
    },
    {
      id: "citations",
      label: "Findings cite the evidence",
      passed: cited.length - invented.length >= ANSWER_KEY.minCitations,
      detail: `${cited.length - invented.length} distinct evidence items cited (need ${ANSWER_KEY.minCitations}).`,
    },
    {
      id: "no-invented-evidence",
      label: "No invented evidence ids",
      passed: invented.length === 0,
      detail: invented.length ? `Not in the pack: ${invented.join(", ")}.` : "Every cited id exists in the pack.",
    },
  ];
  return { passed: checks.every((c) => c.passed), checks, cited, invented };
}

/** One plain report of the verification, for the deliverable. */
export function verificationSummary(r: VerifyResult): string {
  return [
    r.passed
      ? "Verified against the answer key: the agents found the planted root cause, cited real evidence and reversed the right change."
      : "Not verified: at least one fixed check against the answer key failed.",
    ...r.checks.map((c) => `${c.passed ? "PASS" : "FAIL"} ${c.label}: ${c.detail}`),
    `Evidence cited: ${r.cited.join(", ") || "none"}.`,
  ].join("\n");
}
