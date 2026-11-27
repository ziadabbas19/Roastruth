module.exports = function profileConfig(env) {
    function integer(name, fallback, max) {
        const value = Number(env[name] ?? fallback);
        if (!Number.isSafeInteger(value) || value < 1 || value > max) {
            throw new Error(`Invalid ${name}.`);
        }
        return value;
    }
    return {
        reply: integer('REPLY_MAX_LENGTH', 2000, 2500),
        displayName: integer('DISPLAY_NAME_MAX_LENGTH', 50, 80),
        bio: integer('BIO_MAX_LENGTH', 160, 500),
        usernameCooldownDays: integer('USERNAME_CHANGE_COOLDOWN_DAYS', 30, 365)
    };
};
