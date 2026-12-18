import { Container, Graphics, Sprite, Text, type Texture } from 'pixi.js';
import type {
  BuildingDefinition,
  PlannerFixture,
} from '../../../packages/engine/data/schema';
import { unknownBuilding } from '../../../packages/engine/data/unknownBuilding';
import {
  sideVector,
  straightBelt,
  type BeltLane,
} from '../../../packages/engine/domain/belts';
import {
  rotateFootprint,
  type Cell,
  type Rotation,
} from '../../../packages/engine/domain/geometry';
import { locatePort, rotateSide } from '../../../packages/engine/domain/ports';
import { tokens } from '../theme/tokens';
import { createDepotArtwork } from './depotArtwork';

export interface BuildingPosition extends Cell {
  typeId: string;
  rotation: Rotation;
  lanes?: readonly BeltLane[];
}

export interface BuildingPreview extends BuildingPosition {
  valid: boolean;
  junctionSide?: BeltLane['from'];
  highlightBridgeLane?: boolean;
}

type AssetTextures = ReadonlyMap<string, Texture>;

export function createBuildingLayer(
  fixture: PlannerFixture,
  textures: AssetTextures,
) {
  const buildings = new Map(
    fixture.buildings.map((building) => [building.id, building]),
  );
  const categories = new Map(
    fixture.categories.map((category) => [category.id, category]),
  );
  const container = new Container();
  const contents = new Container();
  const portLayer = new Container();
  const bodies = new Graphics();
  const icons = new Container();
  const ports = new Graphics();
  contents.addChild(bodies, icons);
  portLayer.addChild(ports);
  container.addChild(contents, portLayer);

  function clear() {
    bodies.clear();
    ports.clear();
    for (const icon of icons.removeChildren()) {
      icon.destroy({ children: true });
    }
  }

  function draw(
    entity: BuildingPosition,
    preview?: BuildingPreview,
    connectedPorts?: readonly number[],
    marked = false,
  ) {
    const known = buildings.get(entity.typeId);
    const building = known ?? unknownBuilding(entity.typeId);
    const category = categories.get(building.categoryId);
    const { x, y, rotation } = entity;
    const { width, height } = rotateFootprint(
      building.width,
      building.height,
      rotation,
    );
    if (!intersectsSite(entity, width, height)) return;

    const narrowPipe =
      building.transportMedium === 'pipe' && building.allowBeltOverlap;
    const role = building.transport;
    const beltSymbol =
      building.transportMedium !== 'pipe' &&
      (role === 'belt' ||
        role === 'bridge' ||
        role === 'splitter' ||
        role === 'converger');
    const fullArtwork = building.icon.kind === 'asset' && !role;
    if (fullArtwork) {
      if (preview || marked) {
        const invalid = preview?.valid === false;
        ports.beginPath();
        ports.rect(x, y, width, height);
        if (invalid) ports.fill({ color: tokens.danger, alpha: 0.23 });
        ports.stroke({
          color: invalid
            ? tokens.danger
            : preview
              ? tokens.accent
              : tokens.warn,
          width: 0.16,
        });
      }
    } else if (marked || (!narrowPipe && (!beltSymbol || preview))) {
      drawBody(
        bodies,
        x,
        y,
        width,
        height,
        category ? tokens[category.color] : tokens.warn,
        preview,
        building.transport === 'bridge'
          ? tokens['bridge-deck']
          : tokens.surface,
        marked,
      );
    }
    const lanes =
      entity.lanes ??
      (building.transport === 'belt' || building.transport === 'admission'
        ? [straightBelt(rotation)]
        : undefined);
    if (known && building.transportMedium !== 'pipe') {
      if (role === 'belt' || role === 'bridge') {
        // A manually placed bridge has no stored lane directions.
        const tracks = lanes ?? [
          straightBelt(rotation),
          straightBelt(((rotation + 90) % 360) as Rotation),
        ];
        tracks.forEach((lane, index) =>
          drawBeltTrack(
            bodies,
            entity,
            lane,
            index > 0,
            !!lanes,
            preview?.valid !== false,
            index === 1 && preview?.highlightBridgeLane === true,
          ),
        );
        if (!lanes && !marked)
          drawPorts(ports, entity, building, connectedPorts);
        return;
      }
      if (role === 'splitter' || role === 'converger') {
        drawJunction(bodies, entity, building, role, preview?.valid !== false);
        if (preview?.valid && preview.junctionSide) {
          drawJunctionArrow(bodies, entity, preview.junctionSide, role);
        }
        if (!marked) drawPorts(ports, entity, building, connectedPorts, 0.5);
        return;
      }
    }
    if (known && lanes) {
      drawLanes(
        bodies,
        entity,
        lanes,
        preview?.valid !== false,
        building.transportMedium === 'pipe',
        preview?.highlightBridgeLane,
      );
      return;
    }
    const icon = createIcon(building, textures, fullArtwork);
    icon.position.set(x + width / 2, y + height / 2);
    icon.rotation = (rotation * Math.PI) / 180;
    icon.alpha = preview ? 0.65 : 1;
    icons.addChild(icon);

    if (!marked || usesWulingArtwork(building)) {
      drawPorts(ports, entity, building, connectedPorts);
    }
    if (
      known &&
      building.transportMedium === 'pipe' &&
      (role === 'splitter' || role === 'converger') &&
      preview?.valid &&
      preview.junctionSide
    ) {
      drawJunctionArrow(ports, entity, preview.junctionSide, role);
    }
  }

  function drawSelection(graphics: Graphics, entity: BuildingPosition) {
    const building =
      buildings.get(entity.typeId) ?? unknownBuilding(entity.typeId);
    const { width, height } = rotateFootprint(
      building.width,
      building.height,
      entity.rotation,
    );
    if (!intersectsSite(entity, width, height)) return;
    graphics.beginPath();
    graphics
      .rect(entity.x + 0.07, entity.y + 0.07, width - 0.14, height - 0.14)
      .stroke({ color: tokens.accent, width: 0.18 });
  }

  function drawConduitPartner(graphics: Graphics, entity: BuildingPosition) {
    const building = buildings.get(entity.typeId);
    if (!building) return;
    const { width, height } = rotateFootprint(
      building.width,
      building.height,
      entity.rotation,
    );
    if (!intersectsSite(entity, width, height)) return;
    const inset = 0.14;
    const length = 0.43;
    for (const dx of [-1, 1]) {
      for (const dy of [-1, 1]) {
        const x = entity.x + (dx === 1 ? inset : width - inset);
        const y = entity.y + (dy === 1 ? inset : height - inset);
        for (const [color, stroke] of [
          [tokens.text, 0.24],
          [tokens.accent, 0.12],
        ] as const) {
          graphics
            .beginPath()
            .moveTo(x + dx * length, y)
            .lineTo(x, y)
            .lineTo(x, y + dy * length)
            .stroke({ color, width: stroke });
        }
      }
    }
  }

  function drawSelectedMachinePorts(
    graphics: Graphics,
    entity: BuildingPosition,
    connectedPorts?: readonly number[],
  ) {
    const building = buildings.get(entity.typeId);
    if (building && usesWulingArtwork(building)) {
      drawPorts(graphics, entity, building, connectedPorts, 1, 0.21);
    }
  }

  function intersectsSite({ x, y }: Cell, width: number, height: number) {
    const margin = fixture.site.pipeMargin ?? 0;
    return (
      x < fixture.site.width + margin &&
      y < fixture.site.height + margin &&
      x + width > -margin &&
      y + height > -margin
    );
  }

  const isPipe = ({ typeId }: BuildingPosition) =>
    buildings.get(typeId)?.transportMedium === 'pipe';
  return {
    container,
    contents,
    ports: portLayer,
    clear,
    draw,
    drawSelection,
    drawConduitPartner,
    drawSelectedMachinePorts,
    isPipe,
  };
}

