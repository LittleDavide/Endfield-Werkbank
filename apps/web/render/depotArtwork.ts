import { Container, Rectangle, Sprite, Texture } from 'pixi.js';

// The 192 × 128 source and sink have opposite transparent margins.
// Keep the centre module proportional; extend only the two side rails.
const frames = {
  source: { top: 37, height: 88 },
  sink: { top: 3, height: 89 },
} as const;

const slices = new WeakMap<Texture, Texture[]>();

export function createDepotArtwork(
  icon: string,
  texture: Texture,
  width: number,
  height: number,
): Container | undefined {
  if (
    (icon !== 'source' && icon !== 'sink') ||
    width !== 3 ||
    height !== 1 ||
    texture.width !== 192 ||
    texture.height !== 128
  ) {
    return undefined;
  }

  const { top, height: cropHeight } = frames[icon];
  let parts = slices.get(texture);
  if (!parts) {
    const columns = [
      [5, 58],
      [63, 67],
      [130, 57],
    ] as const;
    parts = columns.map(
      ([x, span]) =>
        new Texture({
          source: texture.source,
          frame: new Rectangle(
            texture.frame.x + x,
            texture.frame.y + top,
            span,
            cropHeight,
          ),
        }),
    );
    slices.set(texture, parts);
  }

  const art = new Container();
  const centre = (67 * height) / cropHeight;
  const side = (width - centre) / 2;
  let x = -width / 2;
  parts.forEach((part, index) => {
    const sprite = new Sprite(part);
    sprite.position.set(x, -height / 2);
    sprite.width = index === 1 ? centre : side;
    sprite.height = height;
    x += sprite.width;
    art.addChild(sprite);
  });
  return art;
}
