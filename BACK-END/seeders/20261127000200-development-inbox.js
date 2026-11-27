const userId = '45ae276f-bb16-46cc-8bdd-e2b3100f6038';
const linkId = 'd4185795-9724-45bd-b9cc-a44733c07276';
const messageId = '7a5ef620-ec76-46fd-bbee-c6f7fd35a40c';

function checkEnvironment() {
    if (!['development', 'test'].includes(process.env.NODE_ENV)) {
        throw new Error('Set NODE_ENV to development or test to use sample data.');
    }
}

module.exports = {
    async up(queryInterface) {
        checkEnvironment();
        await queryInterface.sequelize.transaction(async transaction => {
            await queryInterface.bulkInsert(
                'users',
                [
                    {
                        id: userId,
                        username: 'Sample Inbox',
                        public_link_id: linkId
                    }
                ],
                { transaction }
            );
            await queryInterface.bulkInsert(
                'messages',
                [
                    {
                        id: messageId,
                        recipient_id: userId,
                        content: 'A sample anonymous message.'
                    }
                ],
                { transaction }
            );
        });
    },

    async down(queryInterface) {
        checkEnvironment();
        const db = queryInterface.sequelize;
        await db.transaction(async transaction => {
            // Lock the sample parent before checking for sessions or removing its fixtures.
            const [users] = await db.query(
                'SELECT id FROM users WHERE id = $1 AND public_link_id = $2 FOR UPDATE',
                { bind: [userId, linkId], transaction }
            );
            if (!users.length) throw new Error('The sample profile could not be identified.');
            const [sessions] = await db.query('SELECT id FROM refresh_sessions WHERE user_id = $1 LIMIT 1', {
                bind: [userId],
                transaction
            });
            if (sessions.length) throw new Error('Sample profile has active or historical sessions.');
            await queryInterface.bulkDelete(
                'messages',
                { id: messageId, recipient_id: userId },
                { transaction }
            );
            await queryInterface.bulkDelete('users', { id: userId, public_link_id: linkId }, { transaction });
        });
    }
};
