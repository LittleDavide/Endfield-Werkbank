import { createContext, useContext, useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { messages, readLanguage, saveLanguage } from './locale';
import type { Language } from './locale';

const LocaleContext = createContext<{
  language: Language;
  setLanguage: (value: Language) => void;
} | null>(null);

function getInitialLanguage(): Language {
  try {
    return readLanguage(window.localStorage);
  } catch {
    return 'de';
  }
}

export function LocaleProvider({ children }: { children: ReactNode }) {
  const [language, setLanguage] = useState(getInitialLanguage);

  useEffect(() => {
    document.documentElement.lang = language;
    try {
      saveLanguage(window.localStorage, language);
    } catch {
      // Accessing localStorage itself can be blocked by the browser.
    }
  }, [language]);

  return (
    <LocaleContext.Provider value={{ language, setLanguage }}>
      {children}
    </LocaleContext.Provider>
  );
}

export function useLocale() {
  const locale = useContext(LocaleContext);
  if (!locale) throw new Error('Missing LocaleProvider');
  return { ...locale, t: messages[locale.language] };
}
