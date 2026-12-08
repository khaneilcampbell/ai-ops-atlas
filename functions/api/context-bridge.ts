import { handleSettings, type BridgeEnv } from "../../server/contextBridge";

// Owner settings for Atlas Context Bridge (status, domains, revoke). Access is checked by the middleware.
export const onRequest = (ctx: { request: Request; env: BridgeEnv }) => handleSettings(ctx.request, ctx.env);
