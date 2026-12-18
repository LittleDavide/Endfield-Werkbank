import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';

const uiComponent = /^apps\/web\/ui\/[A-Za-z][A-Za-z0-9]*\.tsx$/;
const fullSuite = new Set([
  'apps/web/ui/App.tsx',
  'apps/web/ui/FactoryCalculator.tsx',
  'apps/web/ui/PlanMenu.tsx',
  'apps/web/ui/PlannerCanvas.tsx',
]);
const displayAttributes = new Set([
  'alt',
  'aria-description',
  'aria-label',
  'placeholder',
  'title',
]);
const displayTags = new Set([
  'a',
  'button',
  'dd',
  'div',
  'dt',
  'em',
  'label',
  'li',
  'p',
  'small',
  'span',
  'strong',
  'summary',
  'td',
  'th',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
]);

function withoutDisplayText(path, content) {
  const source = ts.createSourceFile(
    path,
    content,
    ts.ScriptTarget.Latest,
    true,
  );
  if (source.parseDiagnostics.length) return undefined;
  const ranges = [];
  const visit = (node) => {
    if (
      ts.isJsxText(node) &&
      ts.isJsxElement(node.parent) &&
      displayTags.has(node.parent.openingElement.tagName.getText(source)) &&
      node.getFullText(source).trim()
    ) {
      ranges.push([node.pos, node.end]);
    } else if (
      ts.isJsxAttribute(node) &&
      /^[a-z][a-z0-9]*$/.test(node.parent.parent.tagName.getText(source)) &&
      displayAttributes.has(node.name.getText(source)) &&
      node.initializer &&
      ts.isStringLiteral(node.initializer)
    ) {
      ranges.push([node.initializer.getStart(source), node.initializer.end]);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  // Retain the exact source outside static display text, including expressions.
  for (const [start, end] of ranges.reverse())
    content = content.slice(0, start) + '\0' + content.slice(end);
  return content;
}

export function isCosmeticChange(path, before, after) {
  if (path === 'apps/web/ui/app.css') return true;
  if (!uiComponent.test(path) || fullSuite.has(path)) return false;
  const normalized = withoutDisplayText(path, before);
  return (
    normalized !== undefined && normalized === withoutDisplayText(path, after)
  );
}

export function isCosmeticDiff(base) {
  if (!/^[0-9a-f]{40}$/.test(base)) return false;
  const git = (...args) =>
    execFileSync('git', args, {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  try {
    const entries = git(
      'diff',
      '--raw',
      '--no-renames',
      '-z',
      base,
      'HEAD',
      '--',
    ).split('\0');
    if (entries.pop() !== '' || !entries.length || entries.length % 2)
      return false;
    for (let i = 0; i < entries.length; i += 2) {
      const [metadata, path] = [entries[i], entries[i + 1]];
      if (!/^:100644 100644 [0-9a-f]+ [0-9a-f]+ M$/.test(metadata))
        return false;
      if (
        path !== 'apps/web/ui/app.css' &&
        (!uiComponent.test(path) || fullSuite.has(path))
      )
        return false;
      if (
        !isCosmeticChange(
          path,
          git('show', base + ':' + path),
          git('show', 'HEAD:' + path),
        )
      )
        return false;
    }
    return true;
  } catch {
    return false;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href &&
  !isCosmeticDiff(process.argv[2] ?? '')
)
  process.exitCode = 1;
