import { useMemo } from "react";
import { Icon } from "../../components/Icon";
import { capStatus, SPEND_CAPS } from "../../finance/caps";
import { limitTiles, type LimitTile } from "../../infra/serviceLimits";
import { useServiceLimits } from "../../infra/useServiceLimits";
import { formatDateTime } from "../../lib/timezone";
import type { UsageRecord } from "../../usage/model";

// Service limits, gauge tiles (layout B, Khaneil picked 2026-12-31), in Intel → API → Provider usage
// under Spend caps. Figures come from GET /api/data/limits (server/data/limits.ts); Claude's comes from
// the Anthropic organization cap in Spend caps. Read on open and on Refresh only.

const SOURCE_LABEL: Record<LimitTile["source"], string> = { live: "Live", estimate: "Estimate", unread: "Not read" };

function Ring({ t }: { t: LimitTile }) {
  const deg = t.share === null ? 0 : Math.round(Math.min(1, t.share) * 360);
  return (
    <div className={`sl-ring sl-${t.tone}`} style={t.share === null ? undefined : { ["--deg" as string]: `${deg}deg` }} role="img" aria-label={t.share === null ? "Not readable" : `${t.center} used`}>
      <span>{t.center}</span>
    </div>
  );
}

export function ServiceLimits({ records }: { records: readonly UsageRecord[] }) {
  const { data, refresh } = useServiceLimits();
  const claude = useMemo(() => {
    const cap = SPEND_CAPS.find((c) => c.id === "anthropic-org");
    return cap ? capStatus(cap, records, null) : null;
  }, [records]);
  const answer = data.state === "ready" ? data.value : null;
  const tiles = useMemo(() => limitTiles(answer, claude), [answer, claude]);
  const flagged = tiles.filter((t) => t.tone === "near" || t.tone === "over").length;
  const unread = tiles.filter((t) => t.source === "unread").length;

  return (
    <section className="card card-pad sl-card" aria-label="Service limits">
      <div className="sl-head">
        <div className="grow">
          <div className="eyebrow">Service limits</div>
          <h2 className="gm-title">How close is each tool to its limit?</h2>
          <p className="muted small">
            {data.state === "loading" ? "Reading…" : data.state === "ready" ? `${flagged ? `${flagged} near or at a limit` : "Nothing near a limit"} · ${unread} Atlas can't read · read ${formatDateTime(data.value.readAt, { hour: "numeric", minute: "2-digit", month: "short", day: "numeric" })}` : data.message}
          </p>
        </div>
        <button className="btn" onClick={refresh} disabled={data.state === "loading"}>
          <Icon name="refresh" size={14} className={data.state === "loading" ? "spin" : undefined} /> Refresh
        </button>
      </div>
      <ul className="sl-grid">
        {tiles.map((t) => (
          <li key={t.id} className="sl-tile" data-tone={t.tone}>
            <div className="sl-top">
              <b>{t.title}</b>
              <span className={`sl-pill sl-${t.source}`}>{SOURCE_LABEL[t.source]}</span>
            </div>
            <Ring t={t} />
            <div className="sl-figure">{t.figure}</div>
            <div className="sl-sub muted small">{t.sub}</div>
            <a className="small" href={t.link.url} target="_blank" rel="noreferrer">{t.link.label}</a>
          </li>
        ))}
      </ul>
      <p className="muted small sl-foot">Read when this page opens and when you press Refresh, never on a timer. "Estimate" is a projection from recent runs; "Not read" means Atlas can't see that figure and says why instead of guessing.</p>
    </section>
  );
}
