import { Assets, Container, Graphics, Sprite, type Texture } from 'pixi.js';
import type { PlannerFixture } from '../../../packages/engine/data/schema';
import { rotateFootprint } from '../../../packages/engine/domain/geometry';
import type { PlacedEntity } from '../../../packages/engine/domain/placement';
import type { SimulationSnapshot } from '../workers/runner';
import { itemColors, tokens } from '../theme/tokens';
import { itemIconUrl } from './icons';

const statusColor = {
  running: tokens.ok,
  'no-input': tokens.warn,
  'output-blocked': tokens.danger,
  'no-recipe': tokens['text-muted'],
  'no-fluid': tokens.warn,
};

function itemColor(item: string) {
  let hash = 2166136261;
  for (let i = 0; i < item.length; i++)
    hash = Math.imul(hash ^ item.charCodeAt(i), 16777619);
  return itemColors[(hash >>> 0) % itemColors.length]!;
}

export function createSimulationLayer(
  model: PlannerFixture,
  signal: AbortSignal,
) {
  const container = new Container();
  const frames = new Graphics();
  const dots = new Graphics();
  const icons = new Container();
  container.addChild(frames, dots, icons);
  const definitions = new Map(
    model.buildings.map((entry) => [entry.id, entry]),
  );
  const textures = new Map<string, Texture | null>();
  const sprites: Sprite[] = [];
  let assetsVersion = 0;
  let drawnVersion = -1;
  let last: SimulationSnapshot | undefined;
  let lastZoom: boolean | undefined;

  function draw(
    snapshot: SimulationSnapshot,
    entities: readonly PlacedEntity[],
    cellSize: number,
    invalidate: () => void,
  ) {
    const showIcons = cellSize >= 22;
    if (
      snapshot === last &&
      showIcons === lastZoom &&
      drawnVersion === assetsVersion
    )
      return;
    container.visible = snapshot.started;
    frames.clear();
    dots.clear();
    let visibleSprites = 0;
    if (snapshot.started) {
      for (const entity of entities) {
        if (!Object.hasOwn(snapshot.machines, entity.id)) continue;
        const { status } = snapshot.machines[entity.id]!;
        const building = definitions.get(entity.typeId);
        if (!building || status === 'unpowered') continue;
        const { width, height } = rotateFootprint(
          building.width,
          building.height,
          entity.rotation,
        );
        frames
          .rect(entity.x + 0.16, entity.y + 0.16, width - 0.32, height - 0.32)
          .stroke({ color: statusColor[status], width: 0.13 });
      }
      for (const { x, y, item } of snapshot.cargo) {
        dots.circle(x, y, showIcons ? 0.24 : 0.18).fill(itemColor(item));
        if (!showIcons) continue;
        if (!textures.has(item)) {
          textures.set(item, null);
          const url = itemIconUrl(item);
          if (url)
            void Assets.load<Texture>(url)
              .then((texture) => {
                if (signal.aborted) return;
                textures.set(item, texture);
                assetsVersion++;
                if (!last?.running) invalidate();
              })
              .catch(() => {
                /* The colored dot remains available if a local icon fails. */
              });
        }
        const texture = textures.get(item);
        if (!texture) continue;
        let sprite = sprites[visibleSprites];
        if (!sprite) {
          sprite = new Sprite(texture);
          sprite.anchor.set(0.5);
          icons.addChild(sprite);
          sprites.push(sprite);
        }
        sprite.texture = texture;
        sprite.visible = true;
        sprite.position.set(x, y);
        sprite.scale.set(0.55 / Math.max(texture.width, texture.height));
        visibleSprites++;
      }
    }
    for (let i = visibleSprites; i < sprites.length; i++)
      sprites[i]!.visible = false;
    last = snapshot;
    lastZoom = showIcons;
    drawnVersion = assetsVersion;
  }
  return { container, draw };
}
