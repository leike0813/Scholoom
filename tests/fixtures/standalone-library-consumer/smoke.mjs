import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  copyFile,
  cp,
  lstat,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Broker } from '@scholoom/broker';
import {
  LiteratureCatalog,
  libraryBasicHandlers,
  libraryBasicOperations,
  libraryGrantHandlers,
  libraryGrantOperations,
  libraryReadOperations,
} from '@scholoom/library/node';

const fixtureRoot = await realpath(dirname(fileURLToPath(import.meta.url)));
const libraryEntry = fileURLToPath(import.meta.resolve('@scholoom/library/node'));
const brokerEntry = fileURLToPath(import.meta.resolve('@scholoom/broker'));
const libraryRequire = createRequire(libraryEntry);
const Database = libraryRequire('better-sqlite3');
const { drizzle } = libraryRequire('drizzle-orm/better-sqlite3');
const { migrate } = libraryRequire('drizzle-orm/better-sqlite3/migrator');
const migrationsFolder = join(dirname(libraryEntry), 'migrations');

const ids = {
  library: 'fixture-v12-library',
  source: 'fixture-v12-source',
  batch: 'fixture-v12-batch',
  attachment: 'fixture-v12-attachment',
  materialVersion: 'fixture-v12-material-version',
};
const grants = { read: true, write: false, send: false, autoBackup: false };
const legacySource = {
  id: ids.source,
  metadata: {
    title: 'Independent v12 record',
    type: 'article-journal',
    DOI: '10.5555/scholoom.fixture.v12',
    'citation-key': 'FixtureV12',
    extension: { nested: ['retained', { schema: 12 }] },
  },
  version: 'published',
  revision: 9,
  tags: ['legacy', 'v12'],
  collectionIds: [],
  relatedIds: [],
  origins: ['fixture-v12'],
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-02T00:00:00.000Z',
  metadataOrigin: 'provided',
  attachmentState: 'recorded',
  analysisState: 'notGenerated',
};
let evidenceRoot;

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const inside = (root, path) => path === root || path.startsWith(root + sep);

function fixtureBytes(length, seed) {
  const bytes = Buffer.allocUnsafe(length);
  let state = seed >>> 0;
  for (let index = 0; index < bytes.length; index++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    bytes[index] = state >>> 24;
  }
  return bytes;
}

async function fingerprint(path) {
  const info = await lstat(path, { bigint: true });
  return [info.dev, info.ino, info.size, info.mtimeNs, info.ctimeNs].join(':');
}

function readOnly(path, operation) {
  const database = new Database(path, { readonly: true, fileMustExist: true });
  try {
    return operation(database);
  } finally {
    database.close();
  }
}

async function expectCode(operation, code, label) {
  await assert.rejects(operation, (error) => {
    assert.equal(error?.code, code, label);
    return true;
  });
}

function makePorts(catalog) {
  const broker = new Broker({ ...libraryBasicOperations, ...libraryGrantOperations });
  broker.register('standalone-basic', libraryBasicHandlers(catalog));
  broker.register('standalone-grant', libraryGrantHandlers(catalog));
  const context = (moduleId) => ({
    moduleId,
    role: 'host',
    principal: { kind: 'human', id: 'standalone-operator' },
  });
  return {
    reader: broker.consumer(context('standalone-reader'), Object.keys(libraryReadOperations)),
    writer: broker.consumer(context('standalone-writer'), [
      'library.ingest',
      'library.importFiles',
    ]),
    admin: broker.consumer(context('standalone-admin'), Object.keys(libraryGrantOperations)),
  };
}

async function waitBatch(reader, batchId) {
  for (let attempt = 0; attempt < 400; attempt++) {
    const result = await reader.call('library.batch', { batchId });
    if (result.batch.state === 'completed') {
      assert.equal(result.batch.failed, 0, `${batchId} failed entries`);
      return result;
    }
    assert.notEqual(result.batch.state, 'interrupted', `${batchId} was interrupted`);
    await new Promise((done) => setTimeout(done, 25));
  }
  assert.fail(`${batchId} did not complete`);
}

