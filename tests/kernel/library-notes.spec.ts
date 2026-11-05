import childProcess, { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  open,
  readdir,
  readFile,
  rename,
  symlink,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { createRequire, syncBuiltinESMExports } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { LiteratureCatalog } from '../../packages/library/dist/node.js';

test('library notes share Markdown, reject stale revisions and recover an independent backup', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-notes-'));
  const catalog = new LiteratureCatalog(join(root, 'profile'), () => {});
  const actor = { kind: 'human', id: 'notes-test' } as const;
  await catalog.initialize();
  try {
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const libraryId = catalog.status().id;
    const input = { libraryId, noteId: randomUUID(), title: 'Independent note', content: '' };
    const empty = await catalog.createNote(input, actor);
    expect(empty.content).toBe('');
    const saved = await catalog.saveNote(
      {
        libraryId,
        noteId: input.noteId,
        expectedRevision: empty.note.revision,
        basis: empty.basis,
        content: '# Evidence\n\nKnown Markdown.\n',
      },
      actor,
    );
    expect((await catalog.note({ libraryId, noteId: input.noteId })).content).toBe(
      '# Evidence\n\nKnown Markdown.\n',
    );
    await expect(
      catalog.saveNote(
        {
          libraryId,
          noteId: input.noteId,
          expectedRevision: empty.note.revision,
          basis: empty.basis,
          content: 'stale',
        },
        actor,
      ),
    ).rejects.toMatchObject({ code: 'contentChanged' });
    expect((await catalog.createNote(input, actor)).note.revision).toBe(saved.note.revision);
    const backup = await catalog.backup();
    await catalog.saveNote(
      {
        libraryId,
        noteId: input.noteId,
        expectedRevision: saved.note.revision,
        basis: saved.basis,
        content: 'Later work',
      },
      actor,
    );
    const restored = await catalog.restore(backup.id, join(root, 'restored'));
    const copy = new LiteratureCatalog(restored.directory, () => {});
    await copy.initialize();
    try {
      expect(copy.status()).toMatchObject({ write: false, send: false });
      expect(copy.status().id).not.toBe(libraryId);
      expect((await copy.note({ libraryId: copy.status().id, noteId: input.noteId })).content).toBe(
        '# Evidence\n\nKnown Markdown.\n',
      );
      expect((await catalog.note({ libraryId, noteId: input.noteId })).content).toBe('Later work');
    } finally {
      await copy.close();
    }
    expect(
      await readFile(join(catalog.directory, 'before-migration-v6.sqlite')).catch(() => null),
    ).toBeNull();
  } finally {
    await catalog.close();
  }
});

