const packages = import.meta.glob('../../data/packs/*.json', {
  eager: true,
  import: 'default',
});
export const bundled = Object.keys(packages)
  .sort()
  .map((path) => packages[path]);
