const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { hashPassword } = require('./auth');

function parseJsonSafe(raw, fallback) {
    try {
        return raw ? JSON.parse(raw) : fallback;
    } catch {
        return fallback;
    }
}

function initDatabase(dbPath, rootDir) {
    const absDbPath = path.resolve(rootDir, dbPath);
    fs.mkdirSync(path.dirname(absDbPath), { recursive: true });

    const db = new DatabaseSync(absDbPath);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec('PRAGMA foreign_keys = ON;');

    db.exec(`
        CREATE TABLE IF NOT EXISTS admin_users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            email TEXT UNIQUE NOT NULL,
            password_hash TEXT NOT NULL,
            display_name TEXT NOT NULL,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS admin_sessions (
            id TEXT PRIMARY KEY,
            user_id INTEGER NOT NULL REFERENCES admin_users(id) ON DELETE CASCADE,
            token_hash TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            created_at TEXT NOT NULL,
            user_agent TEXT DEFAULT '',
            ip TEXT DEFAULT ''
        );

        CREATE TABLE IF NOT EXISTS site_settings (
            key TEXT PRIMARY KEY,
            value_json TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS navigation_links (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            label TEXT NOT NULL,
            href TEXT NOT NULL,
            target TEXT NOT NULL DEFAULT '_self',
            location TEXT NOT NULL DEFAULT 'both',
            is_enabled INTEGER NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS social_links (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            platform TEXT NOT NULL,
            url TEXT NOT NULL,
            icon_class TEXT NOT NULL DEFAULT 'fa-solid fa-link',
            show_in_contact INTEGER NOT NULL DEFAULT 1,
            show_in_footer INTEGER NOT NULL DEFAULT 0,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS hero_stats (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            value TEXT NOT NULL,
            label TEXT NOT NULL,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            sort_order INTEGER NOT NULL DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS skills (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'General',
            description TEXT NOT NULL DEFAULT '',
            icon_class TEXT NOT NULL DEFAULT 'fa-solid fa-code',
            proficiency INTEGER NOT NULL DEFAULT 85,
            show_proficiency INTEGER NOT NULL DEFAULT 0,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'published',
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS projects (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'General',
            description TEXT NOT NULL DEFAULT '',
            thumbnail_url TEXT NOT NULL DEFAULT '',
            thumb_gradient TEXT NOT NULL DEFAULT 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)',
            thumb_icon TEXT NOT NULL DEFAULT 'fa-solid fa-diagram-project',
            thumb_icon_color TEXT NOT NULL DEFAULT 'var(--accent)',
            technologies_json TEXT NOT NULL DEFAULT '[]',
            github_url TEXT NOT NULL DEFAULT '',
            live_url TEXT NOT NULL DEFAULT '',
            is_featured INTEGER NOT NULL DEFAULT 1,
            is_enabled INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'published',
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS experiences (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            company TEXT NOT NULL,
            designation TEXT NOT NULL,
            location TEXT NOT NULL DEFAULT '',
            duration_label TEXT NOT NULL DEFAULT '',
            start_date TEXT NOT NULL DEFAULT '',
            end_date TEXT NOT NULL DEFAULT '',
            is_current INTEGER NOT NULL DEFAULT 0,
            description TEXT NOT NULL DEFAULT '',
            responsibilities_json TEXT NOT NULL DEFAULT '[]',
            company_logo TEXT NOT NULL DEFAULT '',
            timeline_badge TEXT NOT NULL DEFAULT 'Career',
            icon_class TEXT NOT NULL DEFAULT 'fa-solid fa-building',
            is_enabled INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'published',
            sort_order INTEGER NOT NULL DEFAULT 0,
            timeline_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS education (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            institution TEXT NOT NULL,
            degree TEXT NOT NULL,
            specialization TEXT NOT NULL DEFAULT '',
            start_year TEXT NOT NULL DEFAULT '',
            end_year TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            institution_logo TEXT NOT NULL DEFAULT '',
            timeline_badge TEXT NOT NULL DEFAULT 'Education',
            icon_class TEXT NOT NULL DEFAULT 'fa-solid fa-graduation-cap',
            is_enabled INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'published',
            sort_order INTEGER NOT NULL DEFAULT 0,
            timeline_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS certifications_achievements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            entry_type TEXT NOT NULL DEFAULT 'certification',
            title TEXT NOT NULL,
            issuer TEXT NOT NULL DEFAULT '',
            issue_date TEXT NOT NULL DEFAULT '',
            badge_label TEXT NOT NULL DEFAULT 'Certifications',
            credential_id TEXT NOT NULL DEFAULT '',
            credential_url TEXT NOT NULL DEFAULT '',
            cta_label TEXT NOT NULL DEFAULT 'View Certificate',
            certificate_file TEXT NOT NULL DEFAULT '',
            description TEXT NOT NULL DEFAULT '',
            icon_class TEXT NOT NULL DEFAULT 'fa-solid fa-certificate',
            is_enabled INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'published',
            sort_order INTEGER NOT NULL DEFAULT 0,
            timeline_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS custom_sections (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            slug TEXT UNIQUE NOT NULL,
            section_label TEXT NOT NULL DEFAULT '',
            title TEXT NOT NULL,
            subtitle TEXT NOT NULL DEFAULT '',
            layout_type TEXT NOT NULL DEFAULT 'cards',
            items_json TEXT NOT NULL DEFAULT '[]',
            is_enabled INTEGER NOT NULL DEFAULT 1,
            status TEXT NOT NULL DEFAULT 'published',
            sort_order INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS media_files (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            filename TEXT NOT NULL,
            original_name TEXT NOT NULL,
            category TEXT NOT NULL DEFAULT 'general',
            mime_type TEXT NOT NULL,
            size_bytes INTEGER NOT NULL DEFAULT 0,
            url TEXT NOT NULL,
            is_builtin INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS contact_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            email TEXT NOT NULL,
            subject TEXT NOT NULL DEFAULT '',
            message TEXT NOT NULL,
            is_read INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS activity_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            action TEXT NOT NULL,
            section TEXT NOT NULL,
            summary TEXT NOT NULL,
            actor TEXT NOT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS publish_state (
            id INTEGER PRIMARY KEY CHECK (id = 1),
            version INTEGER NOT NULL DEFAULT 1,
            dirty INTEGER NOT NULL DEFAULT 0,
            published_json TEXT NOT NULL,
            published_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );
    `);

    seedInitialData(db, rootDir);
    return db;
}

