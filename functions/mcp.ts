import { handleMcp, type BridgeEnv } from "../server/contextBridge";

// Atlas Context Bridge for ChatGPT: read-only MCP. Checks are in server/contextBridge.ts.
export const onRequest = (ctx: { request: Request; env: BridgeEnv }) => handleMcp(ctx.request, ctx.env);
