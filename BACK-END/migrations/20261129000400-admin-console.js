// Additive admin console schema. Rollback refuses to discard admin decisions, roles or library edits.
const libraryView = disabled => `
    CREATE OR REPLACE VIEW library_questions AS SELECT q.id,q.category_id AS "categoryId",q.scenario_id AS "scenarioId",q.angle,
        q.answer_mode AS "answerMode",q.text AS question,c.name AS category,
        (SELECT jsonb_agg(jsonb_build_object('id',o.id,'label',o.label,'allowsFreeText',o.allows_free_text) ORDER BY o.position)
        FROM question_options o WHERE o.question_id=q.id) AS options
        FROM questions q JOIN question_categories c ON c.id=q.category_id${disabled ? ' WHERE NOT q.disabled' : ''};
`;

module.exports = {
    up: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
        ALTER TABLE users
            ADD COLUMN admin_status text NOT NULL DEFAULT 'active' CHECK (admin_status IN ('active','suspended')),
            ADD COLUMN suspended_until timestamptz,
            ADD COLUMN messaging_locked boolean NOT NULL DEFAULT false,
            ADD CONSTRAINT users_suspension_check CHECK (admin_status = 'suspended' OR suspended_until IS NULL);
        CREATE INDEX admin_users_created ON users (created_at DESC, id DESC);
        CREATE INDEX admin_users_username ON users (lower(username) text_pattern_ops);
        CREATE INDEX admin_users_suspended ON users (created_at DESC, id DESC) WHERE admin_status = 'suspended';
        CREATE INDEX admin_messages_date ON messages (created_at);
        CREATE INDEX admin_replies_published ON replies (published_at) WHERE published_at IS NOT NULL;
        CREATE INDEX admin_reports_date ON message_reports (created_at);
        CREATE INDEX admin_reports_source ON message_reports (public_source_message_id)
            WHERE public_source_message_id IS NOT NULL;

        CREATE TABLE admin_roles (
            user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
            role text NOT NULL CHECK (role IN ('owner','admin','moderator')),
            granted_by uuid REFERENCES users ON DELETE SET NULL,
            granted_at timestamptz NOT NULL DEFAULT now()
        );
        INSERT INTO admin_roles (user_id, role, granted_at) SELECT user_id, 'moderator', granted_at FROM moderators;
        CREATE FUNCTION protect_last_owner() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            PERFORM pg_advisory_xact_lock(705411, 1);
            IF OLD.role = 'owner' AND (TG_OP = 'DELETE' OR NEW.role <> 'owner') AND
                NOT EXISTS (SELECT FROM admin_roles WHERE role = 'owner' AND user_id <> OLD.user_id) THEN
                RAISE EXCEPTION 'The last owner must be retained' USING ERRCODE = '23514';
            END IF;
            IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
            RETURN NEW;
        END $$;
        CREATE TRIGGER admin_roles_last_owner BEFORE UPDATE OR DELETE ON admin_roles
            FOR EACH ROW EXECUTE FUNCTION protect_last_owner();

        CREATE TABLE admin_factors (
            user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
            secret bytea NOT NULL, pending_until timestamptz, last_step bigint NOT NULL DEFAULT -1,
            enrolled_at timestamptz
        );
        CREATE TABLE admin_recovery_codes (
            user_id uuid REFERENCES users ON DELETE CASCADE, digest bytea NOT NULL, PRIMARY KEY (user_id, digest)
        );
        CREATE TABLE admin_factor_attempts (
            user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
            expires_at timestamptz NOT NULL, attempts integer NOT NULL
        );
        CREATE TABLE admin_sessions (
            digest bytea PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
            family_id uuid NOT NULL, started_at timestamptz NOT NULL DEFAULT now(),
            expires_at timestamptz NOT NULL, recent_at timestamptz,
            UNIQUE (user_id, family_id)
        );
        CREATE INDEX admin_sessions_expiry ON admin_sessions (expires_at);

        CREATE TABLE admin_audit (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            actor_id uuid, action text NOT NULL, target text, reason text,
            before_state jsonb, after_state jsonb, outcome text NOT NULL DEFAULT 'success'
                CHECK (outcome IN ('success','rejected','failed')),
            created_at timestamptz NOT NULL DEFAULT clock_timestamp()
        );
        CREATE INDEX admin_audit_date ON admin_audit (id DESC);
        CREATE INDEX admin_audit_actor ON admin_audit (actor_id, id DESC);
        CREATE INDEX admin_audit_target ON admin_audit (target, id DESC);
        CREATE INDEX admin_audit_action ON admin_audit (action text_pattern_ops, id DESC);
        CREATE FUNCTION preserve_admin_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Administration audit entries are append only'; END $$;
        CREATE TRIGGER admin_audit_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_audit
            FOR EACH STATEMENT EXECUTE FUNCTION preserve_admin_audit();

        ALTER TABLE message_reports ADD COLUMN assigned_to uuid REFERENCES users ON DELETE SET NULL;
        CREATE INDEX admin_reports_assignee ON message_reports (assigned_to, queue_position DESC)
            WHERE assigned_to IS NOT NULL;
        CREATE TABLE admin_report_notes (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            report_id uuid NOT NULL REFERENCES message_reports ON DELETE RESTRICT,
            author_id uuid REFERENCES users ON DELETE SET NULL,
            note text NOT NULL CHECK (char_length(note) BETWEEN 1 AND 1000),
            created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX admin_report_notes_report ON admin_report_notes (report_id, id);

        ALTER TABLE questions ADD COLUMN disabled boolean NOT NULL DEFAULT false,
            ADD COLUMN created_by uuid REFERENCES users ON DELETE SET NULL,
            ADD COLUMN edited_at timestamptz;
        ${libraryView(true)}

        ALTER TABLE delivery_jobs ADD COLUMN failed_at timestamptz;
        CREATE INDEX admin_delivery_failures ON delivery_jobs (failed_at) WHERE failed_at IS NOT NULL;
        `,
                { transaction }
            )
        ),
    down: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
        LOCK TABLE users, admin_roles, admin_audit, questions IN ACCESS EXCLUSIVE MODE;
        DO $$ BEGIN
            IF EXISTS (SELECT FROM admin_audit) OR EXISTS (SELECT FROM admin_report_notes)
                OR EXISTS (SELECT FROM admin_roles WHERE role <> 'moderator')
                OR EXISTS (SELECT FROM admin_roles r WHERE NOT EXISTS (SELECT FROM moderators m WHERE m.user_id = r.user_id))
                OR EXISTS (SELECT FROM users WHERE admin_status <> 'active' OR messaging_locked)
                OR EXISTS (SELECT FROM questions WHERE disabled OR created_by IS NOT NULL OR edited_at IS NOT NULL)
            THEN
                RAISE EXCEPTION 'Admin console rollback would discard roles, audit history, account restrictions or library edits.';
            END IF;
        END $$;
        DROP INDEX admin_delivery_failures;
        ALTER TABLE delivery_jobs DROP COLUMN failed_at;
        ${libraryView(false)}
        ALTER TABLE questions DROP COLUMN disabled, DROP COLUMN created_by, DROP COLUMN edited_at;
        DROP TABLE admin_report_notes;
        ALTER TABLE message_reports DROP COLUMN assigned_to;
        DROP TABLE admin_audit, admin_sessions, admin_factor_attempts, admin_recovery_codes, admin_factors, admin_roles;
        DROP FUNCTION preserve_admin_audit(), protect_last_owner();
        DROP INDEX admin_reports_source, admin_reports_date, admin_replies_published, admin_messages_date,
            admin_users_suspended, admin_users_username, admin_users_created;
        ALTER TABLE users DROP CONSTRAINT users_suspension_check,
            DROP COLUMN messaging_locked, DROP COLUMN suspended_until, DROP COLUMN admin_status;
        `,
                { transaction }
            )
        )
};
