const {
    S3Client,
    HeadBucketCommand,
    PutObjectCommand,
    GetObjectCommand,
    DeleteObjectCommand,
    ListObjectsV2Command
} = require('@aws-sdk/client-s3');
const { isMediaKey } = require('./avatars');

function r2Storage({ bucket, endpoint, credentials }, client) {
    client ??= new S3Client({
        endpoint,
        credentials,
        region: 'auto',
        forcePathStyle: true,
        requestChecksumCalculation: 'WHEN_REQUIRED',
        responseChecksumValidation: 'WHEN_REQUIRED',
        maxAttempts: 2
    });
    const send = command => client.send(command, { abortSignal: AbortSignal.timeout(10000) });

    function media(kind) {
        const prefix = kind + 's/';

        function object(key) {
            if (!isMediaKey(key)) throw new Error('Invalid profile media storage key.');
            return { Bucket: bucket, Key: prefix + key + '.webp' };
        }

        return {
            async put(key, image) {
                await send(
                    new PutObjectCommand({
                        ...object(key),
                        Body: image,
                        ContentType: 'image/webp',
                        IfNoneMatch: '*'
                    })
                );
            },
            async get(key) {
                try {
                    const response = await send(new GetObjectCommand(object(key)));
                    return Buffer.from(await response.Body.transformToByteArray());
                } catch (error) {
                    if (error.name === 'NoSuchKey') return null;
                    throw error;
                }
            },
            async remove(key) {
                await send(new DeleteObjectCommand(object(key)));
            },
            async *candidates(olderThan) {
                const seen = new Set();
                let token;
                for (;;) {
                    const page = await send(
                        new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token })
                    );
                    for (const item of page.Contents ?? []) {
                        if (!item.Key?.startsWith(prefix) || !item.Key.endsWith('.webp')) continue;
                        const key = item.Key.slice(prefix.length, -5);
                        if (isMediaKey(key) && item.LastModified?.getTime() < olderThan) yield key;
                    }
                    if (!page.IsTruncated) return;
                    if (!page.NextContinuationToken || seen.has(page.NextContinuationToken)) {
                        throw new Error('Invalid R2 continuation token.');
                    }
                    token = page.NextContinuationToken;
                    seen.add(token);
                }
            }
        };
    }

    return {
        avatar: media('avatar'),
        background: media('background'),
        cover: media('cover'),
        async check() {
            await send(new HeadBucketCommand({ Bucket: bucket }));
        },
        close: () => client.destroy()
    };
}

module.exports = r2Storage;
