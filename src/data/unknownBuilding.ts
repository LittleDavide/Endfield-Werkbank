import type { BuildingDefinition } from './schema';

export function unknownBuilding(typeId: string): BuildingDefinition {
  return {
    id: typeId,
    name: `Unbekannter Gebäudetyp (${typeId})`,
    categoryId: '',
    width: 1,
    height: 1,
    icon: { kind: 'glyph', text: '?' },
    ports: [],
    allowsBorder: true,
    placeable: false,
    removable: true,
    unique: false,
  };
}
