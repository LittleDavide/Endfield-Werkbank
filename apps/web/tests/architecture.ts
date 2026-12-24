import path from 'node:path';
import ts from 'typescript';
import tsconfig from '../../../tsconfig.json';
import viteConfig from '../../../vite.config';

/** Reads a repository file by its slash-separated path. */
type Read = (file: string) => string | undefined;

const sharedRules = [
  {
    // Also their declarations, which a type import can name by path.
    forbidden:
      /^((.*\/)?node_modules\/)?(@types\/)?(react|react-dom|pixi\.js|@pixi\/[^/]+)(\/|$)/,
    rule: 'Engine and editor stay free of React and PixiJS',
  },
  {
    // Its targets are patterns, so the whole feature is off limits.
    forbidden: /^import\.meta\.glob$/,
    rule: 'Engine and editor must not use import.meta.glob',
  },
];

const boundaries = [
  {
    area: 'packages/engine/',
    rules: [
      { forbidden: /^apps\//, rule: 'Engine must not import an app' },
      ...sharedRules,
    ],
  },
  {
    area: 'apps/web/editor/',
    rules: [
      {
        forbidden: /^apps\/web\/(ui|render)\//,
        rule: 'Editor must not import UI or rendering',
      },
      ...sharedRules,
    ],
  },
];

const { options } = ts.convertCompilerOptionsFromJson(
  tsconfig.compilerOptions,
  '/',
);

/** The module in `new Worker(new URL('…', …))`, which Vite bundles. */
function workerModuleOf(node: ts.Node) {
  const nameOf = (node: ts.Node) => (ts.isIdentifier(node) ? node.text : '');
  if (!ts.isNewExpression(node)) return;
  if (!/^(Shared)?Worker$/.test(nameOf(node.expression))) return;
  const url = node.arguments?.[0];
  if (!url || !ts.isNewExpression(url) || nameOf(url.expression) !== 'URL')
    return;
  const module = url.arguments?.[0];
  // A URL is relative to its module even without a leading `./`.
  if (module && ts.isStringLiteralLike(module))
    return module.text.replace(/^(?![./])/, './');
}

function specifiersOf(file: string, source: string) {
  const specifiers = new Set<string>();
  const visit = (node: ts.Node) => {
    const worker = workerModuleOf(node);
    if (worker) specifiers.add(worker);
    if (
      ts.isPropertyAccessExpression(node) &&
      ts.isMetaProperty(node.expression) &&
      node.name.text === 'glob'
    )
      specifiers.add('import.meta.glob');
    // The `react-jsx` transform turns JSX into an import of the React runtime.
    if (ts.isJsxOpeningLikeElement(node) || ts.isJsxFragment(node))
      specifiers.add('react/jsx-runtime');
    const specifier =
      ts.isImportDeclaration(node) || ts.isExportDeclaration(node)
        ? node.moduleSpecifier
        : ts.isCallExpression(node) &&
            node.expression.kind === ts.SyntaxKind.ImportKeyword
          ? node.arguments[0]
          : ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)
            ? node.argument.literal
            : ts.isExternalModuleReference(node)
              ? node.expression
              : undefined;
    if (specifier && ts.isStringLiteralLike(specifier))
      specifiers.add(specifier.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest));
  return specifiers;
}

/** Local imports become repository paths, packages keep their name. */
function targetOf(specifier: string, from: string, read: Read) {
  // Vite ignores a query like `?worker` and resolves `/` from its root.
  const request = specifier
    .replace(/\?.*/, '')
    .replace(/^\//, `/${viteConfig.root}/`);
  const readAbsolute = (file: string) => read(file.slice(1));
  const resolved = ts
    .resolveModuleName(request, `/${from}`, options, {
      fileExists: (file) => readAbsolute(file) !== undefined,
      readFile: readAbsolute,
    })
    .resolvedModule?.resolvedFileName.slice(1);
  // pnpm installs into the root and into each workspace.
  if (resolved && !/(^|\/)node_modules\//.test(resolved)) return resolved;
  // Stylesheets and other assets do not resolve but still cross boundaries.
  return /^[./]/.test(request)
    ? path.posix.resolve('/', path.posix.dirname(from), request).slice(1)
    : request;
}

/** Follows the imports of all engine and editor modules among `files`. */
export function findViolations(files: string[], read: Read) {
  return boundaries.flatMap(({ area, rules }) => {
    const chains = files
      .filter((file) => file.startsWith(area))
      .map((file) => [file]);
    // Listed files are checked in their own area, so chains stop there.
    const seen = new Set(files);
    const violations: string[] = [];
    // Also visits the chains appended below, which covers indirect imports.
    for (const chain of chains) {
      const from = chain.at(-1)!;
      for (const specifier of specifiersOf(from, read(from) ?? '')) {
        const target = targetOf(specifier, from, read);
        const broken = rules.find(({ forbidden }) => forbidden.test(target));
        if (broken)
          violations.push(`${[...chain, target].join(' -> ')}: ${broken.rule}`);
        else if (!seen.has(target)) {
          seen.add(target);
          chains.push([...chain, target]);
        }
      }
    }
    return violations;
  });
}
