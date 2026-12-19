import { invoke } from './client';

if (
  process.argv.length === 2 &&
  (await invoke(process.env).catch(() => false))
) {
  console.log(
    'Catalog operation accepted. Verify the result and both snapshots.',
  );
} else {
  console.error(
    'Operation not confirmed. Check the active release before retrying.',
  );
  process.exitCode = 1;
}
