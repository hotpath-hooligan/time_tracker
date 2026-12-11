import { createRemoteJWKSet } from 'jose';
import { createHandler } from './app';
import { GOOGLE_JWKS_URL } from './auth';
import type { Env } from './env';

// Module scope: jose caches Google's keys across requests handled by this isolate.
const handle = createHandler({ googleKeys: createRemoteJWKSet(new URL(GOOGLE_JWKS_URL)) });

export default {
  fetch: (request, env) => handle(request, env),
} satisfies ExportedHandler<Env>;
