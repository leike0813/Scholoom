import type { FromSchema } from 'json-schema-to-ts';
import { resourceEvidenceSchema } from './resource-contracts.js';
import { flag, id, object } from './schema.js';

export const literatureStages = [
  'persist_analysis_plan',
  'persist_digest',
  'persist_literature_score',
  'persist_references',
  'persist_citation_analysis',
  'finalize_outputs',
] as const;

/** Only the source-registered graph receives this capability; paths and credentials are host-owned. */
export const literatureRuntimeParams = object(
  {
    operationId: id,
    command: { enum: ['initialize', 'prepare', 'submit', 'artifacts'] },
    stage: { enum: literatureStages },
    source: resourceEvidenceSchema,
    language: { enum: ['zh-CN', 'en-US'] },
    scoreOnly: flag,
    identifier: { type: 'string', maxLength: 1024 },
    payload: object(
      {
        drafts: {
          type: 'array',
          maxItems: 256,
          items: { type: 'object', additionalProperties: true },
        },
        global: { type: 'object', additionalProperties: true },
      },
      ['drafts'],
    ),
  },
  ['operationId', 'command'],
);
const semanticRequest = object(
  {
    stage: { type: 'string', minLength: 1, maxLength: 128 },
    instructions: { type: 'string', maxLength: 131072 },
    context: { type: 'object', additionalProperties: true },
  },
  ['stage', 'instructions', 'context'],
);
export const literatureArtifactRoles = [
  'digest',
  'references',
  'citations',
  'matching',
  'citation-report',
  'score',
] as const;
export const literatureRuntimeResult = object(
  {
    nextAction: { enum: ['initialize', ...literatureStages, 'completed'] },
    response: {
      type: 'object',
      properties: {
        error: {
          anyOf: [
            { type: 'null' },
            {
              type: 'object',
              properties: {
                code: { type: 'string', maxLength: 128 },
                message: { type: 'string', maxLength: 16384 },
              },
              additionalProperties: true,
            },
          ],
        },
      },
      additionalProperties: true,
    },
    requests: { type: 'array', maxItems: 256, items: semanticRequest },
    globalRequest: semanticRequest,
    artifacts: {
      type: 'array',
      maxItems: 6,
      items: object(
        {
          role: { enum: literatureArtifactRoles },
          filename: {
            enum: [
              'digest.md',
              'references.json',
              'citation_analysis.json',
              'literature_matching_metadata.json',
              'citation_analysis.md',
              'literature_score.json',
            ],
          },
          content: { type: 'string', maxLength: 262144 },
        },
        ['role', 'filename', 'content'],
      ),
    },
  },
  ['nextAction', 'response'],
);
export const literatureRuntimeOperation = {
  params: literatureRuntimeParams,
  result: literatureRuntimeResult,
  semantics: { effect: 'write', returns: 'result', waitMs: 180000 },
} as const;
export type LiteratureRuntimeInput = FromSchema<typeof literatureRuntimeParams>;
export type LiteratureRuntimeResult = FromSchema<typeof literatureRuntimeResult>;
