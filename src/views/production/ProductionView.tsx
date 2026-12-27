import { EngineeringOperations } from "../engineering/EngineeringOperations";
import { AutonomousOperations } from "../operations/AutonomousOperations";
import { WebsiteManagement } from "../WebsiteManagement";
import { ProductionHealth } from "../ProductionHealth";
import { FailingWorkflows } from "./FailingWorkflows";
import "../../styles/production.css";

/**
 * Intel → Production (Khaneil picked "One new Production tab in Intel", 2026-12-22): everything that keeps
 * Atlas and the websites running, moved off Mission Control so that page holds only mission work. Same
 * components, same data and the same emergency stop as before; nothing here is new.
 */
export function ProductionView() {
  return (
    <div className="page production-page">
      <div className="page-head">
        <div className="grow">
          <div className="eyebrow">Intel · Production</div>
          <h1>Production</h1>
          <p className="lede">Is Atlas healthy, what is failing, and are the websites up. Incidents, playbooks and the emergency stop are here too.</p>
        </div>
      </div>
      <ProductionHealth />
      <FailingWorkflows />
      <EngineeringOperations />
      <AutonomousOperations />
      <WebsiteManagement />
    </div>
  );
}
