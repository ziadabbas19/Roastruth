module.exports = {
    async up({ sequelize }) {
        await sequelize.transaction(transaction =>
            sequelize.query(
                `
 CREATE TABLE duo_sessions(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),host_id uuid NOT NULL REFERENCES users ON DELETE CASCADE,
 invite_hash bytea UNIQUE,expires_at timestamptz NOT NULL DEFAULT(now()+interval '24 hours'),created_at timestamptz NOT NULL DEFAULT now(),
 rounds integer NOT NULL CHECK(rounds IN(5,10,20,50)),current_round integer NOT NULL DEFAULT 1 CHECK(current_round BETWEEN 1 AND rounds),
 status text NOT NULL DEFAULT 'waiting' CHECK(status IN ('waiting','active','ended','complete')));
 CREATE INDEX duo_host ON duo_sessions(host_id,expires_at);
 CREATE TABLE duo_players(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),session_id uuid NOT NULL REFERENCES duo_sessions ON DELETE CASCADE,
 seat integer NOT NULL CHECK(seat IN(1,2)),user_id uuid REFERENCES users ON DELETE CASCADE,guest_hash bytea UNIQUE,
 CHECK(num_nonnulls(user_id,guest_hash)=1),UNIQUE(session_id,seat),UNIQUE(session_id,user_id),UNIQUE(session_id,id));
 CREATE INDEX duo_player_user ON duo_players(user_id);
 CREATE TABLE duo_rounds(session_id uuid REFERENCES duo_sessions ON DELETE CASCADE,number integer NOT NULL,question_id text NOT NULL REFERENCES questions,
 scenario_id text NOT NULL,snapshot jsonb NOT NULL,discussion jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_array_length(discussion)<=20),skipped boolean NOT NULL DEFAULT false,PRIMARY KEY(session_id,number),UNIQUE(session_id,scenario_id));
 CREATE TABLE duo_answers(session_id uuid,number integer,player_id uuid,answer jsonb NOT NULL,
 PRIMARY KEY(session_id,number,player_id),FOREIGN KEY(session_id,number) REFERENCES duo_rounds ON DELETE CASCADE,
 FOREIGN KEY(session_id,player_id) REFERENCES duo_players(session_id,id) ON DELETE CASCADE);
 `,
                { transaction }
            )
        );
    },
    async down({ sequelize }) {
        await sequelize.transaction(transaction =>
            sequelize.query(
                `
 LOCK TABLE duo_sessions IN ACCESS EXCLUSIVE MODE;
 DO $$ BEGIN IF EXISTS(SELECT FROM duo_sessions) THEN RAISE EXCEPTION 'Rollback would discard Duo sessions'; END IF; END $$;
 DROP TABLE duo_answers,duo_rounds,duo_players,duo_sessions;
 `,
                { transaction }
            )
        );
    }
};