function drawBeltTrack(
  g: Graphics,
  cell: Cell,
  lane: BeltLane,
  raised: boolean,
  directed: boolean,
  valid: boolean,
  highlighted: boolean,
) {
  const x = cell.x + 0.5,
    y = cell.y + 0.5;
  const entry = sideVector(lane.from),
    exit = sideVector(lane.to);
  const track = (width: number, color: string) =>
    g
      .beginPath()
      .moveTo(x + entry.x * 0.5, y + entry.y * 0.5)
      .lineTo(x + entry.x * 0.23, y + entry.y * 0.23)
      .quadraticCurveTo(x, y, x + exit.x * 0.23, y + exit.y * 0.23)
      .lineTo(x + exit.x * 0.5, y + exit.y * 0.5)
      .stroke({ width, color });
  if (raised) track(0.72, tokens.text);
  track(0.55, tokens['bridge-shadow']);
  track(
    0.4,
    valid
      ? highlighted
        ? tokens.accent
        : raised
          ? tokens['bridge-deck']
          : tokens['category-logistics']
      : tokens.danger,
  );
  if (directed) {
    const tipX = x + exit.x * 0.31,
      tipY = y + exit.y * 0.31;
    g.beginPath()
      .moveTo(
        tipX - exit.x * 0.14 - exit.y * 0.13,
        tipY - exit.y * 0.14 + exit.x * 0.13,
      )
      .lineTo(tipX, tipY)
      .lineTo(
        tipX - exit.x * 0.14 + exit.y * 0.13,
        tipY - exit.y * 0.14 - exit.x * 0.13,
      )
      .stroke({
        width: 0.085,
        color: raised ? tokens.text : tokens.surface,
        join: 'round',
      });
  }
}