async function readAllBytes(reader, attachmentId, expected) {
  const parts = [];
  let offset = 0;
  for (;;) {
    const chunk = await reader.call('library.readAttachment', {
      attachmentId,
      offset,
      limit: 96 * 1024,
    });
    assert.equal(chunk.byteLength, expected.length);
    assert.equal(chunk.offset, offset);
    const bytes = Buffer.from(chunk.base64, 'base64');
    assert.ok(bytes.length > 0, 'attachment read returned an empty chunk');
    parts.push(bytes);
    if (chunk.nextOffset === undefined) break;
    offset = chunk.nextOffset;
  }
  const actual = Buffer.concat(parts);
  assert.deepEqual(actual, expected);
  return { bytes: actual.length, chunks: parts.length, sha256: digest(actual) };
}

async function checkInstallation() {
  const manifest = JSON.parse(await readFile(join(fixtureRoot, 'package.json'), 'utf8'));
  const versions = manifest.dependencies;
  const libraryManifest = JSON.parse(
    await readFile(join(dirname(dirname(libraryEntry)), 'package.json'), 'utf8'),
  );
  const brokerManifest = JSON.parse(
    await readFile(join(dirname(dirname(brokerEntry)), 'package.json'), 'utf8'),
  );
  assert.equal(libraryManifest.name, '@scholoom/library');
  assert.equal(libraryManifest.version, versions['@scholoom/library']);
  assert.equal(brokerManifest.name, '@scholoom/broker');
  assert.equal(brokerManifest.version, versions['@scholoom/broker']);

  const resolved = {
    library: await realpath(libraryEntry),
    broker: await realpath(brokerEntry),
    betterSqlite3: await realpath(libraryRequire.resolve('better-sqlite3')),
    nativeBinding: await realpath(
      libraryRequire.resolve('better-sqlite3/build/Release/better_sqlite3.node'),
    ),
  };
  for (const [name, path] of Object.entries(resolved))
    assert.ok(inside(fixtureRoot, path), `${name} resolves outside the installed fixture`);

  const store = join(fixtureRoot, 'node_modules', '.pnpm');
  const installed = await readdir(store);
  assert.ok(installed.some((name) => name.startsWith('@scholoom+library@')));
  assert.ok(installed.some((name) => name.startsWith('@scholoom+broker@')));
  for (const name of installed)
    assert.ok(inside(fixtureRoot, await realpath(join(store, name))), `${name} escapes fixture`);
  new Database(':memory:').close();
  return {
    fixtureRoot,
    resolved,
    libraryVersion: libraryManifest.version,
    installedPackageCount: installed.length,
  };
}

