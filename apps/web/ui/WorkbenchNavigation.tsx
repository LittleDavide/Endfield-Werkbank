import { useRef } from 'react';
import type { BuildingDefinition } from '../../../packages/engine/data/schema';
import { BuildingIcon } from './BuildingIcon';
import { useLocale } from './localization/LocaleProvider';

export function WorkbenchNavigation({
  machine,
}: {
  machine?: BuildingDefinition;
}) {
  const { language, setLanguage, t } = useLocale();
  const overview = useRef<HTMLDialogElement>(null);
  return (
    <nav className="workbench-nav" aria-label={t.workbench}>
      <strong className="workbench-brand">
        <i aria-hidden="true" />
        Endfield Werkbank
      </strong>
      <button
        type="button"
        className="module-trigger"
        aria-haspopup="dialog"
        onClick={() => overview.current?.showModal()}
      >
        {t.modules}
      </button>
      <select
        className="workbench-language"
        aria-label={t.language}
        data-testid="language-select"
        value={language}
        onChange={(event) =>
          setLanguage(event.currentTarget.value === 'en' ? 'en' : 'de')
        }
      >
        <option value="de" lang="de">
          Deutsch
        </option>
        <option value="en" lang="en">
          English
        </option>
      </select>
      <dialog
        ref={overview}
        className="module-overview"
        aria-labelledby="modules-title"
        onKeyDown={(event) => event.stopPropagation()}
      >
        <header className="workbench-nav">
          <strong className="workbench-brand">
            <i aria-hidden="true" />
            Endfield Werkbank
          </strong>
        </header>
        <div className="module-content">
          <h2 id="modules-title">{t.moduleOverview}</h2>
          <div className="module-grid">
            <button
              className="factory-module"
              type="button"
              onClick={() => overview.current?.close()}
            >
              <span className="module-description">
                <strong>Factory Planner</strong>
                <span>{t.plannerDescription}</span>
                <span className="module-launch">{t.openPlanner} →</span>
              </span>
              <span className="module-blueprint" aria-hidden="true">
                {machine && <BuildingIcon icon={machine.icon} />}
              </span>
            </button>
            {[t.characterBuilds, t.knowledgeBase].map((name) => (
              <section className="future-module" key={name}>
                <small>{t.planned}</small>
                <h3>{name}</h3>
              </section>
            ))}
          </div>
        </div>
      </dialog>
    </nav>
  );
}
