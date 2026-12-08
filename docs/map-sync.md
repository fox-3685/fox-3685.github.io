# FOX Companion map sync

## Activate once

1. In the FOX Supabase dashboard, confirm that Adrian is the only administrator in `profiles`. The installer pins that account by UUID. It aborts if the count differs from one.
2. Retire the `wos-sync` and `wos-profile` Edge Functions in the dashboard. Remove their dedicated `WOS_API_KEY` secret and revoke the old provider key at its source. Keep unrelated secrets. Removing source files from Git does not stop deployed functions.
3. Run [fox-map.sql](../supabase/fox-map.sql) once in the SQL editor. It creates the private map and three RPCs, stops the old scheduled job and revokes client access to the old lookup quota function. Existing player data, profiles, Backpack records and plans stay intact.
4. Check that both old functions are gone. If pg_cron is installed, `select count(*) from cron.job where jobname='wos-sync'` should return zero. Check the Functions logs for any remaining import traffic.
5. Use the matching site build and Android app. Verify that only the owner sees Map Sync. A second account should receive false from `fox_map_access`, null from `fox_map_snapshot` and an authorization error on writes. Test against a disposable database before release.

## Scan

Select the FOX Tundra HQ in the game and capture its information card. Check the coordinates. Repeat for each selected city and banner. Review names, object types and coordinates before sending the batch. Stylized characters may need correction.

The HQ anchors the map. Positions are absolute game coordinates. A city covers 2×2 tiles, the HQ covers 3×3 and a flag covers one. A conflict rejects the entire batch. Correct the entry or explicitly remove the stale object. A partial scan leaves unobserved objects in place. Cities match by case-insensitive name, flags by position. Remove the old entry when a player changes name or a flag moves.

The owner's Layout Planner opens **Actual map** when data is available and checks for changes every 15 seconds while visible. **Planned layout** stays editable and keeps its own saved data. The map shows the last confirmed observations. It cannot detect moves between scans.

## Local checks

- Run `node tools/test-map-db.mjs` with PGlite installed or set `PGLITE_MODULE` to its module URL. This test creates a disposable in-memory database.
- Run `node tools/test-layout-map.cjs` with Playwright and the repository smoke tests at both widths.