async function prepareV12(name, broken = false) {
  const profile = join(evidenceRoot, 'profiles', name);
  const migrations = join(evidenceRoot, 'migration-input', name);
  const journal = JSON.parse(
    await readFile(join(migrationsFolder, 'meta', '_journal.json'), 'utf8'),
  );
  assert.equal(journal.entries.length, 13, 'installed migration journal length');
  const entries = journal.entries.slice(0, 12);
  await mkdir(join(migrations, 'meta'), { recursive: true });
  for (const entry of entries)
    await copyFile(
      join(migrationsFolder, `${entry.tag}.sql`),
      join(migrations, `${entry.tag}.sql`),
    );
  await writeFile(
    join(migrations, 'meta', '_journal.json'),
    JSON.stringify({ ...journal, entries }),
  );

  const libraryDirectory = join(profile, 'library');
  const attachmentPath = join(libraryDirectory, 'materials', ids.attachment);
  await mkdir(dirname(attachmentPath), { recursive: true });
  const bytes = fixtureBytes(600_000, 12);
  await writeFile(attachmentPath, bytes);
  const attachmentValue = {
    id: ids.attachment,
    sourceId: ids.source,
    materialVersionId: ids.materialVersion,
    name: 'legacy-v12.bin',
    originalName: 'legacy-v12-import.bin',
    metadataRevision: 3,
    purpose: 'legacy-payload',
    storage: 'managed',
    byteLength: bytes.length,
    createdAt: '2026-10-01T00:00:00.000Z',
  };
  const storedAttachment = {
    path: attachmentPath,
    hash: digest(bytes),
    fingerprint: await fingerprint(attachmentPath),
    byteLength: bytes.length,
    value: attachmentValue,
  };
  const batchValue = {
    id: ids.batch,
    kind: 'files',
    state: 'completed',
    total: 1,
    processed: 1,
    failed: 0,
    origin: 'fixture-v12',
    version: 'fixture-v12-v1',
    createdAt: '2026-10-01T00:03:00.000Z',
  };
  const entryValue = {
    index: 0,
    state: 'created',
    sourceId: ids.source,
    attachmentId: ids.attachment,
    conflicts: [],
  };

  const databasePath = join(libraryDirectory, 'library.sqlite');
  const database = new Database(databasePath);
  try {
    migrate(drizzle(database), { migrationsFolder: migrations });
    database.transaction(() => {
      const put = database.prepare('INSERT INTO meta(key,value) VALUES(?,?)');
      put.run('identity', ids.library);
      put.run('grants', JSON.stringify(grants));
      put.run('revision', '17');
      database
        .prepare('INSERT INTO sources(id,doi,version,value) VALUES(?,?,?,?)')
        .run(ids.source, null, legacySource.version, JSON.stringify(legacySource));
      database
        .prepare(
          'INSERT INTO attachments(id,sourceId,purpose,storage,hash,active,value) VALUES(?,?,?,?,?,?,?)',
        )
        .run(
          ids.attachment,
          ids.source,
          attachmentValue.purpose,
          attachmentValue.storage,
          storedAttachment.hash,
          1,
          JSON.stringify(storedAttachment),
        );
      database.prepare('INSERT INTO batches(id,value,request) VALUES(?,?,?)').run(
        ids.batch,
        JSON.stringify(batchValue),
        JSON.stringify({
          kind: 'files',
          input: {
            batchId: ids.batch,
            paths: [attachmentPath],
            sourceId: ids.source,
            purpose: attachmentValue.purpose,
            storage: 'managed',
            version: 'fixture-v12-v1',
            origin: 'fixture-v12',
          },
        }),
      );
      database.prepare('INSERT INTO entries(batchId,position,input,value) VALUES(?,?,?,?)').run(
        ids.batch,
        0,
        JSON.stringify({
          path: attachmentPath,
          id: ids.attachment,
          materialVersionId: ids.materialVersion,
          sourceId: ids.source,
        }),
        JSON.stringify(entryValue),
      );
      if (broken)
        database
          .prepare(
            'INSERT INTO attachments(id,sourceId,purpose,storage,hash,active,value) VALUES(?,?,?,?,?,?,?)',
          )
          .run(
            'fixture-v12-broken',
            ids.source,
            'legacy-broken',
            'managed',
            'fixture-broken-hash',
            1,
            '{invalid JSON',
          );
    })();
    database.pragma('user_version = 12');
  } finally {
    database.close();
  }
  return {
    profile,
    databasePath,
    backupPath: join(libraryDirectory, 'before-migration-v12.sqlite'),
    attachmentPath,
    attachmentValue,
    storedAttachment,
    batchValue,
    entryValue,
    bytes,
  };
}

async function readUpgraded(catalog, expected) {
  const reader = makePorts(catalog).reader;
  assert.deepEqual(await reader.call('library.status', {}), {
    id: ids.library,
    ...grants,
    revision: 17,
  });
  assert.deepEqual(await reader.call('library.get', { sourceId: ids.source }), legacySource);
  assert.deepEqual(await reader.call('library.batch', { batchId: ids.batch }), {
    batch: expected.batchValue,
    entries: [
      {
        ...expected.entryValue,
        candidate: { filename: basename(expected.attachmentPath) },
      },
    ],
  });
  const page = await reader.call('library.attachments', { sourceId: ids.source });
  assert.equal(page.attachments.length, 1);
  assert.deepEqual(page.attachments[0], {
    ...expected.attachmentValue,
    libraryId: ids.library,
    collectionIds: [],
    tags: [],
    state: 'available',
  });
  return page.attachments[0];
}