function drawJunction(
  g: Graphics,
  entity: BuildingPosition,
  building: BuildingDefinition,
  role: 'splitter' | 'converger',
  valid: boolean,
) {
  const x = entity.x + 0.5,
    y = entity.y + 0.5;
  const color = valid
    ? tokens[role === 'splitter' ? 'port-out' : 'port-in']
    : tokens.danger;
  g.beginPath()
    .roundRect(x - 0.34, y - 0.34, 0.68, 0.68, 0.12)
    .fill(tokens['bridge-shadow']);
  for (const port of building.ports) {
    const v = sideVector(rotateSide(port.side, entity.rotation));
    g.beginPath()
      .moveTo(x, y)
      .lineTo(x + v.x * 0.29, y + v.y * 0.29)
      .stroke({ color: tokens.surface, width: 0.07 });
    if (port.kind === 'out') {
      g.beginPath()
        .moveTo(x + v.x * 0.35, y + v.y * 0.35)
        .lineTo(x + v.x * 0.11 - v.y * 0.12, y + v.y * 0.11 + v.x * 0.12)
        .lineTo(x + v.x * 0.11 + v.y * 0.12, y + v.y * 0.11 - v.x * 0.12)
        .closePath()
        .fill(color);
    }
  }
}

function drawJunctionArrow(
  g: Graphics,
  cell: Cell,
  side: BeltLane['from'],
  role: 'splitter' | 'converger',
) {
  const x = cell.x + 0.5;
  const y = cell.y + 0.5;
  const v = sideVector(side);
  const outward = role === 'splitter';
  const start = outward ? 0.12 : 0.42;
  const tip = outward ? 0.47 : 0.06;
  const base = outward ? 0.32 : 0.21;
  g.beginPath()
    .moveTo(x + v.x * start, y + v.y * start)
    .lineTo(x + v.x * base, y + v.y * base)
    .stroke({ color: tokens.accent, width: 0.12 });
  g.beginPath()
    .moveTo(x + v.x * tip, y + v.y * tip)
    .lineTo(x + v.x * base - v.y * 0.13, y + v.y * base + v.x * 0.13)
    .lineTo(x + v.x * base + v.y * 0.13, y + v.y * base - v.x * 0.13)
    .closePath()
    .fill(tokens.accent);
}

function drawLanes(
  graphics: Graphics,
  cell: Cell,
  lanes: readonly BeltLane[],
  valid: boolean,
  pipe: boolean,
  highlightBridgeLane = false,
) {
  const x = cell.x + 0.5;
  const y = cell.y + 0.5;
  lanes.forEach(({ from, to }, index) => {
    const entry = sideVector(from);
    const exit = sideVector(to);
    const raised = index > 0;
    const color = valid
      ? highlightBridgeLane && index === 1
        ? tokens.accent
        : pipe
          ? tokens['pipe-track']
          : raised
            ? tokens.surface
            : tokens['category-logistics']
      : tokens.danger;
    if (raised) {
      graphics.beginPath();
      graphics
        .moveTo(x + entry.x * 0.34, y + entry.y * 0.34)
        .lineTo(x + exit.x * 0.34, y + exit.y * 0.34)
        .stroke({ color: tokens['bridge-shadow'], width: 0.36 });
    }
    graphics.beginPath();
    graphics
      .moveTo(x + entry.x * 0.4, y + entry.y * 0.4)
      .lineTo(x, y)
      .lineTo(x + exit.x * 0.38, y + exit.y * 0.38)
      .stroke({ color, width: pipe ? 0.1 : 0.14, join: 'round' });
    graphics.beginPath();
    graphics
      .moveTo(x + exit.x * 0.44, y + exit.y * 0.44)
      .lineTo(
        x + exit.x * 0.2 - exit.y * 0.15,
        y + exit.y * 0.2 + exit.x * 0.15,
      )
      .lineTo(
        x + exit.x * 0.2 + exit.y * 0.15,
        y + exit.y * 0.2 - exit.x * 0.15,
      )
      .closePath()
      .fill(color);
  });
}

