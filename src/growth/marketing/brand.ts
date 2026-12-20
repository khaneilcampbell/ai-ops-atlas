// Benjaire brand knowledge profile (ATLAS-MKT-001). The one place marketing work reads who Benjaire
// is, how it looks and sounds, and what it may say. Every fact names where it was verified; nothing
// here is invented, and claims not listed under `claims` stay out of content until a source exists.
// Sources are the benjaire.com repository (site/src/site.ts, docs/design-system.md, the Flow page),
// read 2026-12-20, and the NS-001 launch kit in project files.

export interface SourcedFact {
  text: string;
  source: string;
}

export interface BrandProfile {
  legalName: string;
  name: string;
  mission: SourcedFact;
  positioning: SourcedFact;
  audiences: { id: string; who: string; product: string; source: string }[];
  colors: { token: string; hex: string; use: string }[];
  type: { role: string; family: string; note: string }[];
  voice: string[];
  products: { id: string; name: string; descriptor: string; prices: string; status: "on_sale" | "listing_draft" | "in_development"; url: string | null; source: string }[];
  website: string;
  /** Social channels Benjaire runs. Empty until Khaneil gives the handles: none are published anywhere. */
  channels: { platform: "instagram" | "tiktok" | "youtube"; handle: string; verifiedOn: string }[];
  approvedCtas: { text: string; url: string | null; when: string }[];
  /** Product claims content may make, word for word from the product page. */
  claims: SourcedFact[];
  restrictions: string[];
  objectives: string[];
  checkedOn: string;
}

const SITE = "benjaire.com repo site/src/site.ts";
const DESIGN = "benjaire.com repo docs/design-system.md v0.3";
const FLOW = "benjaire.com/digital/flow (site/src/pages/digital/flow.astro)";
const NS = "NS-001 launch kit, project files first-five-customers/";

export const BRAND: BrandProfile = {
  legalName: "Benjaire LLC",
  name: "Benjaire",
  mission: {
    text: "Benjaire is a New York company developing consumer brands and digital solutions that combine technology, design, and business innovation.",
    source: SITE,
  },
  positioning: {
    text: "One company with two business pillars, Digital Solutions and Consumer Brands, under one identity. Quiet confidence: company first, no hype, honest content.",
    source: DESIGN,
  },
  audiences: [
    { id: "service-firms", who: "Owners of small service firms who answer website inquiries themselves", product: "flow", source: FLOW },
    { id: "night-scene-fans", who: "People who personalize desktops and phones with animated wallpapers", product: "ns-001", source: NS },
  ],
  colors: [
    { token: "pearl", hex: "#f3f3f1", use: "Ground" },
    { token: "pearl-band", hex: "#e4e5e3", use: "Bands" },
    { token: "charcoal", hex: "#1f2124", use: "Ink, buttons" },
    { token: "body", hex: "#565b62", use: "Body text" },
    { token: "label", hex: "#5f646b", use: "Labels" },
    { token: "silver", hex: "#8e939a", use: "Decorative only" },
    { token: "matte-black", hex: "#121315", use: "Dark bands" },
  ],
  type: [
    { role: "Display", family: "Archivo", note: "Light weight, tight tracking" },
    { role: "Body", family: "Inter", note: "Regular and medium" },
    { role: "Labels", family: "IBM Plex Mono", note: "Uppercase, wide tracking" },
  ],
  voice: [
    "Company voice: Benjaire and we, never an individual",
    "Plain sentences, no hype, no exclamation marks",
    "Say what the product does today; never what it might do",
    "Status colors always travel with a word",
  ],
  products: [
    { id: "flow", name: "Benjaire Flow", descriptor: "the inquiry system for service firms", prices: "Starter $79, Professional $199, Flow Installed $700 (one time)", status: "on_sale", url: "https://benjaire.com/digital/flow", source: FLOW },
    { id: "ns-001", name: "NS-001 Rainy Neon Street", descriptor: "an original animated night scene, Night Drive Collection", prices: "$7 (Etsy draft)", status: "listing_draft", url: null, source: NS },
  ],
  website: "https://benjaire.com",
  channels: [],
  approvedCtas: [
    { text: "benjaire.com/digital/flow", url: "https://benjaire.com/digital/flow", when: "Flow content" },
    { text: "See pricing", url: "https://benjaire.com/digital/flow#pricing", when: "Flow offer content" },
    { text: "Visit benjaire.com", url: "https://benjaire.com", when: "Brand content" },
    { text: "Follow Benjaire for the collection", url: null, when: "Night Drive content until a listing is live" },
  ],
  claims: [
    { text: "Claude sorts each website inquiry and drafts a reply for you to review", source: FLOW },
    { text: "Six ready to import n8n workflows", source: FLOW },
    { text: "One tap status buttons, reply reminders and a Monday digest", source: FLOW },
    { text: "Flow never sends AI written replies to prospects", source: FLOW },
    { text: "Pay once; 14 day money back guarantee on Starter and Professional", source: FLOW },
    { text: "NS-001 is a seamless 10 second loop in 4K, ultrawide and phone sizes, made in 3D with AI assistance", source: NS },
  ],
  restrictions: [
    "No testimonials, customer counts, sales figures or results: Benjaire has no verified sales yet",
    "No claims beyond the claims list; new claims need a source first",
    "Only original or licensed audio and footage; no trending sounds or reposted clips",
    "Label AI-assisted visuals as AI-assisted",
    "No buy link for a product whose listing is not live",
    "Nothing about Atlas internals, agents, keys, workflow ids or private goals",
    "No follow-for-follow, bought engagement, engagement bait or mass tagging",
    "No paid promotion without Khaneil's approved budget",
  ],
  objectives: [
    "First paying customers for Benjaire Flow",
    "Launch the Night Drive Collection",
    "Build a measured social audience that sends visitors to benjaire.com",
  ],
  checkedOn: "2026-12-20",
};

/** A claim content may make: it must match a listed claim's wording (case-insensitive substring). */
export const isApprovedClaim = (text: string): boolean =>
  BRAND.claims.some((c) => c.text.toLowerCase().includes(text.trim().toLowerCase()) || text.toLowerCase().includes(c.text.toLowerCase()));

/** Words that never appear in Benjaire content (restrictions above, as checks). */
export const BANNED_PATTERNS: readonly RegExp[] = [
  /\bbest\b/i, /#1\b/, /\btestimonial/i, /\bclients love\b/i, /\bthousands of\b/i, /\bguaranteed (results|revenue|sales)\b/i,
  /\bno risk\b/i, /\bfollow for follow\b/i, /\bf4f\b/i, /\blike ?4 ?like\b/i, /\bgo viral\b/i,
];

/** Internal details that must never leave Atlas in public content. */
export const SENSITIVE_PATTERNS: readonly RegExp[] = [/\batlas\b/i, /n8n\.cloud/i, /\bapi[_ ]?key\b/i, /supabase/i, /\bworkflow id\b/i, /\bsk-[a-z0-9]/i];

export function contentProblems(text: string): string[] {
  const out: string[] = [];
  for (const re of BANNED_PATTERNS) if (re.test(text)) out.push(`Banned wording: ${re.source}`);
  for (const re of SENSITIVE_PATTERNS) if (re.test(text)) out.push(`Internal detail: ${re.source}`);
  return out;
}
