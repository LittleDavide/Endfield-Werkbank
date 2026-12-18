import {
  Application,
  Assets,
  Container,
  Graphics,
  type Texture,
} from 'pixi.js';
import type { PlannerFixture } from '../../../packages/engine/data/schema';
import { sideVector } from '../../../packages/engine/domain/belts';
import { selectedConduitPartner } from '../../../packages/engine/domain/conduits';
import type { TransportSection } from '../../../packages/engine/domain/transportSections';
import type {
  CellRectangle,
  Footprint,
} from '../../../packages/engine/domain/geometry';
import type {
  EntityIssue,
  PlacedEntity,
} from '../../../packages/engine/domain/placement';
import {
  powerArea,
  type PowerCoverage,
} from '../../../packages/engine/domain/power';
import type { SimulationSnapshot } from '../workers/runner';
import { createBuildingLayer, type BuildingPreview } from './buildings';
import type { Camera, Viewport } from './camera';
import { drawGrid } from './grid';
import { iconUrl } from './icons';
import { createSimulationLayer } from './simulationLayer';
import { tokens } from '../theme/tokens';

const PORT_CELL_SIZE = 11;
const CACHE_MIN_ENTITIES = 512;
const CACHE_MAX_PIXELS = 2048;
const GRID_STEPS_PER_OCTAVE = 8;

