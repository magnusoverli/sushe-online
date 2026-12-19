module.exports = {
  async up(client) {
    await client.query(`
      ALTER TABLE public.albums ADD COLUMN candidate_xid xid8;
      CREATE INDEX albums_candidate_changes ON public.albums(candidate_xid)
        WHERE candidate_xid IS NOT NULL;
      CREATE FUNCTION stamp_album_candidate() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP = 'INSERT' OR
           (OLD.album_id, OLD.artist, OLD.album, OLD.cover_image IS NULL)
           IS DISTINCT FROM
           (NEW.album_id, NEW.artist, NEW.album, NEW.cover_image IS NULL)
        THEN NEW.candidate_xid := pg_current_xact_id(); END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER album_candidate_changed
        BEFORE INSERT OR UPDATE OF album_id, artist, album, cover_image ON public.albums
        FOR EACH ROW EXECUTE FUNCTION stamp_album_candidate();

      -- A removed or re-keyed row can't carry a stamp for its old cache key.
      -- Keep ordinary inserts and edits independent of the shared reset.
      CREATE TABLE public.album_candidate_reset (
        singleton boolean PRIMARY KEY CHECK (singleton),
        token uuid NOT NULL DEFAULT gen_random_uuid()
      );
      INSERT INTO public.album_candidate_reset (singleton) VALUES (true);
      CREATE FUNCTION reset_album_candidates() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        UPDATE public.album_candidate_reset SET token = gen_random_uuid();
        RETURN NULL;
      END $$;
      CREATE TRIGGER album_candidates_removed
        AFTER DELETE OR TRUNCATE OR UPDATE OF id ON public.albums
        FOR EACH STATEMENT EXECUTE FUNCTION reset_album_candidates();
    `);
  },
  async down(client) {
    await client.query(`
      DROP TRIGGER album_candidates_removed ON public.albums;
      DROP FUNCTION reset_album_candidates();
      DROP TABLE public.album_candidate_reset;
      DROP TRIGGER album_candidate_changed ON public.albums;
      DROP FUNCTION stamp_album_candidate();
      ALTER TABLE public.albums DROP COLUMN candidate_xid;
    `);
  },
};
