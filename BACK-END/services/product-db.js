const { QueryTypes } = require('sequelize');
class ProductError extends Error {
    constructor(status, message, code) {
        super(message);
        this.status = status;
        this.code = code;
    }
}
function requireValue(condition, status, message, code) {
    if (!condition) throw new ProductError(status, message, code);
}
function queries(db, transaction) {
    const rows = (sql, bind = []) => db.query(sql, { bind, type: QueryTypes.SELECT, transaction });
    const one = async (sql, bind) => (await rows(sql, bind))[0];
    return { rows, one };
}
module.exports = { queries, ProductError, requireValue };