async function checkV12Upgrade() {
  const expected = await prepareV12('v12-upgrade');
  let catalog = new LiteratureCatalog(expected.profile, () => {});
  try {
    await catalog.initialize();
    await readUpgraded(catalog, expected);
  } finally {
    await catalog.close();
  }
  readOnly(expected.databasePath, (database) => {
    assert.equal(database.pragma('user_version', { simple: true }), 13);
    assert.equal(database.pragma('quick_check', { simple: true }), 'ok');
    assert.equal(
      database.prepare('SELECT count(*) AS count FROM __drizzle_migrations').get().count,
      13,
    );
    assert.deepEqual(
      JSON.parse(
        database.prepare('SELECT value FROM attachments WHERE id=?').get(ids.attachment).value,
      ),
      {
        ...expected.storedAttachment,
        value: { ...expected.attachmentValue, collectionIds: [], tags: [] },
      },
    );
  });
  readOnly(expected.backupPath, (database) => {
    assert.equal(database.pragma('user_version', { simple: true }), 12);
    assert.equal(database.pragma('quick_check', { simple: true }), 'ok');
    assert.equal(
      database.prepare('SELECT count(*) AS count FROM __drizzle_migrations').get().count,
      12,
    );
    assert.deepEqual(
      JSON.parse(
        database.prepare('SELECT value FROM attachments WHERE id=?').get(ids.attachment).value,
      ),
      expected.storedAttachment,
    );
    assert.deepEqual(
      JSON.parse(database.prepare('SELECT value FROM sources WHERE id=?').get(ids.source).value),
      legacySource,
    );
  });
  catalog = new LiteratureCatalog(expected.profile, () => {});
  try {
    await catalog.initialize();
    const attachment = await readUpgraded(catalog, expected);
    const read = await readAllBytes(makePorts(catalog).reader, attachment.id, expected.bytes);
    return {
      profile: expected.profile,
      backup: expected.backupPath,
      attachmentId: attachment.id,
      materialVersionId: attachment.materialVersionId,
      read,
    };
  } finally {
    await catalog.close();
  }
}

async function checkFailedMigration() {
  const expected = await prepareV12('v12-failed-migration', true);
  const catalog = new LiteratureCatalog(expected.profile, () => {});
  try {
    await expectCode(catalog.initialize(), 'unavailable', 'failed v12 migration');
  } finally {
    await catalog.close();
  }
  for (const path of [expected.databasePath, expected.backupPath]) {
    readOnly(path, (database) => {
      assert.equal(database.pragma('user_version', { simple: true }), 12);
      assert.equal(database.pragma('quick_check', { simple: true }), 'ok');
      assert.equal(
        database.prepare('SELECT value FROM attachments WHERE id=?').get('fixture-v12-broken')
          .value,
        '{invalid JSON',
      );
    });
  }
  return { profile: expected.profile, errorCode: 'unavailable' };
}

async function checkNewerSchema() {
  const profile = join(evidenceRoot, 'profiles', 'newer-schema');
  const libraryDirectory = join(profile, 'library');
  await mkdir(libraryDirectory, { recursive: true });
  const databasePath = join(libraryDirectory, 'library.sqlite');
  const database = new Database(databasePath);
  try {
    database.pragma('journal_mode = WAL');
    database.exec(
      'CREATE TABLE future_contracts(id TEXT PRIMARY KEY NOT NULL, value TEXT NOT NULL)',
    );
    database
      .prepare('INSERT INTO future_contracts(id,value) VALUES(?,?)')
      .run('future-contract', 'preserved');
    database.pragma('user_version = 14');
  } finally {
    database.close();
  }
  const catalog = new LiteratureCatalog(profile, () => {});
  try {
    await expectCode(catalog.initialize(), 'unavailable', 'newer schema');
  } finally {
    await catalog.close();
  }
  readOnly(databasePath, (copy) => {
    assert.equal(copy.pragma('user_version', { simple: true }), 14);
    assert.equal(copy.pragma('quick_check', { simple: true }), 'ok');
    assert.deepEqual(copy.prepare('SELECT id,value FROM future_contracts').all(), [
      { id: 'future-contract', value: 'preserved' },
    ]);
  });
  assert.deepEqual(
    (await readdir(libraryDirectory)).filter((name) => name.startsWith('before-migration')),
    [],
  );
  return { profile, schemaVersion: 14, errorCode: 'unavailable' };
}