export async function createPlannerScene(
  host: HTMLDivElement,
  fixture: PlannerFixture,
  signal: AbortSignal,
) {
  const names = new Set(
    fixture.buildings.flatMap(({ icon }) =>
      icon.kind === 'asset' ? [icon.name] : [],
    ),
  );
  const textures = new Map(
    await Promise.all(
      [...names].map(
        async (name) =>
          [name, await Assets.load<Texture>(iconUrl(name))] as const,
      ),
    ),
  );
  if (signal.aborted) return;

  const app = new Application();
  await app.init({
    autoDensity: true,
    autoStart: false,
    antialias: true,
    backgroundColor: tokens.bg,
    preference: 'webgl',
    resolution: window.devicePixelRatio,
  });
  if (signal.aborted) {
    app.destroy(true, { children: true });
    return;
  }

  const world = new Container();
  const grid = new Graphics();
  const powerRanges = new Graphics();
  const futurePowerRanges = new Graphics();
  const poweredBuildings = new Graphics();
  const powerWarnings = new Graphics();
  const providers = new Map(
    fixture.buildings
      .filter(({ powerRange }) => powerRange)
      .map((building) => [building.id, building]),
  );
  const definitions = new Map(
    fixture.buildings.map((building) => [building.id, building]),
  );
  const buildings = createBuildingLayer(fixture, textures);
  const ghost = createBuildingLayer(fixture, textures);
  const simulation = createSimulationLayer(fixture, signal);
  const selection = new Graphics();
  const conduitHighlight = new Graphics();
  const transportHighlight = new Graphics();
  const selectedMachinePorts = new Graphics();
  const marquee = new Graphics();
  const cacheLayers = [buildings.contents, buildings.ports];
  const cacheResolution = Math.min(
    32,
    CACHE_MAX_PIXELS /
      (Math.max(fixture.site.width, fixture.site.height) +
        2 * (fixture.site.pipeMargin ?? 0)),
  );
  world.addChild(
    grid,
    powerRanges,
    futurePowerRanges,
    buildings.container,
    poweredBuildings,
    simulation.container,
    powerWarnings,
    selection,
    conduitHighlight,
    transportHighlight,
    selectedMachinePorts,
    ghost.container,
    marquee,
  );
  app.stage.addChild(world);

  app.canvas.setAttribute('role', 'img');
  app.canvas.setAttribute(
    'aria-label',
    `Raster mit ${fixture.site.width} × ${fixture.site.height} Feldern` +
      (fixture.site.pipeMargin
        ? `, Rohrrand ${fixture.site.pipeMargin} ${fixture.site.pipeMargin === 1 ? 'Feld' : 'Felder'} je Seite`
        : ''),
  );
  app.canvas.setAttribute('data-testid', 'planner-canvas');
  host.appendChild(app.canvas);
  signal.addEventListener(
    'abort',
    () => app.destroy(true, { children: true }),
    { once: true },
  );

  let lastGridScale: number | undefined;
  let lastEntities: readonly PlacedEntity[] | undefined;
  let lastSelection: readonly string[] | undefined;
  let lastSelectionIssues: ReadonlyMap<string, EntityIssue> | undefined;
  let conduitDescription = '';
  let lastTransportSection: TransportSection | null = null;
  let lastPreviewKey: string | undefined;
  let lastPower: PowerCoverage | undefined;
  let lastDescription: string | undefined;
  let lastCargoCount = -1;

  return {
    resize: ({ width, height }: Viewport) => app.renderer.resize(width, height),
    paint: (
      camera: Camera,
      entities: readonly PlacedEntity[],
      connectedPorts: ReadonlyMap<string, readonly number[]>,
      issues: ReadonlyMap<string, EntityIssue>,
      power: { coverage: PowerCoverage; visible: boolean },
      placing: boolean,
      previews: readonly BuildingPreview[],
      selectedIds: readonly string[],
      transportSection: TransportSection | null,
      selectionRect: CellRectangle | null,
      playback: SimulationSnapshot,
      invalidate: () => void,
    ) => {
      world.position.set(camera.x, camera.y);
      world.scale.set(camera.cellSize);
      // Rebuild the grid only when its stroke width would change appreciably.
      const gridStep = Math.round(
        Math.log2(camera.cellSize) * GRID_STEPS_PER_OCTAVE,
      );
      const gridScale = 2 ** (gridStep / GRID_STEPS_PER_OCTAVE);
      if (gridScale !== lastGridScale) {
        drawGrid(grid, fixture.site, gridScale);
        lastGridScale = gridScale;
      }
      const layoutChanged = entities !== lastEntities;
      if (lastPower !== power.coverage) {
        powerRanges.clear();
        for (const area of power.coverage.areas.values())
          drawRange(powerRanges, area, fixture.site);
        poweredBuildings.clear();
        for (const {
          x,
          y,
          width,
          height,
        } of power.coverage.supplied.values()) {
          poweredBuildings
            .rect(x + 0.1, y + 0.1, width - 0.2, height - 0.2)
            .stroke({ color: tokens.ok, alpha: 0.55, width: 0.1 });
        }
        powerWarnings.clear();
        for (const cell of power.coverage.unpowered.values())
          drawPowerWarning(powerWarnings, cell, fixture.site);
        lastPower = power.coverage;
      }
      powerRanges.visible = power.visible;
      poweredBuildings.visible = power.visible;
      if (layoutChanged) {
        buildings.clear();
        for (const entity of fixture.infrastructure ?? [])
          buildings.draw(entity);
        for (const entity of entities.toSorted(
          (a, b) => Number(buildings.isPipe(a)) - Number(buildings.isPipe(b)),
        )) {
          buildings.draw(
            entity,
            undefined,
            connectedPorts.get(entity.id),
            issues.has(entity.id),
          );
        }
        // The camera transforms the cached bodies and icons. Ports remain separate
        // so their visibility can change with zoom without rebuilding the texture.
        for (const layer of cacheLayers) {
          const bounds = layer.getLocalBounds();
          if (
            entities.length >= CACHE_MIN_ENTITIES &&
            bounds.width > 0 &&
            bounds.height > 0
          ) {
            if (layer.isCachedAsTexture) layer.updateCacheTexture();
            else
              layer.cacheAsTexture({
                resolution: cacheResolution,
                antialias: true,
              });
          } else if (layer.isCachedAsTexture) {
            layer.cacheAsTexture(false);
          }
        }
        lastEntities = entities;
      }
      if (
        layoutChanged ||
        selectedIds !== lastSelection ||
        issues !== lastSelectionIssues
      ) {
        selection.clear();
        conduitHighlight.clear();
        const partner = selectedConduitPartner(
          entities,
          definitions,
          selectedIds,
          issues,
        );
        if (partner) buildings.drawConduitPartner(conduitHighlight, partner);
        const name = partner && definitions.get(partner.typeId)?.name;
        conduitDescription =
          partner && name
            ? ` Gekoppelter Anschluss markiert: ${name}, X ${partner.x}, Y ${partner.y}.`
            : '';
        selectedMachinePorts.clear();
        if (selectedIds.length) {
          const ids = new Set(selectedIds);
          for (const entity of entities) {
            if (!ids.has(entity.id)) continue;
            buildings.drawSelection(selection, entity);
            buildings.drawSelectedMachinePorts(
              selectedMachinePorts,
              entity,
              connectedPorts.get(entity.id),
            );
          }
        }
        lastSelection = selectedIds;
        lastSelectionIssues = issues;
      }
      const count = power.coverage.unpowered.size;
      const description = `Stromabdeckung ${power.visible ? 'eingeblendet' : 'ausgeblendet'}. ${count} ${count === 1 ? 'unversorgtes Gebäude' : 'unversorgte Gebäude'}.${conduitDescription}`;
      if (description !== lastDescription) {
        app.canvas.setAttribute('aria-description', description);
        lastDescription = description;
      }
      if (transportSection !== lastTransportSection) {
        transportHighlight.clear();
        if (transportSection)
          drawTransportSection(transportHighlight, transportSection);
        lastTransportSection = transportSection;
      }
      buildings.ports.visible = placing || camera.cellSize >= PORT_CELL_SIZE;
      selectedMachinePorts.visible = !buildings.ports.visible;
      const key = previews.length ? JSON.stringify(previews) : undefined;
      if (key !== lastPreviewKey) {
        ghost.clear();
        futurePowerRanges.clear();
        for (const preview of previews) {
          ghost.draw(preview, preview);
          const provider = providers.get(preview.typeId);
          const area =
            provider && preview.valid && powerArea(preview, provider);
          if (area) drawRange(futurePowerRanges, area, fixture.site);
        }
        lastPreviewKey = key;
      }
      marquee.clear();
      if (selectionRect) {
        const { x, y, width, height } = selectionRect;
        marquee
          .rect(x, y, width, height)
          .fill({ color: tokens.accent, alpha: 0.16 })
          .stroke({ color: tokens.accent, width: 0.12 });
      }
      simulation.draw(playback, entities, camera.cellSize, invalidate);
      if (playback.cargo.length !== lastCargoCount) {
        lastCargoCount = playback.cargo.length;
        app.canvas.setAttribute('data-live-cargo', String(lastCargoCount));
      }
      app.render();
    },
  };
}

