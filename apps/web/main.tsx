import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/barlow-semi-condensed/600.css';
import '@fontsource/inter/400.css';
import '@fontsource/inter/500.css';
import '@fontsource/inter/600.css';
import '@fontsource/jetbrains-mono/400.css';
import { createIndexedDbPlanStore } from './storage/indexedDbPlanStore';
import { applyTheme } from './theme/tokens';
import { App } from './ui/App';
import { LocaleProvider } from './ui/localization/LocaleProvider';
import './ui/app.css';

applyTheme(document.documentElement);
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <LocaleProvider>
      <App planStore={createIndexedDbPlanStore()} />
    </LocaleProvider>
  </StrictMode>,
);
