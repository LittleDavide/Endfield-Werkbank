import { useEffect, useRef } from 'react';

const shortcuts = [
  [
    'Linksziehen auf freier Fläche / Mausrad gedrückt / Leertaste + Linksziehen',
    'Ansicht verschieben',
  ],
  ['Mausrad / F', 'Zoomen / Baufläche einpassen'],
  ['Klick / Shift + Klick', 'Auswählen / Auswahl erweitern'],
  ['Shift + Linksziehen auf freier Fläche', 'Rechteckauswahl'],
  ['Linksziehen auf Gebäude / M', 'Auswahl verschieben'],
  ['Entf', 'Auswahl löschen'],
  ['Strg + C / Strg + V', 'Kopieren / Einfügen'],
  [
    'R / Shift + R',
    'Vorschau, ausgewählte Gebäude und Gruppen im / gegen den Uhrzeigersinn drehen',
  ],
  ['Strg + Z / Strg + Y', 'Rückgängig / Wiederholen'],
  ['Ziffern / B', 'Palettenkategorie wählen / Band ziehen'],
  ['U', 'Rohr ziehen (wenn verfügbar)'],
  ['P', 'Stromabdeckung ein- oder ausblenden'],
  ['Esc', 'Vorgang abbrechen oder Auswahl aufheben'],
  ['?', 'Tastenübersicht öffnen oder schließen'],
];

export function ShortcutHelp() {
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.key !== '?' ||
        event.repeat ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      if (
        event.target instanceof HTMLElement &&
        event.target.closest('input, textarea, select, [contenteditable]')
      )
        return;
      const panel = dialog.current;
      if (!panel) return;
      event.preventDefault();
      if (panel.open) panel.close();
      else panel.showModal();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
      <button
        type="button"
        className="panel-button"
        aria-label="Tastenübersicht"
        aria-haspopup="dialog"
        aria-keyshortcuts="?"
        onClick={() => dialog.current?.showModal()}
      >
        ?
      </button>
      <dialog
        className="shortcut-help"
        ref={dialog}
        aria-labelledby="shortcut-title"
      >
        <header className="panel-header">
          <h2 id="shortcut-title">Tastenübersicht</h2>
          <form method="dialog">
            <button
              type="submit"
              className="panel-button"
              aria-label="Schließen"
            >
              ×
            </button>
          </form>
        </header>
        <dl>
          {shortcuts.map(([keys, action]) => (
            <div key={keys}>
              <dt>{action}</dt>
              <dd>
                <kbd>{keys}</kbd>
              </dd>
            </div>
          ))}
        </dl>
      </dialog>
    </>
  );
}
