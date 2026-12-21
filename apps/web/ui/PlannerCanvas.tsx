import { useEffect, useRef, useState } from 'react';
import type { PlannerFixture } from '../../../packages/engine/data/schema';
import type { Cell } from '../../../packages/engine/domain/geometry';
import type { PlannerEditor } from '../editor/editor';
import { createPlannerScene } from '../render/scene';
import type { SimulationRunner } from '../workers/runner';
import {
  attachCanvasControls,
  type TouchMode,
  type CanvasHint,
  type CanvasView,
  type ControllerRuleMarker,
} from './canvasControls';

import { TouchDock } from './TouchDock';
import { useLocale } from './localization/LocaleProvider';
import { sideLabelKeys } from './localization/locale';

const outletArrows = { N: '↑', E: '→', S: '↓', W: '←' } as const;

function sameControllerRule(
  previous: ControllerRuleMarker | null,
  next: ControllerRuleMarker | null,
) {
  return (
    previous === next ||
    (previous !== null &&
      next !== null &&
      previous.point.x === next.point.x &&
      previous.point.y === next.point.y &&
      previous.side === next.side &&
      previous.medium === next.medium &&
      previous.label === next.label &&
      previous.labelOnLeft === next.labelOnLeft)
  );
}

interface Props {
  mobile: boolean;
  editingDisabled: boolean;
  fixture: PlannerFixture;
  editor: PlannerEditor;
  runner: SimulationRunner;
  canEdit: () => boolean;
  onCursorCell: (cell: Cell | null) => void;
  views: Map<string, CanvasView>;
  viewId: string;
}

export function PlannerCanvas({
  mobile,
  editingDisabled,
  fixture,
  editor,
  runner,
  onCursorCell,
  canEdit,
  views,
  viewId,
}: Props) {
  const { language, t } = useLocale();
  const currentLanguage = useRef(language);
  const controls = useRef<ReturnType<typeof attachCanvasControls> | null>(null);
  const [mode, setMode] = useState<TouchMode>('idle');
  const [canConfirm, setCanConfirm] = useState(false);
  const [inspecting, setInspecting] = useState(false);
  useEffect(() => {
    currentLanguage.current = language;
    controls.current?.setLanguage(language);
  }, [language]);

  const hostRef = useRef<HTMLDivElement>(null);
  const [gridFailed, setGridFailed] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [hint, setHint] = useState<CanvasHint | null>(null);

  const [transportSectionSummary, setTransportSectionSummary] = useState<
    string | null
  >(null);
  const [controllerRule, setControllerRule] =
    useState<ControllerRuleMarker | null>(null);

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const controller = new AbortController();
    const { signal } = controller;
    void createPlannerScene(host, fixture, signal)
      .then((scene) => {
        if (!scene || signal.aborted) return;
        controls.current = attachCanvasControls(
          host,
          scene,
          fixture,
          editor,
          runner,
          ({
            cell,
            hint,
            notice,
            controllerRule,
            transportSectionSummary,
            mode,
            canConfirm,
          }) => {
            setMode(mode);
            setCanConfirm(canConfirm);
            onCursorCell(cell);
            setHint((previous) =>
              previous?.message === hint?.message &&
              previous?.kind === hint?.kind &&
              previous?.point.x === hint?.point.x &&
              previous?.point.y === hint?.point.y
                ? previous
                : hint,
            );
            setNotice(notice);
            setTransportSectionSummary(transportSectionSummary);
            setControllerRule((previous) =>
              sameControllerRule(previous, controllerRule)
                ? previous
                : controllerRule,
            );
          },
          signal,
          canEdit,
          views.get(viewId),
          (view) => views.set(viewId, view),
          currentLanguage.current,
          mobile ? () => setInspecting(true) : undefined,
        );
      })
      .catch((error: unknown) => {
        if (!signal.aborted) {
          console.error(error);
          setGridFailed(true);
        }
      });
    return () => {
      controls.current = null;
      controller.abort();
    };
  }, [fixture, editor, runner, onCursorCell, canEdit, views, viewId, mobile]);

  return (
    <div className="stage">
      <div
        className="canvas-host"
        ref={hostRef}
        tabIndex={0}
        aria-label={t.canvasControls}
      >
        {transportSectionSummary && (
          <p
            className="transport-section-summary"
            data-testid="transport-section-summary"
            role="status"
          >
            {transportSectionSummary}
          </p>
        )}
        {controllerRule && (
          <div
            className="controller-rule"
            data-testid="controller-rule"
            data-medium={controllerRule.medium}
            data-label-side={controllerRule.labelOnLeft ? 'left' : 'right'}
            style={{
              left: controllerRule.point.x,
              top: controllerRule.point.y,
            }}
          >
            <span
              className="controller-rule-arrow"
              role="img"
              aria-label={`${controllerRule.medium === 'pipe' ? t.pipeOutlet : t.beltOutlet} ${t[sideLabelKeys[controllerRule.side]]}`}
            >
              {outletArrows[controllerRule.side]}
            </span>
            <span className="controller-rule-label">
              {controllerRule.label}
            </span>
          </div>
        )}
        {hint && (
          <p
            className="placement-hint"
            data-kind={hint.kind}
            data-testid={hint.kind ? `${hint.kind}-hint` : 'placement-hint'}
            style={{
              left: `max(0px, min(calc(${hint.point.x}px + var(--space-3)), calc(100% - var(--hint-width))))`,
              top: `max(0px, min(calc(${hint.point.y}px + var(--space-3)), calc(100% - var(--hint-height))))`,
            }}
          >
            {hint.message}
          </p>
        )}
      </div>
      <div className="selection-notice" role="status">
        {notice && <span>{notice}</span>}
      </div>
      {gridFailed && (
        <p className="stage-error" role="alert">
          {t.canvasFailed}
        </p>
      )}
      {mobile && (
        <TouchDock
          editor={editor}
          runner={runner}
          fixture={fixture}
          editingDisabled={editingDisabled}
          mode={mode}
          canConfirm={canConfirm}
          act={(action) => controls.current?.act(action) ?? false}
          inspecting={inspecting}
          setInspecting={setInspecting}
        />
      )}
    </div>
  );
}
