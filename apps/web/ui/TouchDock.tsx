import { useRef, useState } from 'react';
import { useStore } from 'zustand';
import type { PlannerFixture } from '../../../packages/engine/data/schema';
import type { PlannerEditor } from '../editor/editor';
import type { SimulationRunner } from '../workers/runner';
import { Inspector } from './Inspector';
import { Palette } from './Palette';
import { TouchSheet } from './TouchSheet';
import { useLocale } from './localization/LocaleProvider';
import { buildingName } from './localization/buildingName';
import type { CanvasAction, TouchMode } from './canvasControls';
import { issueMessage } from './issueMessage';

const icons = {
  'zoom-out': 'M4 12h16',
  'zoom-in': 'M4 12h16M12 4v16',
  fit: 'M3 9V3h6M15 3h6v6M21 15v6h-6M9 21H3v-6M8 8h8v8H8z',
  undo: 'M9 4L3 10l6 6M3 10h11a7 7 0 0 1 7 7v3',
  redo: 'M15 4l6 6-6 6M21 10H10a7 7 0 0 0-7 7v3',
  rotate: 'M21 3v7h-7M20 9a8.5 8.5 0 1 0 0 7',
  'turn-back': 'M3 3v7h7M4 9a8.5 8.5 0 1 1 0 7',
};

function FinishGroupButton({
  disabled,
  finish,
}: {
  disabled: boolean;
  finish: () => void;
}) {
  const { t } = useLocale();
  const press = useRef<{ id: number; x: number; y: number } | null>(null);
  // Chromium can omit the click immediately after a touch selection drag.
  return (
    <button
      type="button"
      className="panel-button touch-primary"
      disabled={disabled}
      onPointerDown={(event) => {
        if (!disabled && event.pointerType === 'touch' && event.isPrimary)
          press.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
          };
      }}
      onPointerCancel={() => {
        press.current = null;
      }}
      onPointerUp={(event) => {
        const start = press.current;
        press.current = null;
        if (disabled || start?.id !== event.pointerId) return;
        const { clientX: x, clientY: y } = event;
        if (
          Math.hypot(x - start.x, y - start.y) <= 5 &&
          event.currentTarget.contains(document.elementFromPoint(x, y))
        )
          finish();
      }}
      onClick={(event) => {
        // A compatibility click must not turn a rejected drag into a tap.
        if (
          event.nativeEvent instanceof PointerEvent &&
          event.nativeEvent.pointerType === 'touch' &&
          event.detail > 0
        )
          return;
        finish();
      }}
    >
      {t.mobileDone}
    </button>
  );
}

