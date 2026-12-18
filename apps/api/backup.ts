import { digest } from './digest';

// The pilot is deliberately pinned independently of the responses under test.
// A new selection requires a reviewed update of all three byte hashes.
const release =
  '2768fdbf740f00cc85468dd8a8504ce965922c28d32200ab715b357b3e5a4950';
const hashes = {
  current: '99590bd4f99de8b2a8e60fcbc3778cb0e120b77e1db7187ceefe001bec7fae87',
  'tal-iv': '6b927713cf3a6e5cf8d4d2076db227652e0384e10bac5595eca379b243a793d3',
  wuling: '4937294f921d707f5b801e902524bfa278a7a287c3f819a9c90e05cf40dc7a9f',
};
type Part = keyof typeof hashes;
const parts = Object.keys(hashes) as Part[];

async function verifyPart(part: Part, text: unknown) {
  if (typeof text !== 'string' || (await digest(text)) !== hashes[part])
    throw new Error(`Pilot hash mismatch: ${part}`);
  return text;
}

export async function verifyBackup(raw: string) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('Invalid backup JSON');
  }
  const checked = {} as Record<Part, string>;
  for (const part of parts)
    checked[part] = await verifyPart(part, data?.[part]);
  if (JSON.stringify(checked) !== raw)
    throw new Error('Unexpected backup format');
  return checked;
}

// Only fixed same-origin GETs. Never follow links or redirects from a response.
export async function capture(get: typeof fetch = fetch) {
  const data = {} as Record<Part, string>;
  for (const part of parts) {
    const path =
      part === 'current'
        ? '/api/catalog/current'
        : `/api/catalog/releases/${release}/packs/${part}`;
    const response = await get(path, {
      redirect: 'error',
      cache: 'no-store',
      mode: 'same-origin',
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
    data[part] = await verifyPart(part, text);
  }
  return JSON.stringify(data);
}
