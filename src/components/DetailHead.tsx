// The header shared by every detail panel: eyebrow, building name, organization, close button.
import { buildingDisplayName, buildingOrganization } from "../modules/names";
import { Icon } from "./Icon";
import { useAtlas } from "../state";

/**
 * Panel header. `building` is the stable id of the building the panel shows: its configured
 * display name replaces the map's own name (`title`), and its organization shows under it.
 */
export function Head({ eyebrow, title, children, onClose, building, organization }: { eyebrow: string; title: string; children?: React.ReactNode; onClose?:()=>void; building?: string; organization?: string }) {
  const { select } = useAtlas();
  const org = organization ?? (building ? buildingOrganization(building) : undefined);
  return (
    <div className="panel-head">
      <div className="grow">
        <div className="eyebrow">{eyebrow}</div>
        <h2>{building ? buildingDisplayName(building, title) : title}</h2>
        {org && <div className="muted small building-org">Organization · {org}</div>}
        {children}
      </div>
      <button className="icon-btn" onClick={onClose??(() => select(null))} aria-label="Close details" style={{ color: "var(--ink-2)" }}>
        <Icon name="close" />
      </button>
    </div>
  );
}
