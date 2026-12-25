import { useEffect } from "react";
import "../styles/library.css";
import { useAtlas } from "../state";
import { PHONE_QUERY, useMedia } from "../lib/media";
import { focusTasks } from "../tasks/focus";
import { clearLibraryRequest } from "../library/client";
import { useLibraryList } from "./library/LibraryParts";
import IntelligenceLibrary from "./library/IntelligenceLibrary";

// Sidebar → Library (ATLAS-UX-004B, design A picked by Khaneil on 2026-12-24). It is the same
// Intelligence Library the map's toolbar opens full screen, with the same list, filters and saved
// view (useLibraryList), shown as a page so it can be found without going through the map. No new
// store or list: every number still comes from the site's or the Mac app's answer.
export default function LibraryPage() {
  const { setView } = useAtlas();
  const phone = useMedia(PHONE_QUERY);
  const lib = useLibraryList();
  useEffect(() => clearLibraryRequest, []);
  const openTask = (taskId: string) => {
    focusTasks({}, taskId);
    setView("tasks");
  };
  return <IntelligenceLibrary lib={lib} phone={phone} asPage onClose={() => undefined} onOpenTask={openTask} />;
}
