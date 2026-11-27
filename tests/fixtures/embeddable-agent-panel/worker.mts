// Managed execution worker for the standalone fixture. The model is deterministic and
// local: it streams a reply, can write one result file, and can be cancelled mid-run.
import { access, readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';

type WorkerModule = {
  startExecutionWorker: (graphs?: unknown, adapters?: Record<string, unknown>) => void;
  url: string;
};

type ChatMessageLike = { getType(): string; content?: unknown };

/** Mirrors the provider callback used by ChatAnthropic; the legacy aggregate path omits it. */
type ChatRunManager = {
  handleLLMNewToken(
    token: string,
    idx?: unknown,
    runId?: string,
    parentRunId?: string,
    tags?: string[],
    fields?: { chunk?: unknown },
  ): Promise<void> | void;
};

type ChatModelConstructor = new (
  fields: Record<string, unknown>,
) => {
  bindTools(tools: unknown[]): unknown;
};

async function repositoryFallback(path: string): Promise<string | undefined> {
  try {
    await access(new URL('../../../pnpm-workspace.yaml', import.meta.url));
    return new URL(path, import.meta.url).href;
  } catch {
    return undefined;
  }
}

async function loadWorkerModule(): Promise<WorkerModule> {
  let reason = 'unknown';
  try {
    const url = import.meta.resolve('@scholoom/harness/worker');
    const module = (await import(url)) as {
      startExecutionWorker: WorkerModule['startExecutionWorker'];
    };
    return { ...module, url };
  } catch (error) {
    reason = error instanceof Error ? error.message : String(error);
  }
  const fallback = await repositoryFallback('../../../packages/harness/dist/execution-driver.js');
  if (fallback) {
    try {
      const module = (await import(fallback)) as {
        startExecutionWorker: WorkerModule['startExecutionWorker'];
      };
      return { ...module, url: fallback };
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`无法载入 harness worker: ${reason}`);
}

/** LangChain lives in the harness dependency tree, so it resolves with the harness. */
async function loadLangChain(harnessUrl: string) {
  const require = createRequire(import.meta.url);
  const root = dirname(
    require.resolve('@langchain/core/package.json', {
      paths: [dirname(fileURLToPath(harnessUrl))],
    }),
  );
  const manifest = JSON.parse(await readFile(join(root, 'package.json'), 'utf8')) as {
    exports: Record<string, { import: { default: string } }>;
  };
  const entry = (subpath: string) =>
    pathToFileURL(join(root, manifest.exports[subpath]?.import.default ?? '')).href;
  return {
    chatModels: (await import(entry('./language_models/chat_models'))) as {
      BaseChatModel: ChatModelConstructor;
    },
    messages: (await import(entry('./messages'))) as {
      AIMessageChunk: new (fields: Record<string, unknown>) => unknown;
    },
    outputs: (await import(entry('./outputs'))) as {
      ChatGenerationChunk: new (fields: Record<string, unknown>) => unknown;
    },
  };
}

const workerModule = await loadWorkerModule();
const { chatModels, messages, outputs } = await loadLangChain(workerModule.url);
const { BaseChatModel } = chatModels;
const { AIMessageChunk } = messages;
const { ChatGenerationChunk } = outputs;

class FixtureModel extends BaseChatModel {
  declare private readonly signal: AbortSignal;
  declare private readonly admission: { acquire(): Promise<string>; release(id: string): void };

  constructor(fields: Record<string, unknown>) {
    super(fields);
    this.signal = fields.signal as AbortSignal;
    this.admission = fields.admission as {
      acquire(): Promise<string>;
      release(id: string): void;
    };
  }

  _llmType(): string {
    return 'scholoom-embeddable-fixture';
  }

  bindTools(): unknown {
    return this;
  }

  async _generate(messages: unknown[]): Promise<{ generations: unknown[] }> {
    const generations: unknown[] = [];
    for await (const chunk of this._streamResponseChunks(messages)) generations.push(chunk);
    return { generations };
  }

  async *_streamResponseChunks(
    messages: unknown[],
    _options?: unknown,
    runManager?: ChatRunManager,
  ) {
    const list = messages as ChatMessageLike[];
    const direction = JSON.stringify(
      list.filter((message) => message.getType() === 'human').at(-1)?.content ?? '',
    );
    const lease = await this.admission.acquire();
    try {
      if (direction.includes('cancel')) {
        for (const part of ['已收到取消测试。', '正在保持执行。', '取消尚未确认。']) {
          const generation = new ChatGenerationChunk({
            text: part,
            message: new AIMessageChunk({ content: part }),
          });
          await runManager?.handleLLMNewToken(part, undefined, undefined, undefined, undefined, {
            chunk: generation,
          });
          yield generation;
          await delay(400, undefined, { signal: this.signal });
        }
        await delay(600_000, undefined, { signal: this.signal });
        return;
      }
      if (direction.includes('detach')) {
        const started = '已开始处理，等待宿主重新挂载。';
        const generation = new ChatGenerationChunk({
          text: started,
          message: new AIMessageChunk({ content: started }),
        });
        await runManager?.handleLLMNewToken(started, undefined, undefined, undefined, undefined, {
          chunk: generation,
        });
        yield generation;
        await delay(2_500, undefined, { signal: this.signal });
        const finished = '处理完成，执行在卸载后继续。';
        const final = new ChatGenerationChunk({
          text: finished,
          message: new AIMessageChunk({ content: finished }),
        });
        await runManager?.handleLLMNewToken(finished, undefined, undefined, undefined, undefined, {
          chunk: final,
        });
        yield final;
        return;
      }
      const text = `已收到指令：${direction.slice(0, 200)}`;
      for (const part of text.match(/.{1,24}/gs) ?? [text]) {
        const generation = new ChatGenerationChunk({
          text: part,
          message: new AIMessageChunk({ content: part }),
        });
        await runManager?.handleLLMNewToken(part, undefined, undefined, undefined, undefined, {
          chunk: generation,
        });
        yield generation;
        await delay(30, undefined, { signal: this.signal });
      }
    } finally {
      this.admission.release(lease);
    }
  }
}

workerModule.startExecutionWorker(undefined, {
  fixture: {
    create(_selection: unknown, context: { signal: AbortSignal; admission: unknown }) {
      return new FixtureModel({
        maxRetries: 0,
        signal: context.signal,
        admission: context.admission,
      });
    },
  },
});
