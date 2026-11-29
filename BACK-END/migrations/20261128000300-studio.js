module.exports = {
    async up({ sequelize }) {
        await sequelize.transaction(transaction =>
            sequelize.query(
                `
    CREATE TABLE studio_backgrounds(id uuid PRIMARY KEY,owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,created_at timestamptz NOT NULL DEFAULT now());
    CREATE TABLE prompt_links(id text PRIMARY KEY,path text NOT NULL,owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
        generation text NOT NULL,kind text NOT NULL CHECK(kind IN ('preset','library','custom')),question_id text REFERENCES questions,
        snapshot jsonb NOT NULL,design jsonb NOT NULL,background_id uuid REFERENCES studio_backgrounds,created_at timestamptz NOT NULL DEFAULT now(),disabled boolean NOT NULL DEFAULT false,
        UNIQUE(owner_id,path));
    CREATE INDEX prompt_owner ON prompt_links(owner_id,created_at DESC);
    CREATE TABLE question_responses(message_id uuid PRIMARY KEY REFERENCES messages ON DELETE CASCADE,prompt_id text NOT NULL REFERENCES prompt_links,
        question_id text REFERENCES questions,option_id text,free_text text,locale text NOT NULL CHECK(locale IN ('ar','en')),
        FOREIGN KEY(question_id,option_id) REFERENCES question_options(question_id,id));
    CREATE INDEX responses_prompt ON question_responses(prompt_id,message_id);
 `,
                { transaction }
            )
        );
    },
    async down({ sequelize }) {
        await sequelize.transaction(transaction =>
            sequelize.query(
                `
    LOCK TABLE prompt_links,studio_backgrounds IN ACCESS EXCLUSIVE MODE;
    DO $$ BEGIN IF EXISTS(SELECT FROM prompt_links) OR EXISTS(SELECT FROM studio_backgrounds) THEN RAISE EXCEPTION 'Rollback would discard Studio data'; END IF; END $$;
    DROP TABLE question_responses,prompt_links,studio_backgrounds;
 `,
                { transaction }
            )
        );
    }
};