test('reading conversion preserves the original record and parent trash preserves independent note state', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-note-origin-'));
  const catalog = new LiteratureCatalog(join(root, 'profile'), () => {});
  const actor = { kind: 'human', id: 'notes-test' } as const;
  await catalog.initialize();
  try {
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const libraryId = catalog.status().id;
    const path = join(root, 'paper.txt');
    await writeFile(path, 'Known original evidence.');
    const batch = catalog.importFiles({
      batchId: randomUUID(),
      paths: [path],
      storage: 'managed',
      purpose: 'body',
      version: 'published',
      origin: 'notes-fixture',
    });
    await expect.poll(() => catalog.batch({ batchId: batch.id }).batch.state).toBe('completed');
    const entry = catalog.batch({ batchId: batch.id }).entries[0]!;
    const attachment = (await catalog.attachments({ sourceId: entry.sourceId! })).attachments[0]!;
    const record = await catalog.saveReadingRecord({
      recordId: randomUUID(),
      attachmentId: attachment.id,
      materialVersionId: attachment.materialVersionId,
      kind: 'note',
      quote: 'Known original evidence.',
      body: 'My interpretation.',
    });
    const converted = await catalog.createNote(
      {
        libraryId,
        noteId: randomUUID(),
        title: 'From annotation',
        content: '',
        recordId: record.id,
        recordRevision: record.revision,
      },
      actor,
    );
    expect(converted.note.origin).toEqual(record);
    expect(converted.note.sourceId).toBe(entry.sourceId);
    expect(converted.content).toBe('> Known original evidence.\n\nMy interpretation.');
    expect(catalog.readingRecord(record.id)).toEqual(record);
    const provenanceBackup = await catalog.backup();
    const active = await catalog.createNote(
      {
        libraryId,
        noteId: randomUUID(),
        title: 'Active child',
        content: 'child',
        sourceId: entry.sourceId!,
      },
      actor,
    );
    const independent = await catalog.createNote(
      { libraryId, noteId: randomUUID(), title: 'Independent', content: 'keep' },
      actor,
    );
    const change = (
      kind: 'source' | 'note',
      id: string,
      expectedRevision: number,
      action: 'trash' | 'restore' | 'purge',
    ) =>
      catalog.changeTrash(
        { libraryId, requestId: randomUUID(), target: { kind, id }, expectedRevision, action },
        actor,
      );
    await change('note', converted.note.id, converted.note.revision, 'trash');
    const source = catalog.get(entry.sourceId!);
    await change('source', source.id, source.revision, 'trash');
    await expect(catalog.note({ libraryId, noteId: active.note.id })).rejects.toMatchObject({
      code: 'objectDeleted',
    });
    expect(catalog.notes({ libraryId, sourceId: null }).notes.map((note) => note.id)).toEqual([
      independent.note.id,
    ]);
    await change('source', source.id, source.revision + 1, 'restore');
    expect((await catalog.note({ libraryId, noteId: active.note.id })).content).toBe('child');
    await expect(catalog.note({ libraryId, noteId: converted.note.id })).rejects.toMatchObject({
      code: 'objectDeleted',
    });
    await change('note', converted.note.id, converted.note.revision + 1, 'restore');
    expect((await catalog.note({ libraryId, noteId: converted.note.id })).note.origin).toEqual(
      record,
    );
    await change('source', source.id, source.revision + 2, 'trash');
    const purged = await change('source', source.id, source.revision + 3, 'purge');
    expect(purged.state).toBe('committed');
    await expect(catalog.note({ libraryId, noteId: active.note.id })).rejects.toMatchObject({
      code: 'objectDeleted',
    });
    expect((await catalog.note({ libraryId, noteId: independent.note.id })).content).toBe('keep');
    expect(await readdir(join(catalog.directory, 'notes', converted.note.id))).toHaveLength(0);
    expect(await readdir(join(catalog.directory, 'notes', active.note.id))).toHaveLength(0);
    const restored = await catalog.restore(provenanceBackup.id, join(root, 'provenance-copy'));
    const copy = new LiteratureCatalog(restored.directory, () => {});
    await copy.initialize();
    try {
      const copyNote = await copy.note({ libraryId: copy.status().id, noteId: converted.note.id });
      expect(copyNote.note.origin).toEqual(record);
      expect(copyNote.content).toBe('> Known original evidence.\n\nMy interpretation.');
      expect((await copy.readAttachment({ attachmentId: attachment.id })).base64).toBe(
        Buffer.from('Known original evidence.').toString('base64'),
      );
    } finally {
      await copy.close();
    }
    expect(
      catalog.trashHistory({ libraryId, target: { kind: 'note', id: converted.note.id } })
        .records[0],
    ).toMatchObject({ state: 'purged', actor });
  } finally {
    await catalog.close();
  }
});

test('external edits and revoked in-flight saves never replace a confirmed note', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-note-protection-'));
  const catalog = new LiteratureCatalog(root, () => {});
  const actor = { kind: 'human', id: 'notes-test' } as const;
  await catalog.initialize();
  try {
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const libraryId = catalog.status().id,
      noteId = randomUUID();
    const saved = await catalog.createNote(
      { libraryId, noteId, title: 'Protected', content: 'original' },
      actor,
    );
    const saving = catalog.saveNote(
      {
        libraryId,
        noteId,
        expectedRevision: saved.note.revision,
        basis: saved.basis,
        content: 'revoked',
      },
      actor,
    );
    catalog.grant({ read: true, write: false, send: false, autoBackup: false });
    await expect(saving).rejects.toMatchObject({ code: 'permissionDenied' });
    expect((await catalog.note({ libraryId, noteId })).content).toBe('original');
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const files = await readdir(join(catalog.directory, 'notes', noteId));
    for (const file of files)
      await writeFile(join(catalog.directory, 'notes', noteId, file), 'external');
    await expect(catalog.note({ libraryId, noteId })).rejects.toMatchObject({
      code: 'contentChanged',
    });
    await expect(
      catalog.saveNote(
        {
          libraryId,
          noteId,
          expectedRevision: saved.note.revision,
          basis: saved.basis,
          content: 'overwrite',
        },
        actor,
      ),
    ).rejects.toMatchObject({ code: 'contentChanged' });
  } finally {
    await catalog.close();
  }
});

