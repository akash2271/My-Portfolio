const express = require('express');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const {
    hashPassword,
    verifyPassword,
    checkRateLimit,
    recordFailedLogin,
    clearFailedLogins,
    createSession,
    destroySession,
    getAuthenticatedAdmin,
    requireAdminApi
} = require('./auth');
const { buildPortfolioPayload, parseJsonSafe } = require('./db');
const { broadcastPortfolioUpdate } = require('./events');

const ALLOWED_SETTING_KEYS = new Set([
    'seo',
    'personal',
    'hero',
    'about',
    'skills_meta',
    'projects_meta',
    'experience_meta',
    'education_meta',
    'achievements_meta',
    'contact',
    'footer'
]);

const REORDER_TABLES = {
    navigation: 'navigation_links',
    socials: 'social_links',
    stats: 'hero_stats',
    skills: 'skills',
    projects: 'projects',
    experiences: 'experiences',
    education: 'education',
    certifications: 'certifications_achievements',
    'custom-sections': 'custom_sections'
};

const ALLOWED_EXTS = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif', '.svg', '.pdf']);
const ALLOWED_MIMES = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'image/svg+xml',
    'application/pdf'
]);

function markDirty(db, action, section, summary, actor) {
    const now = new Date().toISOString();
    db.prepare('UPDATE publish_state SET dirty = 1, updated_at = ? WHERE id = 1').run(now);
    db.prepare(`
        INSERT INTO activity_logs (action, section, summary, actor, created_at)
        VALUES (?, ?, ?, ?, ?)
    `).run(action, section, summary, actor || 'admin', now);
}

function asBoolInt(val, defaultVal = 1) {
    if (val === undefined || val === null) return defaultVal;
    return val === true || val === 1 || val === '1' || val === 'true' ? 1 : 0;
}

function cleanStr(val, maxLen = 2000) {
    return String(val ?? '').trim().slice(0, maxLen);
}

function cleanStatus(val) {
    return val === 'draft' ? 'draft' : 'published';
}

function nextSortOrder(db, table) {
    const row = db.prepare(`SELECT COALESCE(MAX(sort_order), 0) AS m FROM ${table}`).get();
    return Number(row?.m || 0) + 1;
}

function createAuthRouter(db) {
    const router = express.Router();

    router.post('/login', (req, res) => {
        const rate = checkRateLimit(req);
        if (!rate.allowed) {
            return res.status(429).json({
                error: `Too many login attempts. Try again in ${rate.retryMinutes} minute(s).`
            });
        }

        const identifier = cleanStr(req.body?.identifier || req.body?.email || req.body?.username, 160);
        const password = String(req.body?.password || '');

        if (!identifier || !password) {
            return res.status(400).json({ error: 'Username/email and password are required.' });
        }

        const user = db.prepare(
            'SELECT * FROM admin_users WHERE lower(username) = lower(?) OR lower(email) = lower(?)'
        ).get(identifier, identifier);

        if (!user || !verifyPassword(password, user.password_hash)) {
            recordFailedLogin(req);
            return res.status(401).json({ error: 'Invalid credentials.' });
        }

        clearFailedLogins(req);
        createSession(db, user.id, req, res);

        return res.json({
            ok: true,
            user: {
                id: user.id,
                username: user.username,
                email: user.email,
                display_name: user.display_name
            }
        });
    });

    router.post('/logout', (req, res) => {
        destroySession(db, req, res);
        return res.json({ ok: true });
    });

    router.get('/me', (req, res) => {
        const admin = getAuthenticatedAdmin(db, req);
        if (!admin) {
            return res.status(401).json({ authenticated: false });
        }
        return res.json({ authenticated: true, user: admin });
    });

    router.put('/account', requireAdminApi(db), (req, res) => {
        const displayName = cleanStr(req.body?.display_name, 120);
        const username = cleanStr(req.body?.username, 80);
        const email = cleanStr(req.body?.email, 160);
        const currentPassword = String(req.body?.current_password || '');
        const newPassword = String(req.body?.new_password || '');

        if (!displayName || !username || !email) {
            return res.status(400).json({ error: 'Display name, username, and email are required.' });
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
            return res.status(400).json({ error: 'Invalid email format.' });
        }

        const existingUser = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(req.adminUser.id);
        if (!existingUser) {
            return res.status(404).json({ error: 'Admin user not found.' });
        }

        let nextPasswordHash = existingUser.password_hash;
        if (newPassword) {
            if (!verifyPassword(currentPassword, existingUser.password_hash)) {
                return res.status(400).json({ error: 'Current password is incorrect.' });
            }
            if (newPassword.length < 8) {
                return res.status(400).json({ error: 'New password must be at least 8 characters.' });
            }
            nextPasswordHash = hashPassword(newPassword);
        }

        const now = new Date().toISOString();
        try {
            db.prepare(`
                UPDATE admin_users
                SET display_name = ?, username = ?, email = ?, password_hash = ?, updated_at = ?
                WHERE id = ?
            `).run(displayName, username, email, nextPasswordHash, now, req.adminUser.id);
        } catch (err) {
            if (String(err.message).includes('UNIQUE')) {
                return res.status(409).json({ error: 'Username or email is already in use.' });
            }
            throw err;
        }

        db.prepare(`
            INSERT INTO activity_logs (action, section, summary, actor, created_at)
            VALUES ('update', 'security', ?, ?, ?)
        `).run(
            newPassword ? 'Updated admin account and password' : 'Updated admin profile details',
            username,
            now
        );

        return res.json({
            ok: true,
            user: { id: req.adminUser.id, username, email, display_name: displayName }
        });
    });

    return router;
}

