// Load the species list behind "Dominant species 1" and "Dominant species 2".
//
// The list is reference-lists/species.tsv in the repository (not in the Docker
// image: copy it into the container). It is a tab-separated file with the header line: name <tab> rank
//   Fagus sylvatica <tab> species
//
// Run from habitat-app/. Back up the database first.
//   MONGODB_URI=mongodb://... node scripts/import-species.mjs species.tsv          # report only
//   MONGODB_URI=mongodb://... node scripts/import-species.mjs species.tsv --apply  # write
//
// Running it again with a newer list replaces the old one. Observation records
// are never changed.

import { MongoClient } from 'mongodb';
import { readTsv, NON_LATIN } from './lib/readTsv.mjs';

const args = process.argv.slice(2);
const apply = args.includes('--apply');
const file = args.find((a) => !a.startsWith('--'));
const uri = process.env.MONGODB_URI;
if (!file || !uri) {
  console.error('Usage: MONGODB_URI=... node scripts/import-species.mjs <species.tsv> [--apply]');
  process.exit(1);
}

const rows = readTsv(file, ['name', 'rank']);
const problems = [];
const names = new Set();
const ranks = {};
for (const { name, rank } of rows) {
  if (names.has(name.toLowerCase())) problems.push(`name twice: ${name}`);
  if (NON_LATIN.test(name)) problems.push(`non-Latin letter: ${name}`);
  names.add(name.toLowerCase());
  ranks[rank] = (ranks[rank] || 0) + 1;
}
if (rows.length === 0) problems.push('the list is empty');
if (problems.length > 0) {
  console.error(`Nothing was changed. Problems in the list:\n${problems.slice(0, 50).join('\n')}`);
  process.exit(1);
}
console.log(`new list: ${rows.length} names`, ranks);

const client = new MongoClient(uri);
try {
  await client.connect();
  const db = client.db();
  const exists = (await db.listCollections({ name: 'species' }).toArray()).length > 0;
  console.log(`current list: ${exists ? await db.collection('species').countDocuments() : 0} names`);
  if (!apply) {
    console.log('Report only. Run again with --apply to load the list.');
  } else {
    // Build the new list beside the old one, then swap them in one step.
    const next = db.collection('species_import');
    await next.drop().catch(() => {});
    await next.insertMany(rows);
    await next.createIndex({ name: 1 }, { unique: true });
    await next.rename('species', { dropTarget: true });
    console.log(`list loaded: ${await db.collection('species').countDocuments()} names`);
  }
} finally {
  await client.close();
}
