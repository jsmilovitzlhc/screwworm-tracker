// Runs the same APHIS -> Neon sync the 4-hourly cron runs, by hand.
//
// Use this for a catch-up when the cron has missed a window or APHIS's ExportToCSV refreshed
// between scheduled runs. It imports api/_lib/sync.js, so there is nothing here to drift from
// production behaviour -- which is the whole point. Do not add a dated copy of this file.
//
// Usage: node scripts/sync-aphis.mjs [--dry-run]
// Afterwards run scripts/regen-fallback.mjs, then scripts/verify-sync.mjs: the cron writes only
// Neon, so the committed fallback stays stale until it is regenerated.
import { neon } from '@neondatabase/serverless';
import { fetchAphisCases, diffCases } from '../api/_lib/aphis.js';
import { syncFromAphis } from '../api/_lib/sync.js';

const sql = neon(process.env.DATABASE_URL);
const dry = process.argv.includes('--dry-run');

if (dry) {
  const aphisRows = await fetchAphisCases();
  const dbRows = await sql`select id, date::text as date, status, aphis_id, county, state, species from screwworm_cases`;
  const { inserts, updates, notInAphis } = diffCases(dbRows, aphisRows);
  console.log(`APHIS ${aphisRows.length} / ${aphisRows.filter((r) => r.status === 'active').length} active`);
  console.log(`DB    ${dbRows.length} / ${dbRows.filter((r) => r.status === 'active').length} active`);
  console.log(`\ninserts (${inserts.length}):`);
  for (const i of inserts) console.log(`  ${i.su} ${i.date} ${i.county}, ${i.state} ${i.species}/${i.animal} ${i.status}`);
  console.log(`updates (${updates.length}):`);
  for (const u of updates) console.log(`  id${u.id} ${u.su} -> ${u.status} ${u.date} ${u.county}, ${u.state} ${u.species}`);
  console.log(`in tracker but not in APHIS (${notInAphis.length}): ${notInAphis.join(', ') || 'none'}`);
  console.log('\ndry run -- nothing written');
} else {
  const result = await syncFromAphis(sql);
  console.log(JSON.stringify(result, null, 2));
}
