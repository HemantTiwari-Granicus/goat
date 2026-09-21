export const DEFAULT_APEX_URL = 'https://dms-test.local.granicuscrm.com';

/** Resolve an Apex origin for the live-ticket harness. */
export function resolveApexBase(raw = DEFAULT_APEX_URL) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('APEX_URL must be an absolute http(s) origin');
  }
  if (!['http:', 'https:'].includes(parsed.protocol) || parsed.username || parsed.password ||
      parsed.pathname !== '/' && parsed.pathname !== '' || parsed.search || parsed.hash) {
    throw new Error('APEX_URL must be an absolute http(s) origin without credentials, path, query, or hash');
  }
  return parsed.origin;
}