function buildPortfolioPayload(db, options = {}) {
    const includeDrafts = Boolean(options.includeDrafts);
    const settingsRows = db.prepare('SELECT key, value_json FROM site_settings').all();
    const settings = {};
    for (const row of settingsRows) {
        settings[row.key] = parseJsonSafe(row.value_json, {});
    }

    const filterClause = includeDrafts
        ? 'WHERE is_enabled = 1'
        : "WHERE is_enabled = 1 AND status = 'published'";

    const navLinks = db.prepare(
        'SELECT * FROM navigation_links WHERE is_enabled = 1 ORDER BY sort_order ASC, id ASC'
    ).all();

    const socialLinks = db.prepare(
        'SELECT * FROM social_links WHERE is_enabled = 1 ORDER BY sort_order ASC, id ASC'
    ).all();

    const heroStats = db.prepare(
        'SELECT * FROM hero_stats WHERE is_enabled = 1 ORDER BY sort_order ASC, id ASC'
    ).all();

    const skills = db.prepare(
        `SELECT * FROM skills ${filterClause} ORDER BY sort_order ASC, id ASC`
    ).all();

    const projects = db.prepare(
        `SELECT * FROM projects ${filterClause} ORDER BY sort_order ASC, id ASC`
    ).all().map((p) => ({
        ...p,
        technologies: parseJsonSafe(p.technologies_json, [])
    }));

    const experiences = db.prepare(
        `SELECT * FROM experiences ${filterClause} ORDER BY sort_order ASC, id ASC`
    ).all().map((e) => ({
        ...e,
        responsibilities: parseJsonSafe(e.responsibilities_json, [])
    }));

    const education = db.prepare(
        `SELECT * FROM education ${filterClause} ORDER BY sort_order ASC, id ASC`
    ).all();

    const certificationsAchievements = db.prepare(
        `SELECT * FROM certifications_achievements ${filterClause} ORDER BY sort_order ASC, id ASC`
    ).all();

    const customSections = db.prepare(
        `SELECT * FROM custom_sections ${filterClause} ORDER BY sort_order ASC, id ASC`
    ).all().map((s) => ({
        ...s,
        items: parseJsonSafe(s.items_json, [])
    }));

    return {
        settings,
        navigation: navLinks,
        socials: socialLinks,
        heroStats,
        skills,
        projects,
        experiences,
        education,
        certificationsAchievements,
        customSections
    };
}

