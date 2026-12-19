import { catalog, pilot } from '../../../packages/engine/data/catalog';

export const path = '/api/operator/v1/catalog';
export const importJob = 'catalog-import-v1';
export type Approval = {
  operation: string;
  origin: string;
  from: string;
  release: string;
};

export function approved(
  origin?: string,
  from?: string,
  release?: string,
  operation?: string,
): Approval | undefined {
  if (
    !origin ||
    !origin.startsWith('https://') ||
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin ||
    !from ||
    !operation ||
    !/^[a-z][a-z0-9-]{0,63}$/.test(operation) ||
    (operation === importJob
      ? from !== 'empty' && from !== pilot.id
      : from !== catalog.id) ||
    release !== catalog.id
  )
    return;
  return { origin, from, release, operation };
}

export function message(approval: Approval, time: string) {
  return new TextEncoder().encode(
    [
      'POST',
      approval.origin + path,
      approval.operation,
      approval.from,
      approval.release,
      time,
    ].join('\n'),
  );
}

export function decode(value?: string | null) {
  if (!value || !/^[a-f0-9]{64}$/.test(value)) return;
  return Uint8Array.from(value.match(/../g)!, (pair) => parseInt(pair, 16));
}

export async function key(
  secret: string | undefined,
  usage: 'sign' | 'verify',
) {
  const bytes = decode(secret);
  if (!bytes) return;
  return crypto.subtle.importKey(
    'raw',
    bytes,
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    [usage],
  );
}
