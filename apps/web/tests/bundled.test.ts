import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { againstReference } from '../../../packages/engine/data/fixtures/catalogParity';
import type { DataPack } from '../../../packages/engine/data/pack';
import { bundled } from '../bundled';

it('bundles the committed and referenced packs for the offline build', () => {
  expect(againstReference(bundled as DataPack[])).toEqual([]);
  expect(bundled).toEqual(
    ['tal-iv', 'wuling'].map((region) =>
      JSON.parse(readFileSync(`data/packs/${region}.json`, 'utf8')),
    ),
  );
});
