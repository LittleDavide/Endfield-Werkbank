import manifest from '../../../reference/game/manifest.json';

const iconUrls = import.meta.glob<string>(
  '../../../reference/game/top/*.webp',
  {
    eager: true,
    query: '?url&no-inline',
    import: 'default',
  },
);

// These Wuling variants share the same chassis as the existing overhead art.
// Ports remain per building definition, not per shared image.
const sharedOverheadArt: Readonly<Record<string, string>> = {
  'wuling-filling_pd_mc_1': 'filler',
  'wuling-furnance_1': 'refiner',
  'wuling-planter_1': 'planter',
  'wuling-shaper_1': 'moulder',
};

const wulingTopArt = import.meta.glob<string>(
  '../../../reference/game/top/wuling/*.webp',
  { eager: true, query: '?url&no-inline', import: 'default' },
);

const illustrations = import.meta.glob<string>('./machines/*.svg', {
  eager: true,
  query: '?url&no-inline',
  import: 'default',
});

export function iconUrl(name: string): string {
  const url =
    wulingTopArt[`../../../reference/game/top/wuling/${name}.webp`] ??
    illustrations[`./machines/${name}.svg`] ??
    iconUrls[
      `../../../reference/game/top/${sharedOverheadArt[name] ?? name}.webp`
    ];
  if (!url) throw new Error(`Missing planner icon: ${name}`);
  return url;
}

const itemUrls = import.meta.glob<string>(
  '../../../reference/game/items/*.webp',
  {
    eager: true,
    query: '?url&no-inline',
    import: 'default',
  },
);
const itemIcons = new Map(
  Object.values(manifest.items).map(({ gameId, icon }) => [
    gameId,
    itemUrls[`../../../${icon}`],
  ]),
);

export function itemIconUrl(itemId: string) {
  return (
    itemIcons.get(itemId) ??
    itemUrls[`../../../reference/game/items/${itemId}.webp`]
  );
}
