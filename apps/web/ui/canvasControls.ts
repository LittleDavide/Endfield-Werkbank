import {
  paletteCategories,
  type PlannerFixture,
} from '../../../packages/engine/data/schema';
import {
  cellRectangle,
  rotateBy,
  rotateFootprint,
  sameCell,
  type Cell,
  type Rotation,
} from '../../../packages/engine/domain/geometry';
import {
  transportMargin,
  type PlacedEntity,
} from '../../../packages/engine/domain/placement';
import type { BeltPlacementResult, PlannerEditor } from '../editor/editor';
import {
  locatePort,
  portKey,
  rotatePort,
  type Port,
  type TransportMedium,
} from '../../../packages/engine/domain/ports';
import type { BuildingPreview } from '../render/buildings';
import {
  cellToScreen,
  fitCamera,
  screenToCell,
  zoomAt,
  type Camera,
  type Point,
  type Viewport,
} from '../render/camera';
import type { PlannerScene } from '../render/scene';
import type { SimulationRunner, SimulationSnapshot } from '../workers/runner';
import { itemName } from './localization/itemName';
import { buildingName } from './localization/buildingName';
import { issueMessage } from './issueMessage';
import {
  makeNumberFormatter,
  messages,
  type Language,
} from './localization/locale';

export interface ControllerRuleMarker {
  point: Point;
  side: Port['side'];
  medium: TransportMedium;
  label: string;
  labelOnLeft: boolean;
}

export interface CanvasHint {
  point: Point;
  message: string;
  kind?: 'pipe-travel' | 'belt-travel';
}

export type TouchMode = 'group' | 'move' | 'paste' | 'idle' | 'place' | 'route';
interface CanvasFeedback {
  mode: TouchMode;
  canConfirm: boolean;
  cell: Cell | null;
  hint: CanvasHint | null;
  notice: string | null;
  controllerRule: ControllerRuleMarker | null;
  transportSectionSummary: string | null;
}

export interface CanvasView {
  camera: Camera;
  viewport: Viewport;
  fitted: boolean;
}

interface Drag {
  id: number;
  start: Point;
  origin: Point;
  placementTypeId: string | null;
  clearSelectionOnClick: boolean;
}

interface EditPress {
  id: number;
  kind: 'move' | 'rectangle' | 'extend' | 'confirm';
  start: Point;
  origin: Cell;
  crossed: boolean;
  rotation: Rotation;
}

type GroupTool =
  | { kind: 'paste'; rotation: Rotation }
  | { kind: 'move'; origin: Cell; rotation: Rotation };

interface BeltPress {
  id: number;
  cell: Cell;
}

interface PlannerTestApi {
  getState: () => Pick<
    ReturnType<PlannerEditor['getState']>,
    'layout' | 'categoryId' | 'tool' | 'selectedIds'
  > & { connectedPorts: Record<string, readonly number[]> };
  cellToScreen: (x: number, y: number) => Point;
  screenToCell: (x: number, y: number) => Cell;
  simAdvance: (ms: number) => void;
  simSnapshot: () => SimulationSnapshot;
}

declare global {
  interface Window {
    __planner?: PlannerTestApi;
  }
}

export function crossedPanThreshold(start: Point, current: Point) {
  return Math.hypot(current.x - start.x, current.y - start.y) >= 4;
}

export type CanvasAction =
  | 'zoom-in'
  | 'zoom-out'
  | 'fit'
  | 'rotate'
  | 'cancel'
  | 'finish-route'
  | 'group'
  | 'finish-group'
  | 'move'
  | 'paste'
  | 'undo'
  | 'redo'
  | 'confirm'
  | 'delete'
  | 'copy'
  | 'turn'
  | 'turn-back';

