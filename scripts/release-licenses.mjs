import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';

const root = process.cwd();
const seen = new Set();
const notices = [];
const readJson = (file) => JSON.parse(readFileSync(file, 'utf8'));

function collect(name, from, optional = false) {
  let folder;
  for (let current = from; ; current = dirname(current)) {
    const candidate = join(current, 'node_modules', name);
    if (existsSync(join(candidate, 'package.json'))) {
      folder = realpathSync(candidate);
      break;
    }
    if (current === root || dirname(current) === current) {
      if (optional) return;
      throw new Error(`Missing installed release dependency: ${name}`);
    }
  }
  if (seen.has(folder)) return;
  seen.add(folder);
  const pkg = readJson(join(folder, 'package.json'));
  const files = readdirSync(folder)
    .filter((file) => /^(licen[cs]e|copying|notice)(?:[.-].*)?$/i.test(file))
    .sort();
  if (!files.some((file) => /^(licen[cs]e|copying)/i.test(file)))
    throw new Error(`Missing licence file for ${pkg.name}@${pkg.version}`);
  const title = `${pkg.name}@${pkg.version} (${pkg.license ?? 'see text'})`;
  notices.push(
    `===== ${title} =====\n\n` +
      files
        .map(
          (file) =>
            `${file}\n\n${readFileSync(join(folder, file), 'utf8').trim()}`,
        )
        .join('\n\n'),
  );
  for (const dependency of Object.keys(pkg.dependencies ?? {})) {
    if (!Object.hasOwn(pkg.optionalDependencies ?? {}, dependency))
      collect(dependency, folder);
  }
  for (const dependency of Object.keys(pkg.optionalDependencies ?? {}))
    collect(dependency, folder, true);
}

// A workspace of this repository is covered by LICENSE, its packages are not.
function collectWorkspace(folder) {
  const { dependencies = {} } = readJson(join(folder, 'package.json'));
  for (const [name, range] of Object.entries(dependencies)) {
    if (range.startsWith('workspace:'))
      collectWorkspace(realpathSync(join(folder, 'node_modules', name)));
    else collect(name, folder);
  }
}

// The release archive holds the web app only.
collectWorkspace(join(root, 'apps', 'web'));

process.stdout.write(
  `Licences for installed application dependencies\n\n${notices.sort().join('\n\n')}\n`,
);
