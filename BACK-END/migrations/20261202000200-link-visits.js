/**
 * One row per visit to a message, profile or question link: which link, a coarse source and the time.
 * Nothing here identifies a visitor or refers to a message. Rolling back removes only this log.
 */
module.exports = {
    up: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
                CREATE TABLE link_visits (
                    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
                    owner_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    kind text NOT NULL CHECK (kind IN ('message', 'profile', 'question')),
                    ending text CHECK (kind <> 'profile' OR ending IS NULL),
                    prompt_id text REFERENCES prompt_links(id) ON DELETE CASCADE,
                    source text NOT NULL CHECK (source IN
                        ('direct', 'whatsapp', 'instagram', 'facebook', 'x', 'telegram', 'other')),
                    visited_at timestamptz NOT NULL DEFAULT now(),
                    CHECK ((kind = 'question') = (prompt_id IS NOT NULL))
                );
                CREATE INDEX link_visits_owner_idx ON link_visits (owner_id, visited_at DESC, id DESC);
                `,
                { transaction }
            )
        ),
    down: ({ sequelize }) => sequelize.query('DROP TABLE link_visits')
};
