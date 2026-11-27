const { QueryTypes } = require('sequelize');

module.exports = function messagingService(sequelize, { User }) {
    return {
        async createUser(username) {
            const user = await User.create({ username });
            return user.publicLinkId;
        },

        async deliverMessage(linkId, content) {
            // Resolve the public link and save the message in one atomic statement.
            const row = await sequelize.query(`
                WITH delivered AS (
                    INSERT INTO messages (recipient_id, content)
                    SELECT id, $2 FROM users WHERE public_link_id = $1
                    RETURNING id
                )
                SELECT EXISTS (SELECT 1 FROM delivered) AS delivered
            `, { bind: [linkId, content], type: QueryTypes.SELECT, plain: true });
            return row.delivered;
        }
    };
};
