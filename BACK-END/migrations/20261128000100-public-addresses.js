module.exports = {
    async up({ sequelize }) {
        await sequelize.transaction(transaction =>
            sequelize.query(
                `
            CREATE FUNCTION address_key(text) RETURNS text LANGUAGE sql IMMUTABLE STRICT AS
            $$ SELECT casefold(normalize($1,NFKC) COLLATE pg_catalog.pg_unicode_fast) $$;
            ALTER TABLE users ADD COLUMN public_handle text;
            CREATE TABLE public_addresses (
                key text PRIMARY KEY, owner_id uuid REFERENCES users(id) ON DELETE SET NULL DEFERRABLE INITIALLY DEFERRED,
                generation text NOT NULL
            );
            CREATE INDEX public_address_owner ON public_addresses(owner_id);
            CREATE FUNCTION assign_public_address() RETURNS trigger LANGUAGE plpgsql AS $$
            DECLARE candidate text := NEW.username; rotated boolean := false;
            BEGIN
                IF TG_OP='UPDATE' THEN rotated := NEW.public_link_id <> OLD.public_link_id; END IF;
                IF candidate COLLATE pg_catalog.pg_unicode_fast !~ '^[[:alnum:]_-][[:alnum:] _-]*$' OR address_key(candidate) = ANY(ARRAY[
                    'admin','administrator','moderator','support','roastruth','root','system','api','app','auth',
                    'login','register','settings','profile','send','reply','en','ar','duo','studio','explore','inbox',
                    'about','privacy','guidelines','static','public','covers','packs','brands','licenses','socket','_next','people'])
                THEN candidate := 'u-' || left(replace(NEW.id::text,'-',''),12); END IF;
                IF rotated THEN candidate := candidate || '~' || left(gen_random_uuid()::text,8); END IF;
                IF NOT EXISTS(SELECT FROM public_addresses WHERE key=address_key(candidate) AND owner_id=NEW.id AND generation=NEW.public_link_id) THEN
                    INSERT INTO public_addresses VALUES(address_key(candidate),NEW.id,NEW.public_link_id);
                END IF;
                NEW.public_handle := candidate;
                RETURN NEW;
            END $$;
            CREATE TRIGGER assign_address BEFORE INSERT OR UPDATE OF username,public_link_id ON users
                FOR EACH ROW EXECUTE FUNCTION assign_public_address();
            UPDATE users SET username=username;
            ALTER TABLE users ALTER COLUMN public_handle SET NOT NULL;
        `,
                { transaction }
            )
        );
    },
    async down({ sequelize }) {
        await sequelize.transaction(transaction =>
            sequelize.query(
                `
            LOCK TABLE users,public_addresses IN ACCESS EXCLUSIVE MODE;
            DO $$ BEGIN IF EXISTS(SELECT FROM public_addresses a LEFT JOIN users u ON u.id=a.owner_id
                WHERE u.id IS NULL OR a.key<>address_key(u.public_handle) OR u.public_handle LIKE '%~%')
                THEN RAISE EXCEPTION 'Rollback would discard reserved addresses'; END IF; END $$;
            DROP TRIGGER assign_address ON users; DROP FUNCTION assign_public_address();
            DROP TABLE public_addresses; ALTER TABLE users DROP COLUMN public_handle; DROP FUNCTION address_key(text);
        `,
                { transaction }
            )
        );
    }
};
