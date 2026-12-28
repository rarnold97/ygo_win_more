CREATE ROLE viewer LOGIN;
REVOKE ALL ON DATABASE replays FROM PUBLIC;
GRANT CONNECT ON DATABASE replays TO viewer;
REVOKE CREATE ON SCHEMA public FROM PUBLIC;
ALTER ROLE viewer SET default_transaction_read_only = on;

CREATE EXTENSION sqlite_fdw;
CREATE SCHEMA source;
CREATE SERVER app_sqlite FOREIGN DATA WRAPPER sqlite_fdw
    OPTIONS (database '/data/replays.db', force_readonly 'true', keep_connections 'false');
IMPORT FOREIGN SCHEMA main FROM SERVER app_sqlite INTO source;

-- Expose plain views so pgAdmin can browse records without granting FDW access.
DO $$
DECLARE
    item record;
BEGIN
    FOR item IN SELECT foreign_table_name AS name FROM information_schema.foreign_tables
                WHERE foreign_table_schema = 'source'
    LOOP
        EXECUTE format('CREATE VIEW public.%I AS SELECT * FROM source.%I', item.name, item.name);
    END LOOP;
END $$;

CREATE VIEW public.moves AS
SELECT r.id AS replay, m.step,
       (m.move->>'match')::integer AS match_no, (m.move->>'game')::integer AS game,
       (m.move->>'turn')::integer AS turn,
       CASE NULLIF(m.move->>'player', '')
           WHEN s.data::jsonb->>'opponent' THEN 'opponent'
           WHEN s.data::jsonb->>'player' THEN 'player'
           ELSE 'unknown' END AS seat,
       m.move->>'player' AS actor, m.move->>'action' AS action,
       m.move->>'card' AS card, m.move->>'seconds' AS seconds
FROM source.replays r JOIN source.summaries s USING (id)
CROSS JOIN LATERAL jsonb_array_elements(r.moves::jsonb) WITH ORDINALITY AS m(move, step);

CREATE VIEW public.opponent_moves AS
    SELECT * FROM public.moves WHERE seat = 'opponent' ORDER BY replay, step;
GRANT SELECT ON ALL TABLES IN SCHEMA public TO viewer;

-- Some checkouts also have the CLI's dated banlist index.
DO $$
BEGIN
    IF (pg_stat_file('/data/banlists.db', true)).size IS NOT NULL THEN
        CREATE SCHEMA tcg;
        CREATE SERVER tcg_sqlite FOREIGN DATA WRAPPER sqlite_fdw
            OPTIONS (database '/data/banlists.db', force_readonly 'true', keep_connections 'false');
        IMPORT FOREIGN SCHEMA main FROM SERVER tcg_sqlite INTO tcg;
        CREATE VIEW public.tcg_banlists AS SELECT * FROM tcg.banlists;
        CREATE VIEW public.tcg_restrictions AS SELECT * FROM tcg.restrictions;
        GRANT SELECT ON public.tcg_banlists, public.tcg_restrictions TO viewer;
    END IF;
END $$;
