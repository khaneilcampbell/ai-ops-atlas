import { load, save } from "../lib/storage";
import { KPI_IDS, type KpiId } from "./dashboard";
import { DEFAULT_WEIGHTS, parseWeights, type DomainWeights } from "./decisions";

// The Life Strategy Center's own preferences on this device: which KPI cards show and whether
// personal money figures are masked, and how
// much each domain counts in the impact score. One localStorage key (atlas:life-strategy), with a version so a
// later shape can migrate from this one. Holds no figures, only choices.

export const SETTINGS_KEY = "life-strategy";

export interface StrategySettings {
  version: 1;
  hiddenKpis: KpiId[];
  /** Mask personal money figures (income, debt, savings) until tapped. On by default. */
  maskPersonal: boolean;
  /** How much each domain counts in the strategic impact score (0 to 3). Added in Phase 4; older saves get the defaults. */
  domainWeights: DomainWeights;
}

export const DEFAULT_SETTINGS: StrategySettings = { version: 1, hiddenKpis: [], maskPersonal: true, domainWeights: DEFAULT_WEIGHTS };

/** Reads saved settings, dropping anything unknown, so a damaged value falls back to the defaults. */
export function parseSettings(raw: unknown): StrategySettings {
  if (typeof raw !== "object" || raw === null) return DEFAULT_SETTINGS;
  const r = raw as Record<string, unknown>;
  const hidden = Array.isArray(r.hiddenKpis) ? r.hiddenKpis.filter((k): k is KpiId => (KPI_IDS as readonly string[]).includes(k as string)) : [];
  return { version: 1, hiddenKpis: [...new Set(hidden)], maskPersonal: typeof r.maskPersonal === "boolean" ? r.maskPersonal : true, domainWeights: parseWeights(r.domainWeights) };
}

export const loadSettings = () => parseSettings(load<unknown>(SETTINGS_KEY, null));
export const saveSettings = (s: StrategySettings) => save(SETTINGS_KEY, s);
