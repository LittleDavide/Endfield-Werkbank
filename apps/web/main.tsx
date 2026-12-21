import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import { createSharedPlanStore } from './storage/sharedPlanStore';
import { createIndexedDbPlanStore } from './storage/indexedDbPlanStore';
import { applyTheme } from './theme/tokens';
import { App } from './ui/App';
import { LocaleProvider, useLocale } from './ui/localization/LocaleProvider';
import './ui/app.css';
import './ui/inspector-utilities.css';

import { readCatalog } from '../../packages/engine/data/catalog';
import { fromPackSites } from '../../packages/engine/data/fromPack';

applyTheme(document.documentElement);
const root = createRoot(document.getElementById('root')!);

async function loadRegions() {
  if (import.meta.env.MODE === 'catalog' || import.meta.env.MODE === 'hosted') {
    const data = await readCatalog();
    return [
      fromPackSites(JSON.parse(data['tal-iv'])),
      fromPackSites(JSON.parse(data.wuling)),
    ];
  }
  const { bundled } = await import('./bundled');
  return bundled.map((pack) => fromPackSites(pack));
}

function CatalogStatus({ failed = false }: { failed?: boolean }) {
  const { t } = useLocale();
  return (
    <main className="catalog-status">
      <p role={failed ? 'alert' : 'status'}>
        {failed ? t.catalogFailed : t.catalogLoading}
      </p>
      {failed && (
        <button className="panel-button" onClick={() => void start()}>
          {t.catalogRetry}
        </button>
      )}
    </main>
  );
}

async function start() {
  root.render(
    <LocaleProvider>
      <CatalogStatus />
    </LocaleProvider>,
  );
  let regionModels;
  try {
    regionModels = await loadRegions();
  } catch {
    root.render(
      <LocaleProvider>
        <CatalogStatus failed />
      </LocaleProvider>,
    );
    return;
  }
  // Don't even open plan storage until both regions are verified together.
  root.render(
    <StrictMode>
      <LocaleProvider>
        <App
          regionModels={regionModels}
          planStore={
            import.meta.env.MODE === 'hosted'
              ? createSharedPlanStore()
              : createIndexedDbPlanStore()
          }
        />
      </LocaleProvider>
    </StrictMode>,
  );
}

void start();
