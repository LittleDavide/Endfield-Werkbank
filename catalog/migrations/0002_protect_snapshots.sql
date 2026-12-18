-- Rollback moves catalog_current. A published URL must retain its bytes.
CREATE TRIGGER prevent_snapshot_update BEFORE UPDATE ON release_pack
BEGIN
  SELECT RAISE(ABORT, 'Immutable snapshot');
END;

CREATE TRIGGER prevent_snapshot_delete BEFORE DELETE ON release_pack
BEGIN
  SELECT RAISE(ABORT, 'Immutable snapshot');
END;

CREATE TRIGGER prevent_manifest_update BEFORE UPDATE ON catalog_release
BEGIN
  SELECT RAISE(ABORT, 'Immutable manifest');
END;

CREATE TRIGGER prevent_manifest_delete BEFORE DELETE ON catalog_release
BEGIN
  SELECT RAISE(ABORT, 'Immutable manifest');
END;
