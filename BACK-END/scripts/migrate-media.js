const path = require('node:path');
const { parseArgs } = require('node:util');
const { Sequelize, Transaction, Op } = require('sequelize');
const databaseConfig = require('../config/database');
const { localDirectories, r2Config } = require('../config/storage');
const defineModels = require('../models');
const localAvatars = require('../storage/avatars');
const r2Storage = require('../storage/r2');

async function migrateMedia(sequelize, sources, destination, mode) {
    const { User } = defineModels(sequelize);
    const summary = {};
    const kinds = Object.keys(sources);
    const userKinds = kinds.filter(kind => kind !== 'background');
    const fields = userKinds.map(kind => kind + 'Key');
    const limit = 200;
    for (const kind of kinds) {
        summary[kind] = { referenced: 0, readable: 0, copied: 0, verified: 0, missing: 0, different: 0 };
    }

    async function copyKey(kind, key) {
        const counts = summary[kind];
        counts.referenced++;
        const bytes = await sources[kind].get(key);
        if (!bytes?.length) {
            counts.missing++;
            return;
        }
        counts.readable++;
        if (mode === 'dry-run') return;
        const target = destination[kind];
        let stored = await target.get(key);
        if (!stored && mode === 'copy') {
            try {
                await target.put(key, bytes);
                counts.copied++;
            } catch (error) {
                // A concurrent copy may have created the object first. Compare its bytes below.
                if (error.name !== 'PreconditionFailed') throw error;
            }
            stored = await target.get(key);
        }
        if (!stored) counts.missing++;
        else if (!bytes.equals(stored)) counts.different++;
        else counts.verified++;
    }
    await sequelize.transaction(
        { isolationLevel: Transaction.ISOLATION_LEVELS.REPEATABLE_READ, readOnly: true },
        async transaction => {
            await sequelize.query('SET TRANSACTION READ ONLY', { transaction });
            const hasMedia = fields.map(field => ({ [field]: { [Op.ne]: null } }));
            let after;
            for (;;) {
                const users = await User.findAll({
                    attributes: ['id', ...fields],
                    where: { [Op.or]: hasMedia, ...(after && { id: { [Op.gt]: after } }) },
                    order: [['id', 'ASC']],
                    limit,
                    transaction
                });
                for (const user of users) {
                    for (const kind of userKinds) {
                        const key = user[kind + 'Key'];
                        if (!key) continue;
                        await copyKey(kind, key);
                    }
                }
                if (users.length < limit) break;
                after = users.at(-1).id;
            }
            if (sources.background) {
                const [[{ table }]] = await sequelize.query(
                    "SELECT to_regclass('public.studio_backgrounds') AS table",
                    { transaction }
                );
                if (!table) return;
                let cursor = null;
                for (;;) {
                    const [assets] = await sequelize.query(
                        'SELECT id FROM studio_backgrounds WHERE $1::uuid IS NULL OR id>$1 ORDER BY id LIMIT $2',
                        { bind: [cursor, limit], transaction }
                    );
                    for (const asset of assets) await copyKey('background', asset.id);
                    if (assets.length < limit) break;
                    cursor = assets.at(-1).id;
                }
            }
        }
    );
    return summary;
}

async function main(env, args) {
    const { values } = parseArgs({
        args,
        options: {
            'dry-run': { type: 'boolean' },
            copy: { type: 'boolean' },
            verify: { type: 'boolean' },
            'allow-production': { type: 'boolean' }
        }
    });
    const modes = ['dry-run', 'copy', 'verify'].filter(mode => values[mode]);
    if (modes.length > 1) throw new Error('Choose exactly one migration mode.');
    if (!env.NODE_ENV) throw new Error('Set NODE_ENV explicitly for media migration.');
    if (env.NODE_ENV === 'production' && !values['allow-production']) {
        throw new Error(
            'Production media migration requires prior operator approval and --allow-production.'
        );
    }
    const mode = modes[0] || 'dry-run';
    const directories = localDirectories(env);
    const database = databaseConfig(env);
    const destination = mode === 'dry-run' ? null : r2Storage(r2Config(env));
    const sequelize = new Sequelize(database);
    try {
        await destination?.check();
        const sources = {
            avatar: localAvatars(directories.avatar),
            cover: localAvatars(directories.cover, 'cover'),
            background: localAvatars(path.join(directories.cover, 'studio'), 'background')
        };
        const summary = await migrateMedia(sequelize, sources, destination, mode);
        console.info(JSON.stringify({ mode, ...summary }));
        return Object.values(summary).some(counts => counts.missing || counts.different) ? 1 : 0;
    } finally {
        destination?.close();
        await sequelize.close();
    }
}

if (require.main === module) {
    main(process.env, process.argv.slice(2))
        .then(code => {
            process.exitCode = code;
        })
        .catch(() => {
            console.error(
                'Media migration failed. Check the mode, environment, production approval, and storage access.'
            );
            process.exitCode = 1;
        });
}

module.exports = migrateMedia;
