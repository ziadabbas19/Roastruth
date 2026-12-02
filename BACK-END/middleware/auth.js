const { randomBytes } = require('node:crypto');

module.exports = function authMiddleware(auth, config) {
    const prefix = config.production ? '__Host-' : '';
    const access = prefix + 'rt_access';
    const refresh = prefix + 'rt_refresh';
    const binding = prefix + 'rt_device';
    const adminCookie = prefix + 'rt_admin';
    const sender = prefix + 'rt_sender';
    const cookie = { httpOnly: true, secure: config.production, sameSite: 'strict', path: '/' };

    function read(req, name) {
        const values = (req.headers.cookie || '')
            .split(';')
            .map(value => value.trim())
            .filter(value => value.startsWith(name + '='));
        return values.length === 1 ? values[0].slice(name.length + 1) : undefined;
    }

    const token = (req, name) => {
        const value = read(req, name);
        return /^[A-Za-z0-9_-]{43}$/.test(value || '') ? value : undefined;
    };
    /** A random token the browser keeps in a private cookie, created on first use. */
    function browserToken(req, res, name, options) {
        const current = token(req, name);
        if (current) return current;
        const created = randomBytes(32).toString('base64url');
        res.cookie(name, created, { ...cookie, sameSite: 'lax', ...options });
        return created;
    }

    const safe = req => ['GET', 'HEAD', 'OPTIONS'].includes(req.method);
    function csrf(req, res, next) {
        if (safe(req)) return next();
        const origin = req.get('origin');
        if (req.get('X-Roastruth-Request') !== '1' || (origin !== undefined && !config.origins.has(origin))) {
            return res.status(403).json({ error: 'Request origin or CSRF header rejected.' });
        }
        next();
    }

    return {
        user: req => auth.authenticate(read(req, access)),
        getGuest: req => read(req, prefix + 'rt_duo'),
        /** Random per-browser sender token; only keyed hashes of it are stored server-side. */
        sender: (req, res) => browserToken(req, res, sender, { maxAge: 365 * 86400000 }),
        /** The sender token of a browser that already has one; never creates it. */
        knownSender: req => token(req, sender),
        /** Separate from the sender token, and gone when the UTC day ends. */
        visitor: (req, res) =>
            browserToken(req, res, prefix + 'rt_visit', {
                expires: new Date(new Date().setUTCHours(24, 0, 0, 0))
            }),
        account: req => auth.accountOf(read(req, refresh)),
        setGuest: (res, token) => res.cookie(prefix + 'rt_duo', token, { ...cookie, maxAge: 86400000 }),
        noStore(req, res, next) {
            res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' });
            next();
        },
        csrf,
        /** With a separate admin host, admin writes must come from that host. */
        adminCsrf(req, res, next) {
            if (config.adminOrigin && !safe(req) && req.get('origin') !== config.adminOrigin)
                return res.status(403).json({ error: 'Request origin or CSRF header rejected.' });
            csrf(req, res, next);
        },
        async required(req, res, next) {
            const userId = await auth.authenticate(read(req, access));
            if (!userId)
                return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
            res.locals.userId = userId;
            next();
        },
        active: req => auth.activeSession(read(req, access)),
        oauthCookie: (req, name) => read(req, prefix + 'rt_oauth_' + name),
        setOAuthCookie(res, name, value, age = 600000) {
            res.cookie(prefix + 'rt_oauth_' + name, value, { ...cookie, sameSite: 'lax', maxAge: age });
        },
        clearOAuthCookie(res, name) {
            res.clearCookie(prefix + 'rt_oauth_' + name, { ...cookie, sameSite: 'lax' });
        },
        getBinding: req => read(req, binding),
        /** True when the browser holds any sign-in cookie, so an expired token can be refreshed. */
        hasSession: req => Boolean(read(req, access) || read(req, refresh)),
        adminToken: req => read(req, adminCookie),
        // The cookie outlives browser restarts; the server enforces the idle and absolute limits.
        setAdmin: (res, token, expires) => res.cookie(adminCookie, token, { ...cookie, expires }),
        clearAdmin: res => res.clearCookie(adminCookie, cookie),
        getRefresh: req => read(req, refresh),
        setCookies(res, session) {
            res.cookie(access, session.access, { ...cookie, maxAge: session.accessMaxAge });
            res.cookie(refresh, session.refresh, { ...cookie, expires: session.expiresAt });
            res.cookie(binding, session.binding, { ...cookie, expires: session.expiresAt });
        },
        clearCookies(res) {
            res.clearCookie(access, cookie);
            res.clearCookie(refresh, cookie);
            res.clearCookie(binding, cookie);
            res.clearCookie(adminCookie, cookie);
        }
    };
};
