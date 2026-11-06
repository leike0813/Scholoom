import { cslMetadataSchema } from './library-metadata.js';
import { count, id, object, text } from './schema.js';

export const strings = { type: 'array', items: id, maxItems: 100, uniqueItems: true } as const;
export const librarySourceSchema = object(
  {
    id,
    metadata: cslMetadataSchema,
    version: id,
    revision: count,
    tags: strings,
    collectionIds: strings,
    relatedIds: strings,
    origins: strings,
    createdAt: text,
    updatedAt: text,
    metadataOrigin: { enum: ['provided', 'filename'] },
    attachmentState: { enum: ['unavailable', 'recorded'] },
    analysisState: { enum: ['notGenerated', 'generated', 'scoreOnly'] },
  },
  [
    'id',
    'metadata',
    'version',
    'revision',
    'tags',
    'collectionIds',
    'relatedIds',
    'origins',
    'createdAt',
    'updatedAt',
    'attachmentState',
    'metadataOrigin',
    'analysisState',
  ],
);
