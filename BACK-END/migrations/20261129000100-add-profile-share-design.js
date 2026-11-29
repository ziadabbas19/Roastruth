module.exports = {
    up: ({ sequelize }) =>
        sequelize.query(`ALTER TABLE users ADD COLUMN share_design jsonb NOT NULL
            DEFAULT '{"layout":"signature","avatar":false,"username":true}'::jsonb`),
    down: ({ sequelize }) => sequelize.query('ALTER TABLE users DROP COLUMN share_design')
};
