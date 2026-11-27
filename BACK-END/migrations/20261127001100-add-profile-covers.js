module.exports = {
    async up(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `ALTER TABLE users
                    ADD COLUMN cover_key uuid UNIQUE,
                    ADD COLUMN cover_preset text CHECK (cover_preset IN (
                        'mountains','ocean','stars','gradient','geometry','forest',
                        'twilight','sunset','clouds','mono','midnight','solid'
                    )),
                    ADD CONSTRAINT users_cover_source_check CHECK (num_nonnulls(cover_key, cover_preset) <= 1)`,
                { transaction }
            );
        });
    },
    async down(queryInterface) {
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.sequelize.query(
                `
                LOCK TABLE users IN ACCESS EXCLUSIVE MODE;
                DO $$
                BEGIN
                    IF EXISTS (SELECT FROM users WHERE cover_key IS NOT NULL OR cover_preset IS NOT NULL)
                    THEN
                        RAISE EXCEPTION 'Cover rollback requires empty cover customization state.';
                    END IF;
                END $$;
                ALTER TABLE users DROP CONSTRAINT users_cover_source_check,
                    DROP COLUMN cover_key, DROP COLUMN cover_preset;
                `,
                { transaction }
            );
        });
    }
};
