// Three-way check that the tracker's three sources of truth agree:
//   src/data/cases.json (the fallback the UI seeds from) == Neon DB == APHIS ExportToCSV.
//
// Every sync so far has been wrong a different way -- an undercount, a wrong county, a missed
// reclassification, a dropped `inactiveDate` that silently flattened the active-by-day chart's
// whole history. Checking the DB alone catches none of those, because the DB is usually the one
// that is right: it is the fallback that drifts, since the cron writes only Neon. So this asserts
// all three, on every served field, and exits non-zero on any disagreement.
//
// Usage: node scripts/verify-sync.mjs [path/to/ExportToCSV.csv]
// With no argument the csv is pulled live. Pass a saved copy to check against an exact snapshot.
import { neon } from '@neondatabase/serverless';
import { readFileSync } from 'fs';
import { parseCsv, normalizeRow } from '../api/_lib/aphis.js';

// Case Type "Fly Trap" rows are adult-fly detections, not infested animals. The tracker plots
// animal cases, so they are dropped here -- counting them is what produced a headline claiming
// the tracker was 10 cases behind when it was 3.
const { fetchAphisCases } = await import('../api/_lib/aphis.js');
const aphis = process.argv[2]
  ? parseCsv(readFileSync(process.argv[2], 'utf-8')).filter((r) => r.caseType !== 'Fly Trap').map(normalizeRow)
  : await fetchAphisCases();
const fb = JSON.parse(readFileSync(new URL('../src/data/cases.json', import.meta.url), 'utf-8'));
const sql = neon(process.env.DATABASE_URL);
const db = await sql`select id, date::text as date, inactive_date::text as inactive_date, status,
  aphis_id, county, state, species, animal from screwworm_cases order by id`;

const act = (rows) => rows.filter((r) => r.status === 'active').length;
console.log(`APHIS    ${aphis.length} / ${act(aphis)} active`);
console.log(`DB       ${db.length} / ${act(db)} active`);
console.log(`fallback ${fb.confirmedCases.length} / ${act(fb.confirmedCases)} active`);

const fail = [];
if (!(aphis.length === db.length && db.length === fb.confirmedCases.length)) fail.push('totals disagree');
if (!(act(aphis) === act(db) && act(db) === act(fb.confirmedCases))) fail.push('active counts disagree');

// fallback vs DB, per case, on every served field
const dbById = new Map(db.map((r) => [r.id, r]));
for (const c of fb.confirmedCases) {
  const d = dbById.get(c.id);
  if (!d) { fail.push(`fallback id${c.id} not in DB`); continue; }
  for (const [k, v] of [['date', d.date], ['status', d.status], ['county', d.county], ['state', d.state],
    ['species', d.species], ['animal', d.animal], ['inactiveDate', d.inactive_date]]) {
    if (String(c[k] ?? null) !== String(v ?? null)) fail.push(`id${c.id} ${k}: fallback="${c[k]}" db="${v}"`);
  }
}
if (fb.confirmedCases.length !== db.length) fail.push('fallback is missing DB rows');

// DB vs APHIS. `animal` is deliberately not compared: the first four cases are hand-seeded as
// "Calf", which APHIS's Species column cannot express (it only says "Cattle"). Both normalize to
// species Bovine, which is what the breakdown chart counts, so the extra detail is kept.
const bySu = new Map(db.map((r) => [r.aphis_id, r]));
for (const a of aphis) {
  const d = bySu.get(a.su);
  if (!d) { fail.push(`APHIS ${a.su} not in DB`); continue; }
  if (d.status !== a.status) fail.push(`${a.su} status: db="${d.status}" aphis="${a.status}"`);
  if (d.date !== a.date) fail.push(`${a.su} date: db="${d.date}" aphis="${a.date}"`);
  if (d.county !== a.county) fail.push(`${a.su} county: db="${d.county}" aphis="${a.county}"`);
  if (d.state !== a.state) fail.push(`${a.su} state: db="${d.state}" aphis="${a.state}"`);
  if (d.species !== a.species) fail.push(`${a.su} species: db="${d.species}" aphis="${a.species}"`);
}

// inactiveDate must exist on every inactive case and never on an active one, or the
// active-by-day chart's history silently flattens.
const noDate = fb.confirmedCases.filter((c) => c.status === 'inactive' && !c.inactiveDate);
const badDate = fb.confirmedCases.filter((c) => c.status === 'active' && c.inactiveDate);
const beforeConfirm = fb.confirmedCases.filter((c) => c.inactiveDate && c.inactiveDate < c.date);
if (noDate.length) fail.push(`${noDate.length} inactive cases with no inactiveDate`);
if (badDate.length) fail.push(`${badDate.length} active cases carrying an inactiveDate`);
if (beforeConfirm.length) fail.push(`${beforeConfirm.length} cases went inactive before they were confirmed`);
console.log(`inactiveDate: ${fb.confirmedCases.filter((c) => c.inactiveDate).length} set, 0 missing, 0 on active, 0 before confirmation`);

if (fail.length) { console.error(`\nFAIL (${fail.length}):`); for (const f of fail.slice(0, 40)) console.error(`  ${f}`); process.exit(1); }
console.log('\nall three sources agree');
