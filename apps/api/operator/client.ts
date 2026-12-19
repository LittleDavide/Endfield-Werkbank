import { approved, key, message, path } from './protocol';

// Require explicit target and release approval independently of the credentials.
// Never forward the optional Sites service credential across origins or redirects.
export async function invoke(
  env: Record<string, string | undefined>,
  send: typeof fetch = fetch,
) {
  const approval = approved(
    env.CATALOG_APPROVE_ORIGIN,
    env.CATALOG_APPROVE_FROM,
    env.CATALOG_APPROVE_RELEASE,
    env.CATALOG_APPROVE_OPERATION,
  );
  if (!approval || approval.origin !== env.CATALOG_IMPORT_ORIGIN) return false;
  const secret = await key(env.CATALOG_IMPORT_KEY, 'sign');
  if (!secret) return false;
  const time = String(Date.now());
  const signature = await crypto.subtle.sign(
    'HMAC',
    secret,
    message(approval, time),
  );
  const headers = new Headers({
    'X-Catalog-Time': time,
    'X-Catalog-Signature': Buffer.from(signature).toString('hex'),
  });
  if (env.CATALOG_SITES_TOKEN)
    headers.set('OAI-Sites-Authorization', 'Bearer ' + env.CATALOG_SITES_TOKEN);
  const response = await send(approval.origin + path, {
    method: 'POST',
    headers,
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store',
    signal: AbortSignal.timeout(60000),
  });
  return (
    response.status === 200 &&
    (await response.text()) === JSON.stringify({ result: approval.release })
  );
}