test('a special note file cannot block saving or closing the catalog', async () => {
  test.skip(process.platform === 'win32', 'FIFO fixture requires a POSIX filesystem');
  const root = await mkdtemp(join(tmpdir(), 'scholoom-note-fifo-'));
  const catalog = new LiteratureCatalog(root, () => {});
  const actor = { kind: 'human', id: 'notes-test' } as const;
  let path = '';
  let saving: Promise<unknown> | undefined;
  await catalog.initialize();
  try {
    catalog.grant({ read: true, write: true, send: false, autoBackup: false });
    const libraryId = catalog.status().id;
    const saved = await catalog.createNote(
      { libraryId, noteId: randomUUID(), title: 'Special file', content: 'confirmed' },
      actor,
    );
    path = join(catalog.directory, 'notes', saved.note.id, saved.basis.split(':')[1]!);
    await unlink(path);
    execFileSync('mkfifo', [path]);
    let settled = false;
    saving = catalog
      .saveNote(
        {
          libraryId,
          noteId: saved.note.id,
          expectedRevision: saved.note.revision,
          basis: saved.basis,
          content: 'must not commit',
        },
        actor,
      )
      .catch((error: unknown) => error)
      .finally(() => {
        settled = true;
      });
    await expect.poll(() => settled, { timeout: 2000 }).toBe(true);
    expect(await saving).toMatchObject({ code: 'unavailable' });
  } finally {
    if (path) {
      const writer = await open(path, constants.O_WRONLY | constants.O_NONBLOCK).catch(() => null);
      await writer?.close();
    }
    await saving;
    await catalog.close();
  }
});

for (const swapAt of [1, 2]) {
  test(`note purge cannot follow a parent replaced during file deletion ${swapAt}`, async () => {
    test.skip(process.platform === 'win32', 'Live cwd rename fixture requires POSIX semantics');
    const root = await mkdtemp(join(tmpdir(), 'scholoom-note-purge-race-'));
    const catalog = new LiteratureCatalog(root, () => {});
    const actor = { kind: 'human', id: 'notes-test' } as const;
    await catalog.initialize();
    const original = childProcess.execFile;
    try {
      catalog.grant({ read: true, write: true, send: false, autoBackup: false });
      const libraryId = catalog.status().id;
      const saved = await catalog.createNote(
        { libraryId, noteId: randomUUID(), title: 'Deletion race', content: 'owned' },
        actor,
      );
      const directory = join(catalog.directory, 'notes', saved.note.id);
      const external = join(root, 'external');
      const filename = saved.basis.split(':')[1]!;
      await mkdir(external);
      await writeFile(join(external, filename), 'external later work');
      const target = { kind: 'note', id: saved.note.id } as const;
      await catalog.changeTrash(
        { libraryId, target, requestId: randomUUID(), expectedRevision: 1, action: 'trash' },
        actor,
      );
      let calls = 0;
      childProcess.execFile = ((
        file: string,
        args: readonly string[] = [],
        options: childProcess.ExecFileOptions = {},
        callback?: unknown,
      ) => {
        const arguments_ = [...args];
        if (options.cwd === directory && ++calls === swapAt) {
          // Replace the path after the child has checked its cwd and immediately before unlink.
          arguments_[2] = `(function () {
            const fs = require('node:fs');
            const unlink = fs.unlinkSync;
            fs.unlinkSync = function (name) {
              fs.renameSync(${JSON.stringify(directory)}, ${JSON.stringify(`${directory}-held`)});
              fs.symlinkSync(${JSON.stringify(external)}, ${JSON.stringify(directory)});
              return unlink(name);
            };
          })();${arguments_[2]}`;
        }
        return Reflect.apply(original, childProcess, [file, arguments_, options, callback]);
      }) as typeof childProcess.execFile;
      syncBuiltinESMExports();
      const result = await catalog.changeTrash(
        { libraryId, target, requestId: randomUUID(), expectedRevision: 2, action: 'purge' },
        actor,
      );
      expect(calls).toBe(swapAt);
      expect(result).toMatchObject({ state: 'pending', error: { code: 'contentChanged' } });
      expect(await readFile(join(external, filename), 'utf8')).toBe('external later work');
    } finally {
      childProcess.execFile = original;
      syncBuiltinESMExports();
      await catalog.close();
    }
  });
}

