import { createHash, randomUUID } from 'node:crypto';
import { access, readFile } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import {
  atomicPrivateFile,
  type ProcessAdmission,
  privateDirectory,
  runCommand,
} from '@scholoom/platform/node';
import { type CallContext, compileContract, OperationError } from '@scholoom/protocol/core';
import {
  type LiteratureRuntimeResult,
  type ResearchModuleInputs,
  researchModuleOperations,
} from '@scholoom/protocol/research';
import type { ExecutionResourcePort, ResourceEvidence } from '@scholoom/protocol/resources';

type Input = ResearchModuleInputs['research.literatureRuntime'];
type SourcePorts = {
  describe: (
    ref: ResourceEvidence['ref'],
  ) => Promise<{ basis: string; format: string; name: string }>;
  read: (
    input: Parameters<ExecutionResourcePort['read']>[0],
  ) => Promise<
    Pick<
      Awaited<ReturnType<ExecutionResourcePort['read']>>,
      'data' | 'unit' | 'offset' | 'size' | 'truncated' | 'nextOffset'
    >
  >;
};
type Options = {
  python?: string | undefined;
  processes: ProcessAdmission;
  directory(context: CallContext, originInstructionId: string): string;
  check(context: CallContext): Promise<void>;
  resources(context: CallContext): SourcePorts;
};
type Receipt = { input: Input; result?: LiteratureRuntimeResult };
const contract = compileContract(researchModuleOperations['research.literatureRuntime']);
const bundle = fileURLToPath(new URL('./literature-analysis/', import.meta.url));

/** Trusted deterministic Python, isolated by invocation, with durable no-replay operation receipts. */
export class LiteratureRuntime {
  private readonly active = new Map<
    string,
    { input: Input; result: Promise<LiteratureRuntimeResult> }
  >();
  constructor(private readonly options: Options) {}

  async call(input: Input, context: CallContext): Promise<LiteratureRuntimeResult> {
    if (!contract.params(input) || Buffer.byteLength(JSON.stringify(input)) > 524288)
      throw new OperationError('invalidRequest', '文献运行时请求无效或超过范围。');
    if (
      context.role !== 'execution' ||
      !context.projectId ||
      context.projectId === 'application' ||
      !context.sessionId ||
      !context.runId ||
      !context.instanceId ||
      !context.signal
    )
      throw new OperationError('permissionDenied', '文献运行时需要所属项目的可信执行。');
    await this.options.check(context);
    context.signal.throwIfAborted();
    const directory = this.options.directory(context, input.originInstructionId);
    const running = this.active.get(directory);
    if (running) {
      if (!isDeepStrictEqual(running.input, input))
        throw new OperationError('invalidRequest', '本次分析仍有未完成操作。');
      const signal = context.signal;
      let abort = () => {};
      let result: LiteratureRuntimeResult;
      try {
        result = await Promise.race([
          running.result,
          new Promise<never>((_resolve, reject) => {
            abort = () => reject(signal.reason);
            signal.addEventListener('abort', abort, { once: true });
            if (signal.aborted) abort();
          }),
        ]);
      } finally {
        signal.removeEventListener('abort', abort);
      }
      await this.options.check(context);
      return result;
    }
    const result = this.execute(input, context, directory);
    this.active.set(directory, { input, result });
    try {
      return await result;
    } finally {
      this.active.delete(directory);
    }
  }

  private async json<T>(path: string): Promise<T | undefined> {
    try {
      return JSON.parse(await readFile(path, 'utf8')) as T;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
      throw error;
    }
  }

  private result(value: unknown): LiteratureRuntimeResult {
    if (!contract.result(value) || Buffer.byteLength(JSON.stringify(value)) > 1048576)
      throw new OperationError('outcomeUnknown', '文献运行时结果无效或超过范围，请核查原操作。');
    const result = value as LiteratureRuntimeResult;
    if (result.artifacts?.some((item) => Buffer.byteLength(item.content) > 262144))
      throw new OperationError('outcomeUnknown', '文献运行时产物超过字节范围，请核查原操作。');
    return result;
  }

