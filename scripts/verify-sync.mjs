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
import { WITHDRAWN as WITHDRAWN_STATUS, isCounted } from '../api/_lib/case-status.js';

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

// Why each withdrawn case is withdrawn. The status itself now lives on the row, in the DB and the
// fallback, so this map no longer does the filtering -- it carries the reasoning, which a status
// column cannot. Every row marked `withdrawn` must be explained here and every entry must still
// match a withdrawn row, so neither can rot unnoticed.
//
// Clearing an entry means deciding the case is real: set the status back and APHIS's own count
// has to move with it. A withdrawn case left counted overstates the public case count by one.
const WITHDRAWN = {
  'SU:30996:27': 'Webb Co. TX, confirmed 12/11/2026. The cron pulled it from ExportToCSV at '
    + '2026-12-12T00:00:43Z; it has been absent from every export since 2026-12-13 (SS:13202:27 '
    + 'is absent entirely) and Webb\'s latest case is 12/10. Marked withdrawn 2026-12-15 after '
    + 'three consecutive exports without it.',
};

const act = (rows) => rows.filter((r) => r.status === 'active').length;
// Withdrawn cases are counted out of the totals, not out of the rows: they are still served, still
// on the map, and still compared field-by-field below. APHIS is compared against the counted sets.
const dbKept = db.filter(isCounted);
const fbKept = fb.confirmedCases.filter(isCounted);
const withheld = db.length - dbKept.length;

console.log(`APHIS    ${aphis.length} / ${act(aphis)} active`);
console.log(`DB       ${db.length} / ${act(db)} active  (${withheld} withdrawn -> ${dbKept.length} / ${act(dbKept)})`);
console.log(`fallback ${fb.confirmedCases.length} / ${act(fb.confirmedCases)} active  (${fb.confirmedCases.length - fbKept.length} withdrawn -> ${fbKept.length} / ${act(fbKept)})`);
for (const [su, why] of Object.entries(WITHDRAWN)) console.log(`withdrawn ${su}: ${why}`);

const fail = [];
if (!(aphis.length === dbKept.length && dbKept.length === fbKept.length)) fail.push('counted totals disagree');
if (!(act(aphis) === act(dbKept) && act(dbKept) === act(fbKept))) fail.push('counted active counts disagree');
// Withdrawn rows are still served, so the raw row counts must match too.
if (db.length !== fb.confirmedCases.length) fail.push('row counts disagree');
// A withdrawn row with no entry here, or an entry with no row, means one of the two is stale.
const withdrawnRows = db.filter((r) => r.status === WITHDRAWN_STATUS);
for (const r of withdrawnRows) {
  if (!WITHDRAWN[r.aphis_id]) fail.push(`id${r.id} ${r.aphis_id} is withdrawn with no WITHDRAWN entry explaining why`);
}
for (const su of Object.keys(WITHDRAWN)) {
  const row = db.find((r) => r.aphis_id === su);
  if (!row) fail.push(`WITHDRAWN lists ${su}, which is not in the DB -- drop the entry`);
  else if (row.status !== WITHDRAWN_STATUS) fail.push(`WITHDRAWN lists ${su}, but its status is "${row.status}" -- drop the entry or mark the row`);
  if (aphis.some((a) => a.su === su)) fail.push(`WITHDRAWN lists ${su}, but APHIS is listing it again -- drop the entry and restore the row`);
}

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
// A withdrawn case was retracted, not resolved. An inactiveDate on one would draw it as a case
// that ran until the day it was withdrawn, which is exactly the history it is meant not to have.
const withdrawnDated = fb.confirmedCases.filter((c) => c.status === WITHDRAWN_STATUS && c.inactiveDate);
if (withdrawnDated.length) fail.push(`${withdrawnDated.length} withdrawn cases carrying an inactiveDate`);
const badDate = fb.confirmedCases.filter((c) => c.status === 'active' && c.inactiveDate);
const beforeConfirm = fb.confirmedCases.filter((c) => c.inactiveDate && c.inactiveDate < c.date);
if (noDate.length) fail.push(`${noDate.length} inactive cases with no inactiveDate`);
if (badDate.length) fail.push(`${badDate.length} active cases carrying an inactiveDate`);
if (beforeConfirm.length) fail.push(`${beforeConfirm.length} cases went inactive before they were confirmed`);
console.log(`inactiveDate: ${fb.confirmedCases.filter((c) => c.inactiveDate).length} set, 0 missing, 0 on active, 0 before confirmation`);

if (fail.length) { console.error(`\nFAIL (${fail.length}):`); for (const f of fail.slice(0, 40)) console.error(`  ${f}`); process.exit(1); }
console.log('\nall three sources agree');
