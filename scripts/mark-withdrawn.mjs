// Marks a case APHIS has listed and then dropped from ExportToCSV as `withdrawn`, or restores it.
//
// APHIS withdrawals are rare but recurring, so this is deliberately a reusable tool rather than
// another dated one-off: the tracker already carries sixty of those. The call itself stays a
// person's -- nothing here runs on a schedule, and the cron never changes a status on its own.
//
// Usage: node scripts/mark-withdrawn.mjs SU:30996:27 [--undo] [--dry-run]
// Afterwards: add the reason to WITHDRAWN in scripts/verify-sync.mjs, then run
// scripts/regen-fallback.mjs and scripts/verify-sync.mjs.
import { neon } from '@neondatabase/serverless';
import { ACTIVE, WITHDRAWN } from '../api/_lib/case-status.js';
import { fetchAphisCases } from '../api/_lib/aphis.js';

const su = process.argv.find((a) => /^(SU|SS)[:.]/i.test(a));
const undo = process.argv.includes('--undo');
const dry = process.argv.includes('--dry-run');
if (!su) {
  console.error('Usage: node scripts/mark-withdrawn.mjs SU:30996:27 [--undo] [--dry-run]');
  process.exit(2);
}

const sql = neon(process.env.DATABASE_URL);
const [row] = await sql`select id, aphis_id, status, date::text as date, inactive_date::text as inactive_date,
  county, state, species, animal, notes from screwworm_cases where aphis_id = ${su}`;
if (!row) throw new Error(`No case with aphis_id ${su}`);
console.log(`id${row.id} ${row.aphis_id} ${row.date} ${row.county} Co., ${row.state} ${row.species}/${row.animal} -- status "${row.status}", inactive_date ${row.inactive_date}`);

// Marking a case withdrawn while APHIS is still publishing it would understate the count, and the
// next sync would silently fight the change back. Restoring one APHIS still omits is just as wrong.
const aphis = await fetchAphisCases();
const listed = aphis.find((a) => a.su === su);
if (!undo && listed) throw new Error(`APHIS is still listing ${su} (status "${listed.status}") -- refusing to mark it withdrawn`);
if (undo && !listed) throw new Error(`APHIS is not listing ${su} -- refusing to restore it`);

const target = undo ? (listed.status === ACTIVE ? ACTIVE : 'inactive') : WITHDRAWN;

// The status drives the counts; this sentence is what a reader sees in the map popup, which is
// where someone who clicks the dashed pin actually asks why it is there.
const NOTE = ' APHIS subsequently removed this case from its public case-level export; the tracker '
  + 'keeps the record but does not count it.';
const notes = undo ? row.notes.replace(NOTE, '') : `${row.notes.replace(NOTE, '')}${NOTE}`;

if (row.status === target && row.notes === notes) { console.log(`already "${target}" -- nothing to do`); process.exit(0); }
console.log(`${dry ? 'would set' : 'setting'} status "${row.status}" -> "${target}"`);
if (row.notes !== notes) console.log(`${dry ? 'would set' : 'setting'} notes -> ${JSON.stringify(notes)}`);
if (dry) { console.log('\ndry run -- nothing written'); process.exit(0); }

// The inactive_date trigger stamped current_date onto anything that was not `active`, which would
// give a withdrawn case an end date and draw it as a real case running until the day APHIS pulled
// it. Only `inactive` carries an end date; every other status carries none.
await sql`
  create or replace function screwworm_set_inactive_date() returns trigger as $$
    begin
      if new.status = 'inactive' then
        if new.inactive_date is null then
          new.inactive_date := case when tg_op = 'INSERT' then new.date else current_date end;
        end if;
      else
        new.inactive_date := null;
      end if;
      return new;
    end;
  $$ language plpgsql`;

await sql`update screwworm_cases set status = ${target}, notes = ${notes}, updated_at = now() where id = ${row.id}`;
await sql`insert into screwworm_metadata (key, value) values ('lastUpdated', ${JSON.stringify(new Date().toISOString())}::jsonb)
  on conflict (key) do update set value = excluded.value`;

const [after] = await sql`select status, inactive_date::text as inactive_date, notes from screwworm_cases where id = ${row.id}`;
console.log(`now: status "${after.status}", inactive_date ${after.inactive_date}`);
console.log(`notes: ${after.notes}`);