export function attachCanvasControls(
  host: HTMLDivElement,
  scene: PlannerScene,
  fixture: PlannerFixture,
  editor: PlannerEditor,
  runner: SimulationRunner,
  onFeedback: (feedback: CanvasFeedback) => void,
  signal: AbortSignal,
  canEdit: () => boolean,
  savedView: CanvasView | undefined,
  saveView: (view: CanvasView) => void,
  language: Language,
  inspectTouch?: () => void,
) {
  const options = { signal };
  const providerTypes = new Set(
    fixture.buildings
      .filter(({ powerRange }) => powerRange)
      .map(({ id }) => id),
  );
  const controllers = new Map(
    fixture.buildings
      .filter(({ transport }) => transport === 'admission')
      .map((building) => [building.id, building]),
  );
  const itemNames = new Map(
    (fixture.items ?? []).map(({ id, name }) => [id, name]),
  );
  function formatters(language: Language) {
    return {
      formatNumber: makeNumberFormatter(language, {
        maximumSignificantDigits: 15,
      }),
      formatRate: makeNumberFormatter(language, {
        maximumSignificantDigits: 3,
      }),
    };
  }
  let { formatNumber, formatRate } = formatters(language);
  let viewport = readViewport(host);
  let fitted = savedView?.fitted ?? true;
  let camera =
    savedView && !fitted
      ? {
          ...savedView.camera,
          x:
            savedView.camera.x +
            (viewport.width - savedView.viewport.width) / 2,
          y:
            savedView.camera.y +
            (viewport.height - savedView.viewport.height) / 2,
        }
      : fitCamera(viewport, fixture.site);
  let frame: number | undefined;
  let pointer: Point | null = null;
  let notice: string | null = null;
  let noticeTimer: number | undefined;
  let drag: Drag | null = null;
  let editPress: EditPress | null = null;
  let groupTool: GroupTool | null = null;
  let beltWaypoints: Cell[] = [];
  let beltPress: BeltPress | null = null;
  let beltClicks = 0;
  let spaceDown = false;
  const touchPoints = new Map<number, Point>();
  let multiTouch = false;
  let selecting = false;
  let inspectorTap: (Point & { expiresAt: number }) | undefined;
  // Keep a tap in grid coordinates. A touch pointer leaves the canvas as
  // soon as the finger lifts, and zooming may move the tile on screen.
  let target: Cell | null = null;

  function touchMode(): TouchMode {
    if (selecting) return 'group';
    if (groupTool) return groupTool.kind;
    if (activeMedium()) return 'route';
    return editor.getState().tool ? 'place' : 'idle';
  }

  function updateTouch(event: PointerEvent) {
    if (event.pointerType !== 'touch') return false;
    const point = pointInHost(event);
    if (!point) return multiTouch;
    if (!touchPoints.has(event.pointerId)) return multiTouch;
    const previous = touchPair();
    touchPoints.set(event.pointerId, point);
    const next = touchPair();
    if (multiTouch && previous && next) {
      const delta = -Math.log(next.distance / previous.distance) / 0.002;
      const fittedSize = fitCamera(viewport, fixture.site).cellSize;
      camera = zoomAt(camera, previous.center, delta, fittedSize);
      camera.x += next.center.x - previous.center.x;
      camera.y += next.center.y - previous.center.y;
      fitted = false;
      invalidate();
    }
    return multiTouch;
  }

  function touchPair() {
    const [first, second] = touchPoints.values();
    if (!first || !second) return undefined;
    return {
      center: { x: (first.x + second.x) / 2, y: (first.y + second.y) / 2 },
      distance: Math.max(1, Math.hypot(first.x - second.x, first.y - second.y)),
    };
  }

  function endTouch(event: PointerEvent) {
    if (event.pointerType !== 'touch') return false;
    const wasMultiTouch = multiTouch;
    touchPoints.delete(event.pointerId);
    if (!touchPoints.size) multiTouch = false;
    return wasMultiTouch;
  }
  scene.resize(viewport);

  function activeMedium(
    state = editor.getState(),
  ): TransportMedium | undefined {
    if (!state.tool) return undefined;
    if (state.tool.typeId === state.beltTypeId) return 'belt';
    if (state.tool.typeId === state.pipeTypeId) return 'pipe';
    return undefined;
  }

  function invalidate() {
    if (frame !== undefined || signal.aborted) return;
    frame = window.requestAnimationFrame(paint);
  }

  function showNotice(message: string) {
    window.clearTimeout(noticeTimer);
    notice = message;
    noticeTimer = window.setTimeout(() => {
      notice = null;
      noticeTimer = undefined;
      invalidate();
    }, 2200);
    invalidate();
  }

  function showSelectionNotice(typeId: string, kind: 'unique' | 'locked') {
    const building = fixture.buildings.find(({ id }) => id === typeId);
    if (!building) return;
    showNotice(
      kind === 'unique'
        ? issueMessage(
            { kind: 'unique', name: building.name, typeId },
            language,
          )
        : language === 'de'
          ? `${buildingName(building, language)} kann nicht gelöscht werden`
          : `${buildingName(building, language)} cannot be deleted`,
    );
  }

  function controllerRuleMarker(
    entity: Pick<PlacedEntity, 'typeId' | 'x' | 'y' | 'rotation' | 'config'>,
    preview = false,
  ): ControllerRuleMarker | null {
    const building = controllers.get(entity.typeId);
    const output = building?.ports.find(({ kind }) => kind === 'out');
    if (!building || !output) return null;
    const { point } = locatePort(output, building, entity.rotation);
    const screen = {
      x: camera.x + (entity.x + point.x) * camera.cellSize,
      y: camera.y + (entity.y + point.y) * camera.cellSize,
    };
    if (
      screen.x < 0 ||
      screen.x > viewport.width ||
      screen.y < 0 ||
      screen.y > viewport.height
    )
      return null;

    const key = portKey(output);
    const filter = entity.config?.portItems?.[key];
    const limit = entity.config?.portLimits?.[key];
    const t = messages[language];
    const material = filter
      ? `${language === 'de' ? 'Nur' : 'Only'} ${itemName(filter, itemNames.get(filter) ?? filter, language)}`
      : t.noFilter;
    const rate =
      limit !== undefined
        ? `Limit: ${formatNumber.format(limit)}/min`
        : preview
          ? language === 'de'
            ? 'Kein eingestelltes Limit'
            : 'No configured limit'
          : t.unlimited;
    return {
      point: screen,
      side: rotatePort(output, entity.rotation).side,
      medium: output.medium ?? 'belt',
      label: `${material} · ${rate}`,
      labelOnLeft: screen.x > viewport.width / 2,
    };
  }

  function selectedControllerRule(
    state: ReturnType<PlannerEditor['getState']>,
  ): ControllerRuleMarker | null {
    const [id] = state.selectedIds;
    if (!id || state.selectedIds.length !== 1) return null;
    const entity = state.layout.entities.find((entity) => entity.id === id);
    return entity ? controllerRuleMarker(entity) : null;
  }

  function paint() {
    frame = undefined;
    const playback = runner.snapshot();
    if (
      playback.siteId !== fixture.site.id ||
      playback.regionId !== fixture.region.id
    )
      return;
    const state = editor.getState();
    const point =
      inspectTouch && !editPress
        ? target && cellToScreen(camera, target)
        : drag?.placementTypeId === null
          ? null
          : pointer;
    let canConfirm = false;
    const cell = point && screenToCell(camera, point);
    const ghosts: BuildingPreview[] = [];
    let hint: CanvasFeedback['hint'] = null;
    let controllerRule =
      state.tool && controllers.has(state.tool.typeId)
        ? null
        : selectedControllerRule(state);

    const de = language === 'de';
    const medium = activeMedium(state);
    if (medium) {
      const tiles = state.previewBelt(beltRoute(cell), medium);
      const routeValid = tiles.every(({ result }) => result.kind === 'valid');
      canConfirm =
        !!target && !!tiles.length && routeValid && !!beltWaypoints.length;
      for (const tile of tiles) {
        const { x, y, typeId, rotation, lanes, result, junctionSide } = tile;
        ghosts.push({
          x,
          y,
          typeId,
          rotation,
          lanes,
          junctionSide: routeValid ? junctionSide : undefined,
          // A planned bridge replacement stores the existing lane first.
          highlightBridgeLane:
            routeValid && !!tile.replaceId && lanes?.length === 2,
          valid:
            result.kind === 'valid' || result.kind === 'awaiting-direction',
        });
      }
      const invalid =
        tiles.find(
          ({ result }) => result.kind === 'belt-connection-occupied',
        ) ?? tiles.find(({ result }) => result.kind !== 'valid');
      const message =
        invalid && placementMessage(invalid.result, language, medium);
      if (point && message) {
        hint = { point, message };
      } else {
        const start = beltWaypoints[0];
        const travelTiles = tiles.filter(({ lanes }) => lanes?.length);
        const [first] = travelTiles;
        const last = travelTiles.at(-1);
        const pipe = medium === 'pipe';
        const secondsPerCell = pipe
          ? fixture.logistics?.pipeSecondsPerCell
          : fixture.logistics?.beltSecondsPerCell;
        if (
          point &&
          cell &&
          start &&
          !sameCell(start, beltCell(cell)) &&
          first &&
          last &&
          secondsPerCell !== undefined &&
          routeValid &&
          tiles.every(
            ({ lanes, junctionSide }) => lanes?.length || junctionSide,
          )
        ) {
          // Count the drawn tracks, not the junctions or connected equipment.
          const count = travelTiles.length;
          const seconds = formatNumber.format(count * secondsPerCell);
          const fields = transportTiles(pipe, count, language);
          const connected = Boolean(tiles.at(-1)?.endsAtPort);
          const end = connectionState(connected, language);
          hint = {
            point,
            kind: pipe ? 'pipe-travel' : 'belt-travel',
            message: `${de ? 'Rechnerisch' : 'Estimated'} ${seconds} s · ${fields} (${first.x}, ${first.y}) → (${last.x}, ${last.y}) · ${de ? 'Ende' : 'End'} ${end}`,
          };
        }
      }
    } else if (state.tool && cell && point) {
      const placement = state.preview(state.tool, cell);
      if (placement) {
        const { anchor, result, rotation } = placement;
        canConfirm = result.kind === 'valid';
        ghosts.push({
          ...anchor,
          typeId: state.tool.typeId,
          rotation,
          valid: result.kind === 'valid',
        });
        const message = placementMessage(result, language);
        if (message) hint = { point, message };
        if (result.kind === 'valid' && controllers.has(state.tool.typeId)) {
          controllerRule = controllerRuleMarker(
            { ...anchor, typeId: state.tool.typeId, rotation },
            true,
          );
        }
      }
    } else if (point && cell) {
      const editing =
        groupTool ??
        (editPress?.kind === 'move' && editPress.crossed ? editPress : null);
      const tiles =
        editing?.kind === 'paste'
          ? state.previewPaste(cell, editing.rotation)
          : editing?.kind === 'move'
            ? state.previewMove(
                cellDelta(editing.origin, cell),
                editing.rotation,
              )
            : [];
      const invalid = tiles.find(({ result }) => result.kind !== 'valid');
      canConfirm = tiles.length > 0 && !invalid;
      for (const { x, y, typeId, rotation, lanes } of tiles) {
        ghosts.push({ x, y, typeId, rotation, lanes, valid: !invalid });
      }
      const message = invalid && placementMessage(invalid.result, language);
      if (message) hint = { point, message };
    }

    const coverage = state.getPowerCoverage();
    const showPower =
      state.powerOverlay ||
      (state.tool !== null && providerTypes.has(state.tool.typeId)) ||
      state.selectedIds.some((id) => coverage.areas.has(id));
    const transportSection =
      !state.tool && !groupTool && !editPress?.crossed
        ? state.getSelectedTransportSection()
        : null;
    scene.paint(
      camera,
      state.layout.entities,
      state.getConnectedPorts(),
      state.getIssues(),
      { coverage, visible: showPower },
      state.tool !== null || ghosts.length > 0,
      ghosts,
      state.selectedIds,
      transportSection,
      editPress?.kind === 'rectangle' && editPress.crossed && cell
        ? cellRectangle(editPress.origin, cell)
        : null,
      playback,
      invalidate,
    );
    let transportSectionSummary: string | null = null;
    if (transportSection) {
      const pipe = transportSection.medium === 'pipe';
      const mediumName = de ? (pipe ? 'Rohr' : 'Band') : pipe ? 'Pipe' : 'Belt';
      const { closed, tracks } = transportSection;
      const [first] = tracks;
      const last = tracks.at(-1);
      if (closed) {
        transportSectionSummary = `${mediumName}${de ? 'kreis · kein eindeutiger Start oder Endpunkt' : ' loop · no distinct start or end'}`;
      } else if (first && last) {
        const logistics = fixture.logistics;
        const perCell = pipe
          ? logistics?.pipeSecondsPerCell
          : logistics?.beltSecondsPerCell;
        const perMinute = pipe
          ? logistics?.pipeItemsPerMinute
          : logistics?.beltItemsPerMinute;
        const time =
          perCell === undefined
            ? ''
            : ` · ${de ? 'rechnerisch' : 'estimated'} ${formatNumber.format(tracks.length * perCell)} s`;
        const capacity =
          perMinute === undefined
            ? ''
            : ` · ${mediumName}${de ? 'kapazität' : ' capacity'}: ${formatNumber.format(perMinute)} ${de ? 'Einheiten' : 'units'}/min`;
        const fields = transportTiles(pipe, tracks.length, language);
        const startStatus = connectionState(
          transportSection.startConnected,
          language,
        );
        const endStatus = connectionState(
          transportSection.endConnected,
          language,
        );
        const measurement = runner.transportThroughput(
          transportSection.medium,
          last,
        );
        const measurementStatus =
          playback.running || playback.fastForward
            ? de
              ? 'Messung läuft'
              : 'Measuring'
            : playback.started
              ? de
                ? 'Messung pausiert'
                : 'Measurement paused'
              : de
                ? 'Nicht gestartet'
                : 'Not started';
        const simulated =
          measurement?.kind === 'measured'
            ? ` · ${de ? 'Simuliert' : 'Simulated'}: ${formatRate.format(measurement.perMinute)} ${de ? 'Einheiten/min im Schnitt seit Start' : 'units/min on average since start'}`
            : measurement?.kind === 'measuring'
              ? ` · ${de ? 'Simuliert' : 'Simulated'}: ${measurementStatus}`
              : '';
        transportSectionSummary = `${mediumName}${de ? 'strecke' : ' section'} (${first.x}, ${first.y}) → (${last.x}, ${last.y}) · ${fields}${time}${capacity} · Start ${startStatus} · ${de ? 'Ende' : 'End'} ${endStatus}${simulated}`;
      }
    }
    onFeedback({
      mode: inspectTouch ? touchMode() : 'idle',
      canConfirm: !!inspectTouch && canConfirm,
      cell,
      hint,
      notice,
      controllerRule,
      transportSectionSummary,
    });
  }

  function pointInHost(event: MouseEvent) {
    const point = clientToHost(host, event.clientX, event.clientY);
    return point.x >= 0 &&
      point.y >= 0 &&
      point.x < viewport.width &&
      point.y < viewport.height
      ? point
      : null;
  }

  function beltCell(cell: Cell): Cell {
    // Retain one invalid cell past each edge for the blocked-route preview.
    const margin = transportMargin(fixture.site, activeMedium() ?? 'belt');
    return {
      x: Math.max(-1 - margin, Math.min(fixture.site.width + margin, cell.x)),
      y: Math.max(-1 - margin, Math.min(fixture.site.height + margin, cell.y)),
    };
  }

  function beltRoute(cursor: Cell | null) {
    return cursor ? [...beltWaypoints, beltCell(cursor)] : beltWaypoints;
  }

  function releaseBeltPress() {
    if (!beltPress) return;
    const { id } = beltPress;
    beltPress = null;
    if (host.hasPointerCapture(id)) host.releasePointerCapture(id);
  }

  function resetBelt() {
    if (activeMedium()) target = null;
    beltWaypoints = [];
    beltClicks = 0;
    releaseBeltPress();
    invalidate();
  }

  function finishBelt(cursor: Cell | null) {
    if (!beltWaypoints.length) return;
    if (
      editor.getState().execute({
        kind: 'draw-belt',
        waypoints: beltRoute(cursor),
        medium: activeMedium(),
      })
    ) {
      resetBelt();
    }
  }

  function fixBeltCorner(cursor: Cell) {
    const last = beltWaypoints.at(-1);
    if (!last || sameCell(last, cursor)) return;
    const tiles = editor
      .getState()
      .previewBelt(beltRoute(cursor), activeMedium());
    const corner = tiles.at(-1);
    if (
      corner &&
      !corner.endsAtPort &&
      !sameCell(last, corner) &&
      tiles.every(({ result }) => result.kind === 'valid')
    ) {
      beltWaypoints = [...beltWaypoints, cursor];
    }
  }

  function finishDrag() {
    if (!drag) return;
    const { id } = drag;
    drag = null;
    if (host.hasPointerCapture(id)) host.releasePointerCapture(id);
    invalidate();
  }

  function beginDrag(
    event: PointerEvent,
    placementTypeId: string | null = null,
    clearSelectionOnClick = false,
  ) {
    event.preventDefault();
    host.focus({ preventScroll: true });
    beltClicks = 0;
    drag = {
      id: event.pointerId,
      start: { x: event.clientX, y: event.clientY },
      origin: { x: camera.x, y: camera.y },
      placementTypeId,
      clearSelectionOnClick,
    };
    host.setPointerCapture(event.pointerId);
    invalidate();
  }

  function updateDrag(active: Drag, event: PointerEvent) {
    const current = { x: event.clientX, y: event.clientY };
    if (
      inspectTouch &&
      active.clearSelectionOnClick &&
      !crossedPanThreshold(active.start, current)
    )
      return;
    if (!sameCell(active.start, current)) active.clearSelectionOnClick = false;
    if (active.placementTypeId !== null) {
      if (!crossedPanThreshold(active.start, current)) return;
      active.placementTypeId = null;
    }
    const x = active.origin.x + (current.x - active.start.x);
    const y = active.origin.y + (current.y - active.start.y);
    if (x !== camera.x || y !== camera.y) {
      camera = { ...camera, x, y };
      fitted = false;
    }
  }

  function beginEdit(
    event: PointerEvent,
    origin: Cell,
    kind: EditPress['kind'],
  ) {
    host.focus({ preventScroll: true });
    editPress = {
      id: event.pointerId,
      kind,
      start: { x: event.clientX, y: event.clientY },
      origin,
      crossed: false,
      rotation: 0,
    };
    host.setPointerCapture(event.pointerId);
  }

  function releaseEdit() {
    if (!editPress) return;
    const { id } = editPress;
    editPress = null;
    if (host.hasPointerCapture(id)) host.releasePointerCapture(id);
    invalidate();
  }

  function updateEdit(press: EditPress, event: PointerEvent) {
    press.crossed ||= crossedPanThreshold(press.start, {
      x: event.clientX,
      y: event.clientY,
    });
  }

  function applySelectionMove(delta: Cell, rotation: Rotation) {
    const state = editor.getState();
    const applied = state.execute({ kind: 'move-selection', delta, rotation });
    if (!applied && rotation !== 0) {
      const invalid = state
        .previewMove(delta, rotation)
        .find(({ result }) => result.kind !== 'valid');
      const reason = invalid && placementMessage(invalid.result, language);
      if (reason)
        showNotice(
          `${language === 'de' ? 'Drehen nicht möglich' : 'Cannot rotate'}: ${reason}`,
        );
    }
    return applied;
  }

  function confirmGroup(cursor: Cell) {
    const state = editor.getState();
    if (!groupTool) return false;
    const applied =
      groupTool.kind === 'paste'
        ? state.execute({
            kind: 'paste',
            cursor,
            rotation: groupTool.rotation,
          })
        : applySelectionMove(
            cellDelta(groupTool.origin, cursor),
            groupTool.rotation,
          );
    if (applied) groupTool = null;

    return applied;
  }

  function tapGrid(cursor: Cell, release: PointerEvent) {
    const state = editor.getState();
    const medium = activeMedium();
    if (medium) {
      const next = beltCell(cursor);
      if (!beltWaypoints.length) {
        const kind = state.previewBelt([next], medium)[0]?.result.kind;
        if (kind === 'valid' || kind === 'awaiting-direction')
          beltWaypoints = [next];
      } else if (target) {
        // Commit only the previous corner. Keep the final (possibly occupied)
        // port cell as the cursor for both preview and execution.
        fixBeltCorner(target);
      }
      target = next;
    } else if (groupTool || state.tool) target = cursor;
    else {
      state.selectAt(cursor);
      if (inspectTouch && editor.getState().selectedIds.length) {
        // Opening the modal during pointerup can put a different control
        // under the finger before Chromium dispatches its touch click.
        if (release.pointerType === 'touch')
          inspectorTap = {
            x: release.clientX,
            y: release.clientY,
            expiresAt: performance.now() + 700,
          };
        inspectTouch();
      }
    }
    invalidate();
  }

  function confirmTarget() {
    if (!target) return;
    const state = editor.getState();
    const tool = state.tool;
    if (groupTool) {
      if (confirmGroup(target)) target = null;
    } else if (activeMedium()) {
      finishBelt(target);
      if (!beltWaypoints.length) state.cancelTool();
    } else if (tool) {
      const placement = state.preview(tool, target);
      if (
        placement?.result.kind === 'valid' &&
        state.execute({
          kind: 'place',
          typeId: tool.typeId,
          rotation: placement.rotation,
          cell: placement.anchor,
        })
      )
        state.cancelTool();
    }
  }

  function completeEdit(press: EditPress, cursor: Cell) {
    const state = editor.getState();
    switch (press.kind) {
      case 'rectangle':
        if (press.crossed) state.selectRectangle(press.origin, cursor);
        else if (selecting) {
          const hit = state.entityAt(press.origin);
          if (hit && state.selectedIds.includes(hit.id)) {
            const rest = state.selectedIds.filter((id) => id !== hit.id);
            if (rest.length) state.selectEntities(rest);
            else state.selectAt(null);
          } else if (hit) state.selectAt(press.origin, true);
        }
        break;
      case 'move':
        if (press.crossed) {
          applySelectionMove(cellDelta(press.origin, cursor), press.rotation);
        } else {
          state.selectAt(press.origin);
        }
        break;
      case 'extend':
        if (!press.crossed) state.selectAt(press.origin, true);
        break;
      case 'confirm':
        if (!press.crossed && groupTool) {
          confirmGroup(cursor);
        }
        break;
    }
  }

  if (inspectTouch) {
    const capture = { ...options, capture: true };
    host.ownerDocument.addEventListener(
      'pointerdown',
      () => {
        // A new physical tap (including on the same point) is intentional.
        inspectorTap = undefined;
      },
      capture,
    );
    host.ownerDocument.addEventListener(
      'click',
      (event) => {
        if (!inspectorTap || !event.isTrusted || !event.detail) return;
        const { expiresAt, ...point } = inspectorTap;
        inspectorTap = undefined;
        if (
          performance.now() > expiresAt ||
          crossedPanThreshold(point, { x: event.clientX, y: event.clientY })
        )
          return;
        event.preventDefault();
        event.stopImmediatePropagation();
      },
      capture,
    );
  }

  host.addEventListener(
    'pointerdown',
    (event) => {
      if (event.pointerType === 'touch') {
        const point = pointInHost(event);
        if (point) touchPoints.set(event.pointerId, point);
        if (touchPoints.size > 1 || multiTouch) {
          multiTouch = true;
          pointer = null;
          finishDrag();
          releaseEdit();
          if (!inspectTouch) resetBelt();
          for (const id of touchPoints.keys()) host.setPointerCapture(id);
          invalidate();
          return;
        }
      }
      if (!canEdit() || drag || editPress) return;
      pointer = pointInHost(event);
      const state = editor.getState();
      if (inspectTouch && event.button === 0 && pointer) {
        // One finger always pans, including over machines and during routing.
        // Rectangle selection is the only explicit drag tool.
        if (selecting)
          beginEdit(event, screenToCell(camera, pointer), 'rectangle');
        else beginDrag(event, null, true);
        return;
      }
      if (event.button === 1 || (event.button === 0 && spaceDown)) {
        if (!beltPress) beginDrag(event);
        return;
      }

      if (event.button === 2) {
        if (groupTool) groupTool = null;
        else state.cancelTool();
      } else if (event.button === 0 && pointer) {
        const cursor = screenToCell(camera, pointer);
        const medium = activeMedium(state);
        if (!state.tool) {
          const entity = state.entityAt(cursor);
          if (groupTool) {
            beginEdit(event, cursor, 'confirm');
          } else if (event.shiftKey) {
            beginEdit(event, cursor, entity ? 'extend' : 'rectangle');
          } else if (entity) {
            if (!state.selectedIds.includes(entity.id)) state.selectAt(cursor);
            beginEdit(event, cursor, 'move');
          } else {
            beginDrag(event, null, true);
          }
        } else if (medium) {
          host.focus({ preventScroll: true });
          if (beltPress) return;
          const cell = beltCell(cursor);
          if (!beltWaypoints.length) {
            const kind = state.previewBelt([cell], medium)[0]?.result.kind;
            if (kind !== 'valid' && kind !== 'awaiting-direction') {
              beltClicks = 0;
              invalidate();
              return;
            }
            beltWaypoints = [cell];
          }
          beltPress = { id: event.pointerId, cell };
          host.setPointerCapture(event.pointerId);
          invalidate();
          return;
        } else {
          beginDrag(event, state.tool.typeId);
        }
      }
      invalidate();
    },
    options,
  );

  host.addEventListener(
    'pointermove',
    (event) => {
      if (updateTouch(event)) return;
      pointer = pointInHost(event);
      if (drag?.id === event.pointerId) updateDrag(drag, event);
      if (editPress?.id === event.pointerId) updateEdit(editPress, event);
      invalidate();
    },
    options,
  );

  host.addEventListener(
    'pointerleave',
    () => {
      pointer = null;
      invalidate();
    },
    options,
  );

  host.addEventListener(
    'pointerup',
    (event) => {
      if (endTouch(event)) return;
      pointer = pointInHost(event);
      if (!canEdit()) {
        finishDrag();
        releaseEdit();
        resetBelt();
        return;
      }
      if (drag?.id === event.pointerId) {
        updateDrag(drag, event);
        const { placementTypeId, clearSelectionOnClick } = drag;
        finishDrag();
        const state = editor.getState();
        if (event.button === 0 && pointer && clearSelectionOnClick) {
          if (inspectTouch) tapGrid(screenToCell(camera, pointer), event);
          else state.selectAt(null);
        }
        if (
          event.button === 0 &&
          pointer &&
          state.tool &&
          state.tool.typeId === placementTypeId
        ) {
          const placement = state.preview(
            state.tool,
            screenToCell(camera, pointer),
          );
          if (placement?.result.kind === 'valid') {
            state.execute({
              kind: 'place',
              typeId: state.tool.typeId,
              rotation: placement.rotation,
              cell: placement.anchor,
            });
          }
        }
        return;
      }
      if (editPress?.id === event.pointerId) {
        updateEdit(editPress, event);
        const press = editPress;
        releaseEdit();
        if (event.button === 0 && pointer)
          completeEdit(press, screenToCell(camera, pointer));
        return;
      }
      if (event.button === 0 && beltPress?.id === event.pointerId) {
        const start = beltPress.cell;
        releaseBeltPress();
        if (pointer) {
          const end = beltCell(screenToCell(camera, pointer));
          if (!sameCell(start, end)) {
            beltClicks = 0;
            finishBelt(end);
          } else {
            beltClicks += 1;
            fixBeltCorner(end);
          }
        } else {
          resetBelt();
        }
      }
      invalidate();
    },
    options,
  );

  for (const eventName of ['pointercancel', 'lostpointercapture'] as const) {
    host.addEventListener(
      eventName,
      (event) => {
        if (eventName === 'pointercancel') endTouch(event);
        if (drag?.id === event.pointerId) finishDrag();
        if (editPress?.id === event.pointerId) releaseEdit();
        if (beltPress?.id === event.pointerId) resetBelt();
      },
      options,
    );
  }

  host.addEventListener(
    'dblclick',
    (event) => {
      if (!canEdit()) return;
      const point = pointInHost(event);
      if (event.button === 0 && point && beltClicks >= 2 && !drag) {
        finishBelt(screenToCell(camera, point));
        beltClicks = 0;
      }
    },
    options,
  );

  host.addEventListener(
    'contextmenu',
    (event) => event.preventDefault(),
    options,
  );
  host.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const point = pointInHost(event);
      if (!point || drag || editPress) return;
      pointer = point;
      const unit =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? viewport.height
            : 1;
      const fittedCellSize = fitCamera(viewport, fixture.site).cellSize;
      const next = zoomAt(camera, point, event.deltaY * unit, fittedCellSize);
      if (next.cellSize !== camera.cellSize) {
        camera = next;
        fitted = false;
      }
      invalidate();
    },
    { ...options, passive: false },
  );

  window.addEventListener(
    'keydown',
    (event) => {
      if (!canEdit()) return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest(
          'input, textarea, select, [contenteditable], dialog[open]',
        )
      )
        return;

      const state = editor.getState();
      const key = event.key.toLowerCase();
      const firstSelected = () =>
        state.layout.entities.find(({ id }) => id === state.selectedIds[0]);
      if (event.ctrlKey || event.metaKey) {
        if (event.altKey) return;
        if (key === 'z' || (key === 'y' && !event.shiftKey)) {
          event.preventDefault();
          releaseEdit();
          groupTool = null;
          const restored =
            key === 'z' && !event.shiftKey ? state.undo() : state.redo();
          const issue = editor.getState().blockedPlacement;
          if (!restored && issue) showNotice(issueMessage(issue, language));
          invalidate();
        } else if (!event.shiftKey && key === 'c' && state.selectedIds.length) {
          event.preventDefault();
          if (!state.copySelection() && state.selectedIds.length === 1) {
            const entity = firstSelected();
            if (entity) showSelectionNotice(entity.typeId, 'unique');
          }
        } else if (
          !event.shiftKey &&
          key === 'v' &&
          state.clipboard &&
          !drag &&
          !editPress &&
          !beltPress
        ) {
          event.preventDefault();
          if (state.clipboard.regionId !== fixture.region.id) {
            showNotice(
              language === 'de'
                ? 'Gebäude stammen aus einer anderen Region'
                : 'Buildings are from a different region',
            );
            return;
          }
          state.cancelTool();
          groupTool = { kind: 'paste', rotation: 0 };
          invalidate();
        }
        return;
      }
      if (event.altKey) return;

      if (event.code === 'Space' && (pointer || event.target === host)) {
        if (
          event.target instanceof Element &&
          event.target.closest('button, summary, [role="button"]')
        )
          return;
        event.preventDefault();
        spaceDown = true;
      } else if (key === 'escape') {
        if (editPress || groupTool) {
          releaseEdit();
          groupTool = null;
          invalidate();
        } else if (state.tool) {
          state.cancelTool();
        } else {
          state.selectAt(null);
        }
      } else if (key === 'b' && state.beltTypeId && !event.repeat) {
        event.preventDefault();
        state.selectTool(state.beltTypeId);
      } else if (key === 'u' && state.pipeTypeId && !event.repeat) {
        event.preventDefault();
        state.selectTool(state.pipeTypeId);
      } else if (key === 'p' && !event.repeat) {
        event.preventDefault();
        state.togglePowerOverlay();
      } else if (key === 'enter' && beltWaypoints.length && !drag) {
        event.preventDefault();
        finishBelt(pointer && screenToCell(camera, pointer));
      } else if (key === 'r' && !event.repeat) {
        const turn = event.shiftKey ? 270 : 90;
        if (groupTool) {
          groupTool.rotation = rotateBy(groupTool.rotation, turn);
          invalidate();
        } else if (state.tool) {
          state.rotateTool(event.shiftKey ? -1 : 1);
        } else if (editPress?.kind === 'move') {
          editPress.rotation = rotateBy(editPress.rotation, turn);
          editPress.crossed = true;
          invalidate();
        } else if (!drag && !editPress && state.selectedIds.length) {
          applySelectionMove({ x: 0, y: 0 }, turn);
        }
      } else if (
        key === 'm' &&
        !event.repeat &&
        !drag &&
        !editPress &&
        !beltPress
      ) {
        const first = firstSelected();
        if (first) {
          state.cancelTool();
          const cursor = pointer && screenToCell(camera, pointer);
          groupTool = {
            kind: 'move',
            origin: cursor ?? { x: first.x, y: first.y },
            rotation: 0,
          };
          invalidate();
        }
      } else if (
        key === 'delete' &&
        !drag &&
        !editPress &&
        !beltPress &&
        state.selectedIds.length
      ) {
        event.preventDefault();
        if (state.execute({ kind: 'delete-selection' })) {
          groupTool = null;
        } else if (editor.getState().blockedPlacement) {
          showNotice(
            issueMessage(editor.getState().blockedPlacement!, language),
          );
        } else if (state.selectedIds.length === 1) {
          const entity = firstSelected();
          if (entity) showSelectionNotice(entity.typeId, 'locked');
        }
      } else if (key === 'f' && !drag && !editPress) {
        camera = fitCamera(viewport, fixture.site);
        fitted = true;
        invalidate();
      } else if (/^[1-9]$/.test(key)) {
        const category = paletteCategories(fixture)[Number(key) - 1];
        if (category) state.selectCategory(category.id);
      }
    },
    options,
  );
  window.addEventListener(
    'keyup',
    (event) => {
      if (event.code === 'Space') spaceDown = false;
    },
    options,
  );
  window.addEventListener(
    'blur',
    () => {
      spaceDown = false;
      touchPoints.clear();
      multiTouch = false;
      pointer = null;
      finishDrag();
      releaseEdit();
      if (beltPress) resetBelt();
      invalidate();
    },
    options,
  );

  const resizeObserver = new ResizeObserver(() => {
    const next = readViewport(host);
    if (next.width === viewport.width && next.height === viewport.height)
      return;

    camera = fitted
      ? fitCamera(next, fixture.site)
      : {
          ...camera,
          x: camera.x + (next.width - viewport.width) / 2,
          y: camera.y + (next.height - viewport.height) / 2,
        };
    viewport = next;
    scene.resize(viewport);
    invalidate();
  });
  resizeObserver.observe(host);

  function centerOnRequest(request: { id: string }) {
    const entity = editor
      .getState()
      .layout.entities.find(({ id }) => id === request.id);
    const building =
      entity && fixture.buildings.find(({ id }) => id === entity.typeId);
    if (entity && building) {
      const { width, height } = rotateFootprint(
        building.width,
        building.height,
        entity.rotation,
      );
      fitted = false;
      camera = {
        ...camera,
        x: viewport.width / 2 - (entity.x + width / 2) * camera.cellSize,
        y: viewport.height / 2 - (entity.y + height / 2) * camera.cellSize,
      };
      groupTool = null;
      releaseEdit();
      resetBelt();
    }
    editor.setState({ focusRequest: null });
  }

  const request = editor.getState().focusRequest;
  if (request) centerOnRequest(request);
  const unsubscribe = editor.subscribe((state, previous) => {
    if (state.focusRequest && state.focusRequest !== previous.focusRequest)
      centerOnRequest(state.focusRequest);
    if (groupTool?.kind === 'move' && !state.selectedIds.length)
      groupTool = null;
    if (state.tool !== previous.tool) {
      if (state.tool?.typeId !== previous.tool?.typeId) target = null;
      selecting = false;
      resetBelt();
      if (state.tool) {
        groupTool = null;
        releaseEdit();
      }
    }
    invalidate();
  });
  const unsubscribeSimulation = runner.subscribe(invalidate);
  const testApi: PlannerTestApi = {
    getState: () => {
      const { layout, categoryId, tool, selectedIds, getConnectedPorts } =
        editor.getState();
      return {
        layout,
        categoryId,
        tool,
        selectedIds,
        connectedPorts: Object.fromEntries(getConnectedPorts()),
      };
    },
    cellToScreen: (x, y) => {
      const point = cellToScreen(camera, { x, y });
      const rect = host.getBoundingClientRect();
      return { x: point.x + rect.left, y: point.y + rect.top };
    },
    screenToCell: (x, y) => screenToCell(camera, clientToHost(host, x, y)),
    simAdvance: (ms) => {
      runner.pause();
      runner.advance(ms);
    },
    simSnapshot: () => runner.snapshot(),
  };
  if (import.meta.env.DEV || import.meta.env.MODE === 'test')
    window.__planner = testApi;

  signal.addEventListener(
    'abort',
    () => {
      saveView({ camera, viewport, fitted });
      if (frame !== undefined) window.cancelAnimationFrame(frame);
      window.clearTimeout(noticeTimer);
      resizeObserver.disconnect();
      unsubscribe();
      unsubscribeSimulation();
      if (window.__planner === testApi) delete window.__planner;
    },
    { once: true },
  );
  invalidate();
  return {
    setLanguage(next: Language) {
      if (next === language) return;
      language = next;
      ({ formatNumber, formatRate } = formatters(language));
      notice = null;
      window.clearTimeout(noticeTimer);
      invalidate();
    },
    act(action: CanvasAction) {
      if (drag || editPress || multiTouch || beltPress) return false;
      if (action === 'fit') {
        camera = fitCamera(viewport, fixture.site);
        fitted = true;
      } else if (action === 'zoom-in' || action === 'zoom-out') {
        const center = { x: viewport.width / 2, y: viewport.height / 2 };
        const fittedSize = fitCamera(viewport, fixture.site).cellSize;
        camera = zoomAt(
          camera,
          center,
          action === 'zoom-in' ? -190 : 190,
          fittedSize,
        );
        fitted = false;
      } else if (canEdit()) {
        const state = editor.getState();
        const t = messages[language];
        switch (action) {
          case 'turn':
          case 'turn-back':
            if (
              !applySelectionMove({ x: 0, y: 0 }, action === 'turn' ? 90 : 270)
            )
              return false;
            break;
          case 'rotate':
            if (groupTool)
              groupTool.rotation = rotateBy(groupTool.rotation, 90);
            else state.rotateTool(1);
            break;
          case 'move': {
            const origin = state.selectionCenter();
            if (!origin) return false;
            state.cancelTool();
            groupTool = { kind: 'move', origin, rotation: 0 };
            target = null;
            break;
          }
          case 'copy':
            if (!state.copySelection()) return false;
            showNotice(t.mobileCopied);
            break;
          case 'delete':
            if (!state.execute({ kind: 'delete-selection' })) return false;
            break;
          case 'paste':
            if (state.clipboard?.regionId !== fixture.region.id) return false;
            state.cancelTool();
            groupTool = { kind: 'paste', rotation: 0 };
            target = null;
            break;
          case 'undo':
          case 'redo': {
            const restored = action === 'undo' ? state.undo() : state.redo();
            const issue = editor.getState().blockedPlacement;
            if (!restored)
              showNotice(
                issue ? issueMessage(issue, language) : t.mobileBlocked,
              );
            break;
          }
          case 'group':
            state.cancelTool();
            selecting = true;
            break;
          case 'finish-group':
            if (!selecting) return true;
            selecting = false;
            if (state.selectedIds.length) inspectTouch?.();
            break;
          case 'cancel':
            if (selecting) state.selectAt(null);
            selecting = false;
            groupTool = null;
            target = null;
            state.cancelTool();
            break;
          case 'confirm':
          case 'finish-route':
            confirmTarget();
            break;
        }
      } else return false;
      invalidate();
      return true;
    },
  };
}