function seedInitialData(db, rootDir) {
    const now = new Date().toISOString();

    // 1. Seed default admin user from .env if none exists
    const userCount = db.prepare('SELECT COUNT(*) AS cnt FROM admin_users').get().cnt;
    if (userCount === 0) {
        const username = process.env.ADMIN_USERNAME || 'akash';
        const email = process.env.ADMIN_EMAIL || 'admin@akashmaurya.dev';
        const password = process.env.ADMIN_PASSWORD || 'Akash@Portfolio2026';
        db.prepare(`
            INSERT INTO admin_users (username, email, password_hash, display_name, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(username, email, hashPassword(password), 'Akash Maurya', now, now);
    }

    // 2. Seed site_settings if empty
    const settingsCount = db.prepare('SELECT COUNT(*) AS cnt FROM site_settings').get().cnt;
    if (settingsCount === 0) {
        const defaultSettings = {
            seo: {
                page_title: 'Akash Maurya | Test Engineer — Nokia Networks',
                meta_description:
                    'Portfolio of Akash Maurya — Test Engineer at Nokia Networks, Gurgaon. Specializing in telecom network testing, validation, and electronics engineering.'
            },
            personal: {
                full_name: 'Akash Maurya',
                professional_title: 'Test Engineer — Nokia Networks',
                short_intro:
                    'Test Engineer at Nokia Networks, Gurgaon — specializing in telecom network testing, validation, and quality assurance.',
                about_summary:
                    'Professional Test Engineer with a strong foundation in electronics and a passion for delivering quality.',
                profile_image: 'akash-profile.jpg',
                location: 'Gurgaon, India',
                email: '',
                phone: '',
                resume_url: '',
                resume_name: ''
            },
            hero: {
                enabled: true,
                badge_text: 'Test Engineer @ Nokia Networks',
                badge_icon: 'fa-solid fa-circle',
                heading: 'Akash Maurya',
                title_prefix: "I'm a ",
                typed_titles: [
                    'Test Engineer @ Nokia',
                    'Telecom Network Specialist',
                    'Electronics Engineer',
                    'Test Automation Developer',
                    'Quality Assurance Expert'
                ],
                description:
                    'Test Engineer at Nokia Networks, Gurgaon — specializing in telecom network testing, validation, and quality assurance. B.Tech graduate in Electronics & Communication Engineering with hands-on expertise in both hardware and software systems.',
                hero_image: 'akash-profile.jpg',
                hero_image_alt: 'Akash Maurya — Test Engineer, Nokia Networks',
                fallback_initials: 'AM',
                primary_cta_text: 'Get in Touch',
                primary_cta_link: '#contact',
                primary_cta_icon: 'fa-solid fa-paper-plane',
                secondary_cta_text: 'View Projects',
                secondary_cta_link: '#projects',
                secondary_cta_icon: 'fa-solid fa-arrow-down',
                show_resume_cta: false,
                resume_cta_text: 'Download Resume'
            },
            about: {
                enabled: true,
                section_label: 'Get to Know Me',
                section_title: 'About Me',
                section_subtitle:
                    'Professional Test Engineer with a strong foundation in electronics and a passion for delivering quality.',
                heading: 'Test Engineer — Nokia Networks',
                profile_image: 'akash-profile.jpg',
                paragraphs: [
                    "I'm a Test Engineer at Nokia Networks, Gurgaon, where I work on testing and validating telecom network equipment and systems. With a B.Tech in Electronics & Communication Engineering, I bring a solid technical foundation to every project.",
                    "My role involves end-to-end testing of network infrastructure — from hardware validation and protocol testing to automated test development and regression analysis. I ensure that Nokia's network solutions meet the highest standards of quality and reliability.",
                    'Beyond my core role, I have expertise in Python automation, embedded systems, C/C++ programming, and web development, which I leverage to build efficient testing tools and monitoring dashboards.'
                ],
                highlights: [],
                details: [
                    { label: 'Role', value: 'Test Engineer' },
                    { label: 'Company', value: 'Nokia Networks' },
                    { label: 'Location', value: 'Gurgaon, India' },
                    { label: 'Degree', value: 'B.Tech — ECE' }
                ]
            },
            skills_meta: {
                enabled: true,
                section_label: 'What I Know',
                section_title: 'Technical Skills',
                section_subtitle:
                    'Professional expertise spanning telecom testing, hardware validation, software development, and network technologies.',
                show_proficiency_bars: false
            },
            projects_meta: {
                enabled: true,
                section_label: 'My Work',
                section_title: 'Featured Projects',
                section_subtitle:
                    'Professional and personal projects demonstrating expertise in testing, networking, and electronics engineering.'
            },
            experience_meta: {
                enabled: true,
                display_mode: 'timeline',
                section_label: 'Career Path',
                section_title: 'Work Experience',
                section_subtitle: 'Professional roles in telecom network testing, validation, and engineering.'
            },
            education_meta: {
                enabled: true,
                display_mode: 'timeline',
                section_label: 'Academic Background',
                section_title: 'Education',
                section_subtitle: 'Formal education and engineering coursework.'
            },
            achievements_meta: {
                enabled: true,
                section_label: 'Recognition',
                section_title: 'Achievements',
                section_subtitle: 'Professional milestones and certifications earned throughout my career.'
            },
            contact: {
                enabled: true,
                section_label: 'Get in Touch',
                section_title: 'Contact Me',
                section_subtitle: 'Interested in collaboration or have a question? Let\'s connect.',
                heading: "Let's Connect",
                description:
                    "I'm open to discussing professional opportunities, technical collaborations, or innovative project ideas in telecom and electronics.",
                location: 'Gurgaon, India',
                current_role: 'Test Engineer — Nokia Networks',
                email: '',
                phone: '',
                show_email: false,
                show_phone: false,
                form_enabled: true,
                form_submit_label: 'Send Message',
                web3forms_key: '7e88aca8-9ecc-4def-bd6c-9f57c84e91e1',
                store_submissions: true
            },
            footer: {
                enabled: true,
                logo_url: 'logo.jpg',
                brand_text: 'AM',
                description: '',
                copyright_text: '© 2026 <span>Akash Maurya</span>. All rights reserved.',
                show_links: true,
                show_socials: false
            }
        };

        const insertSetting = db.prepare(
            'INSERT INTO site_settings (key, value_json, updated_at) VALUES (?, ?, ?)'
        );
        for (const [key, val] of Object.entries(defaultSettings)) {
            insertSetting.run(key, JSON.stringify(val), now);
        }
    }

    // 3. Seed navigation_links if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM navigation_links').get().cnt === 0) {
        const insertNav = db.prepare(
            'INSERT INTO navigation_links (label, href, target, location, is_enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?)'
        );
        insertNav.run('About', '#about', '_self', 'both', 1, 1);
        insertNav.run('Skills', '#skills', '_self', 'both', 1, 2);
        insertNav.run('Projects', '#projects', '_self', 'both', 1, 3);
        insertNav.run('Achievements', '#achievements', '_self', 'navbar', 1, 4);
        insertNav.run('Contact', '#contact', '_self', 'both', 1, 5);
    }

    // 4. Seed social_links if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM social_links').get().cnt === 0) {
        const insertSocial = db.prepare(
            'INSERT INTO social_links (platform, url, icon_class, show_in_contact, show_in_footer, is_enabled, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?)'
        );
        insertSocial.run('Instagram', 'https://www.instagram.com/maurya.2271/', 'fa-brands fa-instagram', 1, 0, 1, 1);
        insertSocial.run('LinkedIn', 'https://www.linkedin.com/in/akash-maurya-8770b2258/', 'fa-brands fa-linkedin-in', 1, 0, 1, 2);
        insertSocial.run('GitHub', 'https://github.com/', 'fa-brands fa-github', 1, 0, 1, 3);
    }

    // 5. Seed hero_stats if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM hero_stats').get().cnt === 0) {
        const insertStat = db.prepare(
            'INSERT INTO hero_stats (value, label, is_enabled, sort_order) VALUES (?, ?, ?, ?)'
        );
        insertStat.run('Nokia', 'Company', 1, 1);
        insertStat.run('5+', 'Projects', 1, 2);
        insertStat.run('5+', 'Certifications', 1, 3);
    }

    // 6. Seed skills if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM skills').get().cnt === 0) {
        const insertSkill = db.prepare(`
            INSERT INTO skills (name, category, description, icon_class, proficiency, show_proficiency, is_enabled, status, sort_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, ?, 1, 'published', ?, ?, ?)
        `);
        const initialSkills = [
            ['Network Testing', 'Telecom & Testing', 'End-to-end telecom network testing, protocol validation, and regression testing at Nokia', 'fa-solid fa-vial', 95, 1],
            ['Telecom Systems', 'Telecom & Testing', '4G/5G network infrastructure, base station testing, and RF system validation', 'fa-solid fa-tower-broadcast', 92, 2],
            ['Test Automation', 'Automation', 'Automated test frameworks, scripted test execution, and CI/CD pipeline integration', 'fa-solid fa-robot', 90, 3],
            ['Hardware Validation', 'Electronics', 'Circuit board testing, hardware debugging, and component-level diagnostics', 'fa-solid fa-microchip', 88, 4],
            ['Python', 'Programming', 'Test automation scripts, data analysis, log parsing, and monitoring tools', 'fa-brands fa-python', 90, 5],
            ['Web Development', 'Programming', 'HTML, CSS, JavaScript — building dashboards and internal tools', 'fa-solid fa-code', 85, 6],
            ['C / C++', 'Programming', 'Embedded firmware, system-level programming, and hardware interfacing', 'fa-solid fa-c', 82, 7],
            ['Embedded & IoT', 'Electronics', 'Microcontroller programming, sensor integration, and wireless protocols', 'fa-solid fa-memory', 84, 8]
        ];
        for (const [name, category, desc, icon, prof, order] of initialSkills) {
            insertSkill.run(name, category, desc, icon, prof, 0, order, now, now);
        }
    }

    // 7. Seed projects if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM projects').get().cnt === 0) {
        const insertProject = db.prepare(`
            INSERT INTO projects (title, category, description, thumbnail_url, thumb_gradient, thumb_icon, thumb_icon_color, technologies_json, github_url, live_url, is_featured, is_enabled, status, sort_order, created_at, updated_at)
            VALUES (?, ?, ?, '', ?, ?, ?, ?, '', '', 1, 1, 'published', ?, ?, ?)
        `);
        insertProject.run(
            'Automated Network Test Suite',
            'IoT',
            'Built an automated testing framework for validating Nokia network equipment configurations, reducing manual test execution time by 60%.',
            'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)',
            'fa-solid fa-tower-broadcast',
            'var(--accent)',
            JSON.stringify(['Python', 'Automation', 'Nokia', 'Telecom']),
            1,
            now,
            now
        );
        insertProject.run(
            '5G Base Station Validation',
            '5G Testing',
            'Performed comprehensive hardware and protocol testing of 5G base station equipment, ensuring compliance with 3GPP standards.',
            'linear-gradient(135deg, #1a0533 0%, #2d1657 50%, #1a0533 100%)',
            'fa-solid fa-signal',
            'var(--accent-alt)',
            JSON.stringify(['5G NR', 'Protocol Testing', 'RF Validation', 'Nokia']),
            2,
            now,
            now
        );
        insertProject.run(
            'Test Results Dashboard',
            'Dashboard',
            'Developed a real-time web dashboard for visualizing test execution results, pass/fail metrics, and regression trends across Nokia network test campaigns.',
            'linear-gradient(135deg, #0a1628 0%, #162544 50%, #0a1628 100%)',
            'fa-solid fa-laptop-code',
            '#10b981',
            JSON.stringify(['HTML/CSS', 'JavaScript', 'Flask', 'Chart.js']),
            3,
            now,
            now
        );
    }

    // 8. Seed experiences if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM experiences').get().cnt === 0) {
        db.prepare(`
            INSERT INTO experiences (company, designation, location, duration_label, start_date, end_date, is_current, description, responsibilities_json, company_logo, timeline_badge, icon_class, is_enabled, status, sort_order, timeline_order, created_at, updated_at)
            VALUES (?, ?, ?, ?, ?, '', 1, ?, ?, '', 'Career', 'fa-solid fa-building', 1, 'published', 1, 1, ?, ?)
        `).run(
            'Nokia Networks',
            'Test Engineer',
            'Gurgaon, India',
            'Present',
            '',
            'Joined Nokia Networks as a Test Engineer, working on validation and quality assurance of telecom network equipment. Responsible for end-to-end testing of network infrastructure and driving test automation initiatives.',
            JSON.stringify([]),
            now,
            now
        );
    }

    // 9. Seed education if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM education').get().cnt === 0) {
        db.prepare(`
            INSERT INTO education (institution, degree, specialization, start_year, end_year, description, institution_logo, timeline_badge, icon_class, is_enabled, status, sort_order, timeline_order, created_at, updated_at)
            VALUES (?, ?, ?, '', '', ?, '', 'Education', 'fa-solid fa-graduation-cap', 1, 'published', 1, 3, ?, ?)
        `).run(
            'B.Tech — Electronics & Communication Engineering',
            'B.Tech',
            'Electronics & Communication Engineering',
            'Graduated with a B.Tech in ECE, with advanced coursework in Digital Signal Processing, VLSI Design, Wireless Communication, and Embedded Systems.',
            now,
            now
        );
    }

    // 10. Seed certifications_achievements if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM certifications_achievements').get().cnt === 0) {
        const insertCertAch = db.prepare(`
            INSERT INTO certifications_achievements (entry_type, title, issuer, issue_date, badge_label, credential_id, credential_url, cta_label, certificate_file, description, icon_class, is_enabled, status, sort_order, timeline_order, created_at, updated_at)
            VALUES (?, ?, ?, '', ?, '', ?, ?, '', ?, ?, 1, 'published', ?, ?, ?, ?)
        `);
        insertCertAch.run(
            'achievement',
            'City Topper in Reasoning — IIT Guwahati',
            'IIT Guwahati',
            'Recognition',
            '',
            '',
            'Secured the top rank in the city-level reasoning examination conducted by IIT Guwahati, demonstrating exceptional analytical and logical reasoning abilities.',
            'fa-solid fa-trophy',
            1,
            2,
            now,
            now
        );
        insertCertAch.run(
            'certification',
            'Python, DSA, Web Development & C',
            'Professional Certifications',
            'Certifications',
            'https://certificates2271.netlify.app/',
            'View All Certificates',
            'Earned professional certifications in Python programming, Data Structures & Algorithms, full-stack web development, and C programming — skills actively used in test automation.',
            'fa-solid fa-certificate',
            2,
            4,
            now,
            now
        );
    }

    // 11. Seed existing portfolio image assets into media_files if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM media_files').get().cnt === 0) {
        const portfolioDir = path.join(rootDir, 'index.html');
        const builtinFiles = [
            { file: 'akash-profile.jpg', category: 'profile', mime: 'image/jpeg' },
            { file: 'akash-original.jpg', category: 'profile', mime: 'image/jpeg' },
            { file: 'akash-profile.png', category: 'profile', mime: 'image/png' },
            { file: 'logo.jpg', category: 'logo', mime: 'image/jpeg' },
            { file: 'background.jpg', category: 'general', mime: 'image/jpeg' },
            { file: 'motherboard.jpg', category: 'general', mime: 'image/jpeg' },
            { file: '1694169640566.jpg', category: 'profile', mime: 'image/jpeg' }
        ];
        const insertMedia = db.prepare(`
            INSERT INTO media_files (filename, original_name, category, mime_type, size_bytes, url, is_builtin, created_at)
            VALUES (?, ?, ?, ?, ?, ?, 1, ?)
        `);
        for (const item of builtinFiles) {
            const fullPath = path.join(portfolioDir, item.file);
            if (fs.existsSync(fullPath)) {
                const stat = fs.statSync(fullPath);
                insertMedia.run(item.file, item.file, item.category, item.mime, stat.size, item.file, now);
            }
        }
    }

    // 12. Seed publish_state if empty
    if (db.prepare('SELECT COUNT(*) AS cnt FROM publish_state').get().cnt === 0) {
        const snapshot = buildPortfolioPayload(db, { includeDrafts: false });
        db.prepare(`
            INSERT INTO publish_state (id, version, dirty, published_json, published_at, updated_at)
            VALUES (1, 1, 0, ?, ?, ?)
        `).run(JSON.stringify(snapshot), now, now);

        db.prepare(`
            INSERT INTO activity_logs (action, section, summary, actor, created_at)
            VALUES ('seed', 'system', 'Initialized portfolio CMS from existing portfolio content (v1)', 'system', ?)
        `).run(now);
    }
}

module.exports = {
    initDatabase,
    buildPortfolioPayload,
    parseJsonSafe
};
