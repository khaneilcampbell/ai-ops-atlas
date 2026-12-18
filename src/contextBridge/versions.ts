// Version facts shared by the MCP layer and the bridge-status tool (kept apart to avoid an import cycle).

/** MCP protocol versions this server answers, newest first. */
export const PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"] as const;
export const PROTOCOL_VERSIONS_LIST: string[] = [...PROTOCOL_VERSIONS];

/** Bump when src/contextBridge/safety.ts changes what it masks, drops or withholds. */
export const REDACTION_POLICY_VERSION = "2026-12-17";
