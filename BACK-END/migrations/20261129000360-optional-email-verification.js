module.exports = {
    up: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
                ALTER TABLE users ADD COLUMN pending_email varchar(254),
                    ADD CONSTRAINT users_pending_email_check CHECK (
                        pending_email IS NULL OR (
                            email IS NULL AND password_hash IS NOT NULL AND
                            pending_email = lower(pending_email) AND pending_email = btrim(pending_email) AND
                            position('@' IN pending_email) > 1
                        )
                    );
                CREATE INDEX auth_verify_destination_recent_idx ON auth_challenges (destination, issued_at)
                    WHERE purpose = 'verify';
                `,
                { transaction }
            )
        ),
    down: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
                LOCK TABLE users IN ACCESS EXCLUSIVE MODE;
                DO $$ BEGIN
                    IF EXISTS (SELECT 1 FROM users WHERE pending_email IS NOT NULL)
                    THEN RAISE EXCEPTION 'Rollback would discard pending account email addresses'; END IF;
                END $$;
                DROP INDEX auth_verify_destination_recent_idx;
                ALTER TABLE users DROP COLUMN pending_email;
                `,
                { transaction }
            )
        )
};
