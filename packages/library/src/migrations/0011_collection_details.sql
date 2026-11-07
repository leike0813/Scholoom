UPDATE collections SET value = json_set(value, '$.revision', 1);
