import type { Port } from '../../domain/ports';
import { fixtureSchema } from '../schema';

const site = {
  id: 'tal-iv-hub',
  name: 'Haupt-AIC',
  width: 80,
  height: 80,
  border: 5,
};
const pacWidth = 9;

const categories = [
  {
    id: 'logistics',
    label: 'Logistik',
    color: 'category-logistics',
    countAs: 'logistics',
  },
  {
    id: 'processing',
    label: 'Verarbeitung',
    color: 'category-processing',
    countAs: 'building',
  },
  {
    id: 'fabrication',
    label: 'Fertigung',
    color: 'category-fabrication',
    countAs: 'building',
  },
  { id: 'power', label: 'Strom', color: 'category-power', countAs: 'building' },
  {
    id: 'core',
    label: 'Kern',
    color: 'category-core',
    countAs: 'infrastructure',
  },
] as const;

function edge(
  side: Port['side'],
  kind: Port['kind'],
  count: number,
  start = 0,
): Port[] {
  return Array.from({ length: count }, (_, index) => ({
    side,
    index: index + start,
    kind,
  }));
}

function machine(
  id: string,
  name: string,
  categoryId: string,
  width: number,
  height: number,
  ports: Port[],
) {
  return {
    id,
    name,
    categoryId,
    width,
    height,
    ports,
    icon: { kind: 'asset', name: id },
  };
}

function logistics(id: string, name: string, ports: Port[], glyph?: string) {
  const building = machine(id, name, 'logistics', 1, 1, ports);
  return {
    ...building,
    allowsBorder: true,
    icon: glyph ? { kind: 'glyph', text: glyph } : building.icon,
  };
}

const processingPorts = [...edge('N', 'in', 3), ...edge('S', 'out', 3)];
const fabricationPorts = [...edge('N', 'in', 6), ...edge('S', 'out', 6)];

export const talIvFixture = fixtureSchema.parse({
  region: { id: 'tal-iv', name: 'Tal IV' },
  site,
  categories,
  buildings: [
    { ...logistics('belt', 'Band', [], '→'), transport: 'belt' },
    {
      ...logistics('splitter', 'Splitter', [
        ...edge('N', 'in', 1),
        ...edge('E', 'out', 1),
        ...edge('S', 'out', 1),
        ...edge('W', 'out', 1),
      ]),
      transport: 'splitter',
    },
    {
      ...logistics(
        'converger',
        'Converger',
        [
          ...edge('N', 'in', 1),
          ...edge('E', 'in', 1),
          ...edge('S', 'out', 1),
          ...edge('W', 'in', 1),
        ],
        '⇥',
      ),
      transport: 'converger',
    },
    {
      ...logistics(
        'bridge',
        'Brücke',
        [
          ...edge('N', 'in', 1),
          ...edge('W', 'in', 1),
          ...edge('S', 'out', 1),
          ...edge('E', 'out', 1),
        ],
        '╬',
      ),
      transport: 'bridge',
    },
    machine('refiner', 'Raffinerie', 'processing', 3, 3, processingPorts),
    machine('shredder', 'Zerkleinerer', 'processing', 3, 3, processingPorts),
    machine('fitter', 'Montage', 'processing', 3, 3, processingPorts),
    machine('moulder', 'Formung', 'processing', 3, 3, processingPorts),
    machine('gearing', 'Zahnradanlage', 'fabrication', 6, 4, fabricationPorts),
    machine('packager', 'Verpackung', 'fabrication', 6, 4, fabricationPorts),
    machine('filler', 'Abfüllung', 'fabrication', 6, 4, fabricationPorts),
    machine('grinder', 'Mahlwerk', 'fabrication', 6, 4, fabricationPorts),
    machine('pylon', 'Strommast', 'power', 2, 2, []),
    machine('thermal', 'Thermalbank', 'power', 2, 2, edge('N', 'in', 1)),
    {
      ...machine('pac', 'Haupt-PAC', 'core', pacWidth, pacWidth, [
        ...edge('N', 'in', 7, 1),
        ...edge('S', 'in', 7, 1),
        ...edge('W', 'out', 3, 3),
        ...edge('E', 'out', 3, 3),
      ]),
      placeable: false,
      removable: false,
      unique: true,
    },
  ],
  fixedEntities: [
    {
      id: 'hub-pac',
      typeId: 'pac',
      x: Math.floor((site.width - pacWidth) / 2),
      y: Math.floor((site.height - pacWidth) / 2),
      rotation: 0,
    },
  ],
});
