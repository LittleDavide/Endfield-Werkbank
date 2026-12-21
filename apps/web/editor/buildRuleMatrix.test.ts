import { expect, it } from 'vitest';
import tal from '../../../data/packs/tal-iv.json';
import wuling from '../../../data/packs/wuling.json';
import { fromPackSites } from '../../../packages/engine/data/fromPack';
import { createEditor } from './editor';

const talSites = fromPackSites(tal);
const wulingSites = fromPackSites(wuling);
const fixtures = [...talSites, ...wulingSites];
const PORT = 'log_hongs_bus_source';
const SECTION = 'log_hongs_bus';
const BELT = 'belt_straight_1x1';

it.each(fixtures)('enforces the core boundary in $site.id', (fixture) => {
  const editor = createEditor({
    ...fixture,
    site: { ...fixture.site, pipeMargin: 6 },
  }).getState();
  const { border, height, width } = fixture.site;
  const middle = { x: Math.floor(width / 2), y: Math.floor(height / 2) };
  const sides = [
    { x: border - 1, y: middle.y },
    { x: width - border, y: middle.y },
    { x: middle.x, y: border - 1 },
    { x: middle.x, y: height - border },
  ];
  for (const cell of sides) {
    expect(
      editor.preview({ typeId: BELT, rotation: 0 }, cell)?.result.kind,
    ).toBe('belt-core');
    expect(
      editor.execute({ kind: 'place', typeId: BELT, cell, rotation: 0 }),
    ).toBe(false);
  }
  expect(
    editor.execute({ kind: 'place', typeId: BELT, cell: middle, rotation: 0 }),
  ).toBe(true);
});

it.each([
  ['wuling_protocol_core', 2, 25],
  ['wuling_tianwangping_aid', 2, 12],
  ['wuling_heart_repair_station', 2, 12],
  ['stm_hongs_3', 2, 12],
  ['wuling_old_dam_construction_site', 3, 35],
  ['wuling_agricultural_land', 0, 0],
  ['wuling_yuanyuan_zhuang', 0, 0],
] as const)('uses the separate depot budgets for %s', (id, ports, segments) => {
  const fixture = wulingSites.find(({ site }) => site.id === id)!;
  const editor = createEditor(fixture).getState();
  expect(editor.getBuildLimits()).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ typeId: PORT, limit: ports, scope: 'site' }),
      expect.objectContaining({
        typeId: SECTION,
        limit: segments,
        scope: 'site',
      }),
    ]),
  );
  const y = Math.floor(fixture.site.height / 2);
  for (let index = 0; index <= ports; index++) {
    expect(
      editor.execute({
        kind: 'place',
        typeId: PORT,
        cell: { x: fixture.site.border + 5 + 6 * index, y },
        rotation: 0,
      }),
    ).toBe(index < ports);
  }
});

it.each(talSites)(
  'preserves the locked Tal IV depot in $site.id',
  (fixture) => {
    const editor = createEditor(fixture).getState();
    for (const typeId of [PORT, SECTION, 'xiranite_oven_1']) {
      editor.selectTool(typeId);
      expect(
        editor.execute({
          kind: 'place',
          typeId,
          cell: { x: 25, y: 25 },
          rotation: 0,
        }),
      ).toBe(false);
    }
  },
);

it('blocks site-only farm machinery away from its catalog sites', () => {
  const fieldTools = new Set(
    wuling.buildings
      .filter(({ siteIds }) => siteIds?.length)
      .map(({ id }) => id),
  );
  expect(fieldTools.size).toBeGreaterThan(0);
  for (const fixture of wulingSites) {
    const editor = createEditor(fixture).getState();
    for (const building of fixture.buildings) {
      if (
        !fieldTools.has(building.id) ||
        building.unavailable !== 'Andere Baufläche'
      )
        continue;
      expect(
        editor.execute({
          kind: 'place',
          typeId: building.id,
          cell: { x: 30, y: 30 },
          rotation: 0,
        }),
      ).toBe(false);
    }
  }
});
