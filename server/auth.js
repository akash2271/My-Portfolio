const crypto = require('crypto');

const COOKIE_NAME = 'am_admin_session';
const loginAttempts = new Map();

function getSessionSecret() {
    const secret = process.env.SESSION_SECRET;
    if (!secret || secret.length < 16) {
        throw new Error('SESSION_SECRET environment variable must be at least 16 characters');
    }
    return secret;
}

function hashPassword(password) {
    if (typeof password !== 'string' || password.length < 8) {
        throw new Error('Password must be at least 8 characters');
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    return `scrypt$${salt}$${derived}`;
}

function verifyPassword(password, storedHash) {
    if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
    const parts = storedHash.split('$');
    if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
    const [, salt, originalHex] = parts;
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    const originalBuf = Buffer.from(originalHex, 'hex');
    if (derivedBuf.length !== originalBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, originalBuf);
}

function signToken(rawToken) {
    const sig = crypto
        .createHmac('sha256', getSessionSecret())
        .update(rawToken)
        .digest('hex');
    return `${rawToken}.${sig}`;
}

function verifySignedToken(cookieValue) {
    if (!cookieValue || typeof cookieValue !== 'string') return null;
    const dotIdx = cookieValue.lastIndexOf('.');
    if (dotIdx <= 0) return null;
    const rawToken = cookieValue.slice(0, dotIdx);
    const sig = cookieValue.slice(dotIdx + 1);
    const expectedSig = crypto
        .createHmac('sha256', getSessionSecret())
        .update(rawToken)
        .digest('hex');
    const sigBuf = Buffer.from(sig, 'utf8');
    const expBuf = Buffer.from(expectedSig, 'utf8');
    if (sigBuf.length !== expBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expBuf)) return null;
    return rawToken;
}

function hashToken(rawToken) {
    return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function parseCookies(req) {
    const header = req.headers.cookie;
    const cookies = {};
    if (!header) return cookies;
    header.split(';').forEach((part) => {
        const idx = part.indexOf('=');
        if (idx === -1) return;
        const k = part.slice(0, idx).trim();
        const v = part.slice(idx + 1).trim();
        try {
            cookies[k] = decodeURIComponent(v);
        } catch {
            cookies[k] = v;
        }
    });
    return cookies;
}

function getClientIp(req) {
    return req.ip || req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(req) {
    const ip = getClientIp(req);
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const entry = loginAttempts.get(ip);
    if (!entry || now - entry.windowStart > windowMs) {
        return { allowed: true, remaining: 10 };
    }
    if (entry.count >= 10) {
        const retryMinutes = Math.ceil((windowMs - (now - entry.windowStart)) / 60000);
        return { allowed: false, retryMinutes };
    }
    return { allowed: true, remaining: 10 - entry.count };
}

function recordFailedLogin(req) {
    const ip = getClientIp(req);
    const now = Date.now();
    const windowMs = 15 * 60 * 1000;
    const entry = loginAttempts.get(ip);
    if (!entry || now - entry.windowStart > windowMs) {
        loginAttempts.set(ip, { count: 1, windowStart: now });
    } else {
        entry.count += 1;
    }
}

function clearFailedLogins(req) {
    loginAttempts.delete(getClientIp(req));
}

function createSession(db, userId, req, res) {
    const ttlHours = Math.max(1, Number(process.env.SESSION_TTL_HOURS || 24));
    const rawToken = crypto.randomBytes(32).toString('hex');
    const sessionId = crypto.randomUUID();
    const tokenHash = hashToken(rawToken);
    const now = new Date();
    const expiresAt = new Date(now.getTime() + ttlHours * 3600 * 1000);

    // Purge expired sessions opportunistically
    db.prepare('DELETE FROM admin_sessions WHERE expires_at <= ?').run(now.toISOString());

    db.prepare(`
        INSERT INTO admin_sessions (id, user_id, token_hash, expires_at, created_at, user_agent, ip)
        VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
        sessionId,
        userId,
        tokenHash,
        expiresAt.toISOString(),
        now.toISOString(),
        String(req.headers['user-agent'] || '').slice(0, 255),
        getClientIp(req)
    );

    const signed = signToken(rawToken);
    const isSecure = req.secure || req.headers['x-forwarded-proto'] === 'https';
    const cookieParts = [
        `${COOKIE_NAME}=${encodeURIComponent(signed)}`,
        'HttpOnly',
        'SameSite=Lax',
        'Path=/',
        `Max-Age=${ttlHours * 3600}`
    ];
    if (isSecure) cookieParts.push('Secure');
    res.setHeader('Set-Cookie', cookieParts.join('; '));
}

function destroySession(db, req, res) {
    const cookies = parseCookies(req);
    const rawToken = verifySignedToken(cookies[COOKIE_NAME]);
    if (rawToken) {
        db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(hashToken(rawToken));
    }
    res.setHeader(
        'Set-Cookie',
        `${COOKIE_NAME}=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0`
    );
}

function getAuthenticatedAdmin(db, req) {
    const cookies = parseCookies(req);
    const rawToken = verifySignedToken(cookies[COOKIE_NAME]);
    if (!rawToken) return null;

    const tokenHash = hashToken(rawToken);
    const nowIso = new Date().toISOString();
    const row = db.prepare(`
        SELECT s.id AS session_id, s.expires_at, u.id, u.username, u.email, u.display_name
        FROM admin_sessions s
        JOIN admin_users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?
    `).get(tokenHash, nowIso);

    if (!row) return null;
    return {
        sessionId: row.session_id,
        id: row.id,
        username: row.username,
        email: row.email,
        display_name: row.display_name
    };
}

function requireAdminApi(db) {
    return (req, res, next) => {
        const user = getAuthenticatedAdmin(db, req);
        if (!user) {
            return res.status(401).json({ error: 'Authentication required' });
        }
        req.adminUser = user;
        next();
    };
}

function requireAdminPage(db) {
    return (req, res, next) => {
        const user = getAuthenticatedAdmin(db, req);
        if (!user) {
            return res.redirect('/admin/login');
        }
        req.adminUser = user;
        next();
    };
}

module.exports = {
    COOKIE_NAME,
    hashPassword,
    verifyPassword,
    checkRateLimit,
    recordFailedLogin,
    clearFailedLogins,
    createSession,
    destroySession,
    getAuthenticatedAdmin,
    requireAdminApi,
    requireAdminPage
};
