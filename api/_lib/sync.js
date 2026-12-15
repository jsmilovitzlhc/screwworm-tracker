// The APHIS -> Neon sync, shared by the 4-hourly cron and scripts/sync-aphis.mjs.
//
// It lives here rather than inside the cron handler so a manual catch-up runs byte-identical
// logic to the scheduled job. Re-implementing the sync in a dated one-off script is how the
// tracker accumulated sixty of them, each with its own subtly different idea of a "case".
import { readFileSync } from 'fs';
import { fetchAphisCases, diffCases } from './aphis.js';
import { WITHDRAWN } from './case-status.js';

const COUNTIES = JSON.parse(readFileSync(new URL('./us-counties.json', import.meta.url), 'utf-8'));
const SOURCE_URL = 'https://www.aphis.usda.gov/animals/animal-health/livestock-and-poultry-disease/stop-screwworm/current-status/confirmed';

export function getCoords(county, state) {
  const name = county.normalize('NFKD').replace(/[^a-zA-Z]/g, '').toLowerCase();
  const base = COUNTIES[`${state}|${name}`];
  if (!base) return null;
  // Small offset so cases in one county don't stack on one pin.
  const jitter = () => (Math.random() - 0.5) * 0.06;
  return { lat: base[0] + jitter(), lng: base[1] + jitter() };
}

export async function syncFromAphis(sql) {
  const aphisRows = await fetchAphisCases();
  const dbRows = await sql`select id, date::text as date, status, aphis_id, county, state, species from screwworm_cases`;

  // A short or empty pull means the dashboard changed shape, not that cases disappeared.
  if (aphisRows.length < dbRows.length * 0.9) {
    throw new Error(`APHIS returned ${aphisRows.length} cases but the tracker holds ${dbRows.length}; refusing to sync`);
  }

  const { inserts, updates, notInAphis } = diffCases(dbRows, aphisRows);
  const located = inserts.map((row) => ({ row, coords: getCoords(row.county, row.state) }));
  const skipped = located.filter((l) => !l.coords).map((l) => l.row.su);
  const now = new Date().toISOString();
  const changed = updates.length + located.length - skipped.length > 0;

  // inactive_date is maintained by the screwworm_inactive_date trigger.
  await sql.transaction([
    ...updates.map((u) => sql`update screwworm_cases set status=${u.status}, date=${u.date}, county=${u.county},
      state=${u.state}, species=${u.species}, updated_at=now() where id=${u.id}`),
    ...located.filter((l) => l.coords).map(({ row, coords }) => sql`
      insert into screwworm_cases (date, species, animal, county, state, lat, lng, status, notes, source_url, aphis_id)
      values (${row.date}, ${row.species}, ${row.animal}, ${row.county}, ${row.state}, ${coords.lat}, ${coords.lng}, ${row.status},
              ${`Added automatically from the APHIS case-level data; confirmed ${row.date}. APHIS reports location at county level, so the pin is approximate; ${row.su}, ${row.ss}.`},
              ${SOURCE_URL}, ${row.su})`),
    ...(changed ? [sql`insert into screwworm_metadata (key, value) values ('lastUpdated', ${JSON.stringify(now)}::jsonb)
      on conflict (key) do update set value = excluded.value`] : []),
    sql`insert into screwworm_metadata (key, value) values ('lastChecked', ${JSON.stringify(now)}::jsonb)
      on conflict (key) do update set value = excluded.value`,
  ]);

  // Rows APHIS has stopped listing. Ones already marked `withdrawn` are a settled, reported state;
  // separating them keeps a fresh disappearance visible instead of buried in a warning that has
  // cried wolf on the same ids every four hours since the last one.
  const byId = new Map(dbRows.map((r) => [r.id, r]));
  const newlyMissing = notInAphis.filter((id) => byId.get(id)?.status !== WITHDRAWN);
  const alreadyWithdrawn = notInAphis.filter((id) => byId.get(id)?.status === WITHDRAWN);

  if (skipped.length) console.error('No county coordinates for', skipped);
  if (newlyMissing.length) {
    console.warn('In tracker but not in APHIS data -- review and mark withdrawn if APHIS retracted it:',
      newlyMissing.map((id) => `id${id} ${byId.get(id)?.aphis_id ?? 'no aphis_id'}`));
  }
  return {
    aphisCases: aphisRows.length,
    inserted: located.length - skipped.length,
    updated: updates.length,
    updatedIds: updates.map((u) => u.su),
    insertedIds: located.filter((l) => l.coords).map((l) => l.row.su),
    skipped,
    notInAphis,
    newlyMissing,
    alreadyWithdrawn,
  };
}
