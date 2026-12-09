import { useRef } from 'react';
import type { BuildingDefinition } from '../data/schema';
import { BuildingIcon } from './BuildingIcon';

export function WorkbenchNavigation({
  machine,
}: {
  machine?: BuildingDefinition;
}) {
  const overview = useRef<HTMLDialogElement>(null);
  return (
    <nav className="workbench-nav" aria-label="Werkbank">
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
        Module
      </button>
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
          <h2 id="modules-title">Modulübersicht</h2>
          <div className="module-grid">
            <button
              className="factory-module"
              type="button"
              onClick={() => overview.current?.close()}
            >
              <span className="module-description">
                <strong>Factory Planner</strong>
                <span>Fabriklayouts, Rezepte und Materialwege planen.</span>
                <span className="module-launch">Planner öffnen →</span>
              </span>
              <span className="module-blueprint" aria-hidden="true">
                {machine && <BuildingIcon icon={machine.icon} />}
              </span>
            </button>
            {['Character Builds', 'Wissensdatenbank'].map((name) => (
              <section className="future-module" key={name}>
                <small>Vorgesehen</small>
                <h3>{name}</h3>
              </section>
            ))}
          </div>
        </div>
      </dialog>
    </nav>
  );
}
