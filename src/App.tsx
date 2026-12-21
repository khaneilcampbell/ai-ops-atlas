import {financialBuildingMatches,financialBuildingAliases,financialDisplayName,landmarkMatches} from './lib/financialSearch';
import { isHostedWeb, isTauri } from "./lib/env";
import { Fragment, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AtlasMark, Icon, type IconName } from "./components/Icon";
import { DetailPanel } from "./components/DetailPanel";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { useAtlas, type View } from "./state";
import { SECTIONS, sectionEntry, sectionOf, tabOf, type Section } from "./lib/sections";
import { useSectionLabel, useSidebar } from "./studio/store";
import { attentionItems, ciSummary } from "./lib/derive";
import { agentMatches, repoMatches, repoRows, prioritizeExact } from "./lib/search";
import { relative } from "./lib/time";
import { syncStatus } from "./lib/syncStatus";
import { ViewSwitch } from "./components/ViewSwitch";
import { MapView } from "./views/Map";
import { useAutoPush } from "./usage/sync";
import { useLiveFeed } from "./live/feed";
import { LivePill } from "./components/LivePill";
import { UpdateButton } from "./components/UpdateButton";
import { VaultLockedPill } from "./components/VaultGate";
import { PHONE_QUERY, useMedia } from "./lib/media";
import { closeMissionControl, openMissionControl, toggleMissionControl, useAskRequest } from "./intelligenceCore/askRequest";
import { NeedsYouButton, NeedsYouDrawer, useNeedsYou } from "./views/needsYou/NeedsYouDrawer";
import { AllSections, useHiddenSections } from "./views/studio/WorkspaceViews";
import { OPEN_NEEDS_YOU_EVENT, OPEN_SHOWCASE_EVENT } from "./views/missions/StartHere";
import { OPEN_TUTORIAL_EVENT } from "./tutorial/steps";
import { publishWatches, useAlertNotifications, useAlerts } from "./alerts/state";
import { AlertPill } from "./views/AgentAlerts";
import { usePropertyIncidents, usePropertyNotifications, usePropertyPolling } from "./properties/state";
import { InstallHint } from "./components/InstallHint";
import { formatDateTime, useTimeZone } from "./lib/timezone";
import { ensureWorkspace } from "./views/product/ensureWorkspace";
import { InteractionRuntime } from "./interaction/store";
import { CoreRuntime, openCore, useCoreOpen, useCoreWanted } from "./intelligenceCore/runtime";

// Workspace and administration load only when opened, so the map's first paint doesn't wait on them.
// The Intelligence Core dashboard loads only when opened (atrium, header chip or Command Center tab).
const MissionControlPalette = lazy(() => import("./views/core/MissionControl").then((m) => ({ default: m.MissionControlPalette })));
const IntelligenceCorePanel = lazy(() => import("./views/core/IntelligenceCorePanel").then((m) => ({ default: m.IntelligenceCorePanel })));
// Every page but the map loads when it is first opened, so a cold start only parses the map (stability pass).
const MissionControl = lazy(() => import("./views/MissionControl").then((m) => ({ default: m.MissionControl })));
const LifeStrategyView = lazy(() => import("./views/strategy/LifeStrategy").then((m) => ({ default: m.LifeStrategyView })));
const GridView = lazy(() => import("./views/Grid").then((m) => ({ default: m.GridView })));
const ActivityView = lazy(() => import("./views/Activity").then((m) => ({ default: m.ActivityView })));
const AgentsView = lazy(() => import("./views/Agents").then((m) => ({ default: m.AgentsView })));
const ReposView = lazy(() => import("./views/Repos").then((m) => ({ default: m.ReposView })));
const SettingsView = lazy(() => import("./views/Settings").then((m) => ({ default: m.SettingsView })));
const IntelligenceView = lazy(() => import("./views/Intelligence").then((m) => ({ default: m.IntelligenceView })));
const ProjectsView = lazy(() => import("./views/Projects").then((m) => ({ default: m.ProjectsView })));
const IntelligenceExplorerView = lazy(() => import("./views/intel/IntelligenceExplorer").then((m) => ({ default: m.IntelligenceExplorerView })));
const Tutorial = lazy(() => import("./views/tutorial/Tutorial").then((m) => ({ default: m.Tutorial })));
const Showcase = lazy(() => import("./views/showcase/Showcase").then((m) => ({ default: m.Showcase })));
const GuideView = lazy(() => import("./views/Guide").then((m) => ({ default: m.GuideView })));
const UsageView = lazy(() => import("./views/Usage").then((m) => ({ default: m.UsageView })));
const TaskCenterView = lazy(() => import("./views/tasks/TaskCenter").then((m) => ({ default: m.TaskCenterView })));
const WorkflowIntelligenceView = lazy(() => import("./views/workflows/WorkflowIntelligence").then((m) => ({ default: m.WorkflowIntelligenceView })));
const BusinessView = lazy(() => import("./views/business/Business").then((m) => ({ default: m.BusinessView })));
const AtlasApiView = lazy(() => import("./views/AtlasIntelligence").then((m) => ({ default: m.AtlasApiView })));
const AtlasStudioView = lazy(() => import("./views/studio/AtlasStudio").then((m) => ({ default: m.AtlasStudioView })));
const CloudView = lazy(() => import("./views/cloud/CloudView").then((m) => ({ default: m.CloudView })));
const AtlasIntelligenceView = lazy(() => import("./views/AtlasIntelligence").then((m) => ({ default: m.AtlasIntelligenceView })));

