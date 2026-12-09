# FOX Companion map sync

## Upgrade from 0.21

Run [fox-map-alliances.sql](../supabase/fox-map-alliances.sql) in the FOX SQL editor. It replaces the private merge function and keeps its existing permissions and stored observations. Do not rerun the original installer. Deploy the matching Layout Planner before syncing other alliances. Older planners display every observation as FOX.

Tags are case-sensitive. A missing tag means FOX for compatibility with 0.21. A question mark means the alliance is unknown. A new reading at the same flag coordinates can correct its alliance. Companion Map Sync is reserved for the original owner.

## Share the website map

Apply [fox-map-sharing.sql](../supabase/fox-map-sharing.sql) in the FOX SQL editor before deploying the shared editor. Signed-in FOX accounts can view Actual map. Supabase checks the map owner or the existing R4 editor permission for every web save. The new endpoints use the existing snapshot. Existing plans remain in account storage.

If you placed buildings in the owner browser before sharing was enabled, open Actual map in that browser and choose **Load buildings from this browser**, then **Save changes**. Do this before a shared layout has been saved. Review any overlapping positions before saving.

## First installation

1. In the FOX Supabase dashboard, confirm that Adrian is the only administrator in `profiles`. The installer pins that account by UUID. It aborts if the count differs from one.
2. Retire the `wos-sync` and `wos-profile` Edge Functions in the dashboard. Remove their dedicated `WOS_API_KEY` secret and revoke the old provider key at its source. Keep unrelated secrets. Removing source files from Git does not stop deployed functions.
3. Run [fox-map.sql](../supabase/fox-map.sql) once in the SQL editor. It creates the private map and three RPCs, stops the old scheduled job and revokes client access to the old lookup quota function. Existing player data, profiles, Backpack records and plans stay intact.
4. Check that both old functions are gone. If pg_cron is installed, `select count(*) from cron.job where jobname='wos-sync'` should return zero. Check the Functions logs for any remaining import traffic.
5. Apply the upgrade above and use the matching site build and Android app. Verify that only the owner sees Map Sync. A second account should receive false from `fox_map_access`, null from `fox_map_snapshot` and an authorization error on writes. Test against a disposable database before release.

## Scan

Confirm the FOX HQ coordinates once, then close its card. Show the HQ and nearby labels on the first open map view. Tap the fox and wait for the ring to stop. Pan at the same zoom, keeping at least two previously scanned city names visible. Tap the fox once per view. After restarting, resume near two saved cities or the HQ.

Hold and release the fox to review the batch. Check unclear names, estimated coordinates and conflicting readings under **Review pending readings**. Move the map to expose labels hidden by menus. Use **Review & sync** and **Update layout** to send one batch. Skipped entries remain on the device. The single-card option is still available for corrections.

The HQ anchors the map. Positions are absolute game coordinates. A city covers 2×2 tiles, the HQ covers 3×3 and a flag covers one. A conflict rejects the entire batch. Correct the entry or explicitly remove the stale object. A partial scan leaves unobserved objects in place. Cities match by case-insensitive name, flags by position. Remove the old entry when a player changes name or a flag moves.

The Layout Planner opens **Actual map** when data is available and checks for changes every 15 seconds while visible. The map shows the last saved observations and corrections. It cannot detect moves between scans.

## Correct the actual map

In **Alliance → Layout planner → Actual map**, select a city or flag on the map or in the list. Drag it or enter the game coordinates. You can correct a player name, change an alliance tag, add missing positions and remove obsolete ones. Tags are case-sensitive. The single FOX HQ provides the reference point. Moving it changes its own coordinates while keeping other objects at their game coordinates.

Choose **Save changes** to share the corrections. A rename removes the old name and adds the new one in the same request. Moving a flag replaces its old coordinates. Supabase checks the revision while holding the map row lock, then the tracker reads the map back to verify the result. If a newer map arrives while editing, review it before trying again.

Reopen Map Sync in Companion to load the corrected landmarks. Check any older scans still queued on the device before sending them.

Actual map includes placement, locks, alliances, city numbering, globe, generation and import/export tools. **Save changes** shares the FOX HQ, cities, flags, Bear Traps, extra HQs, nodes, obstacles and settings. **Copy layout code** exports the objects for use in another browser. Imported or generated positions appear in the editor before saving.

## If the planner still shows only the HQ

Open **Actual map** and choose **Refresh map**. Compare the revision and counts with the receipt in Companion. The receipt counts the whole saved map, including earlier scans.

If the server rejects alliance tags, apply the upgrade above before retrying the full batch. Leave **Send FOX only** unchecked to include other alliances. Check the outgoing counts in **Review & sync**. Pending readings stay local until reviewed. Companion 0.24 keeps the draft if it cannot verify the saved positions, tags and removals. A failed verification can follow a successful write, so check the server map before retrying.

## Local checks

- Run `node tools/test-map-db.mjs` with PGlite installed or set `PGLITE_MODULE` to its module URL. This test creates a disposable in-memory database.
- Run `node tools/test-layout-map.cjs` with Playwright and the repository smoke tests at both widths.
