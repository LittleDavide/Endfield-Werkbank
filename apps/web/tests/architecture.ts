import path from 'node:path';
import ts from 'typescript';
import tsconfig from '../../../tsconfig.json';
import viteConfig from '../../../vite.config';
import engineManifest from '../../../packages/engine/package.json';
import apiManifest from '../../api/package.json';
import webManifest from '../package.json';

/** Reads a repository file by its slash-separated path. */
type Read = (file: string) => string | undefined;

/** The packages of pnpm-workspace.yaml, which can be imported by name. */
export const workspaces: {
  directory: string;
  manifest: { name: string; exports?: Record<string, string> };
}[] = [
  { directory: 'apps/api', manifest: apiManifest },
  { directory: 'apps/web', manifest: webManifest },
  { directory: 'packages/engine', manifest: engineManifest },
];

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
      { forbidden: /^apps(\/|$)/, rule: 'Engine must not import an app' },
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

/** The file behind an exported subpath, with at most one `*` per key. */
function exportOf(exports: Record<string, string>, subpath: string) {
  for (const [key, target] of Object.entries(exports)) {
    if (key === subpath) return target;
    const [start, end] = key.split('*');
    if (
      end !== undefined &&
      subpath.startsWith(start!) &&
      subpath.endsWith(end)
    )
      return target.replace(
        '*',
        subpath.slice(start!.length, subpath.length - end.length),
      );
  }
}

/**
 * The repository path of an import by package name, or of the link to that
 * package which pnpm puts into the `node_modules` of a dependent workspace.
 */
function workspacePathOf(request: string) {
  const [, linked, name, rest = ''] =
    request.match(/^(.*node_modules\/)?(@[^/]+\/[^/]+)(?:\/(.*))?$/) ?? [];
  const found = workspaces.find(({ manifest }) => manifest.name === name);
  if (!found) return;
  // The link is a path into the package, so its `exports` do not apply.
  const exported =
    !linked && found.manifest.exports
      ? exportOf(found.manifest.exports, `./${rest}`)
      : undefined;
  return path.posix.join(found.directory, exported ?? rest);
}

/** Local and workspace imports become repository paths, others keep theirs. */
function targetOf(specifier: string, from: string, read: Read) {
  // Vite ignores a query like `?worker` and resolves `/` from its root.
  const request = specifier
    .replace(/\?.*/, '')
    .replace(/^\//, `/${viteConfig.root}/`);
  const local = /^[./]/.test(request)
    ? path.posix.resolve('/', path.posix.dirname(from), request).slice(1)
    : undefined;
  const workspacePath = workspacePathOf(local ?? request);
  const readAbsolute = (file: string) => read(file.slice(1));
  const resolved = ts
    .resolveModuleName(
      workspacePath ? `/${workspacePath}` : request,
      `/${from}`,
      options,
      {
        fileExists: (file) => readAbsolute(file) !== undefined,
        readFile: readAbsolute,
      },
    )
    .resolvedModule?.resolvedFileName.slice(1);
  // pnpm installs into the root and into each workspace.
  if (resolved && !/(^|\/)node_modules\//.test(resolved)) return resolved;
  // Stylesheets and other assets do not resolve but still cross boundaries.
  return workspacePath ?? local ?? request;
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
