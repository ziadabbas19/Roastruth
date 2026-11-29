const Joi = require('joi');
const textBetween = require('./text');
const { userSchema } = require('./userValidation');

const visibility = Joi.string().valid('public', 'private');
const formats = {
    facebookUrl: {
        hosts: ['facebook.com', 'www.facebook.com', 'm.facebook.com', 'web.facebook.com'],
        path: /^\/(?:people\/[\w.-]+\/\d+|pages\/[\w.-]+\/\d+|[\w.-]+)\/?$/i,
        reserved: ['share', 'sharer', 'sharer.php', 'l.php', 'login', 'login.php', 'redirect', 'redirect.php']
    },
    xUrl: {
        hosts: ['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com', 'mobile.twitter.com'],
        path: /^\/[a-z0-9_]{1,15}\/?$/i,
        reserved: ['intent', 'share', 'i', 'home', 'search', 'login', 'settings', 'explore']
    },
    instagramUrl: {
        hosts: ['instagram.com', 'www.instagram.com'],
        path: /^\/[\w.]{1,30}\/?$/i,
        reserved: ['accounts', 'direct', 'explore', 'p', 'reel', 'reels', 'stories', 'redirect']
    },
    snapchatUrl: {
        hosts: ['snapchat.com', 'www.snapchat.com'],
        path: /^\/add\/[a-z0-9_.-]{3,30}\/?$/i
    }
};
const linkFields = [...Object.keys(formats), 'websiteUrl'];
const reservedUsernames = new Set([
    'admin',
    'administrator',
    'moderator',
    'support',
    'roastruth',
    'root',
    'system',
    'api',
    'app',
    'auth',
    'login',
    'register',
    'settings',
    'profile',
    'send',
    'reply',
    'en',
    'ar',
    'duo',
    'studio',
    'explore',
    'inbox',
    'about',
    'privacy',
    'guidelines',
    'static',
    'public',
    'covers',
    'packs',
    'brands',
    'licenses',
    'socket',
    '_next',
    'people'
]);
const isReservedUsername = value => reservedUsernames.has(value.normalize('NFKC').toLowerCase());
const username = Joi.object({
    username: userSchema
        .extract('username')
        .custom((value, helpers) => {
            if (isReservedUsername(value)) return helpers.error('username.reserved');
            if (
                !/^[\p{L}\p{N}_-][\p{L}\p{N}\p{M} _-]*$/u.test(value) ||
                /[\p{Cc}\p{Bidi_Control}]/u.test(value)
            )
                return helpers.error('username.invalid');
            return value;
        })
        .messages({
            'username.reserved': 'That username is reserved.',
            'username.invalid': 'Username contains invalid control characters.'
        })
}).required();

function externalLink(field) {
    return Joi.string()
        .trim()
        .max(512)
        .custom((value, helpers) => {
            try {
                if (!/^https:\/\/[^/]/i.test(value) || /[\s\\\p{Cc}]/u.test(value)) {
                    return helpers.error('link.invalid');
                }
                const url = new URL(value);
                if (
                    url.username ||
                    url.password ||
                    !url.hostname.includes('.') ||
                    value.split('/')[2].includes('@')
                )
                    return helpers.error('link.invalid');
                const format = formats[field];
                if (format) {
                    const facebookId =
                        field === 'facebookUrl' &&
                        url.pathname === '/profile.php' &&
                        /^\?id=\d+$/.test(url.search);
                    const profilePath =
                        format.path.test(url.pathname) &&
                        !url.search &&
                        !format.reserved?.includes(url.pathname.split('/')[1].toLowerCase());
                    if (
                        !format.hosts.includes(url.hostname) ||
                        url.port ||
                        url.hash ||
                        !(facebookId || profilePath)
                    )
                        return helpers.error('link.invalid');
                }
                return url.href;
            } catch {
                return helpers.error('link.invalid');
            }
        })
        .messages({ 'link.invalid': '{{#label}} must be a valid HTTPS profile URL.' })
        .allow(null, '');
}

function profileSchema(limits) {
    return Joi.object({
        receiveMessages: Joi.boolean(),
        profilePublic: Joi.boolean(),
        defaultReplyVisibility: visibility,
        shareDesign: Joi.object({
            layout: Joi.string()
                .valid(
                    'signature',
                    'editorial',
                    'cinematic',
                    'clean',
                    'midnight',
                    'vintage',
                    'abstract',
                    'glass',
                    'bold',
                    'mono',
                    'photo',
                    'duo'
                )
                .required(),
            avatar: Joi.boolean().required(),
            username: Joi.boolean().required()
        }),
        displayName: textBetween(1, limits.displayName).optional().allow(null, ''),
        bio: textBetween(1, limits.bio).optional().allow(null, ''),
        ...Object.fromEntries(linkFields.map(field => [field, externalLink(field)]))
    })
        .min(1)
        .required();
}

module.exports = { visibility, username, isReservedUsername, profileSchema, linkFields };
