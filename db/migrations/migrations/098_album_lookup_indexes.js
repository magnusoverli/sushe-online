// Upgraded installations can have different subsets of the original indexes.
// Only retire exact definitions with a usable replacement on the same table.
module.exports = {
  irreversible: true,
  async up(client) {
    await client.query(`
      CREATE INDEX IF NOT EXISTS idx_list_items_album_list
        ON public.list_items (album_id, list_id);
      DO $$
      DECLARE candidate record;
      BEGIN
        FOR candidate IN
          SELECT spec.idx FROM (VALUES
            ('albums','idx_albums_lookup',false,' WHERE (album_id IS NOT NULL)'),
            ('albums','idx_albums_album_id_unique',true,
              ' WHERE ((album_id IS NOT NULL) AND (album_id <> ''''::text))'),
            ('list_items','idx_list_items_album_id',false,''),
            ('list_items','idx_list_items_album_batch',false,' WHERE (album_id IS NOT NULL)')
          ) AS spec(tbl,idx,is_unique,predicate)
          JOIN pg_index i ON i.indexrelid = to_regclass(format('public.%I',spec.idx))
          WHERE NOT i.indisclustered AND NOT i.indisreplident
            AND NOT EXISTS (SELECT FROM pg_constraint WHERE conindid = i.indexrelid)
            AND pg_get_indexdef(i.indexrelid) = format(
              'CREATE %sINDEX %I ON public.%I USING btree (album_id)%s',
              CASE WHEN spec.is_unique THEN 'UNIQUE ' ELSE '' END,
              spec.idx,spec.tbl,spec.predicate)
            AND EXISTS (
              SELECT FROM pg_index r JOIN pg_class c ON c.oid = r.indexrelid
              WHERE r.indrelid = i.indrelid AND r.indisvalid AND r.indisready AND r.indislive
                AND CASE WHEN spec.tbl = 'albums' THEN
                  r.indimmediate AND EXISTS (SELECT FROM pg_constraint
                    WHERE conindid = r.indexrelid AND contype IN ('u','p'))
                  AND pg_get_indexdef(r.indexrelid) = format(
                    'CREATE UNIQUE INDEX %I ON public.albums USING btree (album_id)', c.relname)
                ELSE pg_get_indexdef(r.indexrelid) =
                  'CREATE INDEX idx_list_items_album_list ON public.list_items USING btree (album_id, list_id)'
                END
            )
        LOOP
          EXECUTE format('DROP INDEX public.%I',candidate.idx);
        END LOOP;
      END $$`);
  },
};