/** On a phone the bar holds these four plus More; the other sections open from the More sheet. */
const PHONE_BAR: { view: View; label: string; icon: IconName }[] = [
  { view: "map", label: "Map", icon: "map" },
  { view: "agents", label: "Agents", icon: "agents" },
  { view: "overview", label: "Mission", icon: "overview" },
  // The fourth tab is Needs you (design v2, 2026-12-21), drawn after these; Intel opens from More.
];

/** The page a section opens on remembers the tab used last this session. */
function useSectionNav() {
  const { view, setView } = useAtlas();
  const last = useRef<Partial<Record<string, View>>>({});
  useEffect(() => {
    last.current[sectionOf(view).id] = tabOf(view);
  }, [view]);
  return (section: Section) => setView(sectionEntry(section, last.current));
}

export default function App() {
  const { view, setView, catalog, repos, uncataloged, manifestIssues, refreshing, refresh, selection } = useAtlas();
  const phone = useMedia(PHONE_QUERY);
  const coreWanted = useCoreWanted();
  const coreOpen = useCoreOpen();
  // Mission Control (⌘⇧K) opens from the header, the keyboard and the Ask box on the Overview (2026-12-21).
  const ask = useAskRequest();
  const missionControl = ask.open;
  const [showcase, setShowcase] = useState(false);
  // The tutorial (2026-12-21) opens from the left pane, the iPhone More sheet and Start here.
  const [tutorial, setTutorial] = useState(false);
  // Start here on Mission Control opens the tour and the Needs you list (2026-12-21).
  useEffect(() => {
    const tour = () => setShowcase(true);
    const needsYou = () => setNeedsOpen(true);
    const walkthrough = () => setTutorial(true);
    window.addEventListener(OPEN_TUTORIAL_EVENT, walkthrough);
    window.addEventListener(OPEN_SHOWCASE_EVENT, tour);
    window.addEventListener(OPEN_NEEDS_YOU_EVENT, needsYou);
    return () => {
      window.removeEventListener(OPEN_TUTORIAL_EVENT, walkthrough);
      window.removeEventListener(OPEN_SHOWCASE_EVENT, tour);
      window.removeEventListener(OPEN_NEEDS_YOU_EVENT, needsYou);
    };
  }, []);
  // Needs you (2026-12-21): read once here, shown by the header button or the iPhone tab and the drawer.
  const needs = useNeedsYou();
  const [needsOpen, setNeedsOpen] = useState(false);
  useEffect(() => {
    // ⌘⇧K / Ctrl+Shift+K opens Mission Control from anywhere (⌘K stays the search box).
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        toggleMissionControl();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  useAutoPush();
  useLiveFeed();
  // Re-render every date and time when the zone changes in Settings.
  useTimeZone();
  const { open: alerts, watches } = useAlerts();
  useAlertNotifications(alerts);
  useEffect(() => publishWatches(watches), [watches]);
  usePropertyPolling();
  usePropertyNotifications(usePropertyIncidents().open);
  // Single owner: no setup popup. A device without a workspace gets the Atlas HQ one silently (it has no screen; the Hub page was removed 2026-12-17).
  useEffect(() => ensureWorkspace(), []);
  const attention = useMemo(() => attentionItems(catalog, repos, manifestIssues, Date.now(), uncataloged), [catalog, repos, manifestIssues, uncataloged]);

  const trackedRepositories = new Set([...catalog.projects.map(p => p.repository), ...catalog.agents.map(a => a.repository), ...uncataloged]);
  const sync = syncStatus(trackedRepositories, repos);
  const { lastFetched, loaded: loadedRepositories } = sync;
  const syncFailing = !refreshing && sync.failing.length > 0;
  const syncTitle = [
    lastFetched ? `Latest successful repository fetch: ${formatDateTime(lastFetched)}. Coverage is repositories with a saved snapshot; it does not mean every repository is current.` : "GitHub data not fetched yet",
    syncFailing ? `\n${sync.failing.length} of ${trackedRepositories.size} repositories failed their last sync, so they show saved data:\n${sync.reasons.map((r) => `• ${r}`).join("\n")}\nOpen Repositories for details, or check the GitHub token in Settings.` : "",
  ].join("");
  const ci = ciSummary([...trackedRepositories], repos);
  const platform = isTauri() ? "Desktop" : isHostedWeb() ? "Hosted web" : "Local preview";
  const section = sectionOf(view);
  const openSection = useSectionNav();
  // The owner's sidebar from Atlas Studio (order, labels, icons, hidden); the defaults when nothing is saved.
  const sidebar = useSidebar();
  const labelOf = useSectionLabel();
  const hidden = useHiddenSections();
  const [allOpen, setAllOpen] = useState(false);

  return (
    <div className="shell">
      <InteractionRuntime />
      {coreWanted && <CoreRuntime />}
      {coreOpen && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <IntelligenceCorePanel phone={phone} />
          </Suspense>
        </ErrorBoundary>
      )}
      {missionControl && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <MissionControlPalette key={ask.seq} phone={phone} initial={ask.text} onClose={closeMissionControl} />
          </Suspense>
        </ErrorBoundary>
      )}
      {needsOpen && (
        <ErrorBoundary>
          <NeedsYouDrawer state={needs} phone={phone} onClose={() => setNeedsOpen(false)} />
        </ErrorBoundary>
      )}
      {tutorial && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <Tutorial onClose={() => setTutorial(false)} onFinish={focusAskBox} />
          </Suspense>
        </ErrorBoundary>
      )}
      {showcase && (
        <ErrorBoundary>
          <Suspense fallback={null}>
            <Showcase onClose={() => setShowcase(false)} onOpenCity={() => { setShowcase(false); setView("map"); }} />
          </Suspense>
        </ErrorBoundary>
      )}
      <header className="header">
        <div className="brand">
          <div className="brand-mark">
            <AtlasMark />
          </div>
          <div>
            <div className="brand-title">
              Atlas
            </div>
            <div className="eyebrow">Agents · Projects · Repositories</div>
          </div>
        </div>
        <div className="spacer" />
        <ViewSwitch badge={attention.length + alerts.length} />
        <GlobalSearch />
        <button type="button" className="mc-open" onClick={() => openMissionControl()} title="Mission Control (⌘⇧K)" aria-label="Open Mission Control">
          Ask<span className="mc-open-long"> Atlas</span>
        </button>
        {!phone && <NeedsYouButton count={needs.count} onOpen={() => setNeedsOpen((o) => !o)} />}
        <button type="button" className="mc-open showcase-open" onClick={() => setShowcase(true)} title="Showcase: a read-only tour of Atlas" aria-label="Open the Atlas Showcase">
          <Icon name="play" size={12} /><span className="showcase-open-long">Showcase</span>
        </button>
        <div className={`refresh${syncFailing ? " sync-failing" : ""}`} title={syncTitle}>
          <button className="icon-btn" onClick={() => void refresh(true)} aria-label="Refresh GitHub data" disabled={refreshing}>
            <Icon name="refresh" size={16} className={refreshing ? "spin" : undefined} />
          </button>
          <span className="sync-evidence"><b>{refreshing ? "Refreshing…" : lastFetched ? `Latest ${relative(lastFetched)}` : "Not synced"}</b><small>{syncFailing ? `${sync.failing.length}/${trackedRepositories.size} failed to sync` : `${loadedRepositories}/${trackedRepositories.size} repositories loaded`}</small></span>
        </div>
        {platform !== "Desktop" && <span className="platform-label" title={platform === "Local preview" ? "Local preview · public GitHub data only. Private repository access is configured in the desktop app or hosted server." : `${platform} · connection settings apply to this version`}>{platform}</span>}
        <LivePill />
        <AlertPill open={alerts} />
        <VaultLockedPill />
        <UpdateButton />
        <button
          className={`pill-mode ci-pill ${ci.failing.length ? "bad" : ci.checked ? "good" : ""}`}
          onClick={() => setView("overview")}
          title={ci.failing.length ? `CI failing on ${ci.failing.join(", ")}. Open Mission Control.` : ci.checked ? `CI passing on ${ci.passing} of ${ci.checked} repositories with checks. Open Mission Control.` : "CI not checked yet. Open Mission Control."}
        >
          <span className="dot" />
          <span className="ci-long">{ci.failing.length ? `CI ${ci.failing.length} failing` : ci.checked ? `CI ${ci.passing}/${ci.checked} passing` : "CI not checked"}</span>
          <span className="ci-short" aria-hidden>{ci.failing.length ? `${ci.failing.length} failing` : ci.checked ? "CI ok" : "CI –"}</span>
        </button>
      </header>

      {phone ? (
        <PhoneNav
          attention={attention.length + alerts.length}
          needs={{ count: needs.count, open: needsOpen, toggle: () => setNeedsOpen((o) => !o) }}
          status={{
            sync: refreshing ? "Refreshing…" : lastFetched ? `Latest sync ${relative(lastFetched)}` : "Not synced yet",
            coverage: syncFailing ? `${sync.failing.length} of ${trackedRepositories.size} repositories failed to sync and show saved data` : `${loadedRepositories} of ${trackedRepositories.size} repositories loaded`,
            failing: syncFailing,
            ci: ci.failing.length ? `CI failing on ${ci.failing.join(", ")}` : ci.checked ? `CI passing on ${ci.passing} of ${ci.checked} repositories with checks` : "CI not checked yet",
            ciBad: ci.failing.length > 0,
            platform,
          }}
        />
      ) : (
        <nav className="sidebar" aria-label="Sections">
          {sidebar.map((s) => (
            <Fragment key={s.id}>
              {s.id === "settings" && hidden.length > 0 && (
                // A view (Executive, Operator, Engineer) lists some sections; the rest stay one tap away here.
                <button className={`nav-item ${allOpen || hidden.some((h) => h.id === section.id) ? "active" : ""}`} onClick={() => setAllOpen((o) => !o)} aria-label="All sections" title="All sections" aria-expanded={allOpen} aria-haspopup="dialog">
                  <Icon name="more" size={20} />
                  <span>All</span>
                </button>
              )}
              {s.id === "settings" && <div className="grow" />}
              {s.id === "settings" && (
                <button className="nav-item tutorial-open" onClick={() => setTutorial(true)} aria-label="Tutorial: how to use Atlas" title="Tutorial: how to use Atlas">
                  <Icon name="help" size={20} />
                  <span className="nav-label-long">Tutorial</span>
                </button>
              )}
              <button className={`nav-item ${section.id === s.id ? "active" : ""}`} onClick={() => openSection(s)} aria-label={s.label} title={s.label} aria-current={section.id === s.id ? "page" : undefined}>
                <Icon name={s.icon} size={20} />
                <span className={s.label.length > 8 ? "nav-label-long" : undefined}>{s.label}</span>
              </button>
            </Fragment>
          ))}
        </nav>
      )}

      {allOpen && !phone && <AllSections onOpen={openSection} onClose={() => setAllOpen(false)} />}

      <main className="main">
        <InstallHint />
        {section.tabs.length > 1 && (
          <nav className="section-tabs tabs" aria-label={`${labelOf(section)} pages`}>
            {section.tabs.map((t) => (
              <button key={t.view} className={tabOf(view) === t.view ? "on" : undefined} aria-current={tabOf(view) === t.view ? "page" : undefined} onClick={() => setView(t.view)}>
                {t.label}
              </button>
            ))}
          </nav>
        )}
        {/* Keep one graphics context across navigation; MapView pauses while hidden. */}
        <div className={`projects-host${view === "map" ? "" : " inactive"}`} aria-hidden={view !== "map"} ref={el => { if (el) el.inert = view !== "map"; }}>
          <ErrorBoundary><MapView active={view === "map"}/></ErrorBoundary>
        </div>
        {/* Other pages still clear their own crashes when switching views. */}
        <ErrorBoundary key={view}>
          <Suspense fallback={<div className="page muted">Loading…</div>}>
          {view === "overview" && <MissionControl attention={attention} />}
          {view === "life-strategy" && <LifeStrategyView />}
          {view === "tasks" && <TaskCenterView />}
          {view === "workflows" && <WorkflowIntelligenceView />}
          {view === "business" && <BusinessView />}
          {view === "grid" && <GridView />}
          {view === "projects" && <ProjectsView />}
          {view === "activity" && <ActivityView />}
          {/* Intel → Cloud: the Oracle Cloud worker in detail (Khaneil, 2026-12-21). */}
          {view === "cloud" && <CloudView />}
          {view === "agents" && <AgentsView key="agents" kind="agents" />}
          {view === "automations" && <AgentsView key="automations" kind="automations" />}
          {/* Intel → Repositories: repository intelligence, then the repositories read from GitHub. */}
          {view === "repos" && <><IntelligenceView /><ReposView /></>}
          {view === "explorer" && <IntelligenceExplorerView />}
          {view === "guide" && <GuideView />}
          {view === "intel" && <AtlasIntelligenceView />}
          {view === "intel-api" && <AtlasApiView />}
          {view === "review" && <IntelligenceView only="review" />}
          {view === "usage" && <UsageView />}
          {(view === "api-costs" || view === "api-github") && <IntelligenceView only="costs" />}
          {view === "settings" && <SettingsView part="connections" />}
          {view === "preferences" && <SettingsView part="preferences" />}
          {view === "studio" && <AtlasStudioView />}
          </Suspense>
        </ErrorBoundary>
      </main>

      {/* The map docks its own inspector, and Agents shows the selected agent inline. */}
      {selection && view !== "map" && !((view === "agents" || view === "automations") && selection.kind === "agent" && !phone) && <DetailPanel />}
    </div>
  );
}

