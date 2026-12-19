const { test } = require('node:test');
const assert = require('node:assert/strict');
const { declarations } = require('../scripts/database/row-types');

test('generated rows reflect pg runtime conversions and required vs nullable columns', async () => {
  const column = (column_name, udt_name, is_nullable = 'NO') => ({
    table_name: 'list_items',
    column_name,
    udt_name,
    is_nullable,
  });
  const source = await declarations([
    column('id', 'int4'),
    column('revision', 'int8'),
    column('score', 'numeric', 'YES'),
    column('updated_at', 'timestamptz', 'YES'),
    column('cover', 'bytea'),
    column('data', 'jsonb'),
  ]);
  for (const fragment of [
    'interface ListItemsRow',
    'id: number;',
    'revision: string;',
    'score: string | null;',
    'updated_at: Date | null;',
    'cover: Buffer;',
    'data: JsonValue;',
  ])
    assert.ok(source.includes(fragment), fragment);
  await assert.rejects(
    declarations([column('custom', 'custom_type')]),
    /Missing pg type mapping/
  );
});
