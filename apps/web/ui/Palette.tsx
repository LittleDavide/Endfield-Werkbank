import { buildingName } from './localization/buildingName';
import { useLocale } from './localization/LocaleProvider';
import { useRef, useState, type KeyboardEvent } from 'react';
import { useStore } from 'zustand';
import {
  paletteCategories,
  type PlannerFixture,
} from '../../../packages/engine/data/schema';
import type { PlannerEditor } from '../editor/editor';
import { BuildingIcon } from './BuildingIcon';

const categoryIcons: Record<string, string> = {
  beltLogistics: 'M3 6h18v12H3z M8 12h8m-3-3 3 3-3 3',
  resourcePower: 'm13 2-8 12h6l-1 8 9-12h-6z',
  warehouse: 'M3 7h18v13H3z M3 7l3-4h12l3 4 M9 12h6',
  basicProduction: 'M4 4h16v16H4z M8 8h8v8H8z',
  advancedManufacturing: 'M3 13h7v8H3z M14 13h7v8h-7z M8 3h8v6H8z',
  pipeLogistics: 'M3 17h8V7h10 M3 14v6 M21 4v6',
  agriculture:
    'M12 21v-9 M12 14C5 14 3 10 3 5c6 0 9 4 9 9 M12 17c0-7 3-10 9-10 0 6-4 10-9 10',
};

const shortCategoryLabels: Record<string, string> = {
  resourcePower: 'Strom',
  basicProduction: 'Verarb.',
  pipeLogistics: 'Rohre',
  agriculture: 'Anbau',
};

const englishCategories: Record<string, readonly [string, string]> = {
  beltLogistics: ['Belt logistics', 'Belts'],
  resourcePower: ['Resources and power', 'Power'],
  warehouse: ['Warehouse', 'Warehouse'],
  basicProduction: ['Basic production', 'Process'],
  advancedManufacturing: ['Advanced manufacturing', 'Advanced'],
  pipeLogistics: ['Pipe logistics', 'Pipes'],
  agriculture: ['Agriculture', 'Farming'],
};

interface Props {
  fixture: PlannerFixture;
  editor: PlannerEditor;
  onPick?: () => void;
}

export function Palette({ fixture, editor, onPick }: Props) {
  const { language, t } = useLocale();
  const selected = useStore(editor, (state) => state.categoryId);
  const tool = useStore(editor, (state) => state.tool);
  const tabs = useRef<HTMLDivElement>(null);
  const categories = paletteCategories(fixture).map(({ id, label }) => {
    const english = language === 'en' ? englishCategories[id] : undefined;
    return {
      id,
      label: english?.[0] ?? label,
      short: english?.[1] ?? shortCategoryLabels[id] ?? label,
    };
  });
  const [collapsedCategory, setCollapsedCategory] = useState<string | null>(
    null,
  );
  const expanded = collapsedCategory !== selected;
  const activeLabel = categories.find(({ id }) => id === selected)?.label;
  const toggleLabel = expanded ? t.collapseTools : t.expandTools;

  function selectCategory(id: string) {
    setCollapsedCategory(null);
    editor.getState().selectCategory(id);
  }

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const count = categories.length;
    let next: number;
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        next = (index + 1) % count;
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        next = (index + count - 1) % count;
        break;
      case 'Home':
        next = 0;
        break;
      case 'End':
        next = count - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    const category = categories[next];
    if (category) {
      selectCategory(category.id);
      tabs.current?.querySelectorAll('button')[next]?.focus();
    }
  }

  return (
    <section className="palette" aria-label={t.tools}>
      <div className="palette-rail">
        <button
          type="button"
          className="palette-toggle"
          aria-label={toggleLabel}
          title={toggleLabel}
          aria-controls="palette-panel"
          aria-expanded={expanded}
          onClick={() => setCollapsedCategory(expanded ? selected : null)}
        >
          <span aria-hidden="true">{expanded ? '‹' : '›'}</span>
        </button>
        <div
          className="palette-tabs"
          role="tablist"
          aria-label={t.categories}
          ref={tabs}
        >
          {categories.map(({ id, label, short }, index) => (
            <button
              type="button"
              className="palette-tab"
              key={id}
              id={`palette-tab-${id}`}
              data-testid={`category-${id}`}
              role="tab"
              aria-label={label}
              title={`${label} (${index + 1})`}
              aria-keyshortcuts={String(index + 1)}
              aria-controls="palette-tools"
              aria-selected={id === selected}
              tabIndex={id === selected ? 0 : -1}
              onKeyDown={(event) => navigate(event, index)}
              onClick={() => selectCategory(id)}
            >
              <svg
                aria-hidden="true"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={categoryIcons[id] ?? 'M4 4h16v16H4z'} />
              </svg>
              <span>{short}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="palette-panel" id="palette-panel" hidden={!expanded}>
        <header className="palette-heading">
          <p>{activeLabel}</p>
          <h2>{t.tools}</h2>
        </header>
        <div
          className="palette-tools"
          id="palette-tools"
          role="tabpanel"
          aria-labelledby={`palette-tab-${selected}`}
        >
          {fixture.buildings
            .filter(
              (building) =>
                building.categoryId === selected && building.placeable,
            )
            .map((building) => (
              <button
                key={building.id}
                type="button"
                className="palette-tool"
                data-testid={`tool-${building.id}`}
                aria-pressed={tool?.typeId === building.id}
                aria-keyshortcuts={
                  building.transport === 'belt'
                    ? building.transportMedium === 'pipe'
                      ? 'U'
                      : 'B'
                    : undefined
                }
                onClick={() => {
                  editor.getState().selectTool(building.id);
                  onPick?.();
                }}
              >
                <BuildingIcon icon={building.icon} />
                <span>{buildingName(building, language)}</span>
              </button>
            ))}
        </div>
      </div>
    </section>
  );
}
