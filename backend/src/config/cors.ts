import type { CorsOptions } from 'cors';

const DEFAULT_CORS_ORIGIN = 'http://localhost:5173';

/**
 * Parses and validates configured CORS origins from `CORS_ORIGIN`.
 * Enforces exact `protocol://hostname[:port]` origins without wildcards, paths, or credentials.
 * Note: `http://localhost:5173` and `http://127.0.0.1:5173` are distinct browser origins.
 */
export function parseCorsOrigins(rawOrigin: string | undefined): string[] {
  if (rawOrigin === undefined || rawOrigin.trim() === '') {
    return [DEFAULT_CORS_ORIGIN];
  }

  const entries = rawOrigin
    .split(',')
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);

  if (entries.length === 0) {
    throw new Error('CORS_ORIGIN must include at least one valid origin.');
  }

  const validated: string[] = [];

  for (const entry of entries) {
    if (entry === '*') {
      throw new Error(
        'Wildcard "*" is not permitted in CORS_ORIGIN. Specify explicit origin(s).',
      );
    }

    let parsed: URL;
    try {
      parsed = new URL(entry);
    } catch {
      throw new Error(`Invalid CORS_ORIGIN entry: "${entry}".`);
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error(
        `CORS_ORIGIN entry "${entry}" must use http: or https: protocol.`,
      );
    }

    if (parsed.username || parsed.password) {
      throw new Error(
        `CORS_ORIGIN entry "${entry}" must not include credentials.`,
      );
    }

    if (entry !== parsed.origin) {
      throw new Error(
        `CORS_ORIGIN entry "${entry}" must be an exact origin without path, query, or fragment (expected "${parsed.origin}").`,
      );
    }

    if (!validated.includes(parsed.origin)) {
      validated.push(parsed.origin);
    }
  }

  return validated;
}

/**
 * Builds strict Express CORS middleware options for Bearer-token API access.
 */
export function createCorsOptions(
  rawOrigin: string | undefined = process.env.CORS_ORIGIN,
): CorsOptions {
  const allowedOrigins = new Set(parseCorsOrigins(rawOrigin));

  return {
    origin(requestOrigin, callback) {
      if (!requestOrigin) {
        callback(null, false);
        return;
      }

      callback(null, allowedOrigins.has(requestOrigin));
    },
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    credentials: false,
    optionsSuccessStatus: 204,
  };
}
