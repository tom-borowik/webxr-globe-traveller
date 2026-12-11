// Cloudflare Pages Function: /mly/* → Mapillary, server side (see src/server/mapillary-proxy.ts).
// The token is a Pages secret: wrangler pages secret put MAPILLARY_TOKEN --project-name globe-traveller
import { handleMapillary } from '../../src/server/mapillary-proxy';

export const onRequestGet = (ctx: { request: Request; env: { MAPILLARY_TOKEN?: string } }): Promise<Response> =>
  handleMapillary(ctx.request, ctx.env.MAPILLARY_TOKEN);
