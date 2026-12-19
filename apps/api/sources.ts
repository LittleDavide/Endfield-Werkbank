import { createHash } from 'node:crypto';
import { lstatSync, readFileSync } from 'node:fs';
import { packSchema } from '../../packages/engine/data/pack';
import { serializePack } from './import/pack-import';
export function sha256(text: string) {
  return createHash('sha256').update(text).digest('hex');
}

export function sourcePacks() {
  return ['tal-iv', 'wuling'].map((region) => {
    const text = readFileSync(
      new URL(`../../data/packs/${region}.json`, import.meta.url),
      'utf8',
    );
    const pack = packSchema.parse(JSON.parse(text));
    const { dataVersion, ...source } = pack;
    if (
      source.region.id !== region ||
      sha256(serializePack(source)) !== dataVersion ||
      serializePack(pack) !== text
    )
      throw new Error(`Unexpected source pack: ${region}`);

    return pack;
  });
}

export function readBackup(file: string) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > 1_000_000)
    throw new Error('Expected a local catalog backup under 1 MB');
  return new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(
    readFileSync(file),
  );
}
