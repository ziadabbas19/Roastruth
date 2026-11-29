const { importQuestions } = require('../services/question-import');
module.exports = {
    async up({ sequelize }) {
        await sequelize.transaction(async transaction => {
            await sequelize.query(
                `
        CREATE TABLE question_categories(id text PRIMARY KEY,name jsonb NOT NULL);
        CREATE TABLE questions(id text PRIMARY KEY,category_id text NOT NULL REFERENCES question_categories,
            scenario_id text NOT NULL,angle text NOT NULL,answer_mode text NOT NULL,text jsonb NOT NULL,UNIQUE(scenario_id,angle));
        CREATE INDEX questions_category ON questions(category_id,id);
        CREATE TABLE question_options(question_id text REFERENCES questions,id text NOT NULL,position integer NOT NULL,
            label jsonb NOT NULL,allows_free_text boolean NOT NULL,PRIMARY KEY(question_id,id),UNIQUE(question_id,position));
        CREATE VIEW library_questions AS SELECT q.id,q.category_id AS "categoryId",q.scenario_id AS "scenarioId",q.angle,
            q.answer_mode AS "answerMode",q.text AS question,c.name AS category,
            (SELECT jsonb_agg(jsonb_build_object('id',o.id,'label',o.label,'allowsFreeText',o.allows_free_text) ORDER BY o.position)
            FROM question_options o WHERE o.question_id=q.id) AS options
            FROM questions q JOIN question_categories c ON c.id=q.category_id;
        CREATE TABLE saved_collections(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),owner_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
            name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),UNIQUE(owner_id,name));
        CREATE TABLE saved_questions(collection_id uuid REFERENCES saved_collections ON DELETE CASCADE,
            question_id text REFERENCES questions,PRIMARY KEY(collection_id,question_id));
    `,
                { transaction }
            );
            await importQuestions(sequelize, transaction);
        });
    },
    async down({ sequelize }) {
        await sequelize.transaction(transaction =>
            sequelize.query(
                `
    LOCK TABLE saved_collections IN ACCESS EXCLUSIVE MODE;
    DO $$ BEGIN IF EXISTS(SELECT FROM saved_collections) THEN RAISE EXCEPTION 'Rollback would discard saved collections'; END IF; END $$;
    DROP TABLE saved_questions,saved_collections;DROP VIEW library_questions;DROP TABLE question_options,questions,question_categories;
 `,
                { transaction }
            )
        );
    }
};
