export const analysisLimits = {
  contentLength: 262144,
  contentBytes: 262144,
  totalBytes: 7 * 262144,
  metadataBytes: 65536,
  pageBytes: 524288,
  readBytes: 262144,
} as const;
export const analysisRoles = [
  'digest',
  'references',
  'citations',
  'matching',
  'citation-report',
  'score',
  'process',
] as const;
export const analysisRoleSchema = { enum: analysisRoles } as const;
export const analysisRevisionSchema = {
  type: 'integer',
  minimum: 1,
  maximum: Number.MAX_SAFE_INTEGER,
} as const;
export const analysisIdSchema = {
  type: 'string',
  pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
} as const;
