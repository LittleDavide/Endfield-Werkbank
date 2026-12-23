import path from 'node:path';
import ts from 'typescript';
import tsconfig from '../../../tsconfig.json';

/** Reads a repository file by its slash-separated path. */
type Read = (file: string) => string | undefined;

const framework = {
  forbidden: /^(node_modules\/)?(react|react-dom|pixi\.js|@pixi\/[^/]+)(\/|$)/,
  rule: 'Engine and editor stay free of React and PixiJS',
};

const boundaries = [
  {
    area: 'packages/engine/',
    rules: [
      { forbidden: /^apps\//, rule: 'Engine must not import an app' },
      framework,
    ],
  },
  {
    area: 'apps/web/editor/',
    rules: [
      {
        forbidden: /^apps\/web\/(ui|render)\//,
        rule: 'Editor must not import UI or rendering',
      },
      framework,
    ],
  },
];

const { options } = ts.convertCompilerOptionsFromJson(
  tsconfig.compilerOptions,
  '/',
);

function specifiersOf(file: string, source: string) {
  const specifiers: string[] = [];
  const visit = (node: ts.Node) => {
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
      specifiers.push(specifier.text);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, source, ts.ScriptTarget.Latest));
  return specifiers;
}

/** Local imports become repository paths, packages keep their name. */
function targetOf(specifier: string, from: string, read: Read) {
  const readAbsolute = (file: string) => read(file.slice(1));
  const resolved = ts
    .resolveModuleName(specifier, `/${from}`, options, {
      fileExists: (file) => readAbsolute(file) !== undefined,
      readFile: readAbsolute,
    })
    .resolvedModule?.resolvedFileName.slice(1);
  if (resolved && !resolved.startsWith('node_modules/')) return resolved;
  // Stylesheets and `?worker` imports do not resolve but still cross boundaries.
  return specifier.startsWith('.')
    ? path.posix.join(path.posix.dirname(from), specifier.replace(/\?.*/, ''))
    : specifier;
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
