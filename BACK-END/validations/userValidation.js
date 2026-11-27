const Joi = require('joi');
const textBetween = require('./text');

const userSchema = Joi.object({ username: textBetween(3, 64) }).required();

module.exports = { userSchema };
