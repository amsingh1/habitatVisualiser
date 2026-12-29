// Replace the vegetation type list (eu_veg_units: classes, orders, alliances)
// behind the drop-down menus of the upload form.
//
// The list is reference-lists/vegetation-types.tsv in the repository (not in the
// Docker image: copy it into the container). It is a tab-separated file with the header line: code <tab> EVC_code <tab> name
//   AA01A <tab> PAP-01A <tab> Papaverion dahliani
//
// Run from habitat-app/. Back up the database first.
//   MONGODB_URI=mongodb://... node scripts/import-vegetation-types.mjs list.tsv          # report only
//   MONGODB_URI=mongodb://... node scripts/import-vegetation-types.mjs list.tsv --apply  # write
//
// With --apply the old list is first copied to eu_veg_units_backup_<time>.
// Observation records are never changed; the report counts those whose
// vegetation type name is not in the new list.

import { MongoClient } from 'mongodb';
import { readTsv, NON_LATIN } from './lib/readTsv.mjs';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const file = args.find((a) => !a.startsWith('--'));
const uri = process.env.MONGODB_URI;
if (!file || !uri) {
  console.error('Usage: MONGODB_URI=... node scripts/import-vegetation-types.mjs <list.tsv> [--apply]');
  process.exit(1);
}

const rows = readTsv(file, ['code', 'EVC_code', 'name']);

// Check the whole list before touching the database.
const problems = [];
const byCode = new Map();
const names = new Set();
for (const r of rows) {
  if (!/^[A-Z]{2}(\d{2}[A-Z]?)?$/.test(r.code)) problems.push(`invalid code: ${r.code}`);
  if (byCode.has(r.code)) problems.push(`code twice: ${r.code}`);
  if (names.has(r.name.toLowerCase())) problems.push(`name twice: ${r.name}`);
  if (NON_LATIN.test(r.name)) problems.push(`non-Latin letter in the name of ${r.code}: ${r.name}`);
  byCode.set(r.code, r);
  names.add(r.name.toLowerCase());
}
for (const { code } of rows) {
  for (const parent of [code.slice(0, 2), code.slice(0, 4)]) {
    if (parent.length < code.length && !byCode.has(parent)) problems.push(`${code}: ${parent} is missing`);
  }
}
if (rows.length === 0) problems.push('the list is empty');
if (problems.length > 0) {
  console.error(`Nothing was changed. Problems in the list:\n${problems.slice(0, 50).join('\n')}`);
  process.exit(1);
}
const count = (length) => rows.filter((r) => r.code.length === length).length;
console.log(`new list: ${count(2)} classes, ${count(4)} orders, ${count(5)} alliances`);

const client = new MongoClient(uri);
try {
  await client.connect();
  const db = client.db();
  const units = db.collection('eu_veg_units');

  const old = await units.find().toArray();
  const oldByCode = new Map(old.map((u) => [u.code, u]));
  const added = rows.filter((r) => !oldByCode.has(r.code));
  const removed = old.filter((u) => !byCode.has(u.code));
  const renamed = rows.filter((r) => {
    const u = oldByCode.get(r.code);
    return u && (u.name_without_authority || '') !== r.name;
  });
  const show = (label, list, text) => {
    console.log(`${label}: ${list.length}`);
    for (const x of list.slice(0, 20)) console.log(`  ${text(x)}`);
    if (list.length > 20) console.log(`  ... and ${list.length - 20} more`);
  };
  console.log(`current list: ${old.length}`);
  show('added', added, (r) => `${r.code} ${r.name}`);
  show('removed', removed, (u) => `${u.code} ${u.name_without_authority}`);
  show('renamed', renamed, (r) => `${r.code} "${oldByCode.get(r.code).name_without_authority}" -> "${r.name}"`);

  const notInList = new Map();
  const habitats = db.collection('habitats')
    .find({}, { projection: { habitatName: 1, vegClass: 1, vegOrder: 1, vegAlliance: 1 } });
  for await (const h of habitats) {
    for (const name of new Set([h.habitatName, h.vegClass, h.vegOrder, h.vegAlliance])) {
      if (name && !names.has(name.trim().toLowerCase())) notInList.set(name, (notInList.get(name) || 0) + 1);
    }
  }
  show('names on existing records that are not in the new list (records keep them)',
    [...notInList], ([name, n]) => `"${name}" (${n} records)`);

  if (!apply) {
    console.log('\nReport only. Run again with --apply to replace the list.');
  } else {
    if (old.length > 0) {
      const backup = `eu_veg_units_backup_${new Date().toISOString().replace(/\D/g, '').slice(0, 14)}`;
      await units.aggregate([{ $out: backup }]).toArray();
      const saved = await db.collection(backup).countDocuments();
      if (saved !== old.length) throw new Error(`Backup ${backup} is incomplete; nothing was replaced.`);
      console.log(`\nold list saved as: ${backup}`);
    }
    // Write the new entries before removing old ones, so the menus are never empty.
    const now = new Date();
    await units.bulkWrite(rows.map((r) => ({
      updateOne: {
        filter: { code: r.code },
        update: {
          $set: { EVC_code: r.EVC_code, name: r.name, name_without_authority: r.name, updatedAt: now },
          $setOnInsert: { createdAt: now },
        },
        upsert: true,
      },
    })));
    await units.deleteMany({ code: { $nin: [...byCode.keys()] } });
    console.log(`list replaced: ${await units.countDocuments()} entries`);
  }
} finally {
  await client.close();
}
