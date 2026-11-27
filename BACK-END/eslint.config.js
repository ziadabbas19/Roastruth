const js = require('@eslint/js');
const globals = require('globals');

module.exports = [
    { ignores: ['.npm-cache/**', '.postgres-test-*/**'] },
    {
        ...js.configs.recommended,
        files: ['**/*.js', '.sequelizerc'],
        languageOptions: { sourceType: 'commonjs', globals: globals.node }
    },
    {
        files: ['middleware/errHandler.js'],
        rules: { 'no-unused-vars': ['error', { args: 'none' }] }
    }
];
