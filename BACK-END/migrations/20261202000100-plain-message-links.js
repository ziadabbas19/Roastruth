/**
 * Moves every account still on a random link (name~ + 8 hex characters) to its plain username link,
 * exactly like "use my plain link": the plain link and earlier usernames work again, every link with
 * an ending is retired, and nothing is given to another account. Custom endings are untouched.
 *
 * legacy_link_moves records each account's previous link and address generations. Rolling back
 * restores them for accounts still on the plain link this moved them to; later choices are kept.
 */
const plain = `CASE WHEN EXISTS(SELECT FROM public_addresses WHERE key = address_key(u.username) AND owner_id = u.id)
    THEN u.username ELSE 'u-' || left(replace(u.id::text, '-', ''), 12) END`;
// Accounts whose link is still the one this migration gave them.
const unchanged = 'legacy_link_moves m JOIN users u ON u.id = m.user_id AND u.public_handle = m.plain';

module.exports = {
    up: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
                LOCK TABLE users, public_addresses IN SHARE ROW EXCLUSIVE MODE;
                CREATE TABLE legacy_link_moves (
                    user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
                    handle text NOT NULL,
                    plain text NOT NULL,
                    addresses jsonb NOT NULL,
                    moved_at timestamptz NOT NULL DEFAULT now()
                );
                INSERT INTO legacy_link_moves (user_id, handle, plain, addresses)
                SELECT u.id, u.public_handle, ${plain},
                    (SELECT coalesce(jsonb_agg(jsonb_build_object('key', a.key, 'generation', a.generation)), '[]')
                     FROM public_addresses a WHERE a.owner_id = u.id)
                FROM users u WHERE u.public_handle ~ '~[0-9a-f]{8}$';
                UPDATE public_addresses a SET generation =
                    CASE WHEN position('~' IN a.key) = 0 THEN u.public_link_id ELSE 'retired' END
                FROM legacy_link_moves m JOIN users u ON u.id = m.user_id WHERE a.owner_id = m.user_id;
                INSERT INTO public_addresses (key, owner_id, generation)
                SELECT address_key(m.plain), m.user_id, u.public_link_id
                FROM legacy_link_moves m JOIN users u ON u.id = m.user_id
                ON CONFLICT (key) DO NOTHING;
                DO $$ BEGIN
                    IF EXISTS (SELECT FROM legacy_link_moves m JOIN users u ON u.id = m.user_id
                        WHERE NOT EXISTS (SELECT FROM public_addresses a WHERE a.key = address_key(m.plain)
                            AND a.owner_id = m.user_id AND a.generation = u.public_link_id))
                    THEN RAISE EXCEPTION 'A plain link belongs to another account'; END IF;
                END $$;
                UPDATE users u SET public_handle = m.plain FROM legacy_link_moves m WHERE u.id = m.user_id;
                `,
                { transaction }
            )
        ),
    down: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
                LOCK TABLE users, public_addresses IN SHARE ROW EXCLUSIVE MODE;
                UPDATE public_addresses a SET generation = r.generation
                FROM ${unchanged}, jsonb_to_recordset(m.addresses) AS r(key text, generation text)
                WHERE a.owner_id = m.user_id AND a.key = r.key;
                -- Only a plain address this migration had to create; every other address stays reserved.
                DELETE FROM public_addresses a USING ${unchanged}
                WHERE a.owner_id = m.user_id AND a.key = address_key(m.plain)
                    AND NOT m.addresses @> jsonb_build_array(jsonb_build_object('key', a.key));
                UPDATE users u SET public_handle = m.handle FROM legacy_link_moves m
                WHERE u.id = m.user_id AND u.public_handle = m.plain;
                DROP TABLE legacy_link_moves;
                `,
                { transaction }
            )
        )
};