function drawTransportSection(graphics: Graphics, section: TransportSection) {
  for (const color of [tokens.text, tokens.accent]) {
    for (const { x, y, from, to } of section.tracks) {
      const entry = sideVector(from);
      const exit = sideVector(to);
      graphics
        .beginPath()
        .moveTo(x + 0.5 + entry.x / 2, y + 0.5 + entry.y / 2)
        .lineTo(x + 0.5, y + 0.5)
        .lineTo(x + 0.5 + exit.x / 2, y + 0.5 + exit.y / 2)
        .stroke({ color, width: color === tokens.text ? 0.3 : 0.16 });
    }
  }

  const [first] = section.tracks;
  if (!first) return;
  if (!section.closed) {
    const entry = sideVector(first.from);
    graphics
      .circle(first.x + 0.5 + entry.x / 2, first.y + 0.5 + entry.y / 2, 0.19)
      .fill(tokens.accent)
      .stroke({ color: tokens.text, width: 0.08 });
  }
  const last = section.closed ? first : section.tracks.at(-1)!;
  const { x: dx, y: dy } = sideVector(last.to);
  const x = last.x + 0.5 + dx / 2;
  const y = last.y + 0.5 + dy / 2;
  graphics
    .poly([
      x,
      y,
      x - dx * 0.4 - dy * 0.24,
      y - dy * 0.4 + dx * 0.24,
      x - dx * 0.4 + dy * 0.24,
      y - dy * 0.4 - dx * 0.24,
    ])
    .fill(tokens.accent)
    .stroke({ color: tokens.text, width: 0.08 });
}

function drawRange(graphics: Graphics, area: CellRectangle, site: Footprint) {
  const left = Math.max(0, area.x);
  const top = Math.max(0, area.y);
  const right = Math.min(site.width, area.x + area.width);
  const bottom = Math.min(site.height, area.y + area.height);
  if (right > left && bottom > top) {
    graphics
      .rect(left, top, right - left, bottom - top)
      .fill(tokens['power-overlay']);
  }
}

function drawPowerWarning(
  graphics: Graphics,
  bounds: CellRectangle,
  site: Footprint,
) {
  const left = Math.max(0, bounds.x);
  const top = Math.max(0, bounds.y);
  const right = Math.min(site.width, bounds.x + bounds.width);
  const bottom = Math.min(site.height, bounds.y + bounds.height);
  if (right <= left || bottom <= top) return;
  const x = right - 0.55;
  const y = top + 0.55;
  graphics.circle(x, y, 0.5).fill(tokens.warn);
  graphics
    .moveTo(x + 0.13, y - 0.3)
    .lineTo(x - 0.12, y)
    .lineTo(x + 0.12, y)
    .lineTo(x - 0.13, y + 0.3)
    .stroke({ color: tokens['accent-ink'], width: 0.11 });
}

export type PlannerScene = NonNullable<
  Awaited<ReturnType<typeof createPlannerScene>>
>;
