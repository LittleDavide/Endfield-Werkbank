import { invoke } from './client';

if (
  process.argv.length === 2 &&
  (await invoke(process.env).catch(() => false))
) {
  console.log('Catalog import accepted. Verify both immutable snapshots.');
} else {
  console.error(
    'Import not confirmed. Check the active release before retrying.',
  );
  process.exitCode = 1;
}
