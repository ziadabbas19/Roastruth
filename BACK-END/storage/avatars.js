const fs = require('node:fs/promises');
const { O_RDONLY, O_NOFOLLOW } = require('node:fs').constants;
const path = require('node:path');

const keyPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

function localAvatars(directory, kind = 'avatar') {
    const filenamePrefix = `roastruth-${kind}-`;
    function filename(key) {
        if (!keyPattern.test(key)) throw new Error('Invalid avatar storage key.');
        return path.join(directory, filenamePrefix + key + '.webp');
    }
    return {
        async put(key, image) {
            await fs.mkdir(directory, { recursive: true, mode: 0o700 });
            const file = await fs.open(filename(key), 'wx', 0o600);
            try {
                await file.writeFile(image);
                await file.sync();
            } finally {
                await file.close();
            }
        },
        async get(key) {
            try {
                const file = await fs.open(filename(key), O_RDONLY | O_NOFOLLOW);
                try {
                    return await file.readFile();
                } finally {
                    await file.close();
                }
            } catch (error) {
                if (!['ENOENT', 'ELOOP'].includes(error.code)) throw error;
                return null;
            }
        },
        async remove(key) {
            await fs.rm(filename(key), { force: true });
        },
        async candidates(olderThan) {
            let files;
            try {
                files = await fs.readdir(directory, { withFileTypes: true });
            } catch (error) {
                if (error.code === 'ENOENT') return [];
                throw error;
            }
            const candidates = [];
            for (const file of files) {
                if (!file.isFile() || !file.name.startsWith(filenamePrefix) || !file.name.endsWith('.webp'))
                    continue;
                const key = file.name.slice(filenamePrefix.length, -5);
                if (!keyPattern.test(key)) continue;
                const metadata = await fs.lstat(filename(key)).catch(error => {
                    if (error.code !== 'ENOENT') throw error;
                    return null;
                });
                if (metadata?.isFile() && metadata.mtimeMs < olderThan) candidates.push(key);
            }
            return candidates;
        }
    };
}

module.exports = localAvatars;
