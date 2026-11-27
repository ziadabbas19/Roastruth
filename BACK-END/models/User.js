const { randomUUID } = require('node:crypto');
const { DataTypes } = require('sequelize');

module.exports = sequelize => sequelize.define('User', {
    id: { type: DataTypes.UUID, primaryKey: true, defaultValue: DataTypes.UUIDV4 },
    username: { type: DataTypes.STRING(64), allowNull: false, unique: true },
    publicLinkId: { type: DataTypes.STRING(36), allowNull: false, unique: true, defaultValue: randomUUID },
    passwordHash: { type: DataTypes.TEXT },
    createdAt: { type: DataTypes.DATE, allowNull: false, defaultValue: DataTypes.NOW }
}, {
    tableName: 'users', timestamps: false, underscored: true,
    defaultScope: { attributes: { exclude: ['passwordHash'] } }
});
