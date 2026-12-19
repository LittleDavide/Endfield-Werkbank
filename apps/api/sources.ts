import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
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