test('a real version-six database upgrades with a readable pre-migration copy', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-note-migration-'));
  let catalog = new LiteratureCatalog(root, () => {});
  await catalog.initialize();
  catalog.grant({ read: true, write: true, send: false, autoBackup: false });
  const libraryId = catalog.status().id;
  await catalog.close();
  const require = createRequire(new URL('../../packages/library/package.json', import.meta.url));
  const Database = require('better-sqlite3');
  const old = new Database(join(root, 'library', 'library.sqlite'));
  old.exec(
    'DROP TABLE notes; DROP TABLE note_versions; DELETE FROM __drizzle_migrations WHERE created_at = 1793800000000; PRAGMA user_version=6',
  );
  old.close();
  catalog = new LiteratureCatalog(root, () => {});
  await catalog.initialize();
  try {
    expect(catalog.status()).toMatchObject({ id: libraryId, write: true, send: false });
    const copy = new Database(join(root, 'library', 'before-migration-v6.sqlite'), {
      readonly: true,
    });
    try {
      expect(copy.pragma('user_version', { simple: true })).toBe(6);
    } finally {
      copy.close();
    }
    const note = await catalog.createNote(
      { libraryId, noteId: randomUUID(), title: 'After upgrade', content: 'migrated' },
      { kind: 'human', id: 'notes-test' },
    );
    expect(note.content).toBe('migrated');
  } finally {
    await catalog.close();
  }
});

test('publication rechecks trusted Agent authority and purge refuses a replaced note directory', async () => {
  const root = await mkdtemp(join(tmpdir(), 'scholoom-note-authority-'));
  const catalog = new LiteratureCatalog(join(root, 'profile'), () => {});
  const actor = { kind: 'agent', id: 'trusted-session' } as const;
  await catalog.initialize();
  try {
    catalog.grant({ read: true, write: true, send: true, autoBackup: false });
    const libraryId = catalog.status().id,
      noteId = randomUUID();
    const saved = await catalog.createNote(
      { libraryId, noteId, title: 'Bound authority', content: 'confirmed' },
      actor,
    );
    let send = true;
    const saving = catalog.saveNote(
      {
        libraryId,
        noteId,
        expectedRevision: saved.note.revision,
        basis: saved.basis,
        content: 'must not commit',
      },
      actor,
      undefined,
      () => {
        if (!send) throw Object.assign(new Error('revoked'), { code: 'permissionDenied' });
      },
    );
    send = false;
    await expect(saving).rejects.toMatchObject({ code: 'permissionDenied' });
    expect((await catalog.note({ libraryId, noteId })).note.revision).toBe(saved.note.revision);
    const target = { kind: 'note', id: noteId } as const;
    await catalog.changeTrash(
      { libraryId, target, requestId: randomUUID(), expectedRevision: 1, action: 'trash' },
      actor,
    );
    const directory = join(catalog.directory, 'notes', noteId),
      held = `${directory}-held`,
      external = join(root, 'external');
    await mkdir(external);
    await writeFile(join(external, 'sentinel.txt'), 'external must survive');
    await rename(directory, held);
    await symlink(external, directory, 'junction');
    const request = {
      libraryId,
      target,
      requestId: randomUUID(),
      expectedRevision: 2,
      action: 'purge',
    } as const;
    const result = await catalog.changeTrash(request, actor);
    expect(result).toMatchObject({ state: 'pending', error: { code: 'permissionDenied' } });
    expect(await readFile(join(external, 'sentinel.txt'), 'utf8')).toBe('external must survive');
    await unlink(directory);
    await rename(held, directory);
    expect((await catalog.changeTrash(request, actor)).state).toBe('committed');
    expect(await readdir(directory)).toHaveLength(0);
    const missingId = randomUUID();
    await catalog.createNote(
      { libraryId, noteId: missingId, title: 'Missing body directory', content: 'moved original' },
      actor,
    );
    const missingDirectory = join(catalog.directory, 'notes', missingId),
      movedDirectory = join(root, 'moved-note');
    await rename(missingDirectory, movedDirectory);
    const missingTarget = { kind: 'note', id: missingId } as const;
    await catalog.changeTrash(
      {
        libraryId,
        target: missingTarget,
        requestId: randomUUID(),
        expectedRevision: 1,
        action: 'trash',
      },
      actor,
    );
    expect(
      (
        await catalog.changeTrash(
          {
            libraryId,
            target: missingTarget,
            requestId: randomUUID(),
            expectedRevision: 2,
            action: 'purge',
          },
          actor,
        )
      ).state,
    ).toBe('committed');
    const [movedFile] = await readdir(movedDirectory);
    expect(await readFile(join(movedDirectory, movedFile!), 'utf8')).toBe('moved original');
  } finally {
    await catalog.close();
  }
});
