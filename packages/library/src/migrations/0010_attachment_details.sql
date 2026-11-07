UPDATE attachments SET value = json_set(value,
  '$.value.originalName', json_extract(value, '$.value.name'),
  '$.value.metadataRevision', 1);
