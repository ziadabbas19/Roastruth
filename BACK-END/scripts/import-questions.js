const { Sequelize } = require('sequelize');
const { importQuestions } = require('../services/question-import');
const config = require('../config/database');
async function run() {
    const db = new Sequelize(config(process.env));
    try {
        await db.transaction(t => importQuestions(db, t, true));
        console.info('Imported 1,000 bilingual questions.');
    } finally {
        await db.close();
    }
}
run().catch(() => {
    console.error('Question import failed.');
    process.exitCode = 1;
});
