(() => {
    const state = {
        section: 'overview',
        data: null,
        overview: null,
        user: null,
        hasUnsavedFormChanges: false,
        filters: {
            skillsQuery: '',
            skillsCategory: 'all',
            projectsQuery: '',
            projectsCategory: 'all',
            certsType: 'all',
            mediaCategory: 'all'
        }
    };

    const SECTION_META = {
        overview: ['Dashboard', 'Portfolio metrics, publishing status, and recent updates'],
        personal: ['Personal & SEO', 'Profile identity, contact info, resume upload, and SEO metadata'],
        hero: ['Hero Section', 'Main heading, typed titles, CTAs, hero photo, and highlight stats'],
        about: ['About Me', 'Biography paragraphs, personal details, highlights, and about photo'],
        skills: ['Skills & Technologies', 'Manage skills, categories, icons, proficiency, and order'],
        projects: ['Projects', 'Manage featured projects, thumbnails, tech stack, and links'],
        experiences: ['Work Experience', 'Manage career roles, company logos, dates, and display mode'],
        education: ['Education', 'Manage degrees, institutions, logos, and academic details'],
        certifications: ['Certifications & Achievements', 'Manage credentials, awards, certificates, and order'],
        'custom-sections': ['Custom Sections', 'Create services, testimonials, stats, or custom portfolio sections'],
        contact: ['Contact & Inbox', 'Contact details, social links, form config, and visitor messages'],
        navigation: ['Navigation & Footer', 'Menu links, footer branding, copyright, and visibility'],
        media: ['Media Library', 'Upload, preview, replace, and delete images, logos, and PDFs'],
        security: ['Account & Security', 'Update admin profile, email, username, and password']
    };

    const $ = (id) => document.getElementById(id);
    const contentArea = $('contentArea');

    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function fmtDate(iso) {
        if (!iso) return 'Never';
        try {
            return new Date(iso).toLocaleString();
        } catch {
            return iso;
        }
    }

    function fmtBytes(bytes) {
        if (!bytes) return '0 B';
        const units = ['B', 'KB', 'MB'];
        let i = 0;
        let v = bytes;
        while (v >= 1024 && i < units.length - 1) {
            v /= 1024;
            i++;
        }
        return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
    }

    function resolveAssetUrl(url) {
        if (!url) return '';
        if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/')) return url;
        return `/${url}`;
    }

    function toast(msg, type = 'success') {
        const el = document.createElement('div');
        el.className = `toast ${type}`;
        el.innerHTML = `<i class="fa-solid ${type === 'success' ? 'fa-circle-check' : 'fa-circle-exclamation'}"></i><span>${esc(msg)}</span>`;
        $('toastContainer').appendChild(el);
        setTimeout(() => el.remove(), 3800);
    }

    async function apiFetch(url, options = {}) {
        const opts = { ...options };
        if (opts.body && !(opts.body instanceof FormData) && typeof opts.body === 'object') {
            opts.headers = { 'Content-Type': 'application/json', ...(opts.headers || {}) };
            opts.body = JSON.stringify(opts.body);
        }
        const res = await fetch(url, opts);
        if (res.status === 401) {
            window.location.href = '/admin/login';
            throw new Error('Session expired. Redirecting to login...');
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(json.error || `Request failed (${res.status})`);
        }
        return json;
    }

    function confirmAction(title, message, okLabel = 'Delete', danger = true) {
        return new Promise((resolve) => {
            $('confirmTitle').textContent = title;
            $('confirmMessage').textContent = message;
            const okBtn = $('confirmOkBtn');
            okBtn.textContent = okLabel;
            okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';
            $('confirmOverlay').classList.remove('hidden');

            const cleanup = (result) => {
                $('confirmOverlay').classList.add('hidden');
                okBtn.onclick = null;
                $('confirmCancelBtn').onclick = null;
                $('confirmCloseBtn').onclick = null;
                resolve(result);
            };
            okBtn.onclick = () => cleanup(true);
            $('confirmCancelBtn').onclick = () => cleanup(false);
            $('confirmCloseBtn').onclick = () => cleanup(false);
        });
    }

    function openModal(title, bodyHtml) {
        $('modalTitle').textContent = title;
        $('modalBody').innerHTML = bodyHtml;
        $('modalOverlay').classList.remove('hidden');
    }

    function closeModal() {
        $('modalOverlay').classList.add('hidden');
        $('modalBody').innerHTML = '';
    }

    function setUnsaved(flag) {
        state.hasUnsavedFormChanges = flag;
    }

    window.addEventListener('beforeunload', (e) => {
        if (state.hasUnsavedFormChanges) {
            e.preventDefault();
            e.returnValue = '';
        }
    });

    async function loadAllData() {
        const [me, overview, bootstrap] = await Promise.all([
            apiFetch('/api/auth/me'),
            apiFetch('/api/admin/overview'),
            apiFetch('/api/admin/bootstrap')
        ]);
        state.user = me.user;
        state.overview = overview;
        state.data = bootstrap;
        updatePublishIndicator();
        updateUnreadBadge();
    }

    function updatePublishIndicator() {
        const ps = state.data?.publishState;
        const pill = $('publishStatusPill');
        const text = $('publishStatusText');
        if (!ps) return;
        if (ps.dirty) {
            pill.classList.add('dirty');
            text.textContent = `Unpublished Changes (Live v${ps.version})`;
        } else {
            pill.classList.remove('dirty');
            text.textContent = `Published v${ps.version}`;
        }
    }

    function updateUnreadBadge() {
        const unread = state.overview?.stats?.unreadMessages || 0;
        const badge = $('unreadBadge');
        badge.textContent = unread;
        badge.classList.toggle('hidden', unread === 0);
    }

    async function navigateTo(section) {
        if (section === state.section && state.data) return;
        if (state.hasUnsavedFormChanges) {
            const ok = await confirmAction(
                'Unsaved Changes',
                'You have unsaved edits in the current form. Discard changes and switch section?',
                'Discard & Switch',
                false
            );
            if (!ok) return;
            setUnsaved(false);
        }
        state.section = section;
        document.querySelectorAll('.nav-item').forEach((btn) => {
            btn.classList.toggle('active', btn.dataset.section === section);
        });
        const [title, sub] = SECTION_META[section] || ['Dashboard', ''];
        $('pageTitle').textContent = title;
        $('pageSubtitle').textContent = sub;
        closeMobileSidebar();
        renderSection();
    }

    function renderMediaFieldHtml(id, label, value, category = 'general', accept = 'image/*') {
        const previewSrc = resolveAssetUrl(value);
        const isPdf = String(value || '').toLowerCase().endsWith('.pdf');
        const thumbHtml = previewSrc && !isPdf
            ? `<img src="${esc(previewSrc)}" class="image-preview-thumb" id="${id}_preview" alt="Preview">`
            : `<div class="image-preview-thumb" id="${id}_preview" style="display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:1.1rem;"><i class="fa-solid ${isPdf ? 'fa-file-pdf' : 'fa-image'}"></i></div>`;
        return `
            <div class="field">
                <label for="${id}">${esc(label)}</label>
                <div class="image-input-group">
                    ${thumbHtml}
                    <div class="image-input-controls">
                        <input type="text" id="${id}" name="${id}" value="${esc(value || '')}" placeholder="URL or /uploads/...">
                        <div class="image-input-btns">
                            <button type="button" class="btn btn-outline btn-xs" data-upload-target="${id}" data-category="${esc(category)}" data-accept="${esc(accept)}">
                                <i class="fa-solid fa-upload"></i> Upload File
                            </button>
                            <button type="button" class="btn btn-ghost btn-xs" data-pick-target="${id}" data-category="${esc(category)}">
                                <i class="fa-regular fa-images"></i> Choose from Library
                            </button>
                            ${value ? `<button type="button" class="btn btn-ghost btn-xs" data-clear-target="${id}"><i class="fa-solid fa-xmark"></i> Clear</button>` : ''}
                        </div>
                    </div>
                </div>
            </div>
        `;
    }

    function bindMediaInputs(container = contentArea) {
        container.querySelectorAll('[data-upload-target]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetId = btn.dataset.uploadTarget;
                const category = btn.dataset.category || 'general';
                const accept = btn.dataset.accept || 'image/*';
                const picker = document.createElement('input');
                picker.type = 'file';
                picker.accept = accept;
                picker.onchange = async () => {
                    if (!picker.files[0]) return;
                    const fd = new FormData();
                    fd.append('file', picker.files[0]);
                    fd.append('category', category);
                    try {
                        const uploaded = await apiFetch('/api/admin/media/upload', { method: 'POST', body: fd });
                        state.data.media.unshift(uploaded);
                        const input = container.querySelector(`#${CSS.escape(targetId)}`);
                        if (input) {
                            input.value = uploaded.url;
                            input.dispatchEvent(new Event('input', { bubbles: true }));
                            updateMediaPreviewThumb(container, targetId, uploaded.url);
                        }
                        toast(`Uploaded "${uploaded.original_name}"`);
                    } catch (err) {
                        toast(err.message, 'error');
                    }
                };
                picker.click();
            });
        });

        container.querySelectorAll('[data-pick-target]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetId = btn.dataset.pickTarget;
                openMediaPicker((selectedUrl) => {
                    const input = container.querySelector(`#${CSS.escape(targetId)}`);
                    if (input) {
                        input.value = selectedUrl;
                        input.dispatchEvent(new Event('input', { bubbles: true }));
                        updateMediaPreviewThumb(container, targetId, selectedUrl);
                    }
                });
            });
        });

        container.querySelectorAll('[data-clear-target]').forEach((btn) => {
            btn.addEventListener('click', () => {
                const targetId = btn.dataset.clearTarget;
                const input = container.querySelector(`#${CSS.escape(targetId)}`);
                if (input) {
                    input.value = '';
                    input.dispatchEvent(new Event('input', { bubbles: true }));
                    updateMediaPreviewThumb(container, targetId, '');
                }
            });
        });
    }

    function updateMediaPreviewThumb(container, targetId, url) {
        const el = container.querySelector(`#${CSS.escape(targetId)}_preview`);
        if (!el) return;
        const src = resolveAssetUrl(url);
        const isPdf = String(url || '').toLowerCase().endsWith('.pdf');
        if (src && !isPdf) {
            if (el.tagName === 'IMG') {
                el.src = src;
            } else {
                const img = document.createElement('img');
                img.id = `${targetId}_preview`;
                img.className = 'image-preview-thumb';
                img.src = src;
                img.alt = 'Preview';
                el.replaceWith(img);
            }
        } else {
            const box = document.createElement('div');
            box.id = `${targetId}_preview`;
            box.className = 'image-preview-thumb';
            box.style.cssText = 'display:flex;align-items:center;justify-content:center;color:var(--text-muted);font-size:1.1rem;';
            box.innerHTML = `<i class="fa-solid ${isPdf ? 'fa-file-pdf' : 'fa-image'}"></i>`;
            el.replaceWith(box);
        }
    }

    function openMediaPicker(onSelect) {
        const items = state.data.media || [];
        const cards = items.map((m) => {
            const isPdf = m.mime_type === 'application/pdf';
            const src = resolveAssetUrl(m.url);
            return `
                <div class="media-card">
                    <div class="media-thumb">
                        ${isPdf ? '<i class="fa-solid fa-file-pdf media-pdf-icon"></i>' : `<img src="${esc(src)}" alt="${esc(m.original_name)}">`}
                    </div>
                    <div class="media-meta">
                        <div class="media-name" title="${esc(m.original_name)}">${esc(m.original_name)}</div>
                        <div class="media-sub">${esc(m.category)} · ${fmtBytes(m.size_bytes)}</div>
                    </div>
                    <div class="media-actions">
                        <button type="button" class="btn btn-primary btn-xs full-width" data-choose-url="${esc(m.url)}">Select</button>
                    </div>
                </div>
            `;
        }).join('');

        // Note: if modal is already open for item editing, use a nested picker or temporary overlay
        const overlay = document.createElement('div');
        overlay.className = 'modal-overlay';
        overlay.style.zIndex = '150';
        overlay.innerHTML = `
            <div class="modal-card" style="max-width:860px;">
                <div class="modal-header">
                    <h2>Choose Media Asset</h2>
                    <button class="icon-btn" id="pickerCloseBtn"><i class="fa-solid fa-xmark"></i></button>
                </div>
                <div class="modal-body">
                    <div class="media-grid">${cards || '<p class="empty-state">No media files yet.</p>'}</div>
                </div>
            </div>
        `;
        document.body.appendChild(overlay);
        overlay.querySelector('#pickerCloseBtn').onclick = () => overlay.remove();
        overlay.querySelectorAll('[data-choose-url]').forEach((btn) => {
            btn.onclick = () => {
                onSelect(btn.dataset.chooseUrl);
                overlay.remove();
            };
        });
    }

    function watchDirtyForms() {
        contentArea.querySelectorAll('form[data-dirty-watch]').forEach((form) => {
            form.addEventListener('input', () => setUnsaved(true));
            form.addEventListener('change', () => setUnsaved(true));
        });
    }

    async function saveSettingsKey(key, payload) {
        await apiFetch(`/api/admin/settings/${key}`, { method: 'PUT', body: payload });
        state.data.settings[key] = payload;
        setUnsaved(false);
        await refreshOverviewAndStatus();
        toast(`Saved ${key.replace('_', ' ')} settings (ready to publish).`);
    }

    async function refreshOverviewAndStatus() {
        const [ov, boot] = await Promise.all([
            apiFetch('/api/admin/overview'),
            apiFetch('/api/admin/bootstrap')
        ]);
        state.overview = ov;
        state.data = boot;
        updatePublishIndicator();
        updateUnreadBadge();
    }

    async function reorderItem(resource, list, idx, dir) {
        const swapIdx = idx + dir;
        if (swapIdx < 0 || swapIdx >= list.length) return;
        const copy = [...list];
        [copy[idx], copy[swapIdx]] = [copy[swapIdx], copy[idx]];
        const ids = copy.map((x) => x.id);
        await apiFetch(`/api/admin/${resource}/reorder`, { method: 'POST', body: { ids } });
        await refreshOverviewAndStatus();
        renderSection();
        toast('Order updated');
    }

    async function toggleItem(resource, id) {
        await apiFetch(`/api/admin/${resource}/${id}/toggle`, { method: 'PATCH' });
        await refreshOverviewAndStatus();
        renderSection();
        toast('Visibility updated');
    }

    async function deleteItem(resource, id, label) {
        const ok = await confirmAction('Confirm Delete', `Are you sure you want to delete "${label}"? This cannot be undone.`);
        if (!ok) return;
        await apiFetch(`/api/admin/${resource}/${id}`, { method: 'DELETE' });
        await refreshOverviewAndStatus();
        renderSection();
        toast(`Deleted "${label}"`);
    }

    // ===== Section Renderers =====
    function renderSection() {
        const map = {
            overview: renderOverview,
            personal: renderPersonal,
            hero: renderHero,
            about: renderAbout,
            skills: renderSkills,
            projects: renderProjects,
            experiences: renderExperiences,
            education: renderEducation,
            certifications: renderCertifications,
            'custom-sections': renderCustomSections,
            contact: renderContact,
            navigation: renderNavigation,
            media: renderMediaLibrary,
            security: renderSecurity
        };
        (map[state.section] || renderOverview)();
        watchDirtyForms();
        bindMediaInputs(contentArea);
    }

    function renderOverview() {
        const s = state.overview?.stats || {};
        const ps = state.overview?.publishState || {};
        const logs = state.overview?.recentActivity || [];

        contentArea.innerHTML = `
            <div class="stats-grid">
                <div class="stat-card">
                    <div>
                        <div class="stat-card-label">Total Projects</div>
                        <div class="stat-card-value">${s.projects ?? 0}</div>
                    </div>
                    <div class="stat-card-icon"><i class="fa-solid fa-diagram-project"></i></div>
                </div>
                <div class="stat-card">
                    <div>
                        <div class="stat-card-label">Total Skills</div>
                        <div class="stat-card-value">${s.skills ?? 0}</div>
                    </div>
                    <div class="stat-card-icon"><i class="fa-solid fa-layer-group"></i></div>
                </div>
                <div class="stat-card">
                    <div>
                        <div class="stat-card-label">Experiences</div>
                        <div class="stat-card-value">${s.experiences ?? 0}</div>
                    </div>
                    <div class="stat-card-icon"><i class="fa-solid fa-briefcase"></i></div>
                </div>
                <div class="stat-card">
                    <div>
                        <div class="stat-card-label">Certs & Awards</div>
                        <div class="stat-card-value">${s.certifications ?? 0}</div>
                    </div>
                    <div class="stat-card-icon"><i class="fa-solid fa-award"></i></div>
                </div>
                <div class="stat-card">
                    <div>
                        <div class="stat-card-label">Unread Messages</div>
                        <div class="stat-card-value">${s.unreadMessages ?? 0}</div>
                    </div>
                    <div class="stat-card-icon"><i class="fa-solid fa-envelope"></i></div>
                </div>
            </div>

            <div class="grid-2">
                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">Publishing Status</h2>
                            <p class="card-desc">Synchronization state between Admin CMS and live portfolio</p>
                        </div>
                        <span class="badge ${ps.dirty ? 'badge-amber' : 'badge-green'}">
                            ${ps.dirty ? 'Draft Changes Pending' : 'Live & Synced'}
                        </span>
                    </div>
                    <div class="item-list" style="margin-bottom:16px;">
                        <div class="item-row">
                            <span>Live Version</span>
                            <strong>v${ps.version ?? 1}</strong>
                        </div>
                        <div class="item-row">
                            <span>Last Published</span>
                            <span>${esc(fmtDate(ps.published_at))}</span>
                        </div>
                        <div class="item-row">
                            <span>Last Edited</span>
                            <span>${esc(fmtDate(ps.updated_at))}</span>
                        </div>
                    </div>
                    <div class="quick-actions">
                        <button class="btn btn-primary btn-sm" id="ovPublishBtn"><i class="fa-solid fa-rocket"></i> Publish Changes</button>
                        <button class="btn btn-outline btn-sm" id="ovPreviewBtn"><i class="fa-regular fa-eye"></i> Preview Draft</button>
                        <button class="btn btn-ghost btn-sm" data-goto="projects"><i class="fa-solid fa-plus"></i> Add Project</button>
                        <button class="btn btn-ghost btn-sm" data-goto="skills"><i class="fa-solid fa-plus"></i> Add Skill</button>
                        <button class="btn btn-ghost btn-sm" data-goto="media"><i class="fa-solid fa-upload"></i> Upload Media</button>
                        <button class="btn btn-ghost btn-sm" data-goto="personal"><i class="fa-solid fa-id-card"></i> Edit Profile</button>
                    </div>
                </div>

                <div class="card">
                    <div class="card-header">
                        <div>
                            <h2 class="card-title">Recent Content Updates</h2>
                            <p class="card-desc">Latest changes recorded in the CMS database</p>
                        </div>
                    </div>
                    <div class="activity-list">
                        ${logs.length ? logs.map((l) => `
                            <div class="activity-item">
                                <div>
                                    <strong>${esc(l.section)}</strong>: ${esc(l.summary)}
                                </div>
                                <span class="activity-time">${esc(fmtDate(l.created_at))}</span>
                            </div>
                        `).join('') : '<p class="empty-state">No recent activity.</p>'}
                    </div>
                </div>
            </div>
        `;

        $('ovPublishBtn').onclick = () => $('publishBtn').click();
        $('ovPreviewBtn').onclick = () => $('previewBtn').click();
        contentArea.querySelectorAll('[data-goto]').forEach((b) => {
            b.onclick = () => navigateTo(b.dataset.goto);
        });
    }

    function renderPersonal() {
        const p = state.data.settings.personal || {};
        const seo = state.data.settings.seo || {};

        contentArea.innerHTML = `
            <form id="personalForm" data-dirty-watch class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Personal Information & Resume</h2>
                        <p class="card-desc">Core identity fields and CV/resume file reference</p>
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm"><i class="fa-solid fa-floppy-disk"></i> Save Changes</button>
                </div>
                <div class="form-grid">
                    <div class="field">
                        <label for="p_full_name">Full Name</label>
                        <input type="text" id="p_full_name" value="${esc(p.full_name)}" required>
                    </div>
                    <div class="field">
                        <label for="p_title">Professional Title</label>
                        <input type="text" id="p_title" value="${esc(p.professional_title)}">
                    </div>
                    <div class="field">
                        <label for="p_location">Location</label>
                        <input type="text" id="p_location" value="${esc(p.location)}">
                    </div>
                    <div class="field">
                        <label for="p_email">Email Address</label>
                        <input type="email" id="p_email" value="${esc(p.email)}">
                    </div>
                    <div class="field">
                        <label for="p_phone">Contact Number</label>
                        <input type="text" id="p_phone" value="${esc(p.phone)}">
                    </div>
                    <div class="field">
                        <label for="p_resume_name">Resume Button / File Label</label>
                        <input type="text" id="p_resume_name" value="${esc(p.resume_name)}" placeholder="e.g. Akash_Maurya_Resume.pdf">
                    </div>
                    <div class="col-span-2">
                        ${renderMediaFieldHtml('p_profile_image', 'Default Profile Picture', p.profile_image, 'profile', 'image/*')}
                    </div>
                    <div class="col-span-2">
                        ${renderMediaFieldHtml('p_resume_url', 'Resume / CV File (PDF)', p.resume_url, 'resume', '.pdf,application/pdf')}
                    </div>
                    <div class="col-span-2 field">
                        <label for="p_short_intro">Short Introduction</label>
                        <textarea id="p_short_intro">${esc(p.short_intro)}</textarea>
                    </div>
                    <div class="col-span-2 field">
                        <label for="p_about_summary">About Summary</label>
                        <textarea id="p_about_summary">${esc(p.about_summary)}</textarea>
                    </div>
                </div>
            </form>

            <form id="seoForm" data-dirty-watch class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">SEO & Page Metadata</h2>
                        <p class="card-desc">Browser tab title and search description</p>
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm"><i class="fa-solid fa-floppy-disk"></i> Save SEO</button>
                </div>
                <div class="form-grid">
                    <div class="col-span-2 field">
                        <label for="seo_title">Page Title (&lt;title&gt;)</label>
                        <input type="text" id="seo_title" value="${esc(seo.page_title)}">
                    </div>
                    <div class="col-span-2 field">
                        <label for="seo_desc">Meta Description</label>
                        <textarea id="seo_desc">${esc(seo.meta_description)}</textarea>
                    </div>
                </div>
            </form>
        `;

        $('personalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                await saveSettingsKey('personal', {
                    full_name: $('p_full_name').value.trim(),
                    professional_title: $('p_title').value.trim(),
                    location: $('p_location').value.trim(),
                    email: $('p_email').value.trim(),
                    phone: $('p_phone').value.trim(),
                    resume_name: $('p_resume_name').value.trim(),
                    profile_image: $('p_profile_image').value.trim(),
                    resume_url: $('p_resume_url').value.trim(),
                    short_intro: $('p_short_intro').value.trim(),
                    about_summary: $('p_about_summary').value.trim()
                });
            } catch (err) {
                toast(err.message, 'error');
            }
        };

        $('seoForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                await saveSettingsKey('seo', {
                    page_title: $('seo_title').value.trim(),
                    meta_description: $('seo_desc').value.trim()
                });
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderHero() {
        const h = state.data.settings.hero || {};
        const stats = state.data.heroStats || [];

        contentArea.innerHTML = `
            <form id="heroForm" data-dirty-watch class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Hero Section Content</h2>
                        <p class="card-desc">Control main headline, typing phrases, buttons, hero photo, and visibility</p>
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm"><i class="fa-solid fa-floppy-disk"></i> Save Hero</button>
                </div>
                <div class="form-grid">
                    <div class="col-span-2 toggle-row">
                        <div>
                            <strong>Show Hero Section</strong>
                            <div class="field-hint">Toggle visibility of the hero banner on the public portfolio</div>
                        </div>
                        <label class="switch">
                            <input type="checkbox" id="h_enabled" ${h.enabled !== false ? 'checked' : ''}>
                            <span class="slider"></span>
                        </label>
                    </div>
                    <div class="field">
                        <label for="h_heading">Main Heading</label>
                        <input type="text" id="h_heading" value="${esc(h.heading)}">
                    </div>
                    <div class="field">
                        <label for="h_badge">Badge Text</label>
                        <input type="text" id="h_badge" value="${esc(h.badge_text)}">
                    </div>
                    <div class="field">
                        <label for="h_prefix">Typing Prefix</label>
                        <input type="text" id="h_prefix" value="${esc(h.title_prefix)}">
                    </div>
                    <div class="field">
                        <label for="h_initials">Fallback Initials</label>
                        <input type="text" id="h_initials" value="${esc(h.fallback_initials || 'AM')}" maxlength="4">
                    </div>
                    <div class="col-span-2 field">
                        <label for="h_typed">Typed Rotating Titles (one per line)</label>
                        <textarea id="h_typed">${esc((h.typed_titles || []).join('\n'))}</textarea>
                    </div>
                    <div class="col-span-2 field">
                        <label for="h_desc">Hero Description</label>
                        <textarea id="h_desc">${esc(h.description)}</textarea>
                    </div>
                    <div class="col-span-2">
                        ${renderMediaFieldHtml('h_image', 'Hero Profile Image', h.hero_image, 'profile', 'image/*')}
                    </div>
                    <div class="field">
                        <label for="h_cta1_text">Primary CTA Text</label>
                        <input type="text" id="h_cta1_text" value="${esc(h.primary_cta_text)}">
                    </div>
                    <div class="field">
                        <label for="h_cta1_link">Primary CTA Link</label>
                        <input type="text" id="h_cta1_link" value="${esc(h.primary_cta_link)}">
                    </div>
                    <div class="field">
                        <label for="h_cta2_text">Secondary CTA Text</label>
                        <input type="text" id="h_cta2_text" value="${esc(h.secondary_cta_text)}">
                    </div>
                    <div class="field">
                        <label for="h_cta2_link">Secondary CTA Link</label>
                        <input type="text" id="h_cta2_link" value="${esc(h.secondary_cta_link)}">
                    </div>
                    <div class="toggle-row">
                        <span>Show Resume Download CTA (uses Resume from Personal Info)</span>
                        <label class="switch">
                            <input type="checkbox" id="h_show_resume" ${h.show_resume_cta ? 'checked' : ''}>
                            <span class="slider"></span>
                        </label>
                    </div>
                    <div class="field">
                        <label for="h_resume_cta_text">Resume CTA Text</label>
                        <input type="text" id="h_resume_cta_text" value="${esc(h.resume_cta_text || 'Download Resume')}">
                    </div>
                </div>
            </form>

            <div class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Hero Highlight Stats</h2>
                        <p class="card-desc">Key metric badges shown beneath the CTA buttons</p>
                    </div>
                    <button class="btn btn-primary btn-sm" id="addStatBtn"><i class="fa-solid fa-plus"></i> Add Stat</button>
                </div>
                <div class="item-list">
                    ${stats.map((st, i) => `
                        <div class="item-row ${st.is_enabled ? '' : 'disabled'}">
                            <div class="item-main">
                                <div class="item-icon"><i class="fa-solid fa-chart-simple"></i></div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(st.value)}</span>
                                        <span class="badge">${esc(st.label)}</span>
                                    </div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-stat-up="${i}" title="Move up" ${i === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                                <button class="icon-btn" data-stat-dn="${i}" title="Move down" ${i === stats.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                                <button class="icon-btn" data-stat-toggle="${st.id}" title="Toggle visibility"><i class="fa-solid ${st.is_enabled ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                                <button class="icon-btn" data-stat-edit="${st.id}" title="Edit"><i class="fa-solid fa-pen"></i></button>
                                <button class="icon-btn danger" data-stat-del="${st.id}" data-label="${esc(st.label)}" title="Delete"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>
                    `).join('') || '<p class="empty-state">No stats configured.</p>'}
                </div>
            </div>
        `;

        $('heroForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                await saveSettingsKey('hero', {
                    ...h,
                    enabled: $('h_enabled').checked,
                    heading: $('h_heading').value.trim(),
                    badge_text: $('h_badge').value.trim(),
                    title_prefix: $('h_prefix').value,
                    fallback_initials: $('h_initials').value.trim() || 'AM',
                    typed_titles: $('h_typed').value.split('\n').map((x) => x.trim()).filter(Boolean),
                    description: $('h_desc').value.trim(),
                    hero_image: $('h_image').value.trim(),
                    primary_cta_text: $('h_cta1_text').value.trim(),
                    primary_cta_link: $('h_cta1_link').value.trim(),
                    secondary_cta_text: $('h_cta2_text').value.trim(),
                    secondary_cta_link: $('h_cta2_link').value.trim(),
                    show_resume_cta: $('h_show_resume').checked,
                    resume_cta_text: $('h_resume_cta_text').value.trim() || 'Download Resume'
                });
            } catch (err) {
                toast(err.message, 'error');
            }
        };

        $('addStatBtn').onclick = () => openStatModal(null);
        contentArea.querySelectorAll('[data-stat-up]').forEach((b) => (b.onclick = () => reorderItem('stats', stats, Number(b.dataset.statUp), -1)));
        contentArea.querySelectorAll('[data-stat-dn]').forEach((b) => (b.onclick = () => reorderItem('stats', stats, Number(b.dataset.statDn), 1)));
        contentArea.querySelectorAll('[data-stat-toggle]').forEach((b) => (b.onclick = () => toggleItem('stats', Number(b.dataset.statToggle))));
        contentArea.querySelectorAll('[data-stat-edit]').forEach((b) => (b.onclick = () => openStatModal(stats.find((x) => x.id === Number(b.dataset.statEdit)))));
        contentArea.querySelectorAll('[data-stat-del]').forEach((b) => (b.onclick = () => deleteItem('stats', Number(b.dataset.statDel), b.dataset.label)));
    }

    function openStatModal(stat) {
        openModal(stat ? 'Edit Hero Stat' : 'Add Hero Stat', `
            <form id="statModalForm" class="form-grid">
                <div class="field">
                    <label for="ms_val">Stat Value</label>
                    <input type="text" id="ms_val" value="${esc(stat?.value || '')}" placeholder="e.g. 5+" required>
                </div>
                <div class="field">
                    <label for="ms_lbl">Stat Label</label>
                    <input type="text" id="ms_lbl" value="${esc(stat?.label || '')}" placeholder="e.g. Projects" required>
                </div>
                <div class="col-span-2 modal-footer">
                    <button type="button" class="btn btn-ghost" onclick="document.getElementById('modalCloseBtn').click()">Cancel</button>
                    <button type="submit" class="btn btn-primary">${stat ? 'Update Stat' : 'Add Stat'}</button>
                </div>
            </form>
        `);
        $('statModalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const payload = { value: $('ms_val').value.trim(), label: $('ms_lbl').value.trim() };
                if (stat) await apiFetch(`/api/admin/stats/${stat.id}`, { method: 'PUT', body: payload });
                else await apiFetch('/api/admin/stats', { method: 'POST', body: payload });
                closeModal();
                await refreshOverviewAndStatus();
                renderSection();
                toast(stat ? 'Stat updated' : 'Stat added');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderAbout() {
        const a = state.data.settings.about || {};
        const paragraphs = Array.isArray(a.paragraphs) ? a.paragraphs : [];
        const details = Array.isArray(a.details) ? a.details : [];
        const highlights = Array.isArray(a.highlights) ? a.highlights : [];

        contentArea.innerHTML = `
            <form id="aboutForm" data-dirty-watch class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">About Me Section</h2>
                        <p class="card-desc">Edit biography paragraphs, photo, key details grid, and highlights</p>
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm"><i class="fa-solid fa-floppy-disk"></i> Save About</button>
                </div>

                <div class="form-grid">
                    <div class="col-span-2 toggle-row">
                        <span><strong>Show About Section</strong></span>
                        <label class="switch">
                            <input type="checkbox" id="a_enabled" ${a.enabled !== false ? 'checked' : ''}>
                            <span class="slider"></span>
                        </label>
                    </div>
                    <div class="field">
                        <label for="a_label">Section Label</label>
                        <input type="text" id="a_label" value="${esc(a.section_label)}">
                    </div>
                    <div class="field">
                        <label for="a_title">Section Title</label>
                        <input type="text" id="a_title" value="${esc(a.section_title)}">
                    </div>
                    <div class="col-span-2 field">
                        <label for="a_subtitle">Section Subtitle</label>
                        <input type="text" id="a_subtitle" value="${esc(a.section_subtitle)}">
                    </div>
                    <div class="col-span-2 field">
                        <label for="a_heading">Content Heading</label>
                        <input type="text" id="a_heading" value="${esc(a.heading)}">
                    </div>
                    <div class="col-span-2">
                        ${renderMediaFieldHtml('a_image', 'About Portrait Image', a.profile_image, 'profile', 'image/*')}
                    </div>

                    <div class="col-span-2 field">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                            <label>About Paragraphs</label>
                            <button type="button" class="btn btn-outline btn-xs" id="addParaBtn"><i class="fa-solid fa-plus"></i> Add Paragraph</button>
                        </div>
                        <div class="repeater-list" id="paraList">
                            ${paragraphs.map((p) => `
                                <div class="repeater-row">
                                    <textarea class="about-para-input">${esc(p)}</textarea>
                                    <button type="button" class="icon-btn danger remove-row-btn" title="Remove"><i class="fa-solid fa-trash"></i></button>
                                </div>
                            `).join('')}
                        </div>
                    </div>

                    <div class="col-span-2 field">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                            <label>Personal Details Grid (e.g. Role, Company, Location, Degree)</label>
                            <button type="button" class="btn btn-outline btn-xs" id="addDetailBtn"><i class="fa-solid fa-plus"></i> Add Detail</button>
                        </div>
                        <div class="repeater-list" id="detailList">
                            ${details.map((d) => `
                                <div class="repeater-row">
                                    <input type="text" class="detail-k" value="${esc(d.label)}" placeholder="Label">
                                    <input type="text" class="detail-v" value="${esc(d.value)}" placeholder="Value">
                                    <button type="button" class="icon-btn danger remove-row-btn" title="Remove"><i class="fa-solid fa-trash"></i></button>
                                </div>
                            `).join('')}
                        </div>
                    </div>

                    <div class="col-span-2 field">
                        <div style="display:flex;justify-content:space-between;align-items:center;">
                            <label>Key Highlights (Optional badges/bullets)</label>
                            <button type="button" class="btn btn-outline btn-xs" id="addHighlightBtn"><i class="fa-solid fa-plus"></i> Add Highlight</button>
                        </div>
                        <div class="repeater-list" id="highlightList">
                            ${highlights.map((hl) => `
                                <div class="repeater-row">
                                    <input type="text" class="hl-title" value="${esc(hl.title || '')}" placeholder="Highlight title">
                                    <input type="text" class="hl-desc" value="${esc(hl.description || '')}" placeholder="Short detail">
                                    <button type="button" class="icon-btn danger remove-row-btn" title="Remove"><i class="fa-solid fa-trash"></i></button>
                                </div>
                            `).join('')}
                        </div>
                    </div>
                </div>
            </form>
        `;

        const bindRemovers = () => {
            contentArea.querySelectorAll('.remove-row-btn').forEach((btn) => {
                btn.onclick = () => {
                    btn.closest('.repeater-row').remove();
                    setUnsaved(true);
                };
            });
        };
        bindRemovers();

        $('addParaBtn').onclick = () => {
            const div = document.createElement('div');
            div.className = 'repeater-row';
            div.innerHTML = `<textarea class="about-para-input" placeholder="Write paragraph..."></textarea><button type="button" class="icon-btn danger remove-row-btn"><i class="fa-solid fa-trash"></i></button>`;
            $('paraList').appendChild(div);
            bindRemovers();
            setUnsaved(true);
        };
        $('addDetailBtn').onclick = () => {
            const div = document.createElement('div');
            div.className = 'repeater-row';
            div.innerHTML = `<input type="text" class="detail-k" placeholder="Label"><input type="text" class="detail-v" placeholder="Value"><button type="button" class="icon-btn danger remove-row-btn"><i class="fa-solid fa-trash"></i></button>`;
            $('detailList').appendChild(div);
            bindRemovers();
            setUnsaved(true);
        };
        $('addHighlightBtn').onclick = () => {
            const div = document.createElement('div');
            div.className = 'repeater-row';
            div.innerHTML = `<input type="text" class="hl-title" placeholder="Highlight title"><input type="text" class="hl-desc" placeholder="Short detail"><button type="button" class="icon-btn danger remove-row-btn"><i class="fa-solid fa-trash"></i></button>`;
            $('highlightList').appendChild(div);
            bindRemovers();
            setUnsaved(true);
        };

        $('aboutForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const nextParas = [...contentArea.querySelectorAll('.about-para-input')]
                    .map((el) => el.value.trim())
                    .filter(Boolean);
                const nextDetails = [...contentArea.querySelectorAll('#detailList .repeater-row')]
                    .map((row) => ({
                        label: row.querySelector('.detail-k').value.trim(),
                        value: row.querySelector('.detail-v').value.trim()
                    }))
                    .filter((d) => d.label && d.value);
                const nextHighlights = [...contentArea.querySelectorAll('#highlightList .repeater-row')]
                    .map((row) => ({
                        title: row.querySelector('.hl-title').value.trim(),
                        description: row.querySelector('.hl-desc').value.trim()
                    }))
                    .filter((h) => h.title);

                await saveSettingsKey('about', {
                    enabled: $('a_enabled').checked,
                    section_label: $('a_label').value.trim(),
                    section_title: $('a_title').value.trim(),
                    section_subtitle: $('a_subtitle').value.trim(),
                    heading: $('a_heading').value.trim(),
                    profile_image: $('a_image').value.trim(),
                    paragraphs: nextParas,
                    details: nextDetails,
                    highlights: nextHighlights
                });
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderSectionMetaCard(settingKey, title, extraCheckboxHtml = '') {
        const meta = state.data.settings[settingKey] || {};
        return `
            <form id="metaForm_${settingKey}" data-dirty-watch class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">${esc(title)} Section Settings</h2>
                        <p class="card-desc">Header labels and section visibility</p>
                    </div>
                    <button type="submit" class="btn btn-outline btn-sm"><i class="fa-solid fa-floppy-disk"></i> Save Header</button>
                </div>
                <div class="form-grid">
                    <div class="toggle-row">
                        <span><strong>Enable Section</strong></span>
                        <label class="switch">
                            <input type="checkbox" id="${settingKey}_enabled" ${meta.enabled !== false ? 'checked' : ''}>
                            <span class="slider"></span>
                        </label>
                    </div>
                    ${extraCheckboxHtml || '<div></div>'}
                    <div class="field">
                        <label>Section Label</label>
                        <input type="text" id="${settingKey}_label" value="${esc(meta.section_label)}">
                    </div>
                    <div class="field">
                        <label>Section Title</label>
                        <input type="text" id="${settingKey}_title" value="${esc(meta.section_title)}">
                    </div>
                    <div class="col-span-2 field">
                        <label>Section Subtitle</label>
                        <input type="text" id="${settingKey}_subtitle" value="${esc(meta.section_subtitle)}">
                    </div>
                </div>
            </form>
        `;
    }

    function bindSectionMetaForm(settingKey, extraReader) {
        const meta = state.data.settings[settingKey] || {};
        $(`metaForm_${settingKey}`).onsubmit = async (e) => {
            e.preventDefault();
            try {
                const payload = {
                    ...meta,
                    enabled: $(`${settingKey}_enabled`).checked,
                    section_label: $(`${settingKey}_label`).value.trim(),
                    section_title: $(`${settingKey}_title`).value.trim(),
                    section_subtitle: $(`${settingKey}_subtitle`).value.trim(),
                    ...(extraReader ? extraReader() : {})
                };
                await saveSettingsKey(settingKey, payload);
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderSkills() {
        const all = state.data.skills || [];
        const cats = [...new Set(all.map((s) => s.category).filter(Boolean))];
        const q = state.filters.skillsQuery.toLowerCase();
        const cat = state.filters.skillsCategory;
        const filtered = all.filter((s) => {
            const matchQ = !q || s.name.toLowerCase().includes(q) || s.description.toLowerCase().includes(q);
            const matchCat = cat === 'all' || s.category === cat;
            return matchQ && matchCat;
        });

        const meta = state.data.settings.skills_meta || {};
        const extraHtml = `
            <div class="toggle-row">
                <span><strong>Show Proficiency Bars</strong></span>
                <label class="switch">
                    <input type="checkbox" id="skills_meta_bars" ${meta.show_proficiency_bars ? 'checked' : ''}>
                    <span class="slider"></span>
                </label>
            </div>
        `;

        contentArea.innerHTML = `
            ${renderSectionMetaCard('skills_meta', 'Skills', extraHtml)}
            <div class="card">
                <div class="toolbar">
                    <div class="search-box">
                        <i class="fa-solid fa-magnifying-glass"></i>
                        <input type="text" id="skillSearch" value="${esc(state.filters.skillsQuery)}" placeholder="Search skills...">
                    </div>
                    <div class="toolbar-filters">
                        <select id="skillCatFilter">
                            <option value="all">All Categories</option>
                            ${cats.map((c) => `<option value="${esc(c)}" ${cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                        </select>
                        <button class="btn btn-primary btn-sm" id="addSkillBtn"><i class="fa-solid fa-plus"></i> Add Skill</button>
                    </div>
                </div>
                <div class="item-list">
                    ${filtered.map((sk) => {
                        const idx = all.findIndex((x) => x.id === sk.id);
                        return `
                        <div class="item-row ${sk.is_enabled ? '' : 'disabled'}">
                            <div class="item-main">
                                <div class="item-icon"><i class="${esc(sk.icon_class)}"></i></div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(sk.name)}</span>
                                        <span class="badge badge-accent">${esc(sk.category)}</span>
                                        <span class="badge">${sk.proficiency}%</span>
                                        ${sk.status === 'draft' ? '<span class="badge badge-amber">Draft</span>' : ''}
                                        ${!sk.is_enabled ? '<span class="badge">Disabled</span>' : ''}
                                    </div>
                                    <div class="item-sub">${esc(sk.description)}</div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move up"><i class="fa-solid fa-arrow-up"></i></button>
                                <button class="icon-btn" data-dn="${idx}" ${idx === all.length - 1 ? 'disabled' : ''} title="Move down"><i class="fa-solid fa-arrow-down"></i></button>
                                <button class="icon-btn" data-toggle="${sk.id}" title="Enable/Disable"><i class="fa-solid ${sk.is_enabled ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                                <button class="icon-btn" data-edit="${sk.id}" title="Edit"><i class="fa-solid fa-pen"></i></button>
                                <button class="icon-btn danger" data-del="${sk.id}" data-label="${esc(sk.name)}" title="Delete"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>`;
                    }).join('') || '<p class="empty-state">No skills match your filter.</p>'}
                </div>
            </div>
        `;

        bindSectionMetaForm('skills_meta', () => ({ show_proficiency_bars: $('skills_meta_bars').checked }));
        $('skillSearch').oninput = (e) => { state.filters.skillsQuery = e.target.value; renderSkills(); };
        $('skillCatFilter').onchange = (e) => { state.filters.skillsCategory = e.target.value; renderSkills(); };
        $('addSkillBtn').onclick = () => openSkillModal(null);
        contentArea.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => reorderItem('skills', all, Number(b.dataset.up), -1)));
        contentArea.querySelectorAll('[data-dn]').forEach((b) => (b.onclick = () => reorderItem('skills', all, Number(b.dataset.dn), 1)));
        contentArea.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => toggleItem('skills', Number(b.dataset.toggle))));
        contentArea.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openSkillModal(all.find((x) => x.id === Number(b.dataset.edit)))));
        contentArea.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteItem('skills', Number(b.dataset.del), b.dataset.label)));
    }

    function openSkillModal(sk) {
        openModal(sk ? 'Edit Skill' : 'Add Skill', `
            <form id="skillModalForm" class="form-grid">
                <div class="field">
                    <label for="sk_name">Skill Name</label>
                    <input type="text" id="sk_name" value="${esc(sk?.name || '')}" required>
                </div>
                <div class="field">
                    <label for="sk_cat">Category</label>
                    <input type="text" id="sk_cat" value="${esc(sk?.category || 'Telecom & Testing')}" required>
                </div>
                <div class="field">
                    <label for="sk_icon">Font Awesome Icon Class</label>
                    <input type="text" id="sk_icon" value="${esc(sk?.icon_class || 'fa-solid fa-code')}">
                </div>
                <div class="field">
                    <label for="sk_prof">Proficiency (0–100%)</label>
                    <input type="number" id="sk_prof" min="0" max="100" value="${sk?.proficiency ?? 85}">
                </div>
                <div class="field">
                    <label for="sk_status">Status</label>
                    <select id="sk_status">
                        <option value="published" ${(sk?.status || 'published') === 'published' ? 'selected' : ''}>Published</option>
                        <option value="draft" ${sk?.status === 'draft' ? 'selected' : ''}>Draft</option>
                    </select>
                </div>
                <div class="toggle-row" style="margin-top:22px;">
                    <span>Enabled</span>
                    <label class="switch"><input type="checkbox" id="sk_enabled" ${sk?.is_enabled !== 0 ? 'checked' : ''}><span class="slider"></span></label>
                </div>
                <div class="col-span-2 field">
                    <label for="sk_desc">Description</label>
                    <textarea id="sk_desc">${esc(sk?.description || '')}</textarea>
                </div>
                <div class="col-span-2 modal-footer">
                    <button type="button" class="btn btn-ghost" onclick="document.getElementById('modalCloseBtn').click()">Cancel</button>
                    <button type="submit" class="btn btn-primary">${sk ? 'Update Skill' : 'Create Skill'}</button>
                </div>
            </form>
        `);
        $('skillModalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const payload = {
                    name: $('sk_name').value.trim(),
                    category: $('sk_cat').value.trim(),
                    icon_class: $('sk_icon').value.trim(),
                    proficiency: Number($('sk_prof').value || 85),
                    status: $('sk_status').value,
                    is_enabled: $('sk_enabled').checked ? 1 : 0,
                    description: $('sk_desc').value.trim()
                };
                if (sk) await apiFetch(`/api/admin/skills/${sk.id}`, { method: 'PUT', body: payload });
                else await apiFetch('/api/admin/skills', { method: 'POST', body: payload });
                closeModal();
                await refreshOverviewAndStatus();
                renderSection();
                toast(sk ? 'Skill updated' : 'Skill created');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderProjects() {
        const all = state.data.projects || [];
        const cats = [...new Set(all.map((p) => p.category).filter(Boolean))];
        const q = state.filters.projectsQuery.toLowerCase();
        const cat = state.filters.projectsCategory;
        const filtered = all.filter((p) => {
            const matchQ = !q || p.title.toLowerCase().includes(q) || p.description.toLowerCase().includes(q);
            const matchCat = cat === 'all' || p.category === cat;
            return matchQ && matchCat;
        });

        contentArea.innerHTML = `
            ${renderSectionMetaCard('projects_meta', 'Projects')}
            <div class="card">
                <div class="toolbar">
                    <div class="search-box">
                        <i class="fa-solid fa-magnifying-glass"></i>
                        <input type="text" id="projSearch" value="${esc(state.filters.projectsQuery)}" placeholder="Search projects...">
                    </div>
                    <div class="toolbar-filters">
                        <select id="projCatFilter">
                            <option value="all">All Categories</option>
                            ${cats.map((c) => `<option value="${esc(c)}" ${cat === c ? 'selected' : ''}>${esc(c)}</option>`).join('')}
                        </select>
                        <button class="btn btn-primary btn-sm" id="addProjBtn"><i class="fa-solid fa-plus"></i> Add Project</button>
                    </div>
                </div>
                <div class="item-list">
                    ${filtered.map((pr) => {
                        const idx = all.findIndex((x) => x.id === pr.id);
                        const thumb = pr.thumbnail_url
                            ? `<img src="${esc(resolveAssetUrl(pr.thumbnail_url))}" alt="${esc(pr.title)}">`
                            : `<i class="${esc(pr.thumb_icon)}"></i>`;
                        return `
                        <div class="item-row ${pr.is_enabled ? '' : 'disabled'}">
                            <div class="item-main">
                                <div class="item-icon">${thumb}</div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(pr.title)}</span>
                                        <span class="badge badge-accent">${esc(pr.category)}</span>
                                        ${pr.is_featured ? '<span class="badge badge-green">Featured</span>' : ''}
                                        ${pr.status === 'draft' ? '<span class="badge badge-amber">Draft</span>' : ''}
                                        ${!pr.is_enabled ? '<span class="badge">Disabled</span>' : ''}
                                    </div>
                                    <div class="item-sub">${esc((pr.technologies || []).join(', '))} — ${esc(pr.description)}</div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-up="${idx}" ${idx === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                                <button class="icon-btn" data-dn="${idx}" ${idx === all.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                                <button class="icon-btn" data-toggle="${pr.id}"><i class="fa-solid ${pr.is_enabled ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                                <button class="icon-btn" data-edit="${pr.id}"><i class="fa-solid fa-pen"></i></button>
                                <button class="icon-btn danger" data-del="${pr.id}" data-label="${esc(pr.title)}"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>`;
                    }).join('') || '<p class="empty-state">No projects found.</p>'}
                </div>
            </div>
        `;

        bindSectionMetaForm('projects_meta');
        $('projSearch').oninput = (e) => { state.filters.projectsQuery = e.target.value; renderProjects(); };
        $('projCatFilter').onchange = (e) => { state.filters.projectsCategory = e.target.value; renderProjects(); };
        $('addProjBtn').onclick = () => openProjectModal(null);
        contentArea.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => reorderItem('projects', all, Number(b.dataset.up), -1)));
        contentArea.querySelectorAll('[data-dn]').forEach((b) => (b.onclick = () => reorderItem('projects', all, Number(b.dataset.dn), 1)));
        contentArea.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => toggleItem('projects', Number(b.dataset.toggle))));
        contentArea.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openProjectModal(all.find((x) => x.id === Number(b.dataset.edit)))));
        contentArea.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteItem('projects', Number(b.dataset.del), b.dataset.label)));
    }

    function openProjectModal(pr) {
        openModal(pr ? 'Edit Project' : 'Add Project', `
            <form id="projModalForm" class="form-grid">
                <div class="field">
                    <label for="pr_title">Project Title</label>
                    <input type="text" id="pr_title" value="${esc(pr?.title || '')}" required>
                </div>
                <div class="field">
                    <label for="pr_cat">Category / Tag</label>
                    <input type="text" id="pr_cat" value="${esc(pr?.category || 'Engineering')}" required>
                </div>
                <div class="col-span-2 field">
                    <label for="pr_desc">Description</label>
                    <textarea id="pr_desc" required>${esc(pr?.description || '')}</textarea>
                </div>
                <div class="col-span-2">
                    ${renderMediaFieldHtml('pr_thumb', 'Project Thumbnail Image (optional — uses gradient+icon if blank)', pr?.thumbnail_url || '', 'project', 'image/*')}
                </div>
                <div class="col-span-2 field">
                    <label for="pr_tech">Technologies Used (comma-separated)</label>
                    <input type="text" id="pr_tech" value="${esc((pr?.technologies || []).join(', '))}" placeholder="Python, Automation, Nokia, 5G">
                </div>
                <div class="field">
                    <label for="pr_github">GitHub Repository URL</label>
                    <input type="url" id="pr_github" value="${esc(pr?.github_url || '')}" placeholder="https://github.com/...">
                </div>
                <div class="field">
                    <label for="pr_live">Live Demo URL</label>
                    <input type="url" id="pr_live" value="${esc(pr?.live_url || '')}" placeholder="https://...">
                </div>
                <div class="field">
                    <label for="pr_icon">Fallback Icon Class</label>
                    <input type="text" id="pr_icon" value="${esc(pr?.thumb_icon || 'fa-solid fa-diagram-project')}">
                </div>
                <div class="field">
                    <label for="pr_status">Status</label>
                    <select id="pr_status">
                        <option value="published" ${(pr?.status || 'published') === 'published' ? 'selected' : ''}>Published</option>
                        <option value="draft" ${pr?.status === 'draft' ? 'selected' : ''}>Draft</option>
                    </select>
                </div>
                <div class="toggle-row">
                    <span>Featured Project</span>
                    <label class="switch"><input type="checkbox" id="pr_featured" ${pr?.is_featured !== 0 ? 'checked' : ''}><span class="slider"></span></label>
                </div>
                <div class="toggle-row">
                    <span>Enabled</span>
                    <label class="switch"><input type="checkbox" id="pr_enabled" ${pr?.is_enabled !== 0 ? 'checked' : ''}><span class="slider"></span></label>
                </div>
                <div class="col-span-2 modal-footer">
                    <button type="button" class="btn btn-ghost" onclick="document.getElementById('modalCloseBtn').click()">Cancel</button>
                    <button type="submit" class="btn btn-primary">${pr ? 'Update Project' : 'Create Project'}</button>
                </div>
            </form>
        `);
        bindMediaInputs($('modalBody'));
        $('projModalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const payload = {
                    title: $('pr_title').value.trim(),
                    category: $('pr_cat').value.trim(),
                    description: $('pr_desc').value.trim(),
                    thumbnail_url: $('pr_thumb').value.trim(),
                    technologies: $('pr_tech').value,
                    github_url: $('pr_github').value.trim(),
                    live_url: $('pr_live').value.trim(),
                    thumb_icon: $('pr_icon').value.trim(),
                    thumb_gradient: pr?.thumb_gradient || 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)',
                    thumb_icon_color: pr?.thumb_icon_color || 'var(--accent)',
                    status: $('pr_status').value,
                    is_featured: $('pr_featured').checked ? 1 : 0,
                    is_enabled: $('pr_enabled').checked ? 1 : 0
                };
                if (pr) await apiFetch(`/api/admin/projects/${pr.id}`, { method: 'PUT', body: payload });
                else await apiFetch('/api/admin/projects', { method: 'POST', body: payload });
                closeModal();
                await refreshOverviewAndStatus();
                renderSection();
                toast(pr ? 'Project updated' : 'Project created');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderExperiences() {
        const all = state.data.experiences || [];
        const meta = state.data.settings.experience_meta || {};
        const extraHtml = `
            <div class="field">
                <label for="exp_mode">Portfolio Display Mode</label>
                <select id="exp_mode">
                    <option value="timeline" ${(meta.display_mode || 'timeline') === 'timeline' ? 'selected' : ''}>Unified in Achievements Timeline (Default)</option>
                    <option value="separate" ${meta.display_mode === 'separate' ? 'selected' : ''}>Dedicated Work Experience Section</option>
                </select>
            </div>
        `;

        contentArea.innerHTML = `
            ${renderSectionMetaCard('experience_meta', 'Work Experience', extraHtml)}
            <div class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Experience Records</h2>
                        <p class="card-desc">Add, edit, delete, and reorder roles</p>
                    </div>
                    <button class="btn btn-primary btn-sm" id="addExpBtn"><i class="fa-solid fa-plus"></i> Add Experience</button>
                </div>
                <div class="item-list">
                    ${all.map((ex, idx) => `
                        <div class="item-row ${ex.is_enabled ? '' : 'disabled'}">
                            <div class="item-main">
                                <div class="item-icon">
                                    ${ex.company_logo ? `<img src="${esc(resolveAssetUrl(ex.company_logo))}" alt="${esc(ex.company)}">` : `<i class="${esc(ex.icon_class)}"></i>`}
                                </div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(ex.designation)} — ${esc(ex.company)}</span>
                                        ${ex.is_current ? '<span class="badge badge-green">Current</span>' : ''}
                                        ${ex.duration_label ? `<span class="badge">${esc(ex.duration_label)}</span>` : ''}
                                        ${ex.status === 'draft' ? '<span class="badge badge-amber">Draft</span>' : ''}
                                    </div>
                                    <div class="item-sub">${esc(ex.location)} · ${esc(ex.description)}</div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-up="${idx}" ${idx === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                                <button class="icon-btn" data-dn="${idx}" ${idx === all.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                                <button class="icon-btn" data-toggle="${ex.id}"><i class="fa-solid ${ex.is_enabled ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                                <button class="icon-btn" data-edit="${ex.id}"><i class="fa-solid fa-pen"></i></button>
                                <button class="icon-btn danger" data-del="${ex.id}" data-label="${esc(ex.designation)}"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>
                    `).join('') || '<p class="empty-state">No experience records yet.</p>'}
                </div>
            </div>
        `;

        bindSectionMetaForm('experience_meta', () => ({ display_mode: $('exp_mode').value }));
        $('addExpBtn').onclick = () => openExperienceModal(null);
        contentArea.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => reorderItem('experiences', all, Number(b.dataset.up), -1)));
        contentArea.querySelectorAll('[data-dn]').forEach((b) => (b.onclick = () => reorderItem('experiences', all, Number(b.dataset.dn), 1)));
        contentArea.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => toggleItem('experiences', Number(b.dataset.toggle))));
        contentArea.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openExperienceModal(all.find((x) => x.id === Number(b.dataset.edit)))));
        contentArea.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteItem('experiences', Number(b.dataset.del), b.dataset.label)));
    }

    function openExperienceModal(ex) {
        openModal(ex ? 'Edit Experience' : 'Add Experience', `
            <form id="expModalForm" class="form-grid">
                <div class="field">
                    <label for="ex_company">Company Name</label>
                    <input type="text" id="ex_company" value="${esc(ex?.company || '')}" required>
                </div>
                <div class="field">
                    <label for="ex_role">Job Designation</label>
                    <input type="text" id="ex_role" value="${esc(ex?.designation || '')}" required>
                </div>
                <div class="field">
                    <label for="ex_loc">Location</label>
                    <input type="text" id="ex_loc" value="${esc(ex?.location || '')}">
                </div>
                <div class="field">
                    <label for="ex_dur">Duration Label</label>
                    <input type="text" id="ex_dur" value="${esc(ex?.duration_label || '')}" placeholder="e.g. 2024 – Present">
                </div>
                <div class="field">
                    <label for="ex_start">Start Date</label>
                    <input type="text" id="ex_start" value="${esc(ex?.start_date || '')}" placeholder="YYYY-MM">
                </div>
                <div class="field">
                    <label for="ex_end">End Date</label>
                    <input type="text" id="ex_end" value="${esc(ex?.end_date || '')}" placeholder="YYYY-MM or Present">
                </div>
                <div class="col-span-2">
                    ${renderMediaFieldHtml('ex_logo', 'Company Logo', ex?.company_logo || '', 'logo', 'image/*')}
                </div>
                <div class="col-span-2 field">
                    <label for="ex_desc">Job Description</label>
                    <textarea id="ex_desc">${esc(ex?.description || '')}</textarea>
                </div>
                <div class="col-span-2 field">
                    <label for="ex_resp">Key Responsibilities (one per line)</label>
                    <textarea id="ex_resp">${esc((ex?.responsibilities || []).join('\n'))}</textarea>
                </div>
                <div class="field">
                    <label for="ex_badge">Timeline Badge Label</label>
                    <input type="text" id="ex_badge" value="${esc(ex?.timeline_badge || 'Career')}">
                </div>
                <div class="field">
                    <label for="ex_status">Status</label>
                    <select id="ex_status">
                        <option value="published" ${(ex?.status || 'published') === 'published' ? 'selected' : ''}>Published</option>
                        <option value="draft" ${ex?.status === 'draft' ? 'selected' : ''}>Draft</option>
                    </select>
                </div>
                <div class="toggle-row">
                    <span>Currently Working Here</span>
                    <label class="switch"><input type="checkbox" id="ex_current" ${ex?.is_current ? 'checked' : ''}><span class="slider"></span></label>
                </div>
                <div class="toggle-row">
                    <span>Enabled</span>
                    <label class="switch"><input type="checkbox" id="ex_enabled" ${ex?.is_enabled !== 0 ? 'checked' : ''}><span class="slider"></span></label>
                </div>
                <div class="col-span-2 modal-footer">
                    <button type="button" class="btn btn-ghost" onclick="document.getElementById('modalCloseBtn').click()">Cancel</button>
                    <button type="submit" class="btn btn-primary">${ex ? 'Update Experience' : 'Add Experience'}</button>
                </div>
            </form>
        `);
        bindMediaInputs($('modalBody'));
        $('expModalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const payload = {
                    company: $('ex_company').value.trim(),
                    designation: $('ex_role').value.trim(),
                    location: $('ex_loc').value.trim(),
                    duration_label: $('ex_dur').value.trim(),
                    start_date: $('ex_start').value.trim(),
                    end_date: $('ex_end').value.trim(),
                    company_logo: $('ex_logo').value.trim(),
                    description: $('ex_desc').value.trim(),
                    responsibilities: $('ex_resp').value,
                    timeline_badge: $('ex_badge').value.trim() || 'Career',
                    status: $('ex_status').value,
                    is_current: $('ex_current').checked ? 1 : 0,
                    is_enabled: $('ex_enabled').checked ? 1 : 0,
                    timeline_order: ex?.timeline_order ?? 1
                };
                if (ex) await apiFetch(`/api/admin/experiences/${ex.id}`, { method: 'PUT', body: payload });
                else await apiFetch('/api/admin/experiences', { method: 'POST', body: payload });
                closeModal();
                await refreshOverviewAndStatus();
                renderSection();
                toast(ex ? 'Experience updated' : 'Experience added');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderEducation() {
        const all = state.data.education || [];
        const meta = state.data.settings.education_meta || {};
        const extraHtml = `
            <div class="field">
                <label for="edu_mode">Portfolio Display Mode</label>
                <select id="edu_mode">
                    <option value="timeline" ${(meta.display_mode || 'timeline') === 'timeline' ? 'selected' : ''}>Unified in Achievements Timeline (Default)</option>
                    <option value="separate" ${meta.display_mode === 'separate' ? 'selected' : ''}>Dedicated Education Section</option>
                </select>
            </div>
        `;

        contentArea.innerHTML = `
            ${renderSectionMetaCard('education_meta', 'Education', extraHtml)}
            <div class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Education Records</h2>
                        <p class="card-desc">Manage degrees, institutions, specializations, and logos</p>
                    </div>
                    <button class="btn btn-primary btn-sm" id="addEduBtn"><i class="fa-solid fa-plus"></i> Add Education</button>
                </div>
                <div class="item-list">
                    ${all.map((ed, idx) => `
                        <div class="item-row ${ed.is_enabled ? '' : 'disabled'}">
                            <div class="item-main">
                                <div class="item-icon">
                                    ${ed.institution_logo ? `<img src="${esc(resolveAssetUrl(ed.institution_logo))}" alt="${esc(ed.institution)}">` : `<i class="${esc(ed.icon_class)}"></i>`}
                                </div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(ed.degree)}${ed.specialization ? ` — ${esc(ed.specialization)}` : ''}</span>
                                        ${(ed.start_year || ed.end_year) ? `<span class="badge">${esc(ed.start_year)} – ${esc(ed.end_year)}</span>` : ''}
                                        ${ed.status === 'draft' ? '<span class="badge badge-amber">Draft</span>' : ''}
                                    </div>
                                    <div class="item-sub">${esc(ed.institution)} · ${esc(ed.description)}</div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-up="${idx}" ${idx === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                                <button class="icon-btn" data-dn="${idx}" ${idx === all.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                                <button class="icon-btn" data-toggle="${ed.id}"><i class="fa-solid ${ed.is_enabled ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                                <button class="icon-btn" data-edit="${ed.id}"><i class="fa-solid fa-pen"></i></button>
                                <button class="icon-btn danger" data-del="${ed.id}" data-label="${esc(ed.degree)}"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>
                    `).join('') || '<p class="empty-state">No education records yet.</p>'}
                </div>
            </div>
        `;

        bindSectionMetaForm('education_meta', () => ({ display_mode: $('edu_mode').value }));
        $('addEduBtn').onclick = () => openEducationModal(null);
        contentArea.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => reorderItem('education', all, Number(b.dataset.up), -1)));
        contentArea.querySelectorAll('[data-dn]').forEach((b) => (b.onclick = () => reorderItem('education', all, Number(b.dataset.dn), 1)));
        contentArea.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => toggleItem('education', Number(b.dataset.toggle))));
        contentArea.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openEducationModal(all.find((x) => x.id === Number(b.dataset.edit)))));
        contentArea.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteItem('education', Number(b.dataset.del), b.dataset.label)));
    }

    function openEducationModal(ed) {
        openModal(ed ? 'Edit Education' : 'Add Education', `
            <form id="eduModalForm" class="form-grid">
                <div class="col-span-2 field">
                    <label for="ed_inst">Institution / University Name</label>
                    <input type="text" id="ed_inst" value="${esc(ed?.institution || '')}" required>
                </div>
                <div class="field">
                    <label for="ed_deg">Degree / Course</label>
                    <input type="text" id="ed_deg" value="${esc(ed?.degree || '')}" required>
                </div>
                <div class="field">
                    <label for="ed_spec">Specialization</label>
                    <input type="text" id="ed_spec" value="${esc(ed?.specialization || '')}">
                </div>
                <div class="field">
                    <label for="ed_sy">Start Year</label>
                    <input type="text" id="ed_sy" value="${esc(ed?.start_year || '')}" placeholder="e.g. 2020">
                </div>
                <div class="field">
                    <label for="ed_ey">End Year</label>
                    <input type="text" id="ed_ey" value="${esc(ed?.end_year || '')}" placeholder="e.g. 2024">
                </div>
                <div class="col-span-2">
                    ${renderMediaFieldHtml('ed_logo', 'Institution Logo', ed?.institution_logo || '', 'logo', 'image/*')}
                </div>
                <div class="col-span-2 field">
                    <label for="ed_desc">Description / Coursework</label>
                    <textarea id="ed_desc">${esc(ed?.description || '')}</textarea>
                </div>
                <div class="field">
                    <label for="ed_status">Status</label>
                    <select id="ed_status">
                        <option value="published" ${(ed?.status || 'published') === 'published' ? 'selected' : ''}>Published</option>
                        <option value="draft" ${ed?.status === 'draft' ? 'selected' : ''}>Draft</option>
                    </select>
                </div>
                <div class="toggle-row" style="margin-top:22px;">
                    <span>Enabled</span>
                    <label class="switch"><input type="checkbox" id="ed_enabled" ${ed?.is_enabled !== 0 ? 'checked' : ''}><span class="slider"></span></label>
                </div>
                <div class="col-span-2 modal-footer">
                    <button type="button" class="btn btn-ghost" onclick="document.getElementById('modalCloseBtn').click()">Cancel</button>
                    <button type="submit" class="btn btn-primary">${ed ? 'Update Education' : 'Add Education'}</button>
                </div>
            </form>
        `);
        bindMediaInputs($('modalBody'));
        $('eduModalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const payload = {
                    institution: $('ed_inst').value.trim(),
                    degree: $('ed_deg').value.trim(),
                    specialization: $('ed_spec').value.trim(),
                    start_year: $('ed_sy').value.trim(),
                    end_year: $('ed_ey').value.trim(),
                    institution_logo: $('ed_logo').value.trim(),
                    description: $('ed_desc').value.trim(),
                    status: $('ed_status').value,
                    is_enabled: $('ed_enabled').checked ? 1 : 0,
                    timeline_order: ed?.timeline_order ?? 3
                };
                if (ed) await apiFetch(`/api/admin/education/${ed.id}`, { method: 'PUT', body: payload });
                else await apiFetch('/api/admin/education', { method: 'POST', body: payload });
                closeModal();
                await refreshOverviewAndStatus();
                renderSection();
                toast(ed ? 'Education updated' : 'Education added');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderCertifications() {
        const all = state.data.certifications || [];
        const filter = state.filters.certsType;
        const filtered = all.filter((c) => filter === 'all' || c.entry_type === filter);

        contentArea.innerHTML = `
            ${renderSectionMetaCard('achievements_meta', 'Achievements & Certifications Timeline')}
            <div class="card">
                <div class="toolbar">
                    <div class="toolbar-filters">
                        <select id="certFilter">
                            <option value="all" ${filter === 'all' ? 'selected' : ''}>All Items</option>
                            <option value="certification" ${filter === 'certification' ? 'selected' : ''}>Certifications Only</option>
                            <option value="achievement" ${filter === 'achievement' ? 'selected' : ''}>Achievements Only</option>
                        </select>
                    </div>
                    <button class="btn btn-primary btn-sm" id="addCertBtn"><i class="fa-solid fa-plus"></i> Add Cert / Achievement</button>
                </div>
                <div class="item-list">
                    ${filtered.map((item) => {
                        const idx = all.findIndex((x) => x.id === item.id);
                        return `
                        <div class="item-row ${item.is_enabled ? '' : 'disabled'}">
                            <div class="item-main">
                                <div class="item-icon"><i class="${esc(item.icon_class)}"></i></div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(item.title)}</span>
                                        <span class="badge badge-accent">${esc(item.entry_type)}</span>
                                        ${item.issuer ? `<span class="badge">${esc(item.issuer)}</span>` : ''}
                                        ${item.status === 'draft' ? '<span class="badge badge-amber">Draft</span>' : ''}
                                    </div>
                                    <div class="item-sub">${esc(item.description)}</div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-up="${idx}" ${idx === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                                <button class="icon-btn" data-dn="${idx}" ${idx === all.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                                <button class="icon-btn" data-toggle="${item.id}"><i class="fa-solid ${item.is_enabled ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                                <button class="icon-btn" data-edit="${item.id}"><i class="fa-solid fa-pen"></i></button>
                                <button class="icon-btn danger" data-del="${item.id}" data-label="${esc(item.title)}"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>`;
                    }).join('') || '<p class="empty-state">No certifications or achievements yet.</p>'}
                </div>
            </div>
        `;

        bindSectionMetaForm('achievements_meta');
        $('certFilter').onchange = (e) => { state.filters.certsType = e.target.value; renderCertifications(); };
        $('addCertBtn').onclick = () => openCertModal(null);
        contentArea.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => reorderItem('certifications', all, Number(b.dataset.up), -1)));
        contentArea.querySelectorAll('[data-dn]').forEach((b) => (b.onclick = () => reorderItem('certifications', all, Number(b.dataset.dn), 1)));
        contentArea.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => toggleItem('certifications', Number(b.dataset.toggle))));
        contentArea.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openCertModal(all.find((x) => x.id === Number(b.dataset.edit)))));
        contentArea.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteItem('certifications', Number(b.dataset.del), b.dataset.label)));
    }

    function openCertModal(item) {
        openModal(item ? 'Edit Certification / Achievement' : 'Add Certification / Achievement', `
            <form id="certModalForm" class="form-grid">
                <div class="field">
                    <label for="c_type">Type</label>
                    <select id="c_type">
                        <option value="certification" ${(item?.entry_type || 'certification') === 'certification' ? 'selected' : ''}>Certification</option>
                        <option value="achievement" ${item?.entry_type === 'achievement' ? 'selected' : ''}>Achievement / Award</option>
                    </select>
                </div>
                <div class="field">
                    <label for="c_badge">Timeline Badge</label>
                    <input type="text" id="c_badge" value="${esc(item?.badge_label || 'Certifications')}">
                </div>
                <div class="col-span-2 field">
                    <label for="c_title">Title</label>
                    <input type="text" id="c_title" value="${esc(item?.title || '')}" required>
                </div>
                <div class="field">
                    <label for="c_issuer">Issuing Organization</label>
                    <input type="text" id="c_issuer" value="${esc(item?.issuer || '')}">
                </div>
                <div class="field">
                    <label for="c_date">Issue Date</label>
                    <input type="text" id="c_date" value="${esc(item?.issue_date || '')}" placeholder="e.g. Aug 2025">
                </div>
                <div class="field">
                    <label for="c_cred_id">Credential ID</label>
                    <input type="text" id="c_cred_id" value="${esc(item?.credential_id || '')}">
                </div>
                <div class="field">
                    <label for="c_cred_url">Credential URL</label>
                    <input type="url" id="c_cred_url" value="${esc(item?.credential_url || '')}" placeholder="https://...">
                </div>
                <div class="field">
                    <label for="c_cta">Button Text</label>
                    <input type="text" id="c_cta" value="${esc(item?.cta_label || 'View Certificate')}">
                </div>
                <div class="field">
                    <label for="c_icon">Icon Class</label>
                    <input type="text" id="c_icon" value="${esc(item?.icon_class || 'fa-solid fa-certificate')}">
                </div>
                <div class="col-span-2">
                    ${renderMediaFieldHtml('c_file', 'Certificate Image or PDF', item?.certificate_file || '', 'certificate', 'image/*,.pdf,application/pdf')}
                </div>
                <div class="col-span-2 field">
                    <label for="c_desc">Description</label>
                    <textarea id="c_desc">${esc(item?.description || '')}</textarea>
                </div>
                <div class="field">
                    <label for="c_status">Status</label>
                    <select id="c_status">
                        <option value="published" ${(item?.status || 'published') === 'published' ? 'selected' : ''}>Published</option>
                        <option value="draft" ${item?.status === 'draft' ? 'selected' : ''}>Draft</option>
                    </select>
                </div>
                <div class="toggle-row" style="margin-top:22px;">
                    <span>Enabled</span>
                    <label class="switch"><input type="checkbox" id="c_enabled" ${item?.is_enabled !== 0 ? 'checked' : ''}><span class="slider"></span></label>
                </div>
                <div class="col-span-2 modal-footer">
                    <button type="button" class="btn btn-ghost" onclick="document.getElementById('modalCloseBtn').click()">Cancel</button>
                    <button type="submit" class="btn btn-primary">${item ? 'Update Item' : 'Add Item'}</button>
                </div>
            </form>
        `);
        bindMediaInputs($('modalBody'));
        $('certModalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const payload = {
                    entry_type: $('c_type').value,
                    badge_label: $('c_badge').value.trim(),
                    title: $('c_title').value.trim(),
                    issuer: $('c_issuer').value.trim(),
                    issue_date: $('c_date').value.trim(),
                    credential_id: $('c_cred_id').value.trim(),
                    credential_url: $('c_cred_url').value.trim(),
                    cta_label: $('c_cta').value.trim(),
                    icon_class: $('c_icon').value.trim(),
                    certificate_file: $('c_file').value.trim(),
                    description: $('c_desc').value.trim(),
                    status: $('c_status').value,
                    is_enabled: $('c_enabled').checked ? 1 : 0,
                    timeline_order: item?.timeline_order ?? ($('c_type').value === 'achievement' ? 2 : 4)
                };
                if (item) await apiFetch(`/api/admin/certifications/${item.id}`, { method: 'PUT', body: payload });
                else await apiFetch('/api/admin/certifications', { method: 'POST', body: payload });
                closeModal();
                await refreshOverviewAndStatus();
                renderSection();
                toast(item ? 'Updated item' : 'Added item');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderCustomSections() {
        const all = state.data.customSections || [];
        contentArea.innerHTML = `
            <div class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Custom Portfolio Sections</h2>
                        <p class="card-desc">Add Services, Testimonials, Blogs, Statistics, or custom blocks to your portfolio</p>
                    </div>
                    <button class="btn btn-primary btn-sm" id="addCustomBtn"><i class="fa-solid fa-plus"></i> Add Custom Section</button>
                </div>
                <div class="item-list">
                    ${all.map((sec, idx) => `
                        <div class="item-row ${sec.is_enabled ? '' : 'disabled'}">
                            <div class="item-main">
                                <div class="item-icon"><i class="fa-solid fa-cubes"></i></div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(sec.title)}</span>
                                        <span class="badge badge-accent">${esc(sec.layout_type)}</span>
                                        <span class="badge">${(sec.items || []).length} items</span>
                                    </div>
                                    <div class="item-sub">#${esc(sec.slug)} · ${esc(sec.subtitle)}</div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-up="${idx}" ${idx === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                                <button class="icon-btn" data-dn="${idx}" ${idx === all.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                                <button class="icon-btn" data-toggle="${sec.id}"><i class="fa-solid ${sec.is_enabled ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                                <button class="icon-btn" data-edit="${sec.id}"><i class="fa-solid fa-pen"></i></button>
                                <button class="icon-btn danger" data-del="${sec.id}" data-label="${esc(sec.title)}"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>
                    `).join('') || '<p class="empty-state">No custom sections created yet. Click "Add Custom Section" to create Services, Testimonials, Blogs, or Stats.</p>'}
                </div>
            </div>
        `;
        $('addCustomBtn').onclick = () => openCustomModal(null);
        contentArea.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => reorderItem('custom-sections', all, Number(b.dataset.up), -1)));
        contentArea.querySelectorAll('[data-dn]').forEach((b) => (b.onclick = () => reorderItem('custom-sections', all, Number(b.dataset.dn), 1)));
        contentArea.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => toggleItem('custom-sections', Number(b.dataset.toggle))));
        contentArea.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openCustomModal(all.find((x) => x.id === Number(b.dataset.edit)))));
        contentArea.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteItem('custom-sections', Number(b.dataset.del), b.dataset.label)));
    }

    function openCustomModal(sec) {
        const items = sec?.items || [];
        openModal(sec ? 'Edit Custom Section' : 'Add Custom Section', `
            <form id="customModalForm" class="form-grid">
                <div class="field">
                    <label for="cs_title">Section Title</label>
                    <input type="text" id="cs_title" value="${esc(sec?.title || '')}" placeholder="e.g. Services or Testimonials" required>
                </div>
                <div class="field">
                    <label for="cs_slug">Anchor Slug (URL #id)</label>
                    <input type="text" id="cs_slug" value="${esc(sec?.slug || '')}" placeholder="services">
                </div>
                <div class="field">
                    <label for="cs_label">Eyebrow Label</label>
                    <input type="text" id="cs_label" value="${esc(sec?.section_label || '')}" placeholder="What I Offer">
                </div>
                <div class="field">
                    <label for="cs_layout">Layout Style</label>
                    <select id="cs_layout">
                        <option value="cards" ${(sec?.layout_type || 'cards') === 'cards' ? 'selected' : ''}>Cards (Services / Blogs)</option>
                        <option value="testimonials" ${sec?.layout_type === 'testimonials' ? 'selected' : ''}>Testimonials</option>
                        <option value="stats" ${sec?.layout_type === 'stats' ? 'selected' : ''}>Statistics Grid</option>
                        <option value="list" ${sec?.layout_type === 'list' ? 'selected' : ''}>List View</option>
                    </select>
                </div>
                <div class="col-span-2 field">
                    <label for="cs_sub">Subtitle</label>
                    <input type="text" id="cs_sub" value="${esc(sec?.subtitle || '')}">
                </div>
                <div class="col-span-2 field">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                        <label>Section Items</label>
                        <button type="button" class="btn btn-outline btn-xs" id="addCsItemBtn"><i class="fa-solid fa-plus"></i> Add Item</button>
                    </div>
                    <div class="repeater-list" id="csItemList">
                        ${items.map((it) => renderCsItemRow(it)).join('')}
                    </div>
                </div>
                <div class="col-span-2 modal-footer">
                    <button type="button" class="btn btn-ghost" onclick="document.getElementById('modalCloseBtn').click()">Cancel</button>
                    <button type="submit" class="btn btn-primary">${sec ? 'Save Section' : 'Create Section'}</button>
                </div>
            </form>
        `);

        function renderCsItemRow(it = {}) {
            return `
                <div class="card" style="padding:12px;margin-bottom:0;">
                    <div class="form-grid">
                        <input type="text" class="csi-title" value="${esc(it.title || '')}" placeholder="Title / Name / Stat Value">
                        <input type="text" class="csi-sub" value="${esc(it.subtitle || '')}" placeholder="Subtitle / Role / Label">
                        <input type="text" class="csi-icon" value="${esc(it.icon || 'fa-solid fa-star')}" placeholder="fa-solid fa-star">
                        <input type="text" class="csi-link" value="${esc(it.link || '')}" placeholder="Optional URL">
                        <textarea class="col-span-2 csi-desc" style="min-height:64px;" placeholder="Description / Quote">${esc(it.description || '')}</textarea>
                    </div>
                    <div style="margin-top:8px;text-align:right;">
                        <button type="button" class="btn btn-danger-soft btn-xs remove-cs-item">Remove Item</button>
                    </div>
                </div>
            `;
        }

        const bindCsRemovers = () => {
            $('csItemList').querySelectorAll('.remove-cs-item').forEach((b) => {
                b.onclick = () => b.closest('.card').remove();
            });
        };
        bindCsRemovers();
        $('addCsItemBtn').onclick = () => {
            $('csItemList').insertAdjacentHTML('beforeend', renderCsItemRow());
            bindCsRemovers();
        };

        $('customModalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const collected = [...$('csItemList').children].map((row) => ({
                    title: row.querySelector('.csi-title').value.trim(),
                    subtitle: row.querySelector('.csi-sub').value.trim(),
                    icon: row.querySelector('.csi-icon').value.trim() || 'fa-solid fa-star',
                    link: row.querySelector('.csi-link').value.trim(),
                    description: row.querySelector('.csi-desc').value.trim()
                })).filter((x) => x.title);

                const payload = {
                    title: $('cs_title').value.trim(),
                    slug: $('cs_slug').value.trim() || $('cs_title').value.trim(),
                    section_label: $('cs_label').value.trim(),
                    layout_type: $('cs_layout').value,
                    subtitle: $('cs_sub').value.trim(),
                    items: collected,
                    is_enabled: sec?.is_enabled ?? 1
                };
                if (sec) await apiFetch(`/api/admin/custom-sections/${sec.id}`, { method: 'PUT', body: payload });
                else await apiFetch('/api/admin/custom-sections', { method: 'POST', body: payload });
                closeModal();
                await refreshOverviewAndStatus();
                renderSection();
                toast(sec ? 'Custom section updated' : 'Custom section created');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderContact() {
        const c = state.data.settings.contact || {};
        const socials = state.data.socials || [];
        const msgs = state.data.messages || [];

        contentArea.innerHTML = `
            <form id="contactFormSettings" data-dirty-watch class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Contact Section & Form Settings</h2>
                        <p class="card-desc">Location, email/phone display, Web3Forms key, and form options</p>
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm"><i class="fa-solid fa-floppy-disk"></i> Save Contact</button>
                </div>
                <div class="form-grid">
                    <div class="toggle-row">
                        <span><strong>Show Contact Section</strong></span>
                        <label class="switch"><input type="checkbox" id="ct_enabled" ${c.enabled !== false ? 'checked' : ''}><span class="slider"></span></label>
                    </div>
                    <div class="toggle-row">
                        <span><strong>Enable Contact Form</strong></span>
                        <label class="switch"><input type="checkbox" id="ct_form_enabled" ${c.form_enabled !== false ? 'checked' : ''}><span class="slider"></span></label>
                    </div>
                    <div class="field"><label>Section Label</label><input type="text" id="ct_label" value="${esc(c.section_label)}"></div>
                    <div class="field"><label>Section Title</label><input type="text" id="ct_title" value="${esc(c.section_title)}"></div>
                    <div class="col-span-2 field"><label>Section Subtitle</label><input type="text" id="ct_subtitle" value="${esc(c.section_subtitle)}"></div>
                    <div class="field"><label>Card Heading</label><input type="text" id="ct_heading" value="${esc(c.heading)}"></div>
                    <div class="field"><label>Location</label><input type="text" id="ct_location" value="${esc(c.location)}"></div>
                    <div class="field"><label>Current Role Label</label><input type="text" id="ct_role" value="${esc(c.current_role)}"></div>
                    <div class="field"><label>Submit Button Label</label><input type="text" id="ct_submit_lbl" value="${esc(c.form_submit_label || 'Send Message')}"></div>
                    <div class="field"><label>Public Email</label><input type="email" id="ct_email" value="${esc(c.email)}"></div>
                    <div class="field"><label>Public Phone</label><input type="text" id="ct_phone" value="${esc(c.phone)}"></div>
                    <div class="toggle-row"><span>Display Email on Portfolio</span><label class="switch"><input type="checkbox" id="ct_show_email" ${c.show_email ? 'checked' : ''}><span class="slider"></span></label></div>
                    <div class="toggle-row"><span>Display Phone on Portfolio</span><label class="switch"><input type="checkbox" id="ct_show_phone" ${c.show_phone ? 'checked' : ''}><span class="slider"></span></label></div>
                    <div class="field"><label>Web3Forms Access Key</label><input type="text" id="ct_w3f" value="${esc(c.web3forms_key)}"></div>
                    <div class="toggle-row" style="margin-top:22px;"><span>Store Submissions in Admin Inbox</span><label class="switch"><input type="checkbox" id="ct_store" ${c.store_submissions !== false ? 'checked' : ''}><span class="slider"></span></label></div>
                    <div class="col-span-2 field"><label>Card Description</label><textarea id="ct_desc">${esc(c.description)}</textarea></div>
                </div>
            </form>

            <div class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Social Media Links</h2>
                        <p class="card-desc">Displayed in Contact and/or Footer</p>
                    </div>
                    <button class="btn btn-primary btn-sm" id="addSocialBtn"><i class="fa-solid fa-plus"></i> Add Social Link</button>
                </div>
                <div class="item-list">
                    ${socials.map((s, idx) => `
                        <div class="item-row ${s.is_enabled ? '' : 'disabled'}">
                            <div class="item-main">
                                <div class="item-icon"><i class="${esc(s.icon_class)}"></i></div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(s.platform)}</span>
                                        ${s.show_in_contact ? '<span class="badge badge-accent">Contact</span>' : ''}
                                        ${s.show_in_footer ? '<span class="badge badge-green">Footer</span>' : ''}
                                    </div>
                                    <div class="item-sub">${esc(s.url)}</div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-up="${idx}" ${idx === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                                <button class="icon-btn" data-dn="${idx}" ${idx === socials.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                                <button class="icon-btn" data-toggle="${s.id}"><i class="fa-solid ${s.is_enabled ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                                <button class="icon-btn" data-edit="${s.id}"><i class="fa-solid fa-pen"></i></button>
                                <button class="icon-btn danger" data-del="${s.id}" data-label="${esc(s.platform)}"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>
                    `).join('') || '<p class="empty-state">No social links.</p>'}
                </div>
            </div>

            <div class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Contact Form Inbox</h2>
                        <p class="card-desc">Messages submitted through your portfolio contact form</p>
                    </div>
                </div>
                <div class="item-list">
                    ${msgs.map((m) => `
                        <div class="item-row">
                            <div class="item-main">
                                <div class="item-icon"><i class="fa-solid ${m.is_read ? 'fa-envelope-open' : 'fa-envelope'}"></i></div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(m.name)} (${esc(m.email)})</span>
                                        ${!m.is_read ? '<span class="badge badge-accent">Unread</span>' : ''}
                                        <span class="badge">${esc(fmtDate(m.created_at))}</span>
                                    </div>
                                    <div class="item-sub"><strong>${esc(m.subject || 'No subject')}</strong> — ${esc(m.message)}</div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-msg-read="${m.id}" data-next="${m.is_read ? 0 : 1}" title="Toggle read"><i class="fa-solid ${m.is_read ? 'fa-envelope' : 'fa-check'}"></i></button>
                                <button class="icon-btn danger" data-msg-del="${m.id}"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>
                    `).join('') || '<p class="empty-state">No visitor messages yet.</p>'}
                </div>
            </div>
        `;

        $('contactFormSettings').onsubmit = async (e) => {
            e.preventDefault();
            try {
                await saveSettingsKey('contact', {
                    enabled: $('ct_enabled').checked,
                    form_enabled: $('ct_form_enabled').checked,
                    section_label: $('ct_label').value.trim(),
                    section_title: $('ct_title').value.trim(),
                    section_subtitle: $('ct_subtitle').value.trim(),
                    heading: $('ct_heading').value.trim(),
                    location: $('ct_location').value.trim(),
                    current_role: $('ct_role').value.trim(),
                    form_submit_label: $('ct_submit_lbl').value.trim() || 'Send Message',
                    email: $('ct_email').value.trim(),
                    phone: $('ct_phone').value.trim(),
                    show_email: $('ct_show_email').checked,
                    show_phone: $('ct_show_phone').checked,
                    web3forms_key: $('ct_w3f').value.trim(),
                    store_submissions: $('ct_store').checked,
                    description: $('ct_desc').value.trim()
                });
            } catch (err) {
                toast(err.message, 'error');
            }
        };

        $('addSocialBtn').onclick = () => openSocialModal(null);
        contentArea.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => reorderItem('socials', socials, Number(b.dataset.up), -1)));
        contentArea.querySelectorAll('[data-dn]').forEach((b) => (b.onclick = () => reorderItem('socials', socials, Number(b.dataset.dn), 1)));
        contentArea.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => toggleItem('socials', Number(b.dataset.toggle))));
        contentArea.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openSocialModal(socials.find((x) => x.id === Number(b.dataset.edit)))));
        contentArea.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteItem('socials', Number(b.dataset.del), b.dataset.label)));

        contentArea.querySelectorAll('[data-msg-read]').forEach((b) => {
            b.onclick = async () => {
                await apiFetch(`/api/admin/messages/${b.dataset.msgRead}/read`, {
                    method: 'PATCH',
                    body: { is_read: Number(b.dataset.next) }
                });
                await refreshOverviewAndStatus();
                renderSection();
            };
        });
        contentArea.querySelectorAll('[data-msg-del]').forEach((b) => {
            b.onclick = async () => {
                const ok = await confirmAction('Delete Message', 'Delete this contact message permanently?');
                if (!ok) return;
                await apiFetch(`/api/admin/messages/${b.dataset.msgDel}`, { method: 'DELETE' });
                await refreshOverviewAndStatus();
                renderSection();
                toast('Message deleted');
            };
        });
    }

    function openSocialModal(soc) {
        openModal(soc ? 'Edit Social Link' : 'Add Social Link', `
            <form id="socModalForm" class="form-grid">
                <div class="field">
                    <label for="sc_plat">Platform Name</label>
                    <input type="text" id="sc_plat" value="${esc(soc?.platform || '')}" placeholder="LinkedIn" required>
                </div>
                <div class="field">
                    <label for="sc_icon">Font Awesome Icon</label>
                    <input type="text" id="sc_icon" value="${esc(soc?.icon_class || 'fa-brands fa-linkedin-in')}" required>
                </div>
                <div class="col-span-2 field">
                    <label for="sc_url">Profile URL</label>
                    <input type="url" id="sc_url" value="${esc(soc?.url || '')}" required>
                </div>
                <div class="toggle-row">
                    <span>Show in Contact</span>
                    <label class="switch"><input type="checkbox" id="sc_contact" ${soc?.show_in_contact !== 0 ? 'checked' : ''}><span class="slider"></span></label>
                </div>
                <div class="toggle-row">
                    <span>Show in Footer</span>
                    <label class="switch"><input type="checkbox" id="sc_footer" ${soc?.show_in_footer ? 'checked' : ''}><span class="slider"></span></label>
                </div>
                <div class="col-span-2 modal-footer">
                    <button type="button" class="btn btn-ghost" onclick="document.getElementById('modalCloseBtn').click()">Cancel</button>
                    <button type="submit" class="btn btn-primary">${soc ? 'Update Link' : 'Add Link'}</button>
                </div>
            </form>
        `);
        $('socModalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const payload = {
                    platform: $('sc_plat').value.trim(),
                    icon_class: $('sc_icon').value.trim(),
                    url: $('sc_url').value.trim(),
                    show_in_contact: $('sc_contact').checked ? 1 : 0,
                    show_in_footer: $('sc_footer').checked ? 1 : 0,
                    is_enabled: soc?.is_enabled ?? 1
                };
                if (soc) await apiFetch(`/api/admin/socials/${soc.id}`, { method: 'PUT', body: payload });
                else await apiFetch('/api/admin/socials', { method: 'POST', body: payload });
                closeModal();
                await refreshOverviewAndStatus();
                renderSection();
                toast(soc ? 'Social link updated' : 'Social link added');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderNavigation() {
        const f = state.data.settings.footer || {};
        const navs = state.data.navigation || [];

        contentArea.innerHTML = `
            <form id="footerForm" data-dirty-watch class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Brand Logo & Footer Settings</h2>
                        <p class="card-desc">Navbar logo, brand initials, footer text, copyright, and visibility</p>
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm"><i class="fa-solid fa-floppy-disk"></i> Save Footer & Brand</button>
                </div>
                <div class="form-grid">
                    <div class="toggle-row">
                        <span><strong>Show Footer</strong></span>
                        <label class="switch"><input type="checkbox" id="ft_enabled" ${f.enabled !== false ? 'checked' : ''}><span class="slider"></span></label>
                    </div>
                    <div class="toggle-row">
                        <span><strong>Show Footer Links</strong></span>
                        <label class="switch"><input type="checkbox" id="ft_links" ${f.show_links !== false ? 'checked' : ''}><span class="slider"></span></label>
                    </div>
                    <div class="toggle-row">
                        <span><strong>Show Footer Socials</strong></span>
                        <label class="switch"><input type="checkbox" id="ft_socials" ${f.show_socials ? 'checked' : ''}><span class="slider"></span></label>
                    </div>
                    <div class="field">
                        <label for="ft_brand">Navbar Brand Text</label>
                        <input type="text" id="ft_brand" value="${esc(f.brand_text || 'AM')}">
                    </div>
                    <div class="col-span-2">
                        ${renderMediaFieldHtml('ft_logo', 'Website Logo Image', f.logo_url || 'logo.jpg', 'logo', 'image/*')}
                    </div>
                    <div class="col-span-2 field">
                        <label for="ft_copy">Copyright Text</label>
                        <input type="text" id="ft_copy" value="${esc(f.copyright_text || '')}">
                    </div>
                    <div class="col-span-2 field">
                        <label for="ft_desc">Footer Description (Optional)</label>
                        <textarea id="ft_desc">${esc(f.description || '')}</textarea>
                    </div>
                </div>
            </form>

            <div class="card">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Navigation Links</h2>
                        <p class="card-desc">Add, edit, delete, and reorder navbar & footer links</p>
                    </div>
                    <button class="btn btn-primary btn-sm" id="addNavBtn"><i class="fa-solid fa-plus"></i> Add Nav Link</button>
                </div>
                <div class="item-list">
                    ${navs.map((nv, idx) => `
                        <div class="item-row ${nv.is_enabled ? '' : 'disabled'}">
                            <div class="item-main">
                                <div class="item-icon"><i class="fa-solid fa-link"></i></div>
                                <div class="item-text">
                                    <div class="item-title-line">
                                        <span class="item-title">${esc(nv.label)}</span>
                                        <span class="badge badge-accent">${esc(nv.location)}</span>
                                    </div>
                                    <div class="item-sub">${esc(nv.href)}</div>
                                </div>
                            </div>
                            <div class="item-actions">
                                <button class="icon-btn" data-up="${idx}" ${idx === 0 ? 'disabled' : ''}><i class="fa-solid fa-arrow-up"></i></button>
                                <button class="icon-btn" data-dn="${idx}" ${idx === navs.length - 1 ? 'disabled' : ''}><i class="fa-solid fa-arrow-down"></i></button>
                                <button class="icon-btn" data-toggle="${nv.id}"><i class="fa-solid ${nv.is_enabled ? 'fa-eye' : 'fa-eye-slash'}"></i></button>
                                <button class="icon-btn" data-edit="${nv.id}"><i class="fa-solid fa-pen"></i></button>
                                <button class="icon-btn danger" data-del="${nv.id}" data-label="${esc(nv.label)}"><i class="fa-solid fa-trash"></i></button>
                            </div>
                        </div>
                    `).join('') || '<p class="empty-state">No navigation links.</p>'}
                </div>
            </div>
        `;

        $('footerForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                await saveSettingsKey('footer', {
                    enabled: $('ft_enabled').checked,
                    show_links: $('ft_links').checked,
                    show_socials: $('ft_socials').checked,
                    brand_text: $('ft_brand').value.trim(),
                    logo_url: $('ft_logo').value.trim(),
                    copyright_text: $('ft_copy').value.trim(),
                    description: $('ft_desc').value.trim()
                });
            } catch (err) {
                toast(err.message, 'error');
            }
        };

        $('addNavBtn').onclick = () => openNavModal(null);
        contentArea.querySelectorAll('[data-up]').forEach((b) => (b.onclick = () => reorderItem('navigation', navs, Number(b.dataset.up), -1)));
        contentArea.querySelectorAll('[data-dn]').forEach((b) => (b.onclick = () => reorderItem('navigation', navs, Number(b.dataset.dn), 1)));
        contentArea.querySelectorAll('[data-toggle]').forEach((b) => (b.onclick = () => toggleItem('navigation', Number(b.dataset.toggle))));
        contentArea.querySelectorAll('[data-edit]').forEach((b) => (b.onclick = () => openNavModal(navs.find((x) => x.id === Number(b.dataset.edit)))));
        contentArea.querySelectorAll('[data-del]').forEach((b) => (b.onclick = () => deleteItem('navigation', Number(b.dataset.del), b.dataset.label)));
    }

    function openNavModal(nv) {
        openModal(nv ? 'Edit Navigation Link' : 'Add Navigation Link', `
            <form id="navModalForm" class="form-grid">
                <div class="field">
                    <label for="nv_lbl">Label</label>
                    <input type="text" id="nv_lbl" value="${esc(nv?.label || '')}" required>
                </div>
                <div class="field">
                    <label for="nv_href">Target URL / Anchor</label>
                    <input type="text" id="nv_href" value="${esc(nv?.href || '')}" placeholder="#about or https://..." required>
                </div>
                <div class="field">
                    <label for="nv_loc">Display In</label>
                    <select id="nv_loc">
                        <option value="both" ${(nv?.location || 'both') === 'both' ? 'selected' : ''}>Navbar & Footer</option>
                        <option value="navbar" ${nv?.location === 'navbar' ? 'selected' : ''}>Navbar Only</option>
                        <option value="footer" ${nv?.location === 'footer' ? 'selected' : ''}>Footer Only</option>
                    </select>
                </div>
                <div class="field">
                    <label for="nv_target">Open Behavior</label>
                    <select id="nv_target">
                        <option value="_self" ${(nv?.target || '_self') === '_self' ? 'selected' : ''}>Same Tab</option>
                        <option value="_blank" ${nv?.target === '_blank' ? 'selected' : ''}>New Tab</option>
                    </select>
                </div>
                <div class="col-span-2 modal-footer">
                    <button type="button" class="btn btn-ghost" onclick="document.getElementById('modalCloseBtn').click()">Cancel</button>
                    <button type="submit" class="btn btn-primary">${nv ? 'Update Link' : 'Add Link'}</button>
                </div>
            </form>
        `);
        $('navModalForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const payload = {
                    label: $('nv_lbl').value.trim(),
                    href: $('nv_href').value.trim(),
                    location: $('nv_loc').value,
                    target: $('nv_target').value,
                    is_enabled: nv?.is_enabled ?? 1
                };
                if (nv) await apiFetch(`/api/admin/navigation/${nv.id}`, { method: 'PUT', body: payload });
                else await apiFetch('/api/admin/navigation', { method: 'POST', body: payload });
                closeModal();
                await refreshOverviewAndStatus();
                renderSection();
                toast(nv ? 'Nav link updated' : 'Nav link added');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    function renderMediaLibrary() {
        const all = state.data.media || [];
        const cat = state.filters.mediaCategory;
        const filtered = all.filter((m) => cat === 'all' || m.category === cat);

        contentArea.innerHTML = `
            <div class="card">
                <div class="toolbar">
                    <div class="toolbar-filters">
                        <select id="mediaCatFilter">
                            <option value="all" ${cat === 'all' ? 'selected' : ''}>All Categories</option>
                            <option value="profile" ${cat === 'profile' ? 'selected' : ''}>Profile Photos</option>
                            <option value="project" ${cat === 'project' ? 'selected' : ''}>Project Thumbnails</option>
                            <option value="logo" ${cat === 'logo' ? 'selected' : ''}>Logos</option>
                            <option value="certificate" ${cat === 'certificate' ? 'selected' : ''}>Certificates</option>
                            <option value="resume" ${cat === 'resume' ? 'selected' : ''}>Resumes (PDF)</option>
                            <option value="general" ${cat === 'general' ? 'selected' : ''}>General</option>
                        </select>
                        <select id="uploadCategory">
                            <option value="general">Upload as: General</option>
                            <option value="profile">Upload as: Profile</option>
                            <option value="project">Upload as: Project</option>
                            <option value="logo">Upload as: Logo</option>
                            <option value="certificate">Upload as: Certificate</option>
                            <option value="resume">Upload as: Resume</option>
                        </select>
                    </div>
                    <button class="btn btn-primary btn-sm" id="uploadMediaBtn"><i class="fa-solid fa-cloud-arrow-up"></i> Upload Image / PDF</button>
                </div>

                <div class="media-grid">
                    ${filtered.map((m) => {
                        const isPdf = m.mime_type === 'application/pdf';
                        const src = resolveAssetUrl(m.url);
                        return `
                        <div class="media-card">
                            <div class="media-thumb">
                                ${isPdf ? '<i class="fa-solid fa-file-pdf media-pdf-icon"></i>' : `<img src="${esc(src)}" alt="${esc(m.original_name)}">`}
                            </div>
                            <div class="media-meta">
                                <div class="media-name" title="${esc(m.original_name)}">${esc(m.original_name)}</div>
                                <div class="media-sub">${esc(m.category)} · ${fmtBytes(m.size_bytes)} ${m.is_builtin ? '· Starter' : ''}</div>
                            </div>
                            <div class="media-actions">
                                <button class="icon-btn" data-copy="${esc(m.url)}" title="Copy URL"><i class="fa-regular fa-copy"></i></button>
                                <button class="icon-btn" data-replace="${m.id}" title="Replace file"><i class="fa-solid fa-arrows-rotate"></i></button>
                                <a class="icon-btn" href="${esc(src)}" target="_blank" title="Open preview"><i class="fa-solid fa-up-right-from-square"></i></a>
                                ${!m.is_builtin ? `<button class="icon-btn danger" data-del-media="${m.id}" data-name="${esc(m.original_name)}" title="Delete"><i class="fa-solid fa-trash"></i></button>` : ''}
                            </div>
                        </div>`;
                    }).join('') || '<p class="empty-state">No media files in this category.</p>'}
                </div>
            </div>
        `;

        $('mediaCatFilter').onchange = (e) => { state.filters.mediaCategory = e.target.value; renderMediaLibrary(); };

        $('uploadMediaBtn').onclick = () => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*,.pdf,application/pdf';
            input.onchange = async () => {
                if (!input.files[0]) return;
                const fd = new FormData();
                fd.append('file', input.files[0]);
                fd.append('category', $('uploadCategory').value);
                try {
                    await apiFetch('/api/admin/media/upload', { method: 'POST', body: fd });
                    await refreshOverviewAndStatus();
                    renderMediaLibrary();
                    toast('File uploaded');
                } catch (err) {
                    toast(err.message, 'error');
                }
            };
            input.click();
        };

        contentArea.querySelectorAll('[data-copy]').forEach((b) => {
            b.onclick = async () => {
                try {
                    await navigator.clipboard.writeText(b.dataset.copy);
                    toast(`Copied URL: ${b.dataset.copy}`);
                } catch {
                    toast(b.dataset.copy);
                }
            };
        });

        contentArea.querySelectorAll('[data-replace]').forEach((b) => {
            b.onclick = () => {
                const input = document.createElement('input');
                input.type = 'file';
                input.accept = 'image/*,.pdf,application/pdf';
                input.onchange = async () => {
                    if (!input.files[0]) return;
                    const fd = new FormData();
                    fd.append('file', input.files[0]);
                    try {
                        await apiFetch(`/api/admin/media/${b.dataset.replace}/replace`, { method: 'POST', body: fd });
                        await refreshOverviewAndStatus();
                        renderMediaLibrary();
                        toast('File replaced and references synced');
                    } catch (err) {
                        toast(err.message, 'error');
                    }
                };
                input.click();
            };
        });

        contentArea.querySelectorAll('[data-del-media]').forEach((b) => {
            b.onclick = async () => {
                const ok = await confirmAction('Delete Media File', `Delete "${b.dataset.name}" from storage?`);
                if (!ok) return;
                try {
                    await apiFetch(`/api/admin/media/${b.dataset.delMedia}`, { method: 'DELETE' });
                    await refreshOverviewAndStatus();
                    renderMediaLibrary();
                    toast('Media file deleted');
                } catch (err) {
                    toast(err.message, 'error');
                }
            };
        });
    }

    function renderSecurity() {
        const u = state.user || {};
        contentArea.innerHTML = `
            <form id="securityForm" data-dirty-watch class="card" style="max-width:720px;">
                <div class="card-header">
                    <div>
                        <h2 class="card-title">Administrator Account & Password</h2>
                        <p class="card-desc">Update login email, username, or change your password</p>
                    </div>
                    <button type="submit" class="btn btn-primary btn-sm"><i class="fa-solid fa-shield-halved"></i> Save Security</button>
                </div>
                <div class="form-grid">
                    <div class="field">
                        <label for="sec_name">Display Name</label>
                        <input type="text" id="sec_name" value="${esc(u.display_name || '')}" required>
                    </div>
                    <div class="field">
                        <label for="sec_user">Username</label>
                        <input type="text" id="sec_user" value="${esc(u.username || '')}" required>
                    </div>
                    <div class="col-span-2 field">
                        <label for="sec_email">Admin Email</label>
                        <input type="email" id="sec_email" value="${esc(u.email || '')}" required>
                    </div>
                    <div class="field">
                        <label for="sec_cur_pw">Current Password (only needed to change password)</label>
                        <input type="password" id="sec_cur_pw" autocomplete="current-password">
                    </div>
                    <div class="field">
                        <label for="sec_new_pw">New Password (min 8 chars)</label>
                        <input type="password" id="sec_new_pw" minlength="8" autocomplete="new-password">
                    </div>
                </div>
            </form>
        `;

        $('securityForm').onsubmit = async (e) => {
            e.preventDefault();
            try {
                const res = await apiFetch('/api/auth/account', {
                    method: 'PUT',
                    body: {
                        display_name: $('sec_name').value.trim(),
                        username: $('sec_user').value.trim(),
                        email: $('sec_email').value.trim(),
                        current_password: $('sec_cur_pw').value,
                        new_password: $('sec_new_pw').value
                    }
                });
                state.user = res.user;
                setUnsaved(false);
                $('sec_cur_pw').value = '';
                $('sec_new_pw').value = '';
                toast('Admin security settings updated');
            } catch (err) {
                toast(err.message, 'error');
            }
        };
    }

    // ===== Global Listeners & Init =====
    function closeMobileSidebar() {
        $('sidebar').classList.remove('open');
        $('sidebarBackdrop').classList.remove('visible');
    }

    $('openSidebarBtn').onclick = () => {
        $('sidebar').classList.add('open');
        $('sidebarBackdrop').classList.add('visible');
    };
    $('closeSidebarBtn').onclick = closeMobileSidebar;
    $('sidebarBackdrop').onclick = closeMobileSidebar;

    $('sidebarNav').querySelectorAll('.nav-item').forEach((btn) => {
        btn.onclick = () => navigateTo(btn.dataset.section);
    });

    $('modalCloseBtn').onclick = closeModal;
    $('modalOverlay').onclick = (e) => {
        if (e.target === $('modalOverlay')) closeModal();
    };
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            closeModal();
            $('previewOverlay').classList.add('hidden');
        }
    });

    // Theme toggle
    const savedTheme = localStorage.getItem('am_admin_theme') || 'dark';
    document.documentElement.setAttribute('data-theme', savedTheme);
    const updateThemeIcon = (theme) => {
        $('themeToggleBtn').innerHTML = theme === 'dark' ? '<i class="fa-solid fa-sun"></i>' : '<i class="fa-solid fa-moon"></i>';
    };
    updateThemeIcon(savedTheme);
    $('themeToggleBtn').onclick = () => {
        const cur = document.documentElement.getAttribute('data-theme');
        const next = cur === 'dark' ? 'light' : 'dark';
        document.documentElement.setAttribute('data-theme', next);
        localStorage.setItem('am_admin_theme', next);
        updateThemeIcon(next);
    };

    // Preview modal
    function openPreview() {
        $('previewIframe').src = `/?preview=1&t=${Date.now()}`;
        $('previewOverlay').classList.remove('hidden');
    }
    $('previewBtn').onclick = openPreview;
    $('previewCloseBtn').onclick = () => {
        $('previewOverlay').classList.add('hidden');
        $('previewIframe').src = 'about:blank';
    };
    document.querySelectorAll('[data-vp]').forEach((btn) => {
        btn.onclick = () => {
            document.querySelectorAll('[data-vp]').forEach((x) => x.classList.remove('active'));
            btn.classList.add('active');
            $('previewFrameWrap').classList.toggle('mobile', btn.dataset.vp === 'mobile');
        };
    });

    // Publish Changes
    async function publishNow() {
        const btn = $('publishBtn');
        btn.disabled = true;
        try {
            const res = await apiFetch('/api/admin/publish', { method: 'POST' });
            await refreshOverviewAndStatus();
            if (state.section === 'overview') renderOverview();
            toast(`Published live portfolio (v${res.version})!`);
        } catch (err) {
            toast(err.message, 'error');
        } finally {
            btn.disabled = false;
        }
    }
    $('publishBtn').onclick = publishNow;
    $('previewPublishBtn').onclick = async () => {
        await publishNow();
        $('previewOverlay').classList.add('hidden');
        $('previewIframe').src = 'about:blank';
    };

    // Logout
    $('logoutBtn').onclick = async () => {
        await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
        window.location.href = '/admin/login';
    };

    (async () => {
        try {
            await loadAllData();
            renderSection();
        } catch (err) {
            contentArea.innerHTML = `<div class="card"><p class="empty-state">${esc(err.message)}</p></div>`;
        }
    })();
})();
