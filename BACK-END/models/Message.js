const { DataTypes } = require('sequelize');

module.exports = sequelize =>
    sequelize.define(
        'Message',
        {
            id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
            recipientId: { type: DataTypes.UUID, allowNull: false },
            content: { type: DataTypes.TEXT, allowNull: false },
            readAt: { type: DataTypes.DATE },
            archivedAt: { type: DataTypes.DATE },
            createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
        },
        { tableName: 'messages', timestamps: false, underscored: true }
    );
