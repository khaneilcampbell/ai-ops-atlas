import { useEffect, useState } from "react";
import { acquireCcMaterials, type CcMaterials } from "./ccMaterials";

/**
 * The shared Command Center material library while `on` (Labs > Command Center realism), at the graphics preset's
 * texture size, lit for day or night. Null while off, so callers keep their old materials.
 */
export function useCcMaterials(on: boolean, size: number, night: boolean): CcMaterials | null {
  const [lib, setLib] = useState<CcMaterials | null>(null);
  useEffect(() => {
    if (!on) { setLib(null); return; }
    const h = acquireCcMaterials(size);
    setLib(h.lib);
    return () => h.release();
  }, [on, size]);
  useEffect(() => { lib?.setNight(night); }, [lib, night]);
  return lib;
}
