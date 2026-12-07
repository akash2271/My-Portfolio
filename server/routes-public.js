const express = require('express');
const { getAuthenticatedAdmin } = require('./auth');
const { buildPortfolioPayload, parseJsonSafe } = require('./db');
const { addSseClient } = require('./events');

function createPublicRouter(db) {
    const router = express.Router();

    router.get('/portfolio', (req, res) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

        if (req.query.preview === '1') {
            const admin = getAuthenticatedAdmin(db, req);
            if (!admin) {
                return res.status(401).json({ error: 'Admin authentication required for preview' });
            }
            const state = db.prepare('SELECT version, dirty, published_at FROM publish_state WHERE id = 1').get();
            const draftData = buildPortfolioPayload(db, { includeDrafts: true });
            return res.json({
                preview: true,
                version: state ? state.version : 1,
                dirty: state ? Boolean(state.dirty) : false,
                published_at: state ? state.published_at : new Date().toISOString(),
                data: draftData
            });
        }

        const state = db.prepare('SELECT version, published_json, published_at FROM publish_state WHERE id = 1').get();
        if (!state) {
            const fallback = buildPortfolioPayload(db, { includeDrafts: false });
            return res.json({
                preview: false,
                version: 1,
                published_at: new Date().toISOString(),
                data: fallback
            });
        }

        const etag = `"portfolio-v${state.version}"`;
        res.setHeader('ETag', etag);
        const data = parseJsonSafe(state.published_json, {});
        return res.json({
            preview: false,
            version: state.version,
            published_at: state.published_at,
            data
        });
    });

    router.get('/portfolio/events', (req, res) => {
        const state = db.prepare('SELECT version, published_at FROM publish_state WHERE id = 1').get();
        addSseClient(res, {
            type: 'connected',
            version: state ? state.version : 1,
            publishedAt: state ? state.published_at : new Date().toISOString()
        });
    });

    router.post('/contact', async (req, res) => {
        const name = String(req.body?.name || '').trim();
        const email = String(req.body?.email || '').trim();
        const subject = String(req.body?.subject || '').trim();
        const message = String(req.body?.message || '').trim();

        if (!name || name.length > 120) {
            return res.status(400).json({ error: 'Please provide a valid name (max 120 chars).' });
        }
        if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 160) {
            return res.status(400).json({ error: 'Please provide a valid email address.' });
        }
        if (!message || message.length > 5000) {
            return res.status(400).json({ error: 'Please enter a message (max 5000 chars).' });
        }

        const contactRow = db.prepare("SELECT value_json FROM site_settings WHERE key = 'contact'").get();
        const contactCfg = parseJsonSafe(contactRow?.value_json, {});
        if (contactCfg.form_enabled === false) {
            return res.status(403).json({ error: 'Contact form is currently disabled.' });
        }

        const now = new Date().toISOString();
        if (contactCfg.store_submissions !== false) {
            db.prepare(`
                INSERT INTO contact_messages (name, email, subject, message, is_read, created_at)
                VALUES (?, ?, ?, ?, 0, ?)
            `).run(name, email, subject.slice(0, 200), message, now);
        }

        let forwarded = false;
        if (contactCfg.web3forms_key) {
            try {
                const controller = new AbortController();
                const timer = setTimeout(() => controller.abort(), 3500);
                const resp = await fetch('https://api.web3forms.com/submit', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                    body: JSON.stringify({
                        access_key: contactCfg.web3forms_key,
                        name,
                        email,
                        subject: subject || 'Portfolio Contact Message',
                        message
                    }),
                    signal: controller.signal
                });
                clearTimeout(timer);
                forwarded = resp.ok;
            } catch {
                // Local storage already succeeded; do not fail if external network is unreachable
            }
        }

        return res.status(201).json({
            ok: true,
            forwarded,
            message: 'Thank you! Your message has been received.'
        });
    });

    return router;
}

module.exports = { createPublicRouter };
