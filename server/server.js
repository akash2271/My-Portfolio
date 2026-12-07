const path = require('path');
const fs = require('fs');
const dotenv = require('dotenv');

const ROOT_DIR = path.resolve(__dirname, '..');
dotenv.config({ path: path.join(ROOT_DIR, '.env') });

const express = require('express');
const { initDatabase } = require('./db');
const { getAuthenticatedAdmin, requireAdminPage } = require('./auth');
const { createPublicRouter } = require('./routes-public');
const { createAuthRouter, createAdminRouter } = require('./routes-admin');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '0.0.0.0';
const DB_PATH = process.env.DB_PATH || './data/portfolio.db';
const UPLOADS_DIR = process.env.UPLOADS_DIR || './uploads';

function createApp() {
    const db = initDatabase(DB_PATH, ROOT_DIR);
    const app = express();

    app.set('trust proxy', 1);
    app.disable('x-powered-by');
    app.use((req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
        next();
    });

    app.use(express.json({ limit: '2mb' }));
    app.use(express.urlencoded({ extended: true, limit: '2mb' }));

    // Ensure uploads directory exists and serve uploaded assets
    const absUploadsDir = path.resolve(ROOT_DIR, UPLOADS_DIR);
    fs.mkdirSync(absUploadsDir, { recursive: true });
    app.use('/uploads', express.static(absUploadsDir, { maxAge: '1d', index: false }));

    // API routes
    app.use('/api/auth', createAuthRouter(db));
    app.use('/api', createPublicRouter(db));
    app.use('/api/admin', createAdminRouter(db, ROOT_DIR, UPLOADS_DIR));

    // Admin login route (public)
    const adminDir = path.join(ROOT_DIR, 'admin');
    app.get(['/admin/login', '/admin/login.html'], (req, res) => {
        if (getAuthenticatedAdmin(db, req)) {
            return res.redirect('/admin');
        }
        res.setHeader('Cache-Control', 'no-store');
        return res.sendFile(path.join(adminDir, 'login.html'));
    });

    app.get('/admin/auth.css', (_req, res) => {
        res.sendFile(path.join(adminDir, 'auth.css'));
    });

    // Protected admin dashboard pages and assets
    const protectAdmin = requireAdminPage(db);
    app.get('/admin/styles.css', protectAdmin, (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(path.join(adminDir, 'styles.css'));
    });
    app.get('/admin/app.js', protectAdmin, (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(path.join(adminDir, 'app.js'));
    });
    app.get(['/admin', '/admin/', '/admin/index.html', '/admin/{*splat}'], protectAdmin, (_req, res) => {
        res.setHeader('Cache-Control', 'no-store');
        res.sendFile(path.join(adminDir, 'index.html'));
    });

    // Public portfolio website (existing folder D:\My Portfolio\index.html)
    const portfolioDir = path.join(ROOT_DIR, 'index.html');
    app.use(
        '/',
        express.static(portfolioDir, {
            index: 'index.html',
            extensions: ['html', 'htm']
        })
    );

    // Fallback JSON error handler
    app.use((err, req, res, _next) => {
        console.error('[Server Error]', err);
        if (req.path.startsWith('/api/')) {
            return res.status(500).json({ error: err.message || 'Internal server error' });
        }
        res.status(500).send('Internal server error');
    });

    return { app, db };
}

if (require.main === module) {
    const { app, db } = createApp();
    const server = app.listen(PORT, HOST, () => {
        console.log(`Portfolio & CMS server listening at http://${HOST}:${PORT}`);
        console.log(`Main Portfolio: http://localhost:${PORT}/`);
        console.log(`Admin Dashboard: http://localhost:${PORT}/admin`);
    });

    const shutdown = () => {
        server.close(() => {
            try {
                db.close();
            } catch {}
            process.exit(0);
        });
    };
    process.on('SIGINT', shutdown);
    process.on('SIGTERM', shutdown);
}

module.exports = { createApp };