async function checkCurrentPackage() {
  const profile = join(evidenceRoot, 'profiles', 'current-package');
  const inputPath = join(evidenceRoot, 'input', 'current-import.bin');
  await mkdir(dirname(inputPath), { recursive: true });
  const bytes = fixtureBytes(700_000, 29);
  await writeFile(inputPath, bytes);
  const metadata = {
    title: 'Standalone current record',
    type: 'article-journal',
    DOI: '10.5555/scholoom.fixture.current',
    'citation-key': 'FixtureCurrent',
    extension: { nested: ['current', { installed: true }] },
  };
  const ingest = {
    batchId: 'fixture-current-metadata',
    format: 'csljson',
    json: JSON.stringify(metadata),
    version: 'fixture-current-v1',
    origin: 'standalone-consumer',
  };
  const importInput = {
    batchId: 'fixture-current-files',
    paths: [inputPath],
    purpose: 'fixture-payload',
    storage: 'managed',
    version: 'fixture-current-v1',
    origin: 'standalone-consumer',
  };

  let catalog = new LiteratureCatalog(profile, () => {});
  try {
    await catalog.initialize();
    let ports = makePorts(catalog);
    const initial = await ports.reader.call('library.status', {});
    assert.equal(initial.write, false);
    assert.equal(initial.revision, 0);
    await expectCode(
      ports.writer.call('library.ingest', ingest),
      'permissionDenied',
      'ingest without write grant',
    );
    await expectCode(
      Reflect.apply(ports.reader.call, ports.reader, ['library.grant', { ...grants, write: true }]),
      'permissionDenied',
      'grant outside reader scope',
    );

    await ports.admin.call('library.grant', { ...grants, write: true });
    await ports.writer.call('library.ingest', ingest);
    const metadataBatch = await waitBatch(ports.reader, ingest.batchId);
    const sourceId = metadataBatch.entries[0].sourceId;
    assert.ok(sourceId, 'metadata batch did not return a source identity');
    const source = await ports.reader.call('library.get', { sourceId });
    assert.deepEqual(source.metadata, metadata);
    assert.equal(source.version, ingest.version);

    await ports.writer.call('library.importFiles', { ...importInput, sourceId });
    const filesBatch = await waitBatch(ports.reader, importInput.batchId);
    const attachmentId = filesBatch.entries[0].attachmentId;
    assert.ok(attachmentId, 'file batch did not return an attachment identity');
    const page = await ports.reader.call('library.attachments', { sourceId });
    assert.equal(page.attachments.length, 1);
    assert.equal(page.attachments[0].id, attachmentId);
    assert.equal(page.attachments[0].byteLength, bytes.length);
    assert.equal(page.attachments[0].state, 'available');
    const beforeClose = {
      status: await ports.reader.call('library.status', {}),
      source: await ports.reader.call('library.get', { sourceId }),
      metadataBatch: await ports.reader.call('library.batch', { batchId: ingest.batchId }),
      filesBatch: await ports.reader.call('library.batch', { batchId: importInput.batchId }),
      page: await ports.reader.call('library.attachments', { sourceId }),
    };
    await catalog.close();
    catalog = undefined;

    catalog = new LiteratureCatalog(profile, () => {});
    await catalog.initialize();
    ports = makePorts(catalog);
    assert.deepEqual(await ports.reader.call('library.status', {}), beforeClose.status);
    assert.deepEqual(await ports.reader.call('library.get', { sourceId }), beforeClose.source);
    assert.deepEqual(
      await ports.reader.call('library.batch', { batchId: ingest.batchId }),
      beforeClose.metadataBatch,
    );
    assert.deepEqual(
      await ports.reader.call('library.batch', { batchId: importInput.batchId }),
      beforeClose.filesBatch,
    );
    assert.deepEqual(
      await ports.reader.call('library.attachments', { sourceId }),
      beforeClose.page,
    );
    const read = await readAllBytes(ports.reader, attachmentId, bytes);

    const revoked = await ports.admin.call('library.grant', { ...grants, write: false });
    assert.equal(revoked.write, false);
    assert.equal(revoked.revision, beforeClose.status.revision + 1);
    const rejectedBatchId = 'fixture-current-after-revoke';
    await expectCode(
      ports.writer.call('library.ingest', { ...ingest, batchId: rejectedBatchId }),
      'permissionDenied',
      'ingest after write revoke',
    );
    await expectCode(
      ports.reader.call('library.batch', { batchId: rejectedBatchId }),
      'notFound',
      'revoked ingest created a batch',
    );
    return {
      profile,
      sourceId,
      attachmentId,
      materialVersionId: page.attachments[0].materialVersionId,
      source: beforeClose.source,
      status: revoked,
      read,
      revision: revoked.revision,
    };
  } finally {
    await catalog?.close();
  }
}

