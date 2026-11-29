const { Server } = require('socket.io');
const authMiddleware = require('../middleware/auth');
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
module.exports = function attachRealtime(server, { auth, duo, config, events }) {
    const security = authMiddleware(auth, config);
    const attempts = new Map();
    const io = new Server(server, {
        path: '/api/realtime',
        addTrailingSlash: false,
        serveClient: false,
        perMessageDeflate: false,
        maxHttpBufferSize: 4096,
        connectTimeout: 10000,
        allowRequest(req, done) {
            const origin = req.headers.origin,
                ip = req.socket.remoteAddress;
            if (
                req.url.split('?')[0] !== '/api/realtime' ||
                (origin && !config.origins.has(origin)) ||
                req.headers['sec-fetch-site'] === 'cross-site' ||
                !req.headers.cookie
            )
                return done(null, false);
            const now = Date.now();
            let bucket = attempts.get(ip);
            if (!bucket || bucket.start + 60000 <= now) {
                bucket = { start: now, n: 0 };
                attempts.set(ip, bucket);
            }
            done(null, ++bucket.n <= 240);
        }
    });
    io.engine.on('headers', headers => {
        headers['Cache-Control'] = 'private, no-store';
        headers['X-Robots-Tag'] = 'noindex, nofollow';
    });
    async function principal(req) {
        const user = await security.user(req);
        if (user) return { user };
        const guest = await duo.guest(security.getGuest(req));
        return guest ? { guest } : null;
    }
    const key = a => (a.user ? 'user:' + a.user : 'guest:' + a.guest);
    io.use(async (socket, next) => {
        try {
            const actor = await principal(socket.request);
            if (!actor || io.sockets.adapter.rooms.get(key(actor))?.size >= 12)
                return next(new Error('Authentication required'));
            socket.data.actor = actor;
            next();
        } catch {
            next(new Error('Connection unavailable'));
        }
    });
    async function valid(socket) {
        try {
            const actor = await principal(socket.request);
            if (actor && key(actor) === key(socket.data.actor)) return true;
        } catch {
            /* Reconnect and resynchronize after a database outage. */
        }
        socket.disconnect(true);
        return false;
    }
    const presence = id => {
        const seats = new Set();
        for (const sid of io.sockets.adapter.rooms.get('duo:' + id) || []) {
            const other = io.sockets.sockets.get(sid);
            if (other?.data.seat) seats.add(other.data.seat);
        }
        return [...seats];
    };
    async function announce(room, event, payload) {
        for (const sid of Array.from(io.sockets.adapter.rooms.get(room) || [])) {
            const s = io.sockets.sockets.get(sid);
            if (s && (await valid(s)) && s.rooms.has(room)) s.emit(event, payload);
        }
    }
    const inbox = (user, kind) => void announce('user:' + user, 'inbox.changed', { kind });
    const changed = id => void announce('duo:' + id, 'duo.changed', { id });
    const online = id => void announce('duo:' + id, 'duo.presence', { id, seats: presence(id) });
    const notifications = user => void announce('user:' + user, 'notifications.changed', {});
    events.on('notification', notifications);
    events.on('inbox', inbox);
    events.on('duo', changed);
    io.on('connection', socket => {
        socket.join(key(socket.data.actor));
        let last = 0,
            busy = false;
        socket.on('duo.watch', async (id, reply) => {
            if (
                typeof reply !== 'function' ||
                typeof id !== 'string' ||
                !uuid.test(id) ||
                busy ||
                Date.now() - last < 250
            )
                return;
            busy = true;
            last = Date.now();
            try {
                if (!(await valid(socket))) return;
                const me = await duo.member(id, socket.data.actor);
                if (!me || !socket.connected) return reply({ ok: false });
                const previous = socket.data.session;
                if (previous && previous !== id) {
                    socket.leave('duo:' + previous);
                    online(previous);
                }
                socket.data.session = id;
                socket.data.seat = me.seat;
                await socket.join('duo:' + id);
                reply({ ok: true, seats: presence(id) });
                online(id);
            } catch {
                reply({ ok: false });
            } finally {
                busy = false;
            }
        });
        socket.on('disconnect', () => {
            if (socket.data.session) online(socket.data.session);
        });
    });
    const sweep = setInterval(() => {
        const now = Date.now();
        for (const [k, v] of attempts) if (now - v.start > 60000) attempts.delete(k);
        for (const s of io.sockets.sockets.values()) void valid(s);
    }, 60000);
    sweep.unref();
    return async () => {
        clearInterval(sweep);
        events.off('notification', notifications);
        events.off('inbox', inbox);
        events.off('duo', changed);
        await io.close();
    };
};