function transportTiles(pipe: boolean, count: number, language: Language) {
  const plural = count !== 1;
  return language === 'de'
    ? `${count} ${pipe ? 'Rohr' : 'Band'}${plural ? 'felder' : 'feld'}`
    : `${count} ${pipe ? 'pipe' : 'belt'} ${plural ? 'tiles' : 'tile'}`;
}

function connectionState(connected: boolean, language: Language) {
  return language === 'de'
    ? connected
      ? 'verbunden'
      : 'offen'
    : connected
      ? 'connected'
      : 'open';
}

function cellDelta(from: Cell, to: Cell): Cell {
  return { x: to.x - from.x, y: to.y - from.y };
}

function clientToHost(host: HTMLDivElement, x: number, y: number): Point {
  const rect = host.getBoundingClientRect();
  return { x: x - rect.left, y: y - rect.top };
}

function readViewport(host: HTMLDivElement): Viewport {
  return {
    width: Math.max(1, host.clientWidth),
    height: Math.max(1, host.clientHeight),
  };
}

function placementMessage(
  result: BeltPlacementResult,
  language: Language,
  medium: TransportMedium = 'belt',
): string | null {
  const de = language === 'de';
  switch (result.kind) {
    case 'outside':
    case 'border':
    case 'belt-core':
    case 'outer-edge':
    case 'same-type-spacing':
    case 'pipe-limit':
    case 'depot-bus':
    case 'depot-bus-dependent':
    case 'build-limit':
    case 'overlap':
    case 'unique':
    case 'unavailable':
      return issueMessage(result, language);
    case 'bridge-needs-straight':
      return medium === 'pipe'
        ? de
          ? 'Rohrbrücke nur über gerade Rohre'
          : 'Pipe bridges require straight pipes'
        : de
          ? 'Brücke nur über gerade Bänder'
          : 'Belt bridges require straight belts';
    case 'parallel-belt':
      return medium === 'pipe'
        ? de
          ? 'Paralleles Rohr'
          : 'Parallel pipe'
        : de
          ? 'Paralleles Band'
          : 'Parallel belt';
    case 'belt-connection-occupied':
      return medium === 'pipe'
        ? de
          ? 'Rohranschluss bereits belegt'
          : 'Pipe connection is already occupied'
        : de
          ? 'Bandanschluss bereits belegt'
          : 'Belt connection is already occupied';
    case 'junction-side-only':
      return de ? 'Einmünden nur von der Seite' : 'Join from the side';
    case 'missing-port':
      return result.portKind === 'in'
        ? de
          ? 'Kein passender Eingang'
          : 'No matching input'
        : de
          ? 'Kein passender Ausgang'
          : 'No matching output';
    case 'awaiting-direction':
    case 'valid':
      return null;
  }
}
