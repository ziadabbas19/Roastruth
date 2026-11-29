module.exports = {
    up: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
                ALTER TABLE refresh_sessions
                    ADD COLUMN device_hash bytea CHECK (octet_length(device_hash) = 32),
                    ADD COLUMN device jsonb,
                    ADD COLUMN successor_id uuid,
                    ADD COLUMN acknowledged_at timestamptz,
                    ADD COLUMN last_active_at timestamptz,
                    ADD COLUMN started_at timestamptz;
                WITH families AS (
                    SELECT family_id, min(created_at) AS started,
                           bool_or(revoked_at IS NULL AND expires_at > now()) AS active
                    FROM refresh_sessions GROUP BY family_id
                )
                UPDATE refresh_sessions AS s SET
                    started_at = f.started, last_active_at = s.created_at,
                    expires_at = CASE WHEN f.active THEN f.started + interval '1440 hours' ELSE s.expires_at END
                FROM families f WHERE f.family_id = s.family_id;
                ALTER TABLE refresh_sessions
                    ALTER COLUMN started_at SET DEFAULT now(),
                    ALTER COLUMN started_at SET NOT NULL,
                    ALTER COLUMN last_active_at SET DEFAULT now(),
                    ALTER COLUMN last_active_at SET NOT NULL;

                CREATE TABLE registration_challenges (
                    email text PRIMARY KEY,
                    digest bytea NOT NULL CHECK (octet_length(digest)=32),
                    expires_at timestamptz NOT NULL,
                    issued_at timestamptz NOT NULL DEFAULT now(),
                    attempts integer NOT NULL DEFAULT 0
                );
                CREATE INDEX registration_challenges_expiration ON registration_challenges(expires_at);

                CREATE FUNCTION auth_account_available(account users) RETURNS boolean
                LANGUAGE sql STABLE AS $$
                    SELECT CASE to_jsonb(account)->>'admin_status'
                        WHEN 'suspended' THEN COALESCE((to_jsonb(account)->>'suspended_until')::timestamptz <= now(), false)
                        WHEN 'banned' THEN false
                        WHEN 'deleted' THEN false
                        ELSE true END
                $$;
                CREATE FUNCTION revoke_unavailable_account_sessions() RETURNS trigger
                LANGUAGE plpgsql AS $$
                BEGIN
                    IF NOT auth_account_available(NEW) THEN
                        UPDATE refresh_sessions SET revoked_at = clock_timestamp()
                        WHERE user_id = NEW.id AND revoked_at IS NULL;
                    END IF;
                    RETURN NEW;
                END $$;
                CREATE TRIGGER revoke_unavailable_account_sessions AFTER UPDATE ON users
                    FOR EACH ROW WHEN ((to_jsonb(OLD)->>'admin_status') IS DISTINCT FROM (to_jsonb(NEW)->>'admin_status')
                        OR (to_jsonb(OLD)->>'suspended_until') IS DISTINCT FROM (to_jsonb(NEW)->>'suspended_until'))
                    EXECUTE FUNCTION revoke_unavailable_account_sessions();
                UPDATE refresh_sessions AS s SET revoked_at = clock_timestamp()
                    FROM users u WHERE s.user_id = u.id AND s.revoked_at IS NULL AND NOT auth_account_available(u);
                `,
                { transaction }
            )
        ),
    down: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
                DROP TABLE registration_challenges;
                DROP TRIGGER revoke_unavailable_account_sessions ON users;
                DROP FUNCTION revoke_unavailable_account_sessions();
                DROP FUNCTION auth_account_available(users);
                ALTER TABLE refresh_sessions DROP COLUMN device_hash, DROP COLUMN device,
                    DROP COLUMN successor_id, DROP COLUMN acknowledged_at, DROP COLUMN last_active_at,
                    DROP COLUMN started_at;
                `,
                { transaction }
            )
        )
};
