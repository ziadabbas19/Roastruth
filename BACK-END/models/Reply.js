const { DataTypes } = require('sequelize');

module.exports = sequelize =>
    sequelize.define(
        'Reply',
        {
            id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
            messageId: { type: DataTypes.UUID, allowNull: false, unique: true },
            ownerId: { type: DataTypes.UUID, allowNull: false },
            content: { type: DataTypes.TEXT, allowNull: false },
            visibility: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'private' },
            publicReplyId: {
                type: DataTypes.UUID,
                allowNull: false,
                unique: true,
                defaultValue: DataTypes.UUIDV4
            },
            publishedAt: { type: DataTypes.DATE }
        },
        { tableName: 'replies', underscored: true }
    );
