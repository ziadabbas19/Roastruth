module.exports = {
    up: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
        ALTER TABLE users DROP CONSTRAINT users_account_credentials_check;
        ALTER TABLE users ADD CONSTRAINT users_account_credentials_check
            CHECK (email IS NULL OR password_hash IS NOT NULL OR email_verified_at IS NOT NULL);
        ALTER TABLE refresh_sessions ADD COLUMN authenticated_at timestamptz;
        CREATE TABLE auth_challenges (
            user_id uuid REFERENCES users ON DELETE CASCADE,
            purpose text NOT NULL CHECK (purpose IN ('verify','reset','otp','change','reauth')),
            destination text NOT NULL, digest bytea NOT NULL, locale text NOT NULL,
            expires_at timestamptz NOT NULL, issued_at timestamptz NOT NULL DEFAULT now(),
            attempts integer NOT NULL DEFAULT 0, used_at timestamptz,
            PRIMARY KEY (user_id,purpose)
        );
        CREATE TABLE oauth_accounts (
            provider text CHECK (provider IN ('google','x')),
            subject text, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
            connected_at timestamptz NOT NULL DEFAULT now(),
            PRIMARY KEY (provider,subject), UNIQUE (user_id,provider)
        );
        CREATE TABLE oauth_attempts (
            state bytea PRIMARY KEY, browser bytea NOT NULL, verifier text NOT NULL, nonce text NOT NULL,
            provider text NOT NULL CHECK (provider IN ('google','x')), locale text NOT NULL,
            user_id uuid REFERENCES users ON DELETE CASCADE, family_id uuid,
            expires_at timestamptz NOT NULL
        );
        CREATE INDEX oauth_attempt_expiry ON oauth_attempts(expires_at);
        CREATE TABLE oauth_onboarding (
            ticket bytea PRIMARY KEY, provider text NOT NULL CHECK (provider IN ('google','x')), subject text NOT NULL,
            email text, destination text, digest bytea, issued_at timestamptz, attempts integer NOT NULL DEFAULT 0,
            expires_at timestamptz NOT NULL
        );
        CREATE INDEX oauth_onboarding_expiry ON oauth_onboarding(expires_at);
        CREATE TABLE turnstile_redemptions (digest bytea PRIMARY KEY, expires_at timestamptz NOT NULL);
        CREATE TABLE auth_login_attempts (bucket bytea PRIMARY KEY, failures integer NOT NULL,
            expires_at timestamptz NOT NULL);
        CREATE TABLE delivery_jobs (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), dedupe text NOT NULL UNIQUE,
            channel text NOT NULL CHECK (channel IN ('email','push')), payload bytea NOT NULL,
            user_id uuid REFERENCES users ON DELETE CASCADE, created_at timestamptz NOT NULL DEFAULT now(),
            next_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
            attempts integer NOT NULL DEFAULT 0, finished_at timestamptz
        );
        CREATE INDEX pending_delivery ON delivery_jobs(next_at) WHERE finished_at IS NULL;
    `,
                { transaction }
            )
        ),
    down: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
        LOCK TABLE users,oauth_accounts IN ACCESS EXCLUSIVE MODE;
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM oauth_accounts) THEN
                RAISE EXCEPTION 'Account security rollback would discard connected accounts.';
            END IF;
        END $$;
        ALTER TABLE users DROP CONSTRAINT users_account_credentials_check;
        ALTER TABLE users ADD CONSTRAINT users_account_credentials_check
            CHECK (email IS NULL OR password_hash IS NOT NULL);
        DROP TABLE delivery_jobs,turnstile_redemptions,auth_login_attempts,oauth_onboarding,oauth_attempts,oauth_accounts,auth_challenges;
        ALTER TABLE refresh_sessions DROP COLUMN authenticated_at;
    `,
                { transaction }
            )
        )
};