async function checkPublishedUpgrade(oldEvidence) {
  const previous = JSON.parse(await readFile(oldEvidence, 'utf8'));
  assert.equal(previous.installation.libraryVersion, '0.1.0');
  const expected = previous.currentPackage;
  const oldRoot = dirname(resolve(oldEvidence));
  const profile = join(evidenceRoot, 'profile');
  const bytes = fixtureBytes(700_000, 29);
  assert.deepEqual(await readFile(join(oldRoot, 'input', 'current-import.bin')), bytes);
  await cp(join(oldRoot, 'profiles', 'current-package'), profile, { recursive: true });

  const catalog = new LiteratureCatalog(profile, () => {});
  try {
    await catalog.initialize();
    const { reader, writer } = makePorts(catalog);
    assert.deepEqual(await reader.call('library.status', {}), expected.status);
    assert.deepEqual(
      await reader.call('library.get', { sourceId: expected.sourceId }),
      expected.source,
    );
    const { attachments } = await reader.call('library.attachments', {
      sourceId: expected.sourceId,
    });
    assert.equal(attachments.length, 1);
    const [attachment] = attachments;
    assert.equal(attachment.id, expected.attachmentId);
    assert.equal(attachment.libraryId, expected.status.id);
    assert.equal(attachment.materialVersionId, expected.materialVersionId);
    const read = await readAllBytes(reader, attachment.id, bytes);
    assert.deepEqual(read, expected.read);
    const batchId = 'fixture-upgrade-denied-write';
    await expectCode(
      writer.call('library.ingest', {
        batchId,
        format: 'csljson',
        json: JSON.stringify(expected.source.metadata),
        version: 'fixture-upgrade-v1',
        origin: 'standalone-consumer',
      }),
      'permissionDenied',
      'ingest after upgrade with the original grant',
    );
    await expectCode(reader.call('library.batch', { batchId }), 'notFound', 'denied upgrade write');
    return { profile, status: expected.status, sourceId: expected.sourceId, attachment, read };
  } finally {
    await catalog.close();
  }
}

async function main() {
  if (process.argv[2]) {
    const target = resolve(process.argv[2]);
    await mkdir(dirname(target), { recursive: true });
    await mkdir(target);
    evidenceRoot = target;
  } else {
    evidenceRoot = await mkdtemp(join(tmpdir(), 'scholoom-library-consumer-'));
  }
  const installation = await checkInstallation();
  if (process.argv[3]) {
    const upgrade = await checkPublishedUpgrade(process.argv[3]);
    const path = join(evidenceRoot, 'upgrade-evidence.json');
    await writeFile(path, `${JSON.stringify({ installation, upgrade }, null, 2)}\n`);
    console.log(JSON.stringify({ status: 'passed', evidence: path }));
    return;
  }
  const legacyUpgrade = await checkV12Upgrade();
  const failedMigration = await checkFailedMigration();
  const newerSchema = await checkNewerSchema();
  const currentPackage = await checkCurrentPackage();
  const evidence = {
    status: 'passed',
    completedAt: new Date().toISOString(),
    runtime: { node: process.version, platform: process.platform, arch: process.arch },
    installation,
    legacyUpgrade,
    failedMigration,
    newerSchema,
    currentPackage,
  };
  const path = join(evidenceRoot, 'smoke-evidence.json');
  await writeFile(path, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(JSON.stringify({ status: 'passed', evidence: path }));
}

try {
  await main();
} catch (error) {
  const failure = {
    status: 'failed',
    failedAt: new Date().toISOString(),
    code: error?.code,
    message: error?.message,
    stack: error?.stack,
  };
  if (evidenceRoot)
    await writeFile(
      join(evidenceRoot, 'smoke-failure.json'),
      `${JSON.stringify(failure, null, 2)}\n`,
    ).catch(() => {});
  console.error(JSON.stringify(failure, null, 2));
  process.exitCode = 1;
}
