import type { BuildingDefinition } from '../../../packages/engine/data/schema';
import { iconUrl } from '../render/icons';

export function BuildingIcon({ icon }: { icon: BuildingDefinition['icon'] }) {
  return icon.kind === 'asset' ? (
    <img alt="" src={iconUrl(icon.name)} />
  ) : (
    <span className="tool-glyph" aria-hidden="true">
      {icon.text}
    </span>
  );
}
