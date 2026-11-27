import { ChatAnthropic } from '@langchain/anthropic';
import { OperationError } from '@scholoom/protocol/core';
import type { ModelAdmission, ModelSelection } from '@scholoom/protocol/models';
import { adaptiveThinking, minimaxTokenLimits } from './catalog.js';

// Match the Anthropic SDK's default while covering the response body as well.
export const modelRequestTimeoutMs = 10 * 60 * 1000;

class MiniMaxChatAnthropic extends ChatAnthropic {
  override get profile() {
    return { ...minimaxTokenLimits[this.model], ...super.profile };
  }
}

export type {
  ModelAdmission,
  ModelBudget,
  ModelExecution,
  ModelSelection,
} from '@scholoom/protocol/models';

/** Adapter-owned material this provider needs: the private credential and its endpoint. */
type AnthropicMaterial = { apiKey?: string; endpoint?: string };

/** Identity the host binds when registering this adapter in the worker entry. */
export const anthropicAdapterId = 'anthropic';

export function createExecutionModel(
  selection: ModelSelection,
  signal: AbortSignal,
  admission: ModelAdmission,
): ChatAnthropic {
  const material = (selection.material ?? {}) as AnthropicMaterial;
  if (typeof material.apiKey !== 'string' || !material.apiKey || material.apiKey.length > 4096)
    throw new OperationError('credentialUnavailable', '模型凭据不可用。');
  const endpoint = typeof material.endpoint === 'string' ? URL.parse(material.endpoint) : null;
  if (
    !endpoint ||
    endpoint.username ||
    endpoint.password ||
    (endpoint.protocol !== 'https:' &&
      (endpoint.protocol !== 'http:' || endpoint.hostname !== '127.0.0.1'))
  )
    throw new OperationError('invalidRequest', '配套模型需要有效的 HTTPS 或回环 HTTP 端点。');
  return new MiniMaxChatAnthropic({
    model: selection.model,
    apiKey: material.apiKey,
    anthropicApiUrl: endpoint.href,
    maxTokens: 16384,
    ...(adaptiveThinking.has(selection.model) ? { thinking: { type: 'adaptive' as const } } : {}),
    ...(selection.effort ? { outputConfig: { effort: selection.effort } } : {}),
    maxRetries: 0,
    clientOptions: {
      timeout: modelRequestTimeoutMs,
      fetch: async (input, init) => {
        for (let attempt = 0; ; attempt++) {
          const leaseId = await admission.acquire();
          const requestSignal = AbortSignal.any([
            signal,
            AbortSignal.timeout(modelRequestTimeoutMs),
            ...(init?.signal ? [init.signal] : []),
          ]);
          try {
            const response = await fetch(input, {
              ...init,
              signal: requestSignal,
              redirect: 'error',
            });
            if ([500, 502, 503, 529].includes(response.status)) {
              await response.body?.cancel();
              throw Object.assign(new Error('Temporary model failure'), {
                status: response.status,
                headers: response.headers,
              });
            }
            if (!response.body) {
              admission.release(leaseId);
              return response;
            }
            const reader = response.body.getReader();
            let released = false;
            const release = () => {
              if (!released) {
                released = true;
                requestSignal.removeEventListener('abort', release);
                admission.release(leaseId);
              }
            };
            requestSignal.addEventListener('abort', release, { once: true });
            const body = new ReadableStream<Uint8Array>({
              async pull(controller) {
                try {
                  const chunk = await reader.read();
                  if (chunk.done) {
                    controller.close();
                    release();
                  } else controller.enqueue(chunk.value);
                } catch (error) {
                  controller.error(error);
                  release();
                }
              },
              async cancel(reason) {
                try {
                  await reader.cancel(reason);
                } finally {
                  release();
                }
              },
            });
            return new Response(body, {
              status: response.status,
              statusText: response.statusText,
              headers: response.headers,
            });
          } catch (error) {
            admission.release(leaseId);
            if (signal.aborted) throw error;
            const status = (error as { status?: number }).status;
            if (![500, 502, 503, 529].includes(status ?? 0) || attempt >= 2) throw error;
            const header = (error as { headers?: Headers }).headers?.get?.('retry-after');
            const wait = header ? Number(header) * 1000 : 500 * 2 ** attempt;
            if (!Number.isFinite(wait) || wait > 60000) throw error;
            await new Promise<void>((resolve, reject) => {
              const abort = () => {
                clearTimeout(timer);
                reject(signal.reason);
              };
              const timer = setTimeout(
                () => {
                  signal.removeEventListener('abort', abort);
                  resolve();
                },
                Math.max(0, wait),
              );
              signal.addEventListener('abort', abort, { once: true });
            });
          }
        }
      },
    },
    streamUsage: true,
    callbacks: [],
  });
}
