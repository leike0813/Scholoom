import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import { BaseChatModel } from '@langchain/core/language_models/chat_models';
import { AIMessageChunk, type BaseMessage } from '@langchain/core/messages';
import { ChatGenerationChunk, type ChatResult } from '@langchain/core/outputs';
import { startExecutionWorker } from '@scholoom/harness/worker';

startExecutionWorker(undefined, {
  fixture: {
    create(_selection, { signal, admission }) {
      class DraftModel extends BaseChatModel {
        _llmType() {
          return 'standalone-draft-fixture';
        }
        bindTools(tools: NonNullable<Parameters<NonNullable<BaseChatModel['bindTools']>>[0]>) {
          assert.deepEqual(
            tools.map((tool) => ('name' in tool ? tool.name : undefined)),
            ['read_draft'],
          );
          return this;
        }
        async _generate(messages: BaseMessage[]): Promise<ChatResult> {
          const generations = [];
          for await (const chunk of this._streamResponseChunks(messages)) generations.push(chunk);
          return { generations };
        }
        async *_streamResponseChunks(messages: BaseMessage[]) {
          const directions = messages.filter((message) => message.getType() === 'human');
          const direction = JSON.stringify(directions.at(-1)?.content);
          const offload = direction.includes('offload current draft');
          const readDraft = offload || direction.includes('read current draft');
          if (direction.includes('consume request budget')) {
            for (let i = 0; i < 33; i++) admission.release(await admission.acquire());
            throw new Error('Request budget was not enforced');
          }
          const lease = await admission.acquire();
          try {
            const last = messages.at(-1);
            if (direction.includes('cancel until stopped'))
              await delay(60_000, undefined, { signal });
            if (direction.includes('check unavailable tool') && last?.getType() !== 'tool') {
              yield new ChatGenerationChunk({
                text: '',
                message: new AIMessageChunk({
                  content: '',
                  tool_call_chunks: [
                    {
                      index: 0,
                      id: 'forbidden',
                      name: 'read_file',
                      args: '{"file_path":"/old.md"}',
                    },
                  ],
                }),
              });
              return;
            }
            if (readDraft && last?.getType() !== 'tool') {
              yield new ChatGenerationChunk({
                text: '',
                message: new AIMessageChunk({
                  content: '',
                  tool_call_chunks: [
                    {
                      index: 0,
                      id: offload ? 'large-draft' : 'draft-read',
                      name: 'read_draft',
                      args: '{}',
                    },
                  ],
                }),
              });
              return;
            }
            if (readDraft) {
              assert.equal(last?.getType(), 'tool');
              assert.match(
                JSON.stringify(last?.content),
                offload ? /large_tool_results/ : /unsaved-draft-marker/,
              );
            }
            const text = readDraft ? 'Draft received.' : 'Direction received.';
            yield new ChatGenerationChunk({ text, message: new AIMessageChunk({ content: text }) });
          } finally {
            admission.release(lease);
          }
        }
      }
      return new DraftModel({ maxRetries: 0 });
    },
  },
});
