const { randomUUID } = require('node:crypto');
const { DataTypes } = require('sequelize');

module.exports = sequelize =>
    sequelize.define(
        'User',
        {
            id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
            username: { type: DataTypes.STRING(64), allowNull: false, unique: true },
            publicHandle: { type: DataTypes.TEXT },
            publicLinkId: {
                type: DataTypes.STRING(36),
                allowNull: false,
                unique: true,
                defaultValue: randomUUID
            },
            passwordHash: { type: DataTypes.TEXT },
            email: { type: DataTypes.STRING(254), unique: true },
            pendingEmail: { type: DataTypes.STRING(254) },
            emailVerifiedAt: { type: DataTypes.DATE },
            receiveMessages: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true },
            profilePublic: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
            displayName: { type: DataTypes.STRING(80) },
            bio: { type: DataTypes.STRING(500) },
            defaultReplyVisibility: { type: DataTypes.TEXT, allowNull: false, defaultValue: 'private' },
            shareDesign: { type: DataTypes.JSONB },
            blockedWords: { type: DataTypes.ARRAY(DataTypes.TEXT), allowNull: false, defaultValue: [] },
            usernameChangedAt: { type: DataTypes.DATE },
            avatarKey: { type: DataTypes.UUID },
            coverKey: { type: DataTypes.UUID },
            coverPreset: { type: DataTypes.TEXT },
            facebookUrl: { type: DataTypes.TEXT },
            xUrl: { type: DataTypes.TEXT },
            instagramUrl: { type: DataTypes.TEXT },
            snapchatUrl: { type: DataTypes.TEXT },
            websiteUrl: { type: DataTypes.TEXT },
            messagingLocked: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
            createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
        },
        {
            tableName: 'users',
            timestamps: false,
            underscored: true,
            defaultScope: { attributes: { exclude: ['passwordHash', 'pendingEmail'] } }
        }
    );
