const { DataTypes } = require('sequelize');

module.exports = sequelize =>
    sequelize.define(
        'RefreshSession',
        {
            id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
            familyId: { type: DataTypes.UUID, allowNull: false },
            userId: { type: DataTypes.UUID, allowNull: false },
            tokenHash: { type: DataTypes.BLOB, allowNull: false, unique: true },
            createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
            expiresAt: { type: DataTypes.DATE, allowNull: false },
            revokedAt: { type: DataTypes.DATE },
            authenticatedAt: { type: DataTypes.DATE },
            deviceHash: { type: DataTypes.BLOB },
            device: { type: DataTypes.JSONB },
            successorId: { type: DataTypes.UUID },
            acknowledgedAt: { type: DataTypes.DATE },
            startedAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW },
            lastActiveAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
        },
        {
            tableName: 'refresh_sessions',
            timestamps: false,
            underscored: true,
            defaultScope: { attributes: { exclude: ['tokenHash', 'deviceHash'] } }
        }
    );