/** After the tutorial: bring the Ask box into view and put the cursor in it. */
function focusAskBox() {
  window.setTimeout(() => {
    const box = document.querySelector<HTMLInputElement>(".ask-box input, .ask-box textarea");
    box?.scrollIntoView({ behavior: "smooth", block: "center" });
    box?.focus({ preventScroll: true });
  }, 50);
}

interface PhoneStatus { sync: string; coverage: string; failing: boolean; ci: string; ciBad: boolean; platform: string }

/**
 * The phone tab bar: four tabs that always fit, plus More. More opens a sheet with the other
 * sections and the sync and CI status the narrow header has no room for, so nothing sits
 * off-screen in a sideways-scrolling bar.
 */
function PhoneNav({ attention, status, needs }: { attention: number; status: PhoneStatus; needs: { count: string; open: boolean; toggle: () => void } }) {
  const { view, setView } = useAtlas();
  const [open, setOpen] = useState(false);
  const openSection = useSectionNav();
  const sidebar = useSidebar();
  const labelOf = useSectionLabel();
  // The bar tab for this page: its own tab, else the bar tab of its section. None means More.
  const current = PHONE_BAR.find((b) => b.view === tabOf(view)) ?? PHONE_BAR.find((b) => b.view === sectionOf(view).tabs[0].view);
  // A section stays in More unless the bar opens it on its first page.
  // Phones hide the top switch, so Business (a top-switch page) is listed here with the sidebar sections.
  const business = SECTIONS.find((s) => s.id === "business")!;
  // Sections a view (Executive, Operator, Engineer) leaves out of the left pane are listed too, before Settings.
  const hiddenSections = useHiddenSections();
  const more = [...sidebar.slice(0, -1), business, ...hiddenSections, ...sidebar.slice(-1)].filter((s) => !PHONE_BAR.some((b) => b.view === s.tabs[0].view));
  const inMore = !current;
  const go = (v: View) => {
    setView(v);
    setOpen(false);
    if (needs.open) needs.toggle();
  };
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <>
      <nav className="sidebar phone-tabs" aria-label="Sections">
        {PHONE_BAR.map((n) => (
          <button key={n.view} className={`nav-item ${current === n && !open && !needs.open ? "active" : ""}`} onClick={() => go(n.view)} aria-label={n.label} aria-current={current === n ? "page" : undefined}>
            <Icon name={n.icon} size={20} />
            <span>{n.label}</span>
            {n.view === "overview" && attention > 0 && <span className="badge">{attention}</span>}
          </button>
        ))}
        <button className={`nav-item ${needs.open ? "active" : ""}`} onClick={() => { setOpen(false); needs.toggle(); }} aria-label={`Needs you: ${needs.count === "–" ? "can't be read here" : `${needs.count} waiting`}`} aria-expanded={needs.open} aria-haspopup="dialog">
          <Icon name="check" size={20} />
          <span>Needs you</span>
          {needs.count !== "0" && needs.count !== "–" && <span className="badge needs-badge">{needs.count}</span>}
        </button>
        <button className={`nav-item ${(inMore && !needs.open) || open ? "active" : ""}`} onClick={() => { if (needs.open) needs.toggle(); setOpen((o) => !o); }} aria-label="More sections" aria-expanded={open} aria-haspopup="dialog">
          <Icon name="more" size={20} />
          <span>{inMore && !open ? labelOf(sectionOf(view)) : "More"}</span>
          {status.failing && <span className="badge warn" aria-label="Sync problem">!</span>}
        </button>
      </nav>
      {open && (
        <>
          <div className="scrim more-scrim" onClick={() => setOpen(false)} />
          <div className="more-sheet" role="dialog" aria-label="More sections">
            <div className={`more-status${status.failing ? " bad" : ""}`}>
              <div><b>{status.sync}</b><small>{status.coverage}</small></div>
              <div className={status.ciBad ? "ci bad" : "ci"}><span className="dot" />{status.ci}</div>
              <small className="muted">{status.platform === "Hosted web" ? "Hosted web · read-only. Changes that write to GitHub open on GitHub or run in the Mac app." : status.platform}</small>
            </div>
            <ul className="more-list">
              <li>
                <button onClick={() => { setOpen(false); window.dispatchEvent(new Event(OPEN_TUTORIAL_EVENT)); }}>
                  <Icon name="help" size={18} />
                  <span>Tutorial: how to use Atlas</span>
                  <span className="more-go" aria-hidden>›</span>
                </button>
              </li>
              {more.map((n) => (
                <li key={n.id}>
                  <button className={sectionOf(view).id === n.id ? "active" : undefined} onClick={() => { openSection(n); setOpen(false); }} aria-current={sectionOf(view).id === n.id ? "page" : undefined}>
                    <Icon name={n.icon} size={18} />
                    <span>{n.label}</span>
                    <span className="more-go" aria-hidden>›</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        </>
      )}
    </>
  );
}

const CORE_WORDS = ["intelligence core", "intelligence", "core", "command center", "scenario", "learning", "incident", "dispatch", "strategy meeting", "executive"];

function GlobalSearch() {
  const { catalog, repos, uncataloged, filters, setFilters, select, setView, view } = useAtlas();
  const [open, setOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const q = filters.query;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
        input.current?.select();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const results = useMemo(() => {
    if (!q.trim()) return [];
    const agents = catalog.agents
      .filter((a) => agentMatches(a, catalog.projects.find((p) => p.id === a.projectId), q))
      .map((a) => ({ kind: "agent" as const, id: a.id, title: a.name, meta: `Agent · ${a.framework}` }));
    const rs = repoRows(catalog, repos, uncataloged)
      .filter((r) => repoMatches(r, q))
      .map((r) => ({ kind: "repo" as const, id: r.name, title: r.name, meta: `Repository · ${r.project?.name ?? "Not in the catalog"}` }));
    const projects = catalog.projects.filter(p => repoMatches({ name: p.repository, project: p, projects: [p], agents: [], state: undefined }, q)).map(p => ({ kind: "project" as const, id: p.id, title: p.name, aliases: p.formerNames, meta: "Project · Building" }));
    const buildings=financialBuildingMatches(q).map(b=>({kind:"service" as const,id:`financial:${b.id}`,title:financialDisplayName(b),aliases:financialBuildingAliases(b.id),meta:"Financial District · Planned · Not connected"}));
    const landmarks=landmarkMatches(q).map(n=>({kind:"service" as const,id:n.key.slice(8),title:n.displayName,aliases:n.formerNames,meta:"Landmark · Planned"}));
    return prioritizeExact([...projects, ...landmarks, ...buildings, ...agents, ...rs],q).slice(0, 8);
  }, [q, catalog, repos, uncataloged]);
  // The Intelligence Core opens from anywhere: searching for it (or its parts) offers it first.
  const core = q.trim().length >= 4 && CORE_WORDS.some((w) => w.startsWith(q.trim().toLowerCase()) || q.trim().toLowerCase().startsWith(w));
  const pick = (r: (typeof results)[number]) => select({ kind: r.kind, id: r.id });
  const openFromSearch = () => {
    setFilters({ query: "" });
    openCore();
  };

  // The list views filter in place, so the popover is only needed elsewhere.
  const showPopover = open && q.trim() && view !== "agents" && view !== "repos" && view !== "grid";

  return (
    <div style={{ position: "relative" }}>
      <label className="search">
        <Icon name="search" size={15} />
        <input
          ref={input}
          value={q}
          placeholder="Search agents, repos, frameworks"
          onChange={(e) => setFilters({ query: e.target.value })}
          onFocus={() => setOpen(true)}
          onBlur={() => setTimeout(() => setOpen(false), 150)}
          onKeyDown={(e) => {
            if (e.key === "Escape") setFilters({ query: "" });
            if (e.key === "Enter" && results[0]) pick(results[0]);
            else if (e.key === "Enter" && core) openFromSearch();
          }}
          aria-label="Search"
        />
        <kbd>⌘K</kbd>
      </label>
      {showPopover && (
        <div className="card" style={{ position: "absolute", top: 44, left: 0, right: 0, zIndex: 20, padding: 6 }}>
          {core && (
            <button className="list-row" onMouseDown={(e) => e.preventDefault()} onClick={openFromSearch}>
              <span className="kind-icon">
                <Icon name="spark" size={14} />
              </span>
              <span className="grow">
                <div className="title">Intelligence Core</div>
                <div className="meta">Atlas Command Center · operations, dispatch, scenarios, learning, city</div>
              </span>
            </button>
          )}
          {results.length === 0 && !core && <div className="empty small">No matches</div>}
          {results.map((r) => (
            <button key={`${r.kind}:${r.id}`} className="list-row" onMouseDown={(e) => e.preventDefault()} onClick={() => pick(r)}>
              <span className="kind-icon">
                <Icon name={r.kind === "agent" ? "agents" : "repos"} size={14} />
              </span>
              <span className="grow">
                <div className="title">{r.title}</div>
                <div className="meta">{r.meta}</div>
              </span>
            </button>
          ))}
          {results.length > 0 && (
            <button className="text-btn small" style={{ margin: "4px 6px" }} onMouseDown={(e) => e.preventDefault()} onClick={() => setView("agents")}>
              Show all matching agents
            </button>
          )}
        </div>
      )}
    </div>
  );
}
