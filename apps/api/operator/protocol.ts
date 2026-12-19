import { catalog, pilot } from '../../../packages/engine/data/catalog';

export const path = '/api/operator/v1/catalog';
export type Approval = {
  origin: string;
  from: string;
  release: string;
};

export function approved(
  origin?: string,
  from?: string,
  release?: string,
): Approval | undefined {
  if (
    !origin ||
    !origin.startsWith('https://') ||
    !URL.canParse(origin) ||
    new URL(origin).origin !== origin ||
    (from !== 'empty' && from !== pilot.id) ||
    release !== catalog.id
  )
    return;
  return { origin, from, release };
}

export function message(approval: Approval, time: string) {
  return new TextEncoder().encode(
    [
      'POST',
      approval.origin + path,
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
