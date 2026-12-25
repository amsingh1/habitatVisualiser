# Testing in Claude Code on the web with real data

Status (2026-12-25): the restore path works in the cloud; **the real data is
still missing**. No dump was ever committed (all branches checked), and none
was found in the cloud sessions searched. The known data is in the local Mongo
container on the owner's PC (`127.0.0.1:27019`, see `CLAUDE.md`).

## 1. On the PC: make a dump without personal data

Never use the raw database: `users` holds emails and password hashes, and every
habitat record holds the contributor's name and email. In `mongosh`, on
`habitat_db`, copy to a separate database `habitat_test` (the original is only
read; an existing `habitat_test` is replaced):

```js
const t = 'habitat_test';
db.eu_veg_units.aggregate([{ $out: { db: t, coll: 'eu_veg_units' } }]);
db.habitats.aggregate([
  { $set: {
    userName: { $concat: ['User ', { $substrCP: ['$user', { $max: [0, { $subtract: [{ $strLenCP: '$user' }, 4] }] }, 4] }] },
    userEmail: { $concat: ['user-', '$user', '@example.test'] },
  } },
  { $out: { db: t, coll: 'habitats' } },
]);
```

Then `mongodump --db habitat_test --gzip --archive=habitat_test.gz`. Free-text
`notes`, coordinates and photo links are kept as they are: check that the notes
hold nothing private. If `user` holds an email instead of an id on some old
records, replace it too.

## 2. In the cloud session

Attach `habitat_test.gz` to the chat. Keep it outside the repository and never
commit it. Cloud containers are temporary, so attach it again in a new session.

- `fastdl.mongodb.org` is blocked and there is no Docker daemon. `mongod`,
  `mongosh` and `mongorestore` 8.0 can be taken from the layers of the official
  `mongo:8.0` image on `registry-1.docker.io`, which is reachable.
- Restore: `mongorestore --drop --gzip --archive=habitat_test.gz --nsFrom 'habitat_test.*' --nsTo 'habitat_db.*'`
- Run `pnpm run dev` with `MONGODB_URI`, `NEXTAUTH_URL=http://localhost:3001`, a
  random `NEXTAUTH_SECRET` and dummy Google values, then register a test user.
  `next dev` creates `habitat-app/AGENTS.md`; do not commit it.

## Checked with made-up records

Dump, restore, registration, sign-in and vegetation type search all worked.
Map tiles (`{a,b,c}.tile.openstreetmap.org`) and `cdnjs.cloudflare.com` are
blocked by the cloud network settings. Not tested: photos (Cloudinary), upload,
Google sign-in, the real data.
