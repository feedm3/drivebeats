import { readFileSync } from "node:fs";

// Emit one reviewable transaction. Never read credentials or connect to a DB.
// Skip obsolete renames, limits, cloud tags, remote MCP and production cutovers.
const migrations = [
  "0001_cloud_library.sql",
  "0002_cloud_library_constraints.sql",
  "0004_add_users_last_visited_at.sql",
  "0010_google_oauth_grants.sql",
  "0011_drive_appdata_control.sql",
  "0012_appdata_upload_recovery.sql",
  "0013_appdata_abandonment_reset.sql",
];

const schema = migrations.map((file) =>
  readFileSync(new URL(`./migrations/${file}`, import.meta.url), "utf8"),
);

process.stdout.write(`-- DriveBeats installation for a new, empty database only.
BEGIN;
SET LOCAL search_path = public, pg_temp;
DO $$
BEGIN
  IF EXISTS (SELECT FROM pg_class WHERE relnamespace = 'public'::regnamespace)
     OR EXISTS (SELECT FROM pg_proc WHERE pronamespace = 'public'::regnamespace)
     OR EXISTS (SELECT FROM pg_type WHERE typnamespace = 'public'::regnamespace)
  THEN
    RAISE EXCEPTION 'DriveBeats installation requires an empty public schema';
  END IF;
END $$;

${schema.join("\n")}

-- The historical triggers require these empty tables during setup only.
-- A new installation has no legacy collections to import.
INSERT INTO appdata_rollout (implemented_at, cleanup_due_at, legacy_retired)
VALUES (now() - interval '720 hours', now(), TRUE);
DROP TABLE playlist_tracks, playlists, favorite_tracks RESTRICT;
DROP FUNCTION fence_legacy_appdata_writes() RESTRICT;
COMMIT;
`);
