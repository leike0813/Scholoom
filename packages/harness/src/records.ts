import { randomUUID } from 'node:crypto';
import { chmod, lstat, readFile, rename, unlink } from 'node:fs/promises';
import { join } from 'node:path';
import { OperationError } from '@scholoom/protocol/core';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import type { Consumption } from './checkpoint.js';
import * as schema from './schema.js';

/** Native adapter owns a connection and exposes only harness tables. */
export class HarnessRecords {
  private readonly database: Database.Database;
  readonly db;
  constructor(internal: string, database?: Database.Database) {
    this.database =
      database ?? new Database(join(internal, 'project.sqlite'), { fileMustExist: true });
    this.database.pragma('busy_timeout = 1000');
    this.db = drizzle(this.database, { schema });
  }
  close(): void {
    this.database.close();
  }

  static async standalone(internal: string, projectId: string) {
    const filename = join(internal, 'project.sqlite');
    const existing = await lstat(filename).catch((error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return undefined;
    });
    if (existing && (!existing.isFile() || existing.nlink !== 1))
      throw new OperationError('permissionDenied', '会话仓储必须是专用的普通文件。');
    if (!existing) {
      const sql = await readFile(new URL('./initialize.sql', import.meta.url), 'utf8');
      const temporary = join(internal, `.initialize-${randomUUID()}.sqlite`);
      const database = new Database(temporary);
      try {
        database.transaction(() => {
          database.exec(sql);
          database
            .prepare('INSERT INTO harness_meta (key, value) VALUES (?, ?)')
            .run('standalone-domain', projectId);
          database.pragma('user_version = 1');
        })();
        database.close();
        await chmod(temporary, 0o600);
        await rename(temporary, filename);
      } finally {
        if (database.open) database.close();
        await unlink(temporary).catch((error: NodeJS.ErrnoException) => {
          if (error.code !== 'ENOENT') throw error;
        });
      }
    }
    let database: Database.Database | undefined;
    try {
      database = new Database(filename, { fileMustExist: true });
      if (database.pragma('user_version', { simple: true }) !== 1)
        throw new OperationError('protocolIncompatible', '会话仓储版本不受支持。');
      const binding = database
        .prepare("SELECT value FROM harness_meta WHERE key='standalone-domain'")
        .pluck()
        .get();
      if (binding !== projectId)
        throw new OperationError('instanceMismatch', '会话仓储属于另一个工作域。');
      const records = new HarnessRecords(internal, database);
      for (const table of Object.values(schema)) records.db.select().from(table).limit(0).all();
      return records;
    } catch (error) {
      database?.close();
      if (error instanceof OperationError) throw error;
      throw new OperationError('protocolIncompatible', '无法读取独立会话仓储结构，原件已保留。');
    }
  }

  confirmConsumption(
    sessionId: string,
    runId: string,
    value: Consumption,
    coveringIds: readonly string[] = value.instructionIds,
  ): boolean {
    return this.db.transaction((tx) => {
      const previous = tx
        .select()
        .from(schema.meta)
        .where(eq(schema.meta.key, `consumption:${runId}`))
        .get();
      const prior = previous ? (JSON.parse(previous.value) as Consumption) : undefined;
      const instructionIds = [
        ...new Set([...(prior?.instructionIds ?? []), ...value.instructionIds]),
      ];
      const covers = instructionIds.every((id) => coveringIds.includes(id));
      if (!covers && value.instructionIds.some((id) => !prior?.instructionIds.includes(id)))
        throw new OperationError('invalidRequest', '消费引用未覆盖累计确认的指令。');
      let changed = false;
      for (const id of value.instructionIds) {
        const instruction = tx
          .select()
          .from(schema.instructions)
          .where(eq(schema.instructions.id, id))
          .get();
        if (!instruction || instruction.sessionId !== sessionId)
          throw new OperationError('invalidRequest', '指令不属于当前执行。');
        if (instruction.consumed) continue;
        const message = tx.select().from(schema.messages).where(eq(schema.messages.id, id)).get();
        if (!message) throw new OperationError('unavailable', '指令消息缺失，停止确认。');
        tx.update(schema.instructions)
          .set({ consumed: true })
          .where(eq(schema.instructions.id, id))
          .run();
        tx.update(schema.messages)
          .set({ value: { ...message.value, state: 'consumed' } })
          .where(eq(schema.messages.id, id))
          .run();
        changed = true;
      }
      if (covers && (changed || previous)) {
        const confirmed = {
          ...value,
          instructionIds,
        };
        tx.insert(schema.meta)
          .values({ key: `consumption:${runId}`, value: JSON.stringify(confirmed) })
          .onConflictDoUpdate({
            target: schema.meta.key,
            set: { value: JSON.stringify(confirmed) },
          })
          .run();
      }
      return changed;
    });
  }

  restore(projectId: string): void {
    this.db.transaction((tx) => {
      for (const row of tx.select().from(schema.delegations).all()) {
        const value = structuredClone(row.value);
        const previousProjectId = value.projectId;
        const rebind = (ref: { source: string; projectId?: string }) => {
          if (ref.source === 'project' && ref.projectId === previousProjectId)
            ref.projectId = projectId;
        };
        value.projectId = projectId;
        for (const material of value.request.workPackage.materials) rebind(material.ref);
        for (const output of value.request.workPackage.outputs)
          if (output.kind === 'save') rebind(output.ref);
        for (const item of value.reads) rebind(item.ref);
        for (const item of value.writes) rebind(item.ref);
        for (const item of value.report?.artifacts ?? []) rebind(item.ref);
        for (const item of value.artifacts) rebind(item.resource.ref);
        if (['accepted', 'running', 'cancelling'].includes(value.state)) {
          value.state = 'interrupted';
          value.resultState = 'unknown';
        }
        tx.update(schema.delegations).set({ value }).where(eq(schema.delegations.id, row.id)).run();
      }
      for (const row of tx.select().from(schema.sessions).all()) {
        tx.update(schema.sessions)
          .set({
            value: {
              ...row.value,
              projectId,
              state: ['running', 'queued', 'cancelling'].includes(row.value.state)
                ? 'interrupted'
                : row.value.state,
            },
          })
          .where(eq(schema.sessions.id, row.id))
          .run();
      }
      for (const row of tx.select().from(schema.runs).all()) {
        if (['running', 'queued', 'cancelling'].includes(row.value.state))
          tx.update(schema.runs)
            .set({ value: { ...row.value, state: 'interrupted', remoteOutcome: 'unknown' } })
            .where(eq(schema.runs.id, row.id))
            .run();
      }
      for (const row of tx.select().from(schema.instances).all())
        tx.update(schema.instances)
          .set({ value: { ...row.value, state: 'exited' } })
          .where(eq(schema.instances.id, row.id))
          .run();
    });
  }
}
