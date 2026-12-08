import { HQ, hqTop } from "./atlasHqPlan";
import { RIBBON, isRibbonTower, ribbonTop } from "./ribbonTowerPlan";
import { COMMERCE, COMMERCE_FLOOR, commerceScale, commerceTop, isCommerceTower } from "./commerceTowerPlan";
import { githubTowerTop, isGithubTower } from "./githubTowerPlan";
import { intelligenceHubTop, isIntelligenceHub } from "./intelligenceHubPlan";
import { isPortfolioSite, portfolioSiteTop } from "./portfolioSitePlan";
import { isSocLab, socLabTop } from "./socLabPlan";
import { TERRACE_H, type Tower } from "./scene";

// Three-free tower heights, split out of models.tsx so building logic (buildingDefinition.ts) can
// read them without pulling the 3D engine into the app's first download. models.tsx re-exports them.

/** Headquarters stand on a plinth; their floors start here. */
export const FLOOR_BASE = TERRACE_H + 0.15;
/** Rooftop name boards and billboards stand this high above the roof. */
export const BOARD_LIFT = 0.42;

export function hasBoard(t: Tower) {
  return t.identity.style === "timber" || t.identity.symbol === "github";
}

/** The landmark's glass lantern and spire above its roof. */
export const LANTERN_H = 1.0;
export const SPIRE_H = 1.1;

export function towerTop(t: Tower) {
  // Atlas HQ is drawn by AtlasHq: a sloped glass roof, no lantern or board.
  if (t.identity.landmark) return FLOOR_BASE + (t.customHeight ?? hqTop(t.size / HQ.refSize)) + 0.04;
  // Benjaire HQ is drawn by RibbonTower: a hollow crown, no hip roof or finial.
  if (isRibbonTower(t.projectId)) return FLOOR_BASE + ribbonTop(t.size / RIBBON.refSize, t.customHeight) + 0.04;
  // Commerce Pipeline is drawn by CommerceTower: the fin screen above its sloped roof is the top.
  if (isCommerceTower(t.projectId)) return TERRACE_H + COMMERCE_FLOOR + commerceTop(commerceScale(t.size), t.customHeight) + COMMERCE.screen * commerceScale(t.size) + 0.04;
  // The GitHub HQ is drawn by GithubTower: a roof garden and the core's crown, no board.
  if (isGithubTower(t.projectId)) return FLOOR_BASE + githubTowerTop(t.customHeight ?? t.height) + 0.04;
  // The Intelligence Hub is drawn by IntelligenceHub: a parapet and a roof garden, no board.
  if (isIntelligenceHub(t.projectId)) return FLOOR_BASE + intelligenceHubTop(t.customHeight ?? t.height) + 0.04;
  // The Portfolio Site is drawn by PortfolioSite: its roof canopy is the top.
  if (isPortfolioSite(t.projectId)) return FLOOR_BASE + portfolioSiteTop(t.customHeight) + 0.04;
  // The SOC Lab is drawn by SocLab: its disc crown is the top.
  if (isSocLab(t.projectId)) return FLOOR_BASE + socLabTop(t.customHeight ?? t.height) + 0.04;
  const crown = t.identity.landmark ? LANTERN_H + SPIRE_H : hasBoard(t) ? BOARD_LIFT + t.size * 0.5 : t.identity.style === "classic" ? t.size * 0.3 + 0.45 : t.identity.style === "secure" ? 1.4 : 0;
  return FLOOR_BASE + t.height + 0.12 + crown;
}
