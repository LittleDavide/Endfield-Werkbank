import { useEffect, useState } from 'react';
import type { PlannerEditor } from '../editor/editor';
import { useLocale } from './localization/LocaleProvider';

export function StressControls({
  editor,
  disabled,
}: {
  editor: PlannerEditor;
  disabled: boolean;
}) {
  const { t } = useLocale();
  const [fps, setFps] = useState<number | null>(null);

  useEffect(() => {
    let frame = 0;
    let count = 0;
    let start = performance.now();
    function measure(time: number) {
      count += 1;
      const elapsed = time - start;
      if (elapsed >= 1000) {
        setFps(Math.round((count * 1000) / elapsed));
        start = time;
        count = 0;
      }
      frame = window.requestAnimationFrame(measure);
    }
    frame = window.requestAnimationFrame(measure);
    return () => window.cancelAnimationFrame(frame);
  }, []);

  return (
    <span className="stress-controls">
      <button
        type="button"
        className="panel-button"
        disabled={disabled}
        onClick={() => editor.getState().execute({ kind: 'fill-stress' })}
      >
        {t.appStressFill}
      </button>
      <span data-testid="planner-fps">{fps ?? '–'} fps</span>
    </span>
  );
}
