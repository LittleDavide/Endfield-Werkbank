import { expect, it } from 'vitest';
import { isCosmeticChange } from './ci-cosmetic.mjs';

const ui = 'apps/web/ui/Inspector.tsx';
const original =
  'const view = <button onClick={save} title="Hilfe">Speichern</button>;';

it.each([
  ['changes visible JSX text', original.replace('Speichern', 'Sichern'), true],
  [
    'changes a static display attribute',
    original.replace('Hilfe', 'Info'),
    true,
  ],
  [
    'rejects an event handler change',
    original.replace('{save}', '{remove}'),
    false,
  ],
  ['rejects a changed element', original.replaceAll('button', 'div'), false],
  [
    'rejects expression interpolation',
    original.replace('Speichern', '{label}'),
    false,
  ],
  [
    'rejects a logic change beside copy',
    original.replace('Speichern', 'Sichern') + ' save();',
    false,
  ],
  ['rejects invalid JSX', original.replace('</button>', '</span>'), false],
])('%s in UI files', (_title, changed, expected) => {
  expect(isCosmeticChange(ui, original, changed)).toBe(expected);
});

it('only permits stylesheet and eligible UI files', () => {
  expect(isCosmeticChange('apps/web/ui/app.css', '', 'body { color: red }')).toBe(
    true,
  );
  for (const path of [
    'apps/web/ui/FactoryCalculator.tsx',
    'apps/web/ui/PlanMenu.tsx',
    'packages/engine/sim/calculator.ts',
    'packages/engine/data/plan.ts',
    '.github/workflows/ci.yml',
    'package.json',
  ])
    expect(
      isCosmeticChange(
        path,
        original,
        original.replace('Speichern', 'Sichern'),
      ),
    ).toBe(false);
});

it('does not treat implicit form values or component props as copy', () => {
  expect(
    isCosmeticChange(
      ui,
      'const v = <option>A</option>;',
      'const v = <option>B</option>;',
    ),
  ).toBe(false);
  expect(
    isCosmeticChange(
      ui,
      'const v = <Widget title="A" />;',
      'const v = <Widget title="B" />;',
    ),
  ).toBe(false);
  expect(
    isCosmeticChange(
      ui,
      '<input placeholder="A" />;',
      '<input placeholder="B" />;',
    ),
  ).toBe(true);
});