function drawBody(
  graphics: Graphics,
  x: number,
  y: number,
  width: number,
  height: number,
  categoryColor: string,
  preview: BuildingPreview | undefined,
  surfaceColor: string,
  marked: boolean,
) {
  const invalid = preview?.valid === false;
  const fill = invalid ? tokens.danger : surfaceColor;
  const edge = preview
    ? invalid
      ? tokens.danger
      : tokens.accent
    : marked
      ? tokens.warn
      : tokens.border;
  const inset = 0.055;

  graphics.beginPath();
  graphics
    .rect(x + inset, y + inset, width - 2 * inset, height - 2 * inset)
    .fill({ color: fill, alpha: invalid ? 0.23 : preview ? 0.85 : 1 })
    .stroke({ color: edge, width: preview || marked ? 0.16 : 0.075 });
  graphics.beginPath();
  graphics
    .rect(x + 2 * inset, y + 2 * inset, width - 4 * inset, 0.1)
    .fill(categoryColor);
}

function createIcon(
  building: BuildingDefinition,
  textures: AssetTextures,
  fullArtwork: boolean,
) {
  if (building.icon.kind === 'glyph') {
    const icon = new Text({
      text: building.icon.text,
      style: {
        fontFamily: ['JetBrains Mono', 'monospace'],
        fontSize: 32,
        fill: tokens.text,
      },
    });
    icon.anchor.set(0.5);
    icon.scale.set(0.65 / 32);
    return icon;
  }

  const texture = textures.get(building.icon.name);
  if (!texture)
    throw new Error(`Missing planner texture: ${building.icon.name}`);
  const depotArtwork = createDepotArtwork(
    building.icon.name,
    texture,
    building.width,
    building.height,
  );
  if (depotArtwork) return depotArtwork;

  const icon = new Sprite(texture);
  icon.anchor.set(0.5);
  icon.scale.set(
    (fullArtwork ? 1 : 0.78) *
      Math.min(
        building.width / texture.width,
        building.height / texture.height,
      ),
  );
  return icon;
}

function usesWulingArtwork(building: BuildingDefinition) {
  return (
    building.icon.kind === 'asset' && building.icon.name.startsWith('wuling-')
  );
}

function drawPorts(
  graphics: Graphics,
  entity: BuildingPosition,
  building: BuildingDefinition,
  connectedPorts: readonly number[] = [],
  scale = 1,
  strokeWidth = 0.1,
) {
  for (const [index, port] of building.ports.entries()) {
    const { point, outward } = locatePort(port, building, entity.rotation);
    const direction = port.kind === 'out' ? 1 : -1;
    const dx = outward.x * direction * scale;
    const dy = outward.y * direction * scale;
    const x = entity.x + point.x;
    const y = entity.y + point.y;
    const color = port.medium
      ? tokens['pipe-track']
      : port.kind === 'in'
        ? tokens['port-in']
        : tokens['port-out'];
    const connected = connectedPorts.includes(index);

    graphics.beginPath();
    graphics
      .moveTo(x + dx * 0.3, y + dy * 0.3)
      .lineTo(x - dx * 0.22 - dy * 0.19, y - dy * 0.22 + dx * 0.19)
      .lineTo(x - dx * 0.22 + dy * 0.19, y - dy * 0.22 - dx * 0.19)
      .closePath()
      .fill(connected ? color : tokens.surface)
      .stroke({ color, width: strokeWidth * scale });
  }
}
