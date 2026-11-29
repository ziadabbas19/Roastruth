module.exports = {
    up: ({ sequelize }) =>
        sequelize.transaction(transaction =>
            sequelize.query(
                `
        ALTER TABLE users ADD COLUMN admin_status text NOT NULL DEFAULT 'active'
            CHECK (admin_status IN ('active','suspended','banned','deleted')),
            ADD COLUMN suspended_until timestamptz,
            ADD CONSTRAINT admin_suspension CHECK ((admin_status='suspended')=(suspended_until IS NOT NULL));
        CREATE FUNCTION account_available(state text, until_at timestamptz) RETURNS boolean
            LANGUAGE sql STABLE PARALLEL SAFE AS $$ SELECT state='active' OR (state='suspended' AND until_at<=now()) $$;
        CREATE INDEX admin_users_status ON users(admin_status,created_at DESC,id);
        CREATE INDEX admin_users_created ON users(created_at DESC,id);

        CREATE TABLE admin_roles (
            user_id uuid PRIMARY KEY REFERENCES users ON DELETE RESTRICT,
            role text NOT NULL CHECK (role IN ('super_admin','admin','moderator','analyst')),
            granted_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE FUNCTION protect_last_super_admin() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            PERFORM pg_advisory_xact_lock(705411,1);
            IF OLD.role='super_admin' AND (TG_OP='DELETE' OR NEW.role<>'super_admin') AND
                NOT EXISTS(SELECT 1 FROM admin_roles WHERE role='super_admin' AND user_id<>OLD.user_id) THEN
                RAISE EXCEPTION 'The last Super Admin must be retained' USING ERRCODE='23514';
            END IF;
            IF TG_OP='DELETE' THEN RETURN OLD; END IF;
            RETURN NEW;
        END $$;
        CREATE TRIGGER admin_roles_protect BEFORE UPDATE OR DELETE ON admin_roles
            FOR EACH ROW EXECUTE FUNCTION protect_last_super_admin();
        CREATE TABLE admin_factors (
            user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
            secret bytea NOT NULL, pending_until timestamptz, last_step bigint NOT NULL DEFAULT -1,
            enrolled_at timestamptz
        );
        CREATE TABLE admin_recovery_codes (
            user_id uuid REFERENCES users ON DELETE CASCADE, digest bytea NOT NULL, PRIMARY KEY(user_id,digest)
        );
        CREATE TABLE admin_factor_attempts (
            user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE,
            expires_at timestamptz NOT NULL, attempts integer NOT NULL
        );
        CREATE TABLE admin_sessions (
            digest bytea PRIMARY KEY, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
            family_id uuid NOT NULL, expires_at timestamptz NOT NULL, recent_at timestamptz,
            UNIQUE(user_id,family_id)
        );
        CREATE INDEX admin_sessions_expiry ON admin_sessions(expires_at);
        CREATE TABLE admin_audit (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            actor_id uuid, action text NOT NULL, target text, reason text,
            before_state jsonb, after_state jsonb, outcome text NOT NULL DEFAULT 'success',
            created_at timestamptz NOT NULL DEFAULT clock_timestamp()
        );
        CREATE INDEX admin_audit_date ON admin_audit(created_at DESC,id DESC);
        CREATE INDEX admin_audit_actor ON admin_audit(actor_id,created_at DESC);
        CREATE FUNCTION preserve_admin_audit() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Administration audit entries are append only'; END $$;
        CREATE TRIGGER admin_audit_immutable BEFORE UPDATE OR DELETE OR TRUNCATE ON admin_audit
            FOR EACH STATEMENT EXECUTE FUNCTION preserve_admin_audit();

        ALTER TABLE message_reports ADD COLUMN severity text NOT NULL DEFAULT 'normal'
            CHECK(severity IN ('low','normal','high','critical')),
            ADD COLUMN assigned_to uuid REFERENCES users ON DELETE SET NULL;
        CREATE INDEX admin_reports_filters ON message_reports(status,severity,queue_position DESC);
        CREATE INDEX admin_reports_source ON message_reports(public_source_message_id);
        CREATE TABLE admin_report_notes (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            report_id uuid NOT NULL REFERENCES message_reports ON DELETE RESTRICT,
            author_id uuid NOT NULL REFERENCES users ON DELETE RESTRICT,
            note text NOT NULL, created_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX admin_report_note_report ON admin_report_notes(report_id,id DESC);

        CREATE TABLE platform_events (
            id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
            kind text NOT NULL, actor_id uuid REFERENCES users ON DELETE SET NULL,
            created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
            dimensions jsonb NOT NULL DEFAULT '{}'::jsonb
        );
        CREATE INDEX platform_events_kind_date ON platform_events(kind,created_at DESC);
        CREATE INDEX platform_events_date ON platform_events(created_at DESC,id DESC);
        CREATE INDEX platform_events_actor ON platform_events(actor_id,created_at DESC) WHERE actor_id IS NOT NULL;
        CREATE TABLE platform_activity (
            user_id uuid PRIMARY KEY REFERENCES users ON DELETE CASCADE, last_at timestamptz NOT NULL
        );
        CREATE TABLE platform_daily_activity (
            day date NOT NULL, user_id uuid NOT NULL REFERENCES users ON DELETE CASCADE, PRIMARY KEY(day,user_id)
        );
        CREATE INDEX platform_daily_activity_user ON platform_daily_activity(user_id,day);
        CREATE INDEX admin_messages_date ON messages(created_at);
        CREATE INDEX admin_replies_published ON replies(published_at) WHERE published_at IS NOT NULL;
        CREATE INDEX admin_prompts_date ON prompt_links(created_at);
        CREATE INDEX admin_duo_created ON duo_sessions(created_at);
        ALTER TABLE duo_sessions ADD COLUMN started_at timestamptz, ADD COLUMN completed_at timestamptz,
            ADD COLUMN pack_id text;
        CREATE INDEX admin_duo_completed ON duo_sessions(completed_at) WHERE completed_at IS NOT NULL;

        ALTER TABLE questions ADD COLUMN archived boolean NOT NULL DEFAULT false,
            ADD COLUMN featured boolean NOT NULL DEFAULT false;
        ALTER TABLE question_options ADD COLUMN archived boolean NOT NULL DEFAULT false;
        CREATE OR REPLACE VIEW library_questions AS
            SELECT q.id,q.category_id AS "categoryId",q.scenario_id AS "scenarioId",q.angle,
            q.answer_mode AS "answerMode",q.text AS question,c.name AS category,
            (SELECT jsonb_agg(jsonb_build_object('id',o.id,'label',o.label,'allowsFreeText',o.allows_free_text) ORDER BY o.position)
             FROM question_options o WHERE o.question_id=q.id AND NOT o.archived) AS options
            FROM questions q JOIN question_categories c ON q.category_id=c.id WHERE NOT q.archived;
        CREATE TABLE admin_question_packs (
            id text PRIMARY KEY, name jsonb NOT NULL, question_ids text[] NOT NULL,
            available boolean NOT NULL DEFAULT false
        );
        CREATE TABLE admin_templates (
            id text PRIMARY KEY, available boolean NOT NULL DEFAULT true
        );
        CREATE TABLE platform_flags (
            id text PRIMARY KEY, enabled boolean NOT NULL, updated_at timestamptz NOT NULL DEFAULT now()
        );
        INSERT INTO platform_flags(id,enabled) VALUES ('studio',true),('explore',true),('duo',true),
            ('registrations',true),('publishing',true),('announcements',true),('maintenance',false);

        CREATE TABLE admin_announcements (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), actor_id uuid NOT NULL REFERENCES users ON DELETE RESTRICT,
            state text NOT NULL DEFAULT 'draft' CHECK(state IN ('draft','scheduled','dispatching','sent','cancelled')),
            copy jsonb NOT NULL, channels text[] NOT NULL, audience text NOT NULL,
            selected uuid[] NOT NULL DEFAULT '{}', scheduled_at timestamptz, recipient_count integer,
            created_at timestamptz NOT NULL DEFAULT now(), finished_at timestamptz
        );
        CREATE INDEX admin_announcements_pending ON admin_announcements(scheduled_at) WHERE state='scheduled';
        CREATE TABLE admin_announcement_recipients (
            announcement_id uuid REFERENCES admin_announcements ON DELETE RESTRICT,
            user_id uuid REFERENCES users ON DELETE RESTRICT, processed_at timestamptz, skipped boolean NOT NULL DEFAULT false,
            PRIMARY KEY(announcement_id,user_id)
        );
        CREATE INDEX admin_announcement_remaining ON admin_announcement_recipients(announcement_id,user_id)
            WHERE processed_at IS NULL;
        ALTER TABLE notifications DROP CONSTRAINT notifications_category_check,
            ADD CONSTRAINT notifications_category_check CHECK(category IN ('message','response','duo','security','announcement')),
            ADD COLUMN announcement_copy jsonb;
        ALTER TABLE delivery_jobs ADD COLUMN kind text, ADD COLUMN announcement_id uuid REFERENCES admin_announcements,
            ADD COLUMN outcome text;
        CREATE INDEX admin_delivery_campaign ON delivery_jobs(announcement_id,outcome) WHERE announcement_id IS NOT NULL;
        CREATE TABLE email_delivery_receipts (
            id uuid PRIMARY KEY, kind text NOT NULL, status text NOT NULL, provider_id text UNIQUE,
            requested_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
        );
        CREATE INDEX admin_delivery_receipt_date ON email_delivery_receipts(requested_at DESC,kind);
        CREATE TABLE admin_storage_scan (
            id uuid PRIMARY KEY DEFAULT gen_random_uuid(), result jsonb, created_at timestamptz NOT NULL DEFAULT now()
        );

        CREATE FUNCTION admin_track_product() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE event_kind text; actor uuid;
        BEGIN
            IF TG_TABLE_NAME='users' THEN
                event_kind := 'registration'; actor := NEW.id;
            ELSIF TG_TABLE_NAME='messages' THEN
                event_kind := 'message_submission';
            ELSIF TG_TABLE_NAME='question_responses' THEN
                event_kind := 'question_response';
            ELSIF TG_TABLE_NAME='prompt_links' THEN
                event_kind := 'question_publication'; actor := NEW.owner_id;
            ELSIF TG_TABLE_NAME='replies' THEN
                IF NEW.published_at IS NULL OR (TG_OP='UPDATE' AND OLD.published_at IS NOT NULL) THEN RETURN NEW; END IF;
                event_kind := 'reply_publication'; actor := NEW.owner_id;
            ELSIF TG_TABLE_NAME='duo_sessions' THEN
                actor := NEW.host_id;
                IF TG_OP='INSERT' THEN event_kind := 'duo_created';
                ELSIF NEW.status='active' AND OLD.status='waiting' THEN event_kind := 'duo_started';
                ELSIF NEW.status='complete' AND OLD.status<>'complete' THEN event_kind := 'duo_completed';
                ELSE RETURN NEW;
                END IF;
            ELSE event_kind := 'moderation_report';
            END IF;
            INSERT INTO platform_events(kind,actor_id) VALUES(event_kind,actor);
            RETURN NEW;
        END $$;
        CREATE TRIGGER platform_registrations AFTER INSERT ON users FOR EACH ROW EXECUTE FUNCTION admin_track_product();
        CREATE TRIGGER platform_messages AFTER INSERT ON messages FOR EACH ROW EXECUTE FUNCTION admin_track_product();
        CREATE TRIGGER platform_answers AFTER INSERT ON question_responses FOR EACH ROW EXECUTE FUNCTION admin_track_product();
        CREATE TRIGGER platform_questions AFTER INSERT ON prompt_links FOR EACH ROW EXECUTE FUNCTION admin_track_product();
        CREATE TRIGGER platform_replies AFTER INSERT OR UPDATE OF published_at ON replies FOR EACH ROW EXECUTE FUNCTION admin_track_product();
        CREATE TRIGGER platform_duo AFTER INSERT OR UPDATE OF status ON duo_sessions FOR EACH ROW EXECUTE FUNCTION admin_track_product();
        CREATE TRIGGER platform_reports AFTER INSERT ON message_reports FOR EACH ROW EXECUTE FUNCTION admin_track_product();
        CREATE FUNCTION admin_track_duo_time() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.status='active' AND OLD.status='waiting' THEN NEW.started_at=clock_timestamp(); END IF;
            IF NEW.status='complete' AND OLD.status<>'complete' THEN NEW.completed_at=clock_timestamp(); END IF;
            RETURN NEW;
        END $$;
        CREATE TRIGGER platform_duo_timestamps BEFORE UPDATE OF status ON duo_sessions
            FOR EACH ROW EXECUTE FUNCTION admin_track_duo_time();
        `,
                { transaction }
            )
        ),
    async down() {
        throw new Error('Admin rollback requires a reviewed forward migration to preserve audit and account state.');
    }
};