  private async execute(
    input: Input,
    context: CallContext,
    directory: string,
  ): Promise<LiteratureRuntimeResult> {
    const python = this.options.python;
    if (!python || !isAbsolute(python))
      throw new OperationError('unavailable', '请先由宿主配置已准备的文献分析Python环境。');
    const sourcePorts = this.options.resources(context);
    const authorize = async (source: ResourceEvidence) => {
      context.signal?.throwIfAborted();
      await this.options.check(context);
      const descriptor = await sourcePorts.describe(source.ref);
      if (descriptor.basis !== source.basis)
        throw new OperationError('contentChanged', '原文献版本已变化。');
      return descriptor;
    };
    await privateDirectory(directory);
    const boundSource = await this.json<ResourceEvidence>(join(directory, 'source.json'));
    const source = input.command === 'initialize' ? input.source : boundSource;
    if (!source) throw new OperationError('invalidRequest', '缺少本次分析的原文依据。');
    const descriptor = await authorize(source);
    const receipts = join(directory, 'operations');
    await privateDirectory(receipts);
    const filename = `${createHash('sha256').update(input.operationId).digest('hex')}.json`;
    const saved = await this.json<Receipt>(join(receipts, filename));
    if (saved) {
      if (!isDeepStrictEqual(saved.input, input))
        throw new OperationError('invalidRequest', '操作身份已用于不同文献运行请求。');
      if (!saved.result)
        throw new OperationError('outcomeUnknown', '原运行时操作效果待核查，未自动重放。');
      const result = this.result(saved.result);
      await authorize(source);
      return result;
    }
    try {
      await Promise.all([
        access(join(bundle, 'skill_graph', 'product_runtime.py')),
        access(join(bundle, 'source/literature-analysis/scripts/analysis_runtime/runtime.py')),
      ]);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      throw new OperationError('unavailable', '文献分析 Python 桥或源运行资源缺失，请检查安装。');
    }
    let sourcePath: string | undefined;
    if (input.command === 'initialize') {
      if (!['text', 'pdf'].includes(descriptor.format))
        throw new OperationError('invalidRequest', '当前文献分析支持文本或PDF原文。');
      if (boundSource)
        throw new OperationError('invalidRequest', '已有分析不能以新操作重新初始化。');
      const chunks: Buffer[] = [];
      let offset = 0;
      let bytes = 0;
      for (;;) {
        const part = await sourcePorts.read({
          ref: source.ref,
          basis: source.basis,
          encoding: 'base64',
          offset,
          limit: 262144,
        });
        if (part.unit !== 'byte' || part.offset !== offset)
          throw new OperationError('unavailable', '原文分段读取不符合字节契约。');
        const chunk = Buffer.from(part.data, 'base64');
        bytes += chunk.length;
        if (bytes > 8 * 1024 * 1024) throw new OperationError('tooLarge', '本次分析原文超过8MiB。');
        chunks.push(chunk);
        if (part.nextOffset === undefined) {
          if (part.truncated || offset + chunk.length !== part.size)
            throw new OperationError('unavailable', '原文快照不完整。');
          break;
        }
        if (part.nextOffset <= offset || part.nextOffset !== offset + chunk.length)
          throw new OperationError('unavailable', '原文读取游标无效。');
        offset = part.nextOffset;
      }
      await authorize(source);
      const name = descriptor.format === 'pdf' ? 'source.pdf' : 'source.txt';
      await atomicPrivateFile(directory, name, Buffer.concat(chunks));
      sourcePath = join(directory, name);
    } else if (
      input.source ||
      input.language ||
      input.scoreOnly !== undefined ||
      input.identifier !== undefined
    ) {
      throw new OperationError('invalidRequest', '接续不能更改已固化的文献输入。');
    }
    const reservation = this.options.processes.reserve(false, randomUUID());
    try {
      await reservation.ready;
      await authorize(source);
      await atomicPrivateFile(receipts, filename, JSON.stringify({ input }));
      if (sourcePath) await atomicPrivateFile(directory, 'source.json', JSON.stringify(source));
      const result = await runCommand(
        {
          executable: python,
          args: [
            '-B',
            '-c',
            'import sys; sys.path.insert(0, sys.argv[1]); from skill_graph.product_runtime import main; main()',
            bundle,
          ],
          cwd: directory,
          input: JSON.stringify({
            command: input.command,
            stage: input.stage,
            payload: input.payload,
            ...(sourcePath
              ? {
                  source_path: sourcePath,
                  language: input.language ?? 'zh-CN',
                  score_only: input.scoreOnly ?? false,
                  identifier: input.identifier ?? '',
                }
              : {}),
          }),
          timeoutMs: 120000,
        },
        {
          signal: context.signal,
          reservation,
          authorize: () => authorize(source),
          env: { PYTHONDONTWRITEBYTECODE: '1', PYTHONNOUSERSITE: '1' },
        },
      );
      await authorize(source);
      if (result.code !== 0)
        throw new OperationError(
          'unavailable',
          `文献运行时退出(${result.code})：${result.stderr.slice(-2048)}`,
        );
      let response: unknown;
      try {
        response = JSON.parse(result.stdout);
      } catch {
        throw new OperationError('unavailable', '文献运行时没有返回单一JSON结果。');
      }
      const validated = this.result(response);
      await atomicPrivateFile(receipts, filename, JSON.stringify({ input, result: response }));
      return validated;
    } finally {
      reservation.release();
    }
  }
}
