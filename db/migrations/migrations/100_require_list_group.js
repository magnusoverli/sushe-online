// Migration 044 made group_id mandatory. Groups must be emptied before
// removal; deleting the owner can still cascade to both tables together.
module.exports = {
  async up(client) {
    await client.query(`
      ALTER TABLE public.lists
        DROP CONSTRAINT lists_group_id_fkey,
        ADD CONSTRAINT lists_group_id_fkey FOREIGN KEY (group_id)
          REFERENCES public.list_groups(id) ON DELETE NO ACTION
    `);
  },
  async down(client) {
    await client.query(`
      ALTER TABLE public.lists
        DROP CONSTRAINT lists_group_id_fkey,
        ADD CONSTRAINT lists_group_id_fkey FOREIGN KEY (group_id)
          REFERENCES public.list_groups(id) ON DELETE SET NULL
    `);
  },
};