export function TouchDock({
  editor,
  fixture,
  runner,
  editingDisabled,
  mode,
  canConfirm,
  act,
  inspecting,
  setInspecting,
}: {
  editor: PlannerEditor;
  fixture: PlannerFixture;
  runner: SimulationRunner;
  editingDisabled: boolean;
  mode: TouchMode;
  canConfirm: boolean;
  act: (action: CanvasAction) => boolean;
  inspecting: boolean;
  setInspecting: (open: boolean) => void;
}) {
  const { t, language } = useLocale();
  const [palette, setPalette] = useState(false);
  const [error, setError] = useState('');
  const tool = useStore(editor, (state) => state.tool);
  const selection = useStore(editor, (state) => state.selectedIds);
  const clipboard = useStore(editor, (state) => state.clipboard);
  const issues = useStore(editor, (state) => state.getIssues().size);
  const building = fixture.buildings.find(({ id }) => id === tool?.typeId);
  const idle = mode === 'idle';
  const grouping = mode === 'group';
  const route = mode === 'route';
  const title =
    mode === 'move'
      ? t.mobileMove
      : mode === 'paste'
        ? t.mobilePaste
        : grouping
          ? t.mobileGroup
          : building
            ? buildingName(building, language)
            : '';
  const dismiss = () => {
    setInspecting(false);
    setError('');
  };
  function edit(action: CanvasAction) {
    setError('');
    if (act(action)) {
      if (action !== 'turn' && action !== 'turn-back') dismiss();
    } else {
      const issue = editor.getState().blockedPlacement;
      setError(issue ? issueMessage(issue, language) : t.mobileBlocked);
    }
  }
  function icon(action: keyof typeof icons | 'turn', label: string) {
    return (
      <button
        type="button"
        className="panel-button touch-icon"
        aria-label={label}
        onClick={() =>
          action === 'turn' || action === 'turn-back'
            ? edit(action)
            : act(action)
        }
      >
        <svg
          aria-hidden="true"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
        >
          <path d={icons[action === 'turn' ? 'rotate' : action]} />
        </svg>
      </button>
    );
  }
  const actions = selection.length > 0 && (
    <>
      <div className="touch-edit">
        <button
          type="button"
          className="panel-button"
          disabled={editingDisabled}
          onClick={() => edit('move')}
        >
          {t.mobileMove}
        </button>
        {icon('turn-back', t.mobileTurn + ' −90°')}
        {icon('turn', t.mobileTurn + ' +90°')}
        <button
          type="button"
          className="panel-button"
          disabled={editingDisabled}
          onClick={() => edit('copy')}
        >
          {t.mobileCopy}
        </button>
        <button
          type="button"
          className="panel-button"
          disabled={editingDisabled}
          onClick={() => edit('delete')}
        >
          {t.delete}
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
    </>
  );
  return (
    <>
      <div className="touch-dock" role="group" aria-label={t.mobileRasterTools}>
        <div className="touch-view">
          {icon('zoom-out', t.mobileZoomOut)}
          {icon('zoom-in', t.mobileZoomIn)}
          {icon('fit', t.mobileFit)}
          {idle ? (
            <>
              {issues > 0 && (
                <button
                  type="button"
                  className="panel-button"
                  aria-label={t.mobileIssues}
                  onClick={() => setInspecting(true)}
                >
                  ⚠ {issues}
                </button>
              )}
              {icon('undo', t.undo)}
              {icon('redo', t.redo)}
            </>
          ) : (
            <span className="touch-instruction">
              {title}{' '}
              {grouping
                ? selection.length
                : mode === 'place' && tool
                  ? tool.rotation + '°'
                  : ''}
              <small>
                {grouping
                  ? t.mobileSelect
                  : route
                    ? t.mobileRoute
                    : mode === 'place'
                      ? t.mobileCell
                      : t.mobileTarget}
              </small>
            </span>
          )}
        </div>
        <div className="touch-commands">
          {idle ? (
            <>
              <button
                type="button"
                className="panel-button touch-primary"
                onClick={() => setPalette(true)}
              >
                {t.tools}
              </button>
              <button
                type="button"
                className="panel-button"
                onClick={() => act('group')}
              >
                {t.mobileGroup}
              </button>
              {!!selection.length && (
                <button
                  type="button"
                  className="panel-button"
                  onClick={() => setInspecting(true)}
                >
                  {t.mobileSelection} ({selection.length})
                </button>
              )}
              {clipboard && (
                <button
                  type="button"
                  className="panel-button"
                  disabled={clipboard.regionId !== fixture.region.id}
                  onClick={() => act('paste')}
                >
                  {t.mobilePaste}
                </button>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="panel-button"
                aria-label={t.mobileCancelTool}
                onClick={() => act('cancel')}
              >
                {t.cancel}
              </button>
              {!route && !grouping && icon('rotate', t.mobileRotate)}
              {grouping ? (
                <FinishGroupButton
                  disabled={editingDisabled}
                  finish={() => act('finish-group')}
                />
              ) : (
                <button
                  type="button"
                  className="panel-button touch-primary"
                  aria-label={route ? t.mobileFinishRoute : undefined}
                  disabled={editingDisabled || !canConfirm}
                  onClick={() => act(route ? 'finish-route' : 'confirm')}
                >
                  {route ? t.mobileDone : t.mobilePlace}
                </button>
              )}
            </>
          )}
        </div>
      </div>
      {palette && (
        <TouchSheet title={t.tools} open onDismiss={() => setPalette(false)}>
          <Palette
            editor={editor}
            fixture={fixture}
            onPick={() => {
              editor.getState().selectAt(null);
              setPalette(false);
            }}
          />
        </TouchSheet>
      )}
      {inspecting && (
        <TouchSheet title={t.inspector} open onDismiss={dismiss}>
          <Inspector
            editor={editor}
            fixture={fixture}
            runner={runner}
            editingDisabled={editingDisabled}
            actions={actions}
          />
        </TouchSheet>
      )}
    </>
  );
}
