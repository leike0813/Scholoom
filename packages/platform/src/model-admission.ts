import { OperationError } from '@scholoom/protocol/core';
import type { ModelBudget, ModelExecution, ModelSelection } from '@scholoom/protocol/models';

export function createModelBudget(maxRequests = 32): ModelBudget {
  if (!Number.isSafeInteger(maxRequests) || maxRequests < 1)
    throw new OperationError('invalidRequest', '模型请求预算无效。');
  let requests = 0;
  return {
    consume() {
      if (requests >= maxRequests)
        throw new OperationError(
          'resourceLimit',
          `本次推进达到 ${maxRequests} 次模型请求上限；成果已保留，可显式继续。`,
        );
      requests++;
    },
  };
}

/** Shared by model handles that draw from the same host capacity. */
export class ModelRequestAdmission {
  private active = false;
  private readonly waiters: Array<() => void> = [];

  async reserve(signal: AbortSignal, authorize: () => void): Promise<() => void> {
    signal.throwIfAborted();
    authorize();
    if (this.active) {
      await new Promise<void>((resolve, reject) => {
        const wake = () => {
          signal.removeEventListener('abort', abort);
          try {
            signal.throwIfAborted();
            authorize();
            resolve();
          } catch (error) {
            reject(error);
            this.release();
          }
        };
        const abort = () => {
          const index = this.waiters.indexOf(wake);
          if (index >= 0) this.waiters.splice(index, 1);
          reject(signal.reason);
        };
        this.waiters.push(wake);
        signal.addEventListener('abort', abort, { once: true });
      });
    } else {
      this.active = true;
    }
    let released = false;
    return () => {
      if (released) return;
      released = true;
      this.release();
    };
  }

  execution(
    selection: ModelSelection,
    authorize: () => void | Promise<void>,
    signal: AbortSignal,
    confirm: () => void = () => {},
    budget: ModelBudget = createModelBudget(),
  ): ModelExecution {
    let nextLease = 0;
    const leases = new Map<string, () => void>();
    return {
      selection,
      budget,
      acquire: async (requestSignal, deadlineMs) => {
        const request = requestSignal ? AbortSignal.any([signal, requestSignal]) : signal;
        const checkDeadline = () => {
          if (deadlineMs !== undefined && Date.now() >= deadlineMs)
            throw new OperationError('resourceLimit', '模型名额等待超时。');
        };
        request.throwIfAborted();
        checkDeadline();
        await authorize();
        const release = await this.reserve(request, checkDeadline);
        request.addEventListener('abort', release, { once: true });
        try {
          request.throwIfAborted();
          await authorize();
          request.throwIfAborted();
          confirm();
          checkDeadline();
          budget.consume();
        } catch (error) {
          release();
          throw error;
        } finally {
          request.removeEventListener('abort', release);
        }
        const id = String(++nextLease);
        leases.set(id, release);
        return id;
      },
      release: (id) => {
        const release = leases.get(id);
        if (leases.delete(id)) release?.();
      },
    };
  }

  private release(): void {
    const next = this.waiters.shift();
    if (next) next();
    else this.active = false;
  }
}
