const { randomUUID } = require('node:crypto');
const { Transaction } = require('sequelize');
const sharp = require('sharp');

const formats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
const maxBytes = 5 * 1024 * 1024;
const txOptions = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };

async function optimize(input, contentType) {
    if (!Buffer.isBuffer(input) || input.length > maxBytes || !Object.hasOwn(formats, contentType))
        return null;
    // Reject non-raster input before letting libvips choose a decoder.
    const header = input.subarray(0, 12);
    const format = header.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))
        ? 'jpeg'
        : header.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
          ? 'png'
          : header.toString('ascii', 0, 4) === 'RIFF' && header.toString('ascii', 8, 12) === 'WEBP'
            ? 'webp'
            : null;
    if (format !== formats[contentType]) return null;
    try {
        const image = sharp(input, { limitInputPixels: 25_000_000, failOn: 'warning', pages: 1 });
        const metadata = await image.metadata();
        if (
            metadata.format !== format ||
            metadata.pages > 1 ||
            !metadata.width ||
            !metadata.height ||
            Math.max(metadata.width, metadata.height) > 8192
        )
            return null;
        return await image.autoOrient().resize(512, 512, { fit: 'cover' }).webp({ quality: 85 }).toBuffer();
    } catch {
        return null;
    }
}

function avatarService(sequelize, { User }, storage) {
    const lockKey = (key, transaction) =>
        sequelize.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 731))', {
            bind: [key],
            transaction
        });
    const cleanupFailure = () =>
        console.warn(JSON.stringify({ level: 'warn', event: 'avatar_cleanup_failed' }));

    async function replace(id, image) {
        const key = image ? randomUUID() : null;
        const previous = await sequelize.transaction(txOptions, async transaction => {
            const user = await User.findByPk(id, {
                attributes: ['id', 'avatarKey'],
                transaction,
                lock: true
            });
            const oldKey = user.avatarKey;
            if (key) {
                await lockKey(key, transaction);
                await storage.put(key, image);
            }
            await user.update({ avatarKey: key }, { transaction });
            return oldKey;
        });
        if (previous) await storage.remove(previous).catch(cleanupFailure);
    }

    async function get(where) {
        const user = await User.findOne({ attributes: ['avatarKey'], where });
        return user ? storage.get(user.avatarKey) : null;
    }

    async function sweep() {
        for (const key of await storage.candidates(Date.now() - 86400000)) {
            await sequelize.transaction(txOptions, async transaction => {
                await lockKey(key, transaction);
                if (!(await User.count({ where: { avatarKey: key }, transaction })))
                    await storage.remove(key);
            });
        }
    }

    return {
        async upload(id, body, contentType) {
            const image = await optimize(body, contentType);
            if (!image) return false;
            await replace(id, image);
            return true;
        },
        remove: id => replace(id, null),
        privateImage: (id, avatarKey) => get({ id, avatarKey }),
        publicImage: (publicLinkId, avatarKey) => get({ publicLinkId, avatarKey, profilePublic: true }),
        sweep: () => sweep().catch(cleanupFailure)
    };
}

module.exports = { avatarService, maxBytes, formats, optimize };
