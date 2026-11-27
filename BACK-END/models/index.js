module.exports = function defineModels(sequelize) {
    const User = require('./User')(sequelize);
    const Message = require('./Message')(sequelize);
    const RefreshSession = require('./RefreshSession')(sequelize);
    const Reply = require('./Reply')(sequelize);
    User.hasMany(Message, { foreignKey: 'recipientId', onDelete: 'RESTRICT' });
    Message.belongsTo(User, { as: 'recipient', foreignKey: 'recipientId', onDelete: 'RESTRICT' });
    User.hasMany(RefreshSession, { foreignKey: 'userId', onDelete: 'CASCADE' });
    RefreshSession.belongsTo(User, { foreignKey: 'userId', onDelete: 'CASCADE' });
    return { User, Message, RefreshSession, Reply };
};