function createAdminRouter(db, rootDir, uploadsDir) {
    const router = express.Router();
    router.use(requireAdminApi(db));

    const absUploadsDir = path.resolve(rootDir, uploadsDir);
    fs.mkdirSync(absUploadsDir, { recursive: true });

    const storage = multer.diskStorage({
        destination: (_req, _file, cb) => cb(null, absUploadsDir),
        filename: (_req, file, cb) => {
            const ext = path.extname(file.originalname || '').toLowerCase();
            const base = path
                .basename(file.originalname || 'file', ext)
                .replace(/[^a-zA-Z0-9_-]/g, '-')
                .replace(/-+/g, '-')
                .slice(0, 40) || 'upload';
            const unique = `${Date.now()}-${crypto.randomBytes(4).toString('hex')}`;
            cb(null, `${base}-${unique}${ext}`);
        }
    });

    const upload = multer({
        storage,
        limits: { fileSize: 10 * 1024 * 1024 },
        fileFilter: (_req, file, cb) => {
            const ext = path.extname(file.originalname || '').toLowerCase();
            if (!ALLOWED_EXTS.has(ext) || !ALLOWED_MIMES.has(file.mimetype)) {
                return cb(new Error('Unsupported file type. Allowed: JPG, PNG, WebP, GIF, SVG, PDF.'));
            }
            cb(null, true);
        }
    });

    // ===== Overview & Publish =====
    router.get('/overview', (_req, res) => {
        const count = (table, where = '') =>
            db.prepare(`SELECT COUNT(*) AS c FROM ${table} ${where}`).get().c;

        const publishState = db.prepare(
            'SELECT version, dirty, published_at, updated_at FROM publish_state WHERE id = 1'
        ).get();

        const recentActivity = db.prepare(
            'SELECT * FROM activity_logs ORDER BY id DESC LIMIT 15'
        ).all();

        res.json({
            stats: {
                projects: count('projects'),
                projectsEnabled: count('projects', 'WHERE is_enabled = 1'),
                skills: count('skills'),
                skillsEnabled: count('skills', 'WHERE is_enabled = 1'),
                experiences: count('experiences'),
                education: count('education'),
                certifications: count('certifications_achievements'),
                customSections: count('custom_sections'),
                mediaFiles: count('media_files'),
                unreadMessages: count('contact_messages', 'WHERE is_read = 0'),
                totalMessages: count('contact_messages')
            },
            publishState: publishState
                ? {
                      version: publishState.version,
                      dirty: Boolean(publishState.dirty),
                      published_at: publishState.published_at,
                      updated_at: publishState.updated_at
                  }
                : null,
            recentActivity
        });
    });

    router.get('/bootstrap', (_req, res) => {
        const settingsRows = db.prepare('SELECT key, value_json, updated_at FROM site_settings').all();
        const settings = {};
        for (const r of settingsRows) settings[r.key] = parseJsonSafe(r.value_json, {});

        const publishState = db.prepare(
            'SELECT version, dirty, published_at, updated_at FROM publish_state WHERE id = 1'
        ).get();

        res.json({
            settings,
            navigation: db.prepare('SELECT * FROM navigation_links ORDER BY sort_order ASC, id ASC').all(),
            socials: db.prepare('SELECT * FROM social_links ORDER BY sort_order ASC, id ASC').all(),
            heroStats: db.prepare('SELECT * FROM hero_stats ORDER BY sort_order ASC, id ASC').all(),
            skills: db.prepare('SELECT * FROM skills ORDER BY sort_order ASC, id ASC').all(),
            projects: db.prepare('SELECT * FROM projects ORDER BY sort_order ASC, id ASC').all().map((p) => ({
                ...p,
                technologies: parseJsonSafe(p.technologies_json, [])
            })),
            experiences: db.prepare('SELECT * FROM experiences ORDER BY sort_order ASC, id ASC').all().map((e) => ({
                ...e,
                responsibilities: parseJsonSafe(e.responsibilities_json, [])
            })),
            education: db.prepare('SELECT * FROM education ORDER BY sort_order ASC, id ASC').all(),
            certifications: db.prepare('SELECT * FROM certifications_achievements ORDER BY sort_order ASC, id ASC').all(),
            customSections: db.prepare('SELECT * FROM custom_sections ORDER BY sort_order ASC, id ASC').all().map((s) => ({
                ...s,
                items: parseJsonSafe(s.items_json, [])
            })),
            media: db.prepare('SELECT * FROM media_files ORDER BY id DESC').all(),
            messages: db.prepare('SELECT * FROM contact_messages ORDER BY id DESC').all(),
            publishState: publishState
                ? {
                      version: publishState.version,
                      dirty: Boolean(publishState.dirty),
                      published_at: publishState.published_at,
                      updated_at: publishState.updated_at
                  }
                : null
        });
    });

    router.post('/publish', (req, res) => {
        const now = new Date().toISOString();
        const current = db.prepare('SELECT version FROM publish_state WHERE id = 1').get();
        const nextVersion = Number(current?.version || 0) + 1;
        const snapshot = buildPortfolioPayload(db, { includeDrafts: false });

        db.prepare(`
            UPDATE publish_state
            SET version = ?, dirty = 0, published_json = ?, published_at = ?, updated_at = ?
            WHERE id = 1
        `).run(nextVersion, JSON.stringify(snapshot), now, now);

        db.prepare(`
            INSERT INTO activity_logs (action, section, summary, actor, created_at)
            VALUES ('publish', 'system', ?, ?, ?)
        `).run(`Published live portfolio changes (v${nextVersion})`, req.adminUser.username, now);

        broadcastPortfolioUpdate({
            type: 'portfolio_updated',
            version: nextVersion,
            publishedAt: now
        });

        res.json({
            ok: true,
            version: nextVersion,
            dirty: false,
            published_at: now
        });
    });

    // ===== Settings =====
    router.put('/settings/:key', (req, res) => {
        const key = req.params.key;
        if (!ALLOWED_SETTING_KEYS.has(key)) {
            return res.status(400).json({ error: `Unknown settings key: ${key}` });
        }
        const value = req.body;
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            return res.status(400).json({ error: 'Settings payload must be a JSON object.' });
        }
        const now = new Date().toISOString();
        db.prepare(`
            INSERT INTO site_settings (key, value_json, updated_at)
            VALUES (?, ?, ?)
            ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json, updated_at = excluded.updated_at
        `).run(key, JSON.stringify(value), now);

        markDirty(db, 'update', key, `Updated ${key.replace('_', ' ')} settings`, req.adminUser.username);
        res.json({ ok: true, key, value, updated_at: now });
    });

    // ===== Generic Reorder & Toggle =====
    router.post('/:resource/reorder', (req, res) => {
        const table = REORDER_TABLES[req.params.resource];
        if (!table) return res.status(404).json({ error: 'Unknown resource for reorder' });

        const ids = Array.isArray(req.body?.ids) ? req.body.ids.map(Number).filter(Number.isInteger) : [];
        if (ids.length === 0) {
            return res.status(400).json({ error: 'Provide an array of item IDs to reorder.' });
        }

        const stmt = db.prepare(`UPDATE ${table} SET sort_order = ? WHERE id = ?`);
        db.exec('BEGIN');
        try {
            ids.forEach((id, idx) => stmt.run(idx + 1, id));
            db.exec('COMMIT');
        } catch (err) {
            db.exec('ROLLBACK');
            throw err;
        }

        markDirty(db, 'reorder', req.params.resource, `Reordered ${req.params.resource}`, req.adminUser.username);
        res.json({ ok: true });
    });

    router.patch('/:resource/:id/toggle', (req, res) => {
        const table = REORDER_TABLES[req.params.resource];
        if (!table) return res.status(404).json({ error: 'Unknown resource' });
        const id = Number(req.params.id);
        const existing = db.prepare(`SELECT is_enabled FROM ${table} WHERE id = ?`).get(id);
        if (!existing) return res.status(404).json({ error: 'Item not found' });

        const nextState =
            req.body?.is_enabled !== undefined ? asBoolInt(req.body.is_enabled) : existing.is_enabled ? 0 : 1;

        db.prepare(`UPDATE ${table} SET is_enabled = ? WHERE id = ?`).run(nextState, id);
        markDirty(
            db,
            nextState ? 'enable' : 'disable',
            req.params.resource,
            `${nextState ? 'Enabled' : 'Disabled'} ${req.params.resource} #${id}`,
            req.adminUser.username
        );
        res.json({ ok: true, id, is_enabled: nextState });
    });

    // ===== Navigation Links =====
    router.post('/navigation', (req, res) => {
        const label = cleanStr(req.body?.label, 80);
        const href = cleanStr(req.body?.href, 300);
        if (!label || !href) return res.status(400).json({ error: 'Label and link href are required.' });
        const target = req.body?.target === '_blank' ? '_blank' : '_self';
        const location = ['navbar', 'footer', 'both'].includes(req.body?.location) ? req.body.location : 'both';
        const isEnabled = asBoolInt(req.body?.is_enabled, 1);
        const order = nextSortOrder(db, 'navigation_links');

        const info = db.prepare(`
            INSERT INTO navigation_links (label, href, target, location, is_enabled, sort_order)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(label, href, target, location, isEnabled, order);

        markDirty(db, 'create', 'navigation', `Added nav link "${label}"`, req.adminUser.username);
        res.status(201).json(db.prepare('SELECT * FROM navigation_links WHERE id = ?').get(info.lastInsertRowid));
    });

    router.put('/navigation/:id', (req, res) => {
        const id = Number(req.params.id);
        const label = cleanStr(req.body?.label, 80);
        const href = cleanStr(req.body?.href, 300);
        if (!label || !href) return res.status(400).json({ error: 'Label and link href are required.' });
        const target = req.body?.target === '_blank' ? '_blank' : '_self';
        const location = ['navbar', 'footer', 'both'].includes(req.body?.location) ? req.body.location : 'both';
        const isEnabled = asBoolInt(req.body?.is_enabled, 1);

        const r = db.prepare(`
            UPDATE navigation_links SET label = ?, href = ?, target = ?, location = ?, is_enabled = ? WHERE id = ?
        `).run(label, href, target, location, isEnabled, id);
        if (r.changes === 0) return res.status(404).json({ error: 'Navigation link not found.' });

        markDirty(db, 'update', 'navigation', `Updated nav link "${label}"`, req.adminUser.username);
        res.json(db.prepare('SELECT * FROM navigation_links WHERE id = ?').get(id));
    });

    router.delete('/navigation/:id', (req, res) => {
        const id = Number(req.params.id);
        const r = db.prepare('DELETE FROM navigation_links WHERE id = ?').run(id);
        if (r.changes === 0) return res.status(404).json({ error: 'Navigation link not found.' });
        markDirty(db, 'delete', 'navigation', `Deleted nav link #${id}`, req.adminUser.username);
        res.json({ ok: true });
    });

    // ===== Social Links =====
    router.post('/socials', (req, res) => {
        const platform = cleanStr(req.body?.platform, 80);
        const url = cleanStr(req.body?.url, 400);
        const iconClass = cleanStr(req.body?.icon_class, 80) || 'fa-solid fa-link';
        if (!platform || !url) return res.status(400).json({ error: 'Platform and URL are required.' });

        const info = db.prepare(`
            INSERT INTO social_links (platform, url, icon_class, show_in_contact, show_in_footer, is_enabled, sort_order)
            VALUES (?, ?, ?, ?, ?, ?, ?)
        `).run(
            platform,
            url,
            iconClass,
            asBoolInt(req.body?.show_in_contact, 1),
            asBoolInt(req.body?.show_in_footer, 0),
            asBoolInt(req.body?.is_enabled, 1),
            nextSortOrder(db, 'social_links')
        );
        markDirty(db, 'create', 'socials', `Added social link "${platform}"`, req.adminUser.username);
        res.status(201).json(db.prepare('SELECT * FROM social_links WHERE id = ?').get(info.lastInsertRowid));
    });

    router.put('/socials/:id', (req, res) => {
        const id = Number(req.params.id);
        const platform = cleanStr(req.body?.platform, 80);
        const url = cleanStr(req.body?.url, 400);
        const iconClass = cleanStr(req.body?.icon_class, 80) || 'fa-solid fa-link';
        if (!platform || !url) return res.status(400).json({ error: 'Platform and URL are required.' });

        const r = db.prepare(`
            UPDATE social_links
            SET platform = ?, url = ?, icon_class = ?, show_in_contact = ?, show_in_footer = ?, is_enabled = ?
            WHERE id = ?
        `).run(
            platform,
            url,
            iconClass,
            asBoolInt(req.body?.show_in_contact, 1),
            asBoolInt(req.body?.show_in_footer, 0),
            asBoolInt(req.body?.is_enabled, 1),
            id
        );
        if (r.changes === 0) return res.status(404).json({ error: 'Social link not found.' });
        markDirty(db, 'update', 'socials', `Updated social link "${platform}"`, req.adminUser.username);
        res.json(db.prepare('SELECT * FROM social_links WHERE id = ?').get(id));
    });

    router.delete('/socials/:id', (req, res) => {
        const id = Number(req.params.id);
        const r = db.prepare('DELETE FROM social_links WHERE id = ?').run(id);
        if (r.changes === 0) return res.status(404).json({ error: 'Social link not found.' });
        markDirty(db, 'delete', 'socials', `Deleted social link #${id}`, req.adminUser.username);
        res.json({ ok: true });
    });

    // ===== Hero Stats =====
    router.post('/stats', (req, res) => {
        const value = cleanStr(req.body?.value, 60);
        const label = cleanStr(req.body?.label, 80);
        if (!value || !label) return res.status(400).json({ error: 'Value and label are required.' });

        const info = db.prepare(`
            INSERT INTO hero_stats (value, label, is_enabled, sort_order)
            VALUES (?, ?, ?, ?)
        `).run(value, label, asBoolInt(req.body?.is_enabled, 1), nextSortOrder(db, 'hero_stats'));
        markDirty(db, 'create', 'hero_stats', `Added hero stat "${label}"`, req.adminUser.username);
        res.status(201).json(db.prepare('SELECT * FROM hero_stats WHERE id = ?').get(info.lastInsertRowid));
    });

    router.put('/stats/:id', (req, res) => {
        const id = Number(req.params.id);
        const value = cleanStr(req.body?.value, 60);
        const label = cleanStr(req.body?.label, 80);
        if (!value || !label) return res.status(400).json({ error: 'Value and label are required.' });

        const r = db.prepare('UPDATE hero_stats SET value = ?, label = ?, is_enabled = ? WHERE id = ?').run(
            value,
            label,
            asBoolInt(req.body?.is_enabled, 1),
            id
        );
        if (r.changes === 0) return res.status(404).json({ error: 'Stat not found.' });
        markDirty(db, 'update', 'hero_stats', `Updated hero stat "${label}"`, req.adminUser.username);
        res.json(db.prepare('SELECT * FROM hero_stats WHERE id = ?').get(id));
    });

    router.delete('/stats/:id', (req, res) => {
        const id = Number(req.params.id);
        const r = db.prepare('DELETE FROM hero_stats WHERE id = ?').run(id);
        if (r.changes === 0) return res.status(404).json({ error: 'Stat not found.' });
        markDirty(db, 'delete', 'hero_stats', `Deleted hero stat #${id}`, req.adminUser.username);
        res.json({ ok: true });
    });

    // ===== Skills =====
    router.post('/skills', (req, res) => {
        const name = cleanStr(req.body?.name, 100);
        if (!name) return res.status(400).json({ error: 'Skill name is required.' });
        const now = new Date().toISOString();
        const proficiency = Math.min(100, Math.max(0, Number(req.body?.proficiency ?? 85)));

        const info = db.prepare(`
            INSERT INTO skills (name, category, description, icon_class, proficiency, show_proficiency, is_enabled, status, sort_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            name,
            cleanStr(req.body?.category, 80) || 'General',
            cleanStr(req.body?.description, 500),
            cleanStr(req.body?.icon_class, 80) || 'fa-solid fa-code',
            proficiency,
            asBoolInt(req.body?.show_proficiency, 0),
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            nextSortOrder(db, 'skills'),
            now,
            now
        );

        markDirty(db, 'create', 'skills', `Added skill "${name}"`, req.adminUser.username);
        res.status(201).json(db.prepare('SELECT * FROM skills WHERE id = ?').get(info.lastInsertRowid));
    });

    router.put('/skills/:id', (req, res) => {
        const id = Number(req.params.id);
        const name = cleanStr(req.body?.name, 100);
        if (!name) return res.status(400).json({ error: 'Skill name is required.' });
        const now = new Date().toISOString();
        const proficiency = Math.min(100, Math.max(0, Number(req.body?.proficiency ?? 85)));

        const r = db.prepare(`
            UPDATE skills
            SET name = ?, category = ?, description = ?, icon_class = ?, proficiency = ?, show_proficiency = ?, is_enabled = ?, status = ?, updated_at = ?
            WHERE id = ?
        `).run(
            name,
            cleanStr(req.body?.category, 80) || 'General',
            cleanStr(req.body?.description, 500),
            cleanStr(req.body?.icon_class, 80) || 'fa-solid fa-code',
            proficiency,
            asBoolInt(req.body?.show_proficiency, 0),
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            now,
            id
        );
        if (r.changes === 0) return res.status(404).json({ error: 'Skill not found.' });

        markDirty(db, 'update', 'skills', `Updated skill "${name}"`, req.adminUser.username);
        res.json(db.prepare('SELECT * FROM skills WHERE id = ?').get(id));
    });

    router.delete('/skills/:id', (req, res) => {
        const id = Number(req.params.id);
        const existing = db.prepare('SELECT name FROM skills WHERE id = ?').get(id);
        if (!existing) return res.status(404).json({ error: 'Skill not found.' });
        db.prepare('DELETE FROM skills WHERE id = ?').run(id);
        markDirty(db, 'delete', 'skills', `Deleted skill "${existing.name}"`, req.adminUser.username);
        res.json({ ok: true });
    });

    // ===== Projects =====
    function parseTechnologies(val) {
        if (Array.isArray(val)) return val.map((t) => cleanStr(t, 40)).filter(Boolean);
        return String(val || '')
            .split(',')
            .map((t) => t.trim())
            .filter(Boolean);
    }

    router.post('/projects', (req, res) => {
        const title = cleanStr(req.body?.title, 150);
        if (!title) return res.status(400).json({ error: 'Project title is required.' });
        const now = new Date().toISOString();
        const techs = parseTechnologies(req.body?.technologies);

        const info = db.prepare(`
            INSERT INTO projects (title, category, description, thumbnail_url, thumb_gradient, thumb_icon, thumb_icon_color, technologies_json, github_url, live_url, is_featured, is_enabled, status, sort_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            title,
            cleanStr(req.body?.category, 60) || 'General',
            cleanStr(req.body?.description, 2000),
            cleanStr(req.body?.thumbnail_url, 500),
            cleanStr(req.body?.thumb_gradient, 250) || 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)',
            cleanStr(req.body?.thumb_icon, 80) || 'fa-solid fa-diagram-project',
            cleanStr(req.body?.thumb_icon_color, 50) || 'var(--accent)',
            JSON.stringify(techs),
            cleanStr(req.body?.github_url, 500),
            cleanStr(req.body?.live_url, 500),
            asBoolInt(req.body?.is_featured, 1),
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            nextSortOrder(db, 'projects'),
            now,
            now
        );

        markDirty(db, 'create', 'projects', `Added project "${title}"`, req.adminUser.username);
        const created = db.prepare('SELECT * FROM projects WHERE id = ?').get(info.lastInsertRowid);
        res.status(201).json({ ...created, technologies: techs });
    });

    router.put('/projects/:id', (req, res) => {
        const id = Number(req.params.id);
        const title = cleanStr(req.body?.title, 150);
        if (!title) return res.status(400).json({ error: 'Project title is required.' });
        const now = new Date().toISOString();
        const techs = parseTechnologies(req.body?.technologies);

        const r = db.prepare(`
            UPDATE projects
            SET title = ?, category = ?, description = ?, thumbnail_url = ?, thumb_gradient = ?, thumb_icon = ?, thumb_icon_color = ?, technologies_json = ?, github_url = ?, live_url = ?, is_featured = ?, is_enabled = ?, status = ?, updated_at = ?
            WHERE id = ?
        `).run(
            title,
            cleanStr(req.body?.category, 60) || 'General',
            cleanStr(req.body?.description, 2000),
            cleanStr(req.body?.thumbnail_url, 500),
            cleanStr(req.body?.thumb_gradient, 250) || 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)',
            cleanStr(req.body?.thumb_icon, 80) || 'fa-solid fa-diagram-project',
            cleanStr(req.body?.thumb_icon_color, 50) || 'var(--accent)',
            JSON.stringify(techs),
            cleanStr(req.body?.github_url, 500),
            cleanStr(req.body?.live_url, 500),
            asBoolInt(req.body?.is_featured, 1),
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            now,
            id
        );
        if (r.changes === 0) return res.status(404).json({ error: 'Project not found.' });

        markDirty(db, 'update', 'projects', `Updated project "${title}"`, req.adminUser.username);
        const updated = db.prepare('SELECT * FROM projects WHERE id = ?').get(id);
        res.json({ ...updated, technologies: techs });
    });

    router.delete('/projects/:id', (req, res) => {
        const id = Number(req.params.id);
        const existing = db.prepare('SELECT title FROM projects WHERE id = ?').get(id);
        if (!existing) return res.status(404).json({ error: 'Project not found.' });
        db.prepare('DELETE FROM projects WHERE id = ?').run(id);
        markDirty(db, 'delete', 'projects', `Deleted project "${existing.title}"`, req.adminUser.username);
        res.json({ ok: true });
    });

    // ===== Experiences =====
    function parseLinesOrArray(val) {
        if (Array.isArray(val)) return val.map((x) => cleanStr(x, 300)).filter(Boolean);
        return String(val || '')
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean);
    }

    router.post('/experiences', (req, res) => {
        const company = cleanStr(req.body?.company, 150);
        const designation = cleanStr(req.body?.designation, 150);
        if (!company || !designation) {
            return res.status(400).json({ error: 'Company and designation are required.' });
        }
        const now = new Date().toISOString();
        const responsibilities = parseLinesOrArray(req.body?.responsibilities);

        const info = db.prepare(`
            INSERT INTO experiences (company, designation, location, duration_label, start_date, end_date, is_current, description, responsibilities_json, company_logo, timeline_badge, icon_class, is_enabled, status, sort_order, timeline_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            company,
            designation,
            cleanStr(req.body?.location, 120),
            cleanStr(req.body?.duration_label, 100),
            cleanStr(req.body?.start_date, 40),
            cleanStr(req.body?.end_date, 40),
            asBoolInt(req.body?.is_current, 0),
            cleanStr(req.body?.description, 2500),
            JSON.stringify(responsibilities),
            cleanStr(req.body?.company_logo, 500),
            cleanStr(req.body?.timeline_badge, 60) || 'Career',
            cleanStr(req.body?.icon_class, 80) || 'fa-solid fa-building',
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            nextSortOrder(db, 'experiences'),
            Number(req.body?.timeline_order || 1),
            now,
            now
        );

        markDirty(db, 'create', 'experiences', `Added experience "${designation} — ${company}"`, req.adminUser.username);
        const created = db.prepare('SELECT * FROM experiences WHERE id = ?').get(info.lastInsertRowid);
        res.status(201).json({ ...created, responsibilities });
    });

    router.put('/experiences/:id', (req, res) => {
        const id = Number(req.params.id);
        const company = cleanStr(req.body?.company, 150);
        const designation = cleanStr(req.body?.designation, 150);
        if (!company || !designation) {
            return res.status(400).json({ error: 'Company and designation are required.' });
        }
        const now = new Date().toISOString();
        const responsibilities = parseLinesOrArray(req.body?.responsibilities);

        const r = db.prepare(`
            UPDATE experiences
            SET company = ?, designation = ?, location = ?, duration_label = ?, start_date = ?, end_date = ?, is_current = ?, description = ?, responsibilities_json = ?, company_logo = ?, timeline_badge = ?, icon_class = ?, is_enabled = ?, status = ?, timeline_order = ?, updated_at = ?
            WHERE id = ?
        `).run(
            company,
            designation,
            cleanStr(req.body?.location, 120),
            cleanStr(req.body?.duration_label, 100),
            cleanStr(req.body?.start_date, 40),
            cleanStr(req.body?.end_date, 40),
            asBoolInt(req.body?.is_current, 0),
            cleanStr(req.body?.description, 2500),
            JSON.stringify(responsibilities),
            cleanStr(req.body?.company_logo, 500),
            cleanStr(req.body?.timeline_badge, 60) || 'Career',
            cleanStr(req.body?.icon_class, 80) || 'fa-solid fa-building',
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            Number(req.body?.timeline_order || 1),
            now,
            id
        );
        if (r.changes === 0) return res.status(404).json({ error: 'Experience not found.' });

        markDirty(db, 'update', 'experiences', `Updated experience "${designation} — ${company}"`, req.adminUser.username);
        const updated = db.prepare('SELECT * FROM experiences WHERE id = ?').get(id);
        res.json({ ...updated, responsibilities });
    });

    router.delete('/experiences/:id', (req, res) => {
        const id = Number(req.params.id);
        const existing = db.prepare('SELECT company, designation FROM experiences WHERE id = ?').get(id);
        if (!existing) return res.status(404).json({ error: 'Experience not found.' });
        db.prepare('DELETE FROM experiences WHERE id = ?').run(id);
        markDirty(db, 'delete', 'experiences', `Deleted experience "${existing.designation} — ${existing.company}"`, req.adminUser.username);
        res.json({ ok: true });
    });

    // ===== Education =====
    router.post('/education', (req, res) => {
        const institution = cleanStr(req.body?.institution, 200);
        const degree = cleanStr(req.body?.degree, 150);
        if (!institution || !degree) {
            return res.status(400).json({ error: 'Institution and degree are required.' });
        }
        const now = new Date().toISOString();

        const info = db.prepare(`
            INSERT INTO education (institution, degree, specialization, start_year, end_year, description, institution_logo, timeline_badge, icon_class, is_enabled, status, sort_order, timeline_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            institution,
            degree,
            cleanStr(req.body?.specialization, 200),
            cleanStr(req.body?.start_year, 20),
            cleanStr(req.body?.end_year, 20),
            cleanStr(req.body?.description, 2000),
            cleanStr(req.body?.institution_logo, 500),
            cleanStr(req.body?.timeline_badge, 60) || 'Education',
            cleanStr(req.body?.icon_class, 80) || 'fa-solid fa-graduation-cap',
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            nextSortOrder(db, 'education'),
            Number(req.body?.timeline_order || 3),
            now,
            now
        );

        markDirty(db, 'create', 'education', `Added education "${degree}"`, req.adminUser.username);
        res.status(201).json(db.prepare('SELECT * FROM education WHERE id = ?').get(info.lastInsertRowid));
    });

    router.put('/education/:id', (req, res) => {
        const id = Number(req.params.id);
        const institution = cleanStr(req.body?.institution, 200);
        const degree = cleanStr(req.body?.degree, 150);
        if (!institution || !degree) {
            return res.status(400).json({ error: 'Institution and degree are required.' });
        }
        const now = new Date().toISOString();

        const r = db.prepare(`
            UPDATE education
            SET institution = ?, degree = ?, specialization = ?, start_year = ?, end_year = ?, description = ?, institution_logo = ?, timeline_badge = ?, icon_class = ?, is_enabled = ?, status = ?, timeline_order = ?, updated_at = ?
            WHERE id = ?
        `).run(
            institution,
            degree,
            cleanStr(req.body?.specialization, 200),
            cleanStr(req.body?.start_year, 20),
            cleanStr(req.body?.end_year, 20),
            cleanStr(req.body?.description, 2000),
            cleanStr(req.body?.institution_logo, 500),
            cleanStr(req.body?.timeline_badge, 60) || 'Education',
            cleanStr(req.body?.icon_class, 80) || 'fa-solid fa-graduation-cap',
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            Number(req.body?.timeline_order || 3),
            now,
            id
        );
        if (r.changes === 0) return res.status(404).json({ error: 'Education record not found.' });

        markDirty(db, 'update', 'education', `Updated education "${degree}"`, req.adminUser.username);
        res.json(db.prepare('SELECT * FROM education WHERE id = ?').get(id));
    });

    router.delete('/education/:id', (req, res) => {
        const id = Number(req.params.id);
        const existing = db.prepare('SELECT degree FROM education WHERE id = ?').get(id);
        if (!existing) return res.status(404).json({ error: 'Education record not found.' });
        db.prepare('DELETE FROM education WHERE id = ?').run(id);
        markDirty(db, 'delete', 'education', `Deleted education "${existing.degree}"`, req.adminUser.username);
        res.json({ ok: true });
    });

    // ===== Certifications & Achievements =====
    router.post('/certifications', (req, res) => {
        const title = cleanStr(req.body?.title, 200);
        if (!title) return res.status(400).json({ error: 'Title is required.' });
        const now = new Date().toISOString();
        const entryType = req.body?.entry_type === 'achievement' ? 'achievement' : 'certification';

        const info = db.prepare(`
            INSERT INTO certifications_achievements (entry_type, title, issuer, issue_date, badge_label, credential_id, credential_url, cta_label, certificate_file, description, icon_class, is_enabled, status, sort_order, timeline_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            entryType,
            title,
            cleanStr(req.body?.issuer, 150),
            cleanStr(req.body?.issue_date, 60),
            cleanStr(req.body?.badge_label, 60) || (entryType === 'achievement' ? 'Recognition' : 'Certifications'),
            cleanStr(req.body?.credential_id, 120),
            cleanStr(req.body?.credential_url, 500),
            cleanStr(req.body?.cta_label, 80) || 'View Certificate',
            cleanStr(req.body?.certificate_file, 500),
            cleanStr(req.body?.description, 2000),
            cleanStr(req.body?.icon_class, 80) || (entryType === 'achievement' ? 'fa-solid fa-trophy' : 'fa-solid fa-certificate'),
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            nextSortOrder(db, 'certifications_achievements'),
            Number(req.body?.timeline_order || 4),
            now,
            now
        );

        markDirty(db, 'create', 'certifications', `Added ${entryType} "${title}"`, req.adminUser.username);
        res.status(201).json(db.prepare('SELECT * FROM certifications_achievements WHERE id = ?').get(info.lastInsertRowid));
    });

    router.put('/certifications/:id', (req, res) => {
        const id = Number(req.params.id);
        const title = cleanStr(req.body?.title, 200);
        if (!title) return res.status(400).json({ error: 'Title is required.' });
        const now = new Date().toISOString();
        const entryType = req.body?.entry_type === 'achievement' ? 'achievement' : 'certification';

        const r = db.prepare(`
            UPDATE certifications_achievements
            SET entry_type = ?, title = ?, issuer = ?, issue_date = ?, badge_label = ?, credential_id = ?, credential_url = ?, cta_label = ?, certificate_file = ?, description = ?, icon_class = ?, is_enabled = ?, status = ?, timeline_order = ?, updated_at = ?
            WHERE id = ?
        `).run(
            entryType,
            title,
            cleanStr(req.body?.issuer, 150),
            cleanStr(req.body?.issue_date, 60),
            cleanStr(req.body?.badge_label, 60) || (entryType === 'achievement' ? 'Recognition' : 'Certifications'),
            cleanStr(req.body?.credential_id, 120),
            cleanStr(req.body?.credential_url, 500),
            cleanStr(req.body?.cta_label, 80) || 'View Certificate',
            cleanStr(req.body?.certificate_file, 500),
            cleanStr(req.body?.description, 2000),
            cleanStr(req.body?.icon_class, 80) || (entryType === 'achievement' ? 'fa-solid fa-trophy' : 'fa-solid fa-certificate'),
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            Number(req.body?.timeline_order || 4),
            now,
            id
        );
        if (r.changes === 0) return res.status(404).json({ error: 'Item not found.' });

        markDirty(db, 'update', 'certifications', `Updated ${entryType} "${title}"`, req.adminUser.username);
        res.json(db.prepare('SELECT * FROM certifications_achievements WHERE id = ?').get(id));
    });

    router.delete('/certifications/:id', (req, res) => {
        const id = Number(req.params.id);
        const existing = db.prepare('SELECT title FROM certifications_achievements WHERE id = ?').get(id);
        if (!existing) return res.status(404).json({ error: 'Item not found.' });
        db.prepare('DELETE FROM certifications_achievements WHERE id = ?').run(id);
        markDirty(db, 'delete', 'certifications', `Deleted "${existing.title}"`, req.adminUser.username);
        res.json({ ok: true });
    });

    // ===== Custom Sections (Services, Testimonials, Blogs, Stats, etc.) =====
    router.post('/custom-sections', (req, res) => {
        const title = cleanStr(req.body?.title, 150);
        if (!title) return res.status(400).json({ error: 'Section title is required.' });
        const rawSlug = cleanStr(req.body?.slug || title, 80)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || `section-${Date.now()}`;
        const layoutType = ['cards', 'stats', 'testimonials', 'list'].includes(req.body?.layout_type)
            ? req.body.layout_type
            : 'cards';
        const items = Array.isArray(req.body?.items) ? req.body.items : [];
        const now = new Date().toISOString();

        try {
            const info = db.prepare(`
                INSERT INTO custom_sections (slug, section_label, title, subtitle, layout_type, items_json, is_enabled, status, sort_order, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
            `).run(
                rawSlug,
                cleanStr(req.body?.section_label, 80),
                title,
                cleanStr(req.body?.subtitle, 400),
                layoutType,
                JSON.stringify(items),
                asBoolInt(req.body?.is_enabled, 1),
                cleanStatus(req.body?.status),
                nextSortOrder(db, 'custom_sections'),
                now,
                now
            );
            markDirty(db, 'create', 'custom-sections', `Added custom section "${title}"`, req.adminUser.username);
            const created = db.prepare('SELECT * FROM custom_sections WHERE id = ?').get(info.lastInsertRowid);
            res.status(201).json({ ...created, items });
        } catch (err) {
            if (String(err.message).includes('UNIQUE')) {
                return res.status(409).json({ error: 'A custom section with that slug already exists.' });
            }
            throw err;
        }
    });

    router.put('/custom-sections/:id', (req, res) => {
        const id = Number(req.params.id);
        const title = cleanStr(req.body?.title, 150);
        if (!title) return res.status(400).json({ error: 'Section title is required.' });
        const rawSlug = cleanStr(req.body?.slug || title, 80)
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-')
            .replace(/^-|-$/g, '') || `section-${id}`;
        const layoutType = ['cards', 'stats', 'testimonials', 'list'].includes(req.body?.layout_type)
            ? req.body.layout_type
            : 'cards';
        const items = Array.isArray(req.body?.items) ? req.body.items : [];
        const now = new Date().toISOString();

        const r = db.prepare(`
            UPDATE custom_sections
            SET slug = ?, section_label = ?, title = ?, subtitle = ?, layout_type = ?, items_json = ?, is_enabled = ?, status = ?, updated_at = ?
            WHERE id = ?
        `).run(
            rawSlug,
            cleanStr(req.body?.section_label, 80),
            title,
            cleanStr(req.body?.subtitle, 400),
            layoutType,
            JSON.stringify(items),
            asBoolInt(req.body?.is_enabled, 1),
            cleanStatus(req.body?.status),
            now,
            id
        );
        if (r.changes === 0) return res.status(404).json({ error: 'Custom section not found.' });
        markDirty(db, 'update', 'custom-sections', `Updated custom section "${title}"`, req.adminUser.username);
        const updated = db.prepare('SELECT * FROM custom_sections WHERE id = ?').get(id);
        res.json({ ...updated, items });
    });

    router.delete('/custom-sections/:id', (req, res) => {
        const id = Number(req.params.id);
        const existing = db.prepare('SELECT title FROM custom_sections WHERE id = ?').get(id);
        if (!existing) return res.status(404).json({ error: 'Custom section not found.' });
        db.prepare('DELETE FROM custom_sections WHERE id = ?').run(id);
        markDirty(db, 'delete', 'custom-sections', `Deleted custom section "${existing.title}"`, req.adminUser.username);
        res.json({ ok: true });
    });

    // ===== Media Library =====
    router.get('/media', (req, res) => {
        const category = cleanStr(req.query?.category, 40);
        const rows = category
            ? db.prepare('SELECT * FROM media_files WHERE category = ? ORDER BY id DESC').all(category)
            : db.prepare('SELECT * FROM media_files ORDER BY id DESC').all();
        res.json(rows);
    });

    router.post('/media/upload', (req, res) => {
        upload.single('file')(req, res, (err) => {
            if (err) {
                return res.status(400).json({ error: err.message || 'Upload failed.' });
            }
            if (!req.file) {
                return res.status(400).json({ error: 'No file uploaded.' });
            }
            const category = cleanStr(req.body?.category, 40) || 'general';
            const now = new Date().toISOString();
            const url = `/uploads/${req.file.filename}`;
            const info = db.prepare(`
                INSERT INTO media_files (filename, original_name, category, mime_type, size_bytes, url, is_builtin, created_at)
                VALUES (?, ?, ?, ?, ?, ?, 0, ?)
            `).run(
                req.file.filename,
                req.file.originalname,
                category,
                req.file.mimetype,
                req.file.size,
                url,
                now
            );

            db.prepare(`
                INSERT INTO activity_logs (action, section, summary, actor, created_at)
                VALUES ('upload', 'media', ?, ?, ?)
            `).run(`Uploaded media "${req.file.originalname}" (${category})`, req.adminUser.username, now);

            res.status(201).json(db.prepare('SELECT * FROM media_files WHERE id = ?').get(info.lastInsertRowid));
        });
    });

    router.post('/media/:id/replace', (req, res) => {
        const id = Number(req.params.id);
        const existing = db.prepare('SELECT * FROM media_files WHERE id = ?').get(id);
        if (!existing) return res.status(404).json({ error: 'Media record not found.' });

        upload.single('file')(req, res, (err) => {
            if (err) return res.status(400).json({ error: err.message || 'Upload failed.' });
            if (!req.file) return res.status(400).json({ error: 'No replacement file uploaded.' });

            // Remove old uploaded file on disk if it wasn't a built-in asset
            if (!existing.is_builtin && existing.url.startsWith('/uploads/')) {
                const oldPath = path.resolve(absUploadsDir, path.basename(existing.filename));
                if (oldPath.startsWith(absUploadsDir) && fs.existsSync(oldPath)) {
                    fs.unlinkSync(oldPath);
                }
            }

            const newUrl = `/uploads/${req.file.filename}`;
            const now = new Date().toISOString();
            db.prepare(`
                UPDATE media_files
                SET filename = ?, original_name = ?, mime_type = ?, size_bytes = ?, url = ?, is_builtin = 0, created_at = ?
                WHERE id = ?
            `).run(req.file.filename, req.file.originalname, req.file.mimetype, req.file.size, newUrl, now, id);

            // Replace old URL references in settings and tables so replacing an asset updates everywhere cleanly
            const oldUrl = existing.url;
            if (oldUrl && oldUrl !== newUrl) {
                const settingsRows = db.prepare('SELECT key, value_json FROM site_settings').all();
                const updSetting = db.prepare('UPDATE site_settings SET value_json = ?, updated_at = ? WHERE key = ?');
                for (const s of settingsRows) {
                    if (s.value_json.includes(oldUrl)) {
                        const updatedJson = s.value_json.split(JSON.stringify(oldUrl)).join(JSON.stringify(newUrl));
                        updSetting.run(updatedJson, now, s.key);
                    }
                }
                db.prepare('UPDATE projects SET thumbnail_url = ? WHERE thumbnail_url = ?').run(newUrl, oldUrl);
                db.prepare('UPDATE experiences SET company_logo = ? WHERE company_logo = ?').run(newUrl, oldUrl);
                db.prepare('UPDATE education SET institution_logo = ? WHERE institution_logo = ?').run(newUrl, oldUrl);
                db.prepare('UPDATE certifications_achievements SET certificate_file = ? WHERE certificate_file = ?').run(newUrl, oldUrl);
                markDirty(db, 'replace', 'media', `Replaced media "${existing.original_name}" -> "${req.file.originalname}"`, req.adminUser.username);
            }

            res.json(db.prepare('SELECT * FROM media_files WHERE id = ?').get(id));
        });
    });

    router.delete('/media/:id', (req, res) => {
        const id = Number(req.params.id);
        const existing = db.prepare('SELECT * FROM media_files WHERE id = ?').get(id);
        if (!existing) return res.status(404).json({ error: 'Media item not found.' });
        if (existing.is_builtin) {
            return res.status(400).json({ error: 'Built-in portfolio starter assets cannot be deleted.' });
        }

        const filePath = path.resolve(absUploadsDir, path.basename(existing.filename));
        if (filePath.startsWith(absUploadsDir) && fs.existsSync(filePath)) {
            fs.unlinkSync(filePath);
        }
        db.prepare('DELETE FROM media_files WHERE id = ?').run(id);
        db.prepare(`
            INSERT INTO activity_logs (action, section, summary, actor, created_at)
            VALUES ('delete', 'media', ?, ?, ?)
        `).run(`Deleted media "${existing.original_name}"`, req.adminUser.username, new Date().toISOString());

        res.json({ ok: true });
    });

    // ===== Contact Inbox =====
    router.get('/messages', (_req, res) => {
        res.json(db.prepare('SELECT * FROM contact_messages ORDER BY id DESC').all());
    });

    router.patch('/messages/:id/read', (req, res) => {
        const id = Number(req.params.id);
        const isRead = asBoolInt(req.body?.is_read, 1);
        const r = db.prepare('UPDATE contact_messages SET is_read = ? WHERE id = ?').run(isRead, id);
        if (r.changes === 0) return res.status(404).json({ error: 'Message not found.' });
        res.json({ ok: true, id, is_read: isRead });
    });

    router.delete('/messages/:id', (req, res) => {
        const id = Number(req.params.id);
        const r = db.prepare('DELETE FROM contact_messages WHERE id = ?').run(id);
        if (r.changes === 0) return res.status(404).json({ error: 'Message not found.' });
        res.json({ ok: true });
    });

    return router;
}

module.exports = {
    createAuthRouter,
    createAdminRouter
};
