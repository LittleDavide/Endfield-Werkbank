import { digest } from './digest';

// Independent byte pins for the manifest and both complete v2 responses.
// Never trust paths, versions or digests supplied by an unverified manifest.
export const catalog = {
  id: 'e62b4a58bbda129fcdbfb00740d83fb80fcf0c590b63575eb097e6ac1e6a87bc',
  current: '794f45ae66a3ead75d61cc87e46fa16f8d24c6557da0200552848af1aa80b2d7',
  'tal-iv': '1ced111e5411c1b08e00255586126e2b02a7024c06c77b3d409eda049f1b956c',
  wuling: 'e0c8023446cf896d409ac0cc3e002febbea18708648384213a0808fc96d4842a',
};

export const pilot = {
  id: '2768fdbf740f00cc85468dd8a8504ce965922c28d32200ab715b357b3e5a4950',
  current: '99590bd4f99de8b2a8e60fcbc3778cb0e120b77e1db7187ceefe001bec7fae87',
  'tal-iv': '6b927713cf3a6e5cf8d4d2076db227652e0384e10bac5595eca379b243a793d3',
  wuling: '4937294f921d707f5b801e902524bfa278a7a287c3f819a9c90e05cf40dc7a9f',
};

const parts = ['current', 'tal-iv', 'wuling'] as const;
type Part = (typeof parts)[number];

async function verifyPart(pins: typeof catalog, part: Part, text: unknown) {
  if (typeof text !== 'string' || (await digest(text)) !== pins[part])
    throw new Error(`Catalog hash mismatch: ${part}`);
  return text;
}

export async function verifyBackup(raw: string) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('Invalid backup JSON');
  }
  const pins =
    typeof data?.current === 'string' &&
    (await digest(data.current)) === pilot.current
      ? pilot
      : catalog;
  const checked = {} as Record<Part, string>;
  for (const part of parts)
    checked[part] = await verifyPart(pins, part, data?.[part]);
  if (JSON.stringify(checked) !== raw)
    throw new Error('Unexpected backup format');
  return checked;
}

export async function readCatalog(get: typeof fetch = fetch, pins = catalog) {
  const data = {} as Record<Part, string>;
  for (const part of parts) {
    const path =
      part === 'current'
        ? '/api/catalog/current'
        : `/api/catalog/releases/${pins.id}/packs/${part}`;
    const response = await get(path, {
      redirect: 'error',
      cache: 'no-store',
      mode: 'same-origin',
      signal: AbortSignal.timeout(15000),
    });
    if (
      response.status !== 200 ||
      response.headers.get('content-type')?.split(';')[0]?.trim() !==
        'application/json'
    )
      throw new Error(`Unexpected response: ${part}`);
    // Preserve a possible BOM and the final LF. Never normalize parsed JSON.
    const text = new TextDecoder('utf-8', {
      fatal: true,
      ignoreBOM: true,
    }).decode(await response.arrayBuffer());
    data[part] = await verifyPart(pins, part, text);
  }
  return data;
}

export async function capture(get: typeof fetch = fetch, pins = catalog) {
  return JSON.stringify(await readCatalog(get, pins));
}
