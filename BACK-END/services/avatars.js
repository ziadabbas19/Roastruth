const { randomUUID } = require('node:crypto');
const { Op, Transaction, literal } = require('sequelize');
const { available } = require('./account-state');
const sharp = require('sharp');

const formats = { 'image/jpeg': 'jpeg', 'image/png': 'png', 'image/webp': 'webp' };
const maxBytes = 5 * 1024 * 1024;
const txOptions = { isolationLevel: Transaction.ISOLATION_LEVELS.READ_COMMITTED };

const coverMaxBytes = 8 * 1024 * 1024;
const avatar = {
    field: 'avatarKey',
    width: 512,
    height: 512,
    bytes: maxBytes,
    pixels: 25_000_000,
    kind: 'avatar'
};
const cover = {
    field: 'coverKey',
    width: 1500,
    height: 500,
    bytes: coverMaxBytes,
    pixels: 32_000_000,
    kind: 'cover'
};

async function optimize(input, contentType, policy = avatar) {
    if (!Buffer.isBuffer(input) || input.length > policy.bytes || !Object.hasOwn(formats, contentType))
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
        const image = sharp(input, { limitInputPixels: policy.pixels, failOn: 'warning', pages: 1 });
        const metadata = await image.metadata();
        if (
            metadata.format !== format ||
            metadata.pages > 1 ||
            !metadata.width ||
            !metadata.height ||
            Math.max(metadata.width, metadata.height) > 8192
        )
            return null;
        return await image
            .autoOrient()
            .resize(policy.width, policy.height, { fit: 'cover' })
            .webp({ quality: 85 })
            .toBuffer();
    } catch {
        return null;
    }
}

function imageService(sequelize, { User }, storage, policy) {
    const { field, kind } = policy;
    const lockKey = (key, transaction) =>
        sequelize.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 731))', {
            bind: [key],
            transaction
        });
    const cleanupFailure = () =>
        console.warn(JSON.stringify({ level: 'warn', event: kind + '_cleanup_failed' }));

    async function replace(id, image, values = {}) {
        const key = image ? randomUUID() : null;
        const previous = await sequelize.transaction(txOptions, async transaction => {
            const user = await User.findByPk(id, {
                attributes: ['id', field],
                transaction,
                lock: true
            });
            const oldKey = user[field];
            if (key) {
                await lockKey(key, transaction);
                await storage.put(key, image);
            }
            await user.update({ ...values, [field]: key }, { transaction });
            return oldKey;
        });
        if (previous) await removeUnreferenced(previous).catch(cleanupFailure);
    }

    /** The image key, if the account may show it; checked on every request, cached or not. */
    async function find(where) {
        const user = await User.findOne({ attributes: [field], where });
        return user?.[field] ?? null;
    }

    async function removeUnreferenced(key) {
        await sequelize.transaction(txOptions, async transaction => {
            await lockKey(key, transaction);
            if (!(await User.count({ where: { [field]: key }, transaction }))) await storage.remove(key);
        });
    }

    async function sweep() {
        for await (const key of storage.candidates(Date.now() - 86400000)) {
            await removeUnreferenced(key).catch(cleanupFailure);
        }
    }

    return {
        async upload(id, body, contentType) {
            const image = await optimize(body, contentType, policy);
            if (!image) return false;
            await replace(id, image, kind === 'cover' ? { coverPreset: null } : {});
            return true;
        },
        remove: id => replace(id, null, kind === 'cover' ? { coverPreset: null } : {}),
        choose: (id, coverPreset) => replace(id, null, { coverPreset }),
        privateImage: (id, key) => find({ id, [field]: key }),
        publicImage: (publicLinkId, key) =>
            find({ publicLinkId, [field]: key, profilePublic: true, [Op.and]: literal(available('"User"')) }),
        read: key => storage.get(key),
        sweep: () => sweep().catch(cleanupFailure)
    };
}

module.exports = {
    avatarService: (sequelize, models, storage) => imageService(sequelize, models, storage, avatar),
    coverService: (sequelize, models, storage) => imageService(sequelize, models, storage, cover),
    maxBytes,
    coverMaxBytes,
    formats,
    optimize
};
