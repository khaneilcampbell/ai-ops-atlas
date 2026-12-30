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

// ---- Aire District (ATLAS-COM-002, Khaneil 2026-12-21) ------------------------------------------
// Benjaire LLC's first consumer-facing brand: gaming, technology and digital lifestyle. Benjaire stays
// the parent company and corporate identity; Aire District keeps its own accounts, catalog and store.
// Status is "proposed" until Khaneil approves the public launch and the clearance dossier: nothing here
// is registered, published or for sale yet. Creative files: project files ai-ops-atlas/com-002/.

export interface ConsumerBrand extends BrandProfile {
  parent: string;
  tagline: string;
  status: "proposed" | "approved" | "launched";
  /** Handles Khaneil prefers. Not registered: account creation needs Khaneil's approval (ATLAS-COM-002 §3). */
  preferredHandles: { platform: string; handle: string }[];
  collections: { id: string; name: string; focus: string; phase: 1 | 2 }[];
  /** Earlier consumer names, kept as history only; no active plan uses them. */
  retiredNames: { name: string; note: string }[];
}

const COM2 = "ATLAS-COM-002 brief (Khaneil, 2026-12-21)";
const COM2_FILES = "project files ai-ops-atlas/com-002/";

export const AIRE_DISTRICT: ConsumerBrand = {
  legalName: "Benjaire LLC",
  name: "Aire District",
  parent: "Benjaire LLC",
  tagline: "Elevate your reality.",
  status: "proposed",
  mission: { text: "Create immersive digital experiences and thoughtfully designed technology accessories for gamers, creators and the connected generation.", source: COM2 },
  positioning: { text: "Gaming, technology and digital lifestyle. Futuristic, cinematic, urban, premium, minimal and original.", source: COM2 },
  audiences: [
    { id: "gamers", who: "Gamers who customize their setup", product: "AD-LC-001", source: COM2 },
    { id: "creators", who: "Digital creators and streamers", product: "AD-LC-001", source: COM2 },
    { id: "tech-enthusiasts", who: "Technology enthusiasts and premium lifestyle buyers", product: "AD-LC-001", source: COM2 },
  ],
  colors: [
    { token: "obsidian", hex: "#0B0D12", use: "Ground" },
    { token: "electric-violet", hex: "#7950F2", use: "Brand color, the mark" },
    { token: "titanium-silver", hex: "#B8BEC9", use: "Text on dark, lines" },
    { token: "digital-cyan", hex: "#00D9FF", use: "Accent only: one light, one label" },
  ],
  type: [
    { role: "Wordmark", family: "Sora", note: "SemiBold, uppercase, +12% tracking (SIL OFL); mark: the Front A tower, picked Dec 21" },
    { role: "Video titles", family: "Michroma", note: "Uppercase, wide tracking (SIL OFL)" },
    { role: "Headlines and captions", family: "Sora", note: "SemiBold and Light (SIL OFL)" },
    { role: "Body", family: "Inter", note: "Regular (SIL OFL)" },
    { role: "Labels", family: "JetBrains Mono", note: "Uppercase, wide tracking (SIL OFL)" },
  ],
  voice: [
    "Brand voice: Aire District and we, never an individual",
    "Short, cinematic lines; invite, don't shout",
    "Say what the product is today; no hype, no invented numbers",
    "Name the screen sizes and what is in the download",
  ],
  products: [
    { id: "AD-LC-001", name: "The Launch Collection", descriptor: "five original wallpapers (Tower Lights, Neon Shore, The Gate, Circuit Pulse, Titanium Flow) for phone, 4K desktop and ultrawide", prices: "Hypothesis: $4.99 single, $14.99 bundle (not approved)", status: "in_development", url: null, source: COM2_FILES + "collection/" },
  ],
  website: "https://airedistrict.com (not registered)",
  channels: [],
  preferredHandles: [
    { platform: "instagram", handle: "@airedistrict" },
    { platform: "tiktok", handle: "@airedistrict" },
    { platform: "youtube", handle: "@airedistrict" },
    { platform: "etsy", handle: "AireDistrict" },
    { platform: "web", handle: "airedistrict.com" },
    { platform: "email", handle: "hello@airedistrict.com" },
  ],
  approvedCtas: [
    { text: "Follow for the first drop", url: null, when: "Until a listing is live" },
    { text: "First collection drops soon", url: null, when: "Until a listing is live" },
  ],
  claims: [
    { text: "Original digital art, made in code with AI assistance", source: COM2_FILES + "source/art.py" },
    { text: "Phone 1290x2796, 4K desktop 3840x2160 and ultrawide 3440x1440 files", source: COM2_FILES + "collection/" },
    { text: "No stock, no game assets", source: COM2_FILES + "source/art.py" },
  ],
  restrictions: [
    ...BRAND.restrictions,
    "No game names, characters, logos, music or recognizable game locations; themes only (cities, nightlife, gaming culture)",
    "No price, buy link or 'available now' until Khaneil approves the listing and it is live",
    "No public launch, account, domain or trademark step without Khaneil's approval",
  ],
  objectives: [
    "$100 from 5 paying customers within 30 days of the first listing, then $1,000 verified in 2027 (BJR-001)",
    "A repeatable artwork-to-product pipeline: one design, many formats",
    "Reinvest revenue into the next collection",
  ],
  collections: [
    { id: "midnight", name: "Midnight District", focus: "Dark cinematic environments and digital customization", phase: 1 },
    { id: "coastal", name: "Coastal District", focus: "Original tropical cityscapes, neon environments and nightlife", phase: 1 },
    { id: "power", name: "Power District", focus: "Gaming and technology accessories", phase: 2 },
    { id: "digital", name: "Digital District", focus: "Wallpaper collections and digital creative products", phase: 1 },
    { id: "signature", name: "Signature District", focus: "Premium physical accessories and lifestyle products", phase: 2 },
  ],
  retiredNames: [
    { name: "Night Drive Collection (Benjaire)", note: "Product line name for NS-001, Dec 14. NS-001 itself stays a Benjaire record until Khaneil decides where it sells" },
    { name: "Night Mileage, Night Shift Loops, Afterhours Drive, Neon Mile", note: "Unchecked shortlist from Dec 14; not in use" },
  ],
  checkedOn: "2026-12-21",
};

/** Every brand marketing work can speak for. Benjaire first (the parent company). */
export const BRANDS: readonly BrandProfile[] = [BRAND, AIRE_DISTRICT];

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
