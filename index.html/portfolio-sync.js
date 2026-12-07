(function () {
    let currentVersion = null;
    const isPreview = new URLSearchParams(window.location.search).get('preview') === '1';

    function esc(str) {
        return String(str ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#39;');
    }

    function assetUrl(url) {
        if (!url) return '';
        if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('/')) return url;
        return url;
    }

    function observeReveals(root = document) {
        if (typeof window.__observeReveal === 'function') {
            window.__observeReveal(root);
        } else {
            root.querySelectorAll('.reveal').forEach((el) => el.classList.add('visible'));
        }
    }

    function showPreviewBanner(dirty) {
        let banner = document.getElementById('cmsPreviewBanner');
        if (!banner) {
            banner = document.createElement('div');
            banner.id = 'cmsPreviewBanner';
            banner.className = 'cms-preview-banner';
            document.body.prepend(banner);
        }
        banner.innerHTML = `
            <span><i class="fa-regular fa-eye"></i> <strong>Admin Draft Preview</strong> — ${
                dirty ? 'Showing unpublished draft edits' : 'Synced with published version'
            }</span>
            <a href="/admin" style="color:#0a0e1a;font-weight:700;text-decoration:underline;">Back to Admin</a>
        `;
    }

    function applyPortfolioData(payload) {
        if (!payload || !payload.data) return;
        const { settings = {}, navigation = [], socials = [], heroStats = [], skills = [], projects = [], experiences = [], education = [], certificationsAchievements = [], customSections = [] } = payload.data;

        if (payload.preview) {
            showPreviewBanner(payload.dirty);
        }

        // 1. SEO
        if (settings.seo) {
            if (settings.seo.page_title) document.title = settings.seo.page_title;
            const metaDesc = document.querySelector('meta[name="description"]');
            if (metaDesc && settings.seo.meta_description) {
                metaDesc.setAttribute('content', settings.seo.meta_description);
            }
        }

        // 2. Navigation & Brand
        const footerCfg = settings.footer || {};
        const navLogoImg = document.querySelector('.nav-logo img');
        const navLogoText = document.querySelector('.nav-logo-text');
        if (navLogoImg && footerCfg.logo_url) navLogoImg.src = assetUrl(footerCfg.logo_url);
        if (navLogoText && footerCfg.brand_text !== undefined) navLogoText.textContent = footerCfg.brand_text;

        const navUl = document.getElementById('navLinks');
        if (navUl && Array.isArray(navigation)) {
            const topNavs = navigation.filter((n) => n.location === 'navbar' || n.location === 'both');
            navUl.innerHTML = topNavs
                .map(
                    (n) =>
                        `<li><a href="${esc(n.href)}"${n.target === '_blank' ? ' target="_blank" rel="noopener"' : ''}>${esc(n.label)}</a></li>`
                )
                .join('');
            navUl.querySelectorAll('a').forEach((link) => {
                link.addEventListener('click', () => navUl.classList.remove('open'));
            });
        }

        // 3. Hero Section
        const heroEl = document.getElementById('hero');
        const heroCfg = settings.hero || {};
        const personalCfg = settings.personal || {};
        if (heroEl) {
            heroEl.classList.toggle('cms-hidden', heroCfg.enabled === false);
            if (heroCfg.enabled !== false) {
                const badgeEl = heroEl.querySelector('.hero-badge');
                if (badgeEl) {
                    badgeEl.innerHTML = `<i class="${esc(heroCfg.badge_icon || 'fa-solid fa-circle')}"></i> ${esc(heroCfg.badge_text || '')}`;
                }
                const nameEl = heroEl.querySelector('.hero-name');
                if (nameEl) nameEl.textContent = heroCfg.heading || personalCfg.full_name || 'Akash Maurya';

                const titleP = heroEl.querySelector('.hero-title');
                if (titleP) {
                    const prefix = heroCfg.title_prefix ?? "I'm a ";
                    if (titleP.firstChild && titleP.firstChild.nodeType === Node.TEXT_NODE) {
                        titleP.firstChild.textContent = prefix;
                    }
                }
                if (Array.isArray(heroCfg.typed_titles) && heroCfg.typed_titles.length > 0) {
                    window.__setPortfolioTypedTitles?.(heroCfg.typed_titles);
                }

                const descEl = heroEl.querySelector('.hero-description');
                if (descEl) descEl.textContent = heroCfg.description || '';

                const ctaWrap = heroEl.querySelector('.hero-cta');
                if (ctaWrap) {
                    let ctas = '';
                    if (heroCfg.primary_cta_text) {
                        ctas += `<a href="${esc(heroCfg.primary_cta_link || '#contact')}" class="btn btn-primary"><i class="${esc(heroCfg.primary_cta_icon || 'fa-solid fa-paper-plane')}"></i> ${esc(heroCfg.primary_cta_text)}</a>`;
                    }
                    if (heroCfg.secondary_cta_text) {
                        ctas += `<a href="${esc(heroCfg.secondary_cta_link || '#projects')}" class="btn btn-outline"><i class="${esc(heroCfg.secondary_cta_icon || 'fa-solid fa-arrow-down')}"></i> ${esc(heroCfg.secondary_cta_text)}</a>`;
                    }
                    if (heroCfg.show_resume_cta && personalCfg.resume_url) {
                        ctas += `<a href="${esc(assetUrl(personalCfg.resume_url))}" target="_blank" rel="noopener" class="btn btn-outline"><i class="fa-solid fa-file-arrow-down"></i> ${esc(heroCfg.resume_cta_text || 'Download Resume')}</a>`;
                    }
                    ctaWrap.innerHTML = ctas;
                }

                const statsWrap = heroEl.querySelector('.hero-stats');
                if (statsWrap) {
                    statsWrap.innerHTML = heroStats
                        .map(
                            (st) => `
                            <div class="stat-item">
                                <div class="stat-number">${esc(st.value)}</div>
                                <div class="stat-label">${esc(st.label)}</div>
                            </div>`
                        )
                        .join('');
                }

                const ring = heroEl.querySelector('.hero-image-ring');
                const heroImgSrc = assetUrl(heroCfg.hero_image || personalCfg.profile_image || 'akash-profile.jpg');
                if (ring) {
                    const initials = esc(heroCfg.fallback_initials || 'AM');
                    ring.style.background = '';
                    ring.innerHTML = `<img src="${esc(heroImgSrc)}" alt="${esc(heroCfg.hero_image_alt || heroCfg.heading || 'Profile Photo')}" id="heroPhoto">`;
                    const img = ring.querySelector('#heroPhoto');
                    img.addEventListener('error', function () {
                        this.style.display = 'none';
                        this.parentElement.style.background = 'var(--accent-gradient)';
                        this.parentElement.innerHTML = `<div style="display:flex;align-items:center;justify-content:center;width:100%;height:100%;font-family:var(--font-heading);font-size:5rem;font-weight:800;color:white;">${initials}</div>`;
                    });
                }
            }
        }

        // 4. About Section
        const aboutEl = document.getElementById('about');
        const aboutCfg = settings.about || {};
        if (aboutEl) {
            aboutEl.classList.toggle('cms-hidden', aboutCfg.enabled === false);
            if (aboutCfg.enabled !== false) {
                const lbl = aboutEl.querySelector('.section-label');
                const ttl = aboutEl.querySelector('.section-title');
                const sub = aboutEl.querySelector('.section-subtitle');
                if (lbl) lbl.textContent = aboutCfg.section_label || 'Get to Know Me';
                if (ttl) ttl.textContent = aboutCfg.section_title || 'About Me';
                if (sub) sub.textContent = aboutCfg.section_subtitle || '';

                const aboutImg = aboutEl.querySelector('.about-image-card img');
                if (aboutImg) {
                    aboutImg.src = assetUrl(aboutCfg.profile_image || personalCfg.profile_image || 'akash-profile.jpg');
                    aboutImg.alt = personalCfg.full_name || 'Akash Maurya';
                }

                const aboutText = aboutEl.querySelector('.about-text');
                if (aboutText) {
                    const paras = (aboutCfg.paragraphs || []).map((p) => `<p>${esc(p)}</p>`).join('');
                    const highlights =
                        Array.isArray(aboutCfg.highlights) && aboutCfg.highlights.length
                            ? `<div class="about-highlights">${aboutCfg.highlights
                                  .map(
                                      (h) =>
                                          `<span class="about-highlight-chip"><i class="fa-solid fa-check"></i> <strong>${esc(h.title)}</strong>${h.description ? ` — ${esc(h.description)}` : ''}</span>`
                                  )
                                  .join('')}</div>`
                            : '';
                    const details = (aboutCfg.details || [])
                        .map(
                            (d) => `
                            <div class="detail-item">
                                <span class="detail-label">${esc(d.label)}</span>
                                <span class="detail-value">${esc(d.value)}</span>
                            </div>`
                        )
                        .join('');

                    aboutText.innerHTML = `
                        <h3>${esc(aboutCfg.heading || '')}</h3>
                        ${paras}
                        ${highlights}
                        <div class="about-details">${details}</div>
                    `;
                }
            }
        }

        // 5. Skills Section
        const skillsEl = document.getElementById('skills');
        const skillsMeta = settings.skills_meta || {};
        if (skillsEl) {
            skillsEl.classList.toggle('cms-hidden', skillsMeta.enabled === false);
            if (skillsMeta.enabled !== false) {
                const lbl = skillsEl.querySelector('.section-label');
                const ttl = skillsEl.querySelector('.section-title');
                const sub = skillsEl.querySelector('.section-subtitle');
                if (lbl) lbl.textContent = skillsMeta.section_label || 'What I Know';
                if (ttl) ttl.textContent = skillsMeta.section_title || 'Technical Skills';
                if (sub) sub.textContent = skillsMeta.section_subtitle || '';

                const grid = skillsEl.querySelector('.skills-grid');
                if (grid) {
                    const showBars = Boolean(skillsMeta.show_proficiency_bars);
                    grid.innerHTML = skills
                        .map((sk) => {
                            const bar =
                                showBars || sk.show_proficiency
                                    ? `<div class="skill-proficiency"><div class="skill-proficiency-bar" style="width:${Math.min(100, Math.max(0, Number(sk.proficiency || 0)))}%"></div></div>`
                                    : '';
                            return `
                                <div class="skill-card reveal visible">
                                    <div class="skill-icon"><i class="${esc(sk.icon_class || 'fa-solid fa-code')}"></i></div>
                                    <h4>${esc(sk.name)}</h4>
                                    <p>${esc(sk.description || '')}</p>
                                    ${bar}
                                </div>`;
                        })
                        .join('');
                }
            }
        }

        // 6. Projects Section
        const projectsEl = document.getElementById('projects');
        const projectsMeta = settings.projects_meta || {};
        if (projectsEl) {
            projectsEl.classList.toggle('cms-hidden', projectsMeta.enabled === false);
            if (projectsMeta.enabled !== false) {
                const lbl = projectsEl.querySelector('.section-label');
                const ttl = projectsEl.querySelector('.section-title');
                const sub = projectsEl.querySelector('.section-subtitle');
                if (lbl) lbl.textContent = projectsMeta.section_label || 'My Work';
                if (ttl) ttl.textContent = projectsMeta.section_title || 'Featured Projects';
                if (sub) sub.textContent = projectsMeta.section_subtitle || '';

                const grid = projectsEl.querySelector('.projects-grid');
                if (grid) {
                    grid.innerHTML = projects
                        .map((pr) => {
                            const hasImg = Boolean(pr.thumbnail_url);
                            const thumbBody = hasImg
                                ? `<img src="${esc(assetUrl(pr.thumbnail_url))}" alt="${esc(pr.title)}" class="project-thumb-img">`
                                : `<div style="display:flex;align-items:center;justify-content:center;height:100%;position:relative;z-index:1;">
                                        <i class="${esc(pr.thumb_icon || 'fa-solid fa-diagram-project')}" style="font-size:3rem;color:${esc(pr.thumb_icon_color || 'var(--accent)')};opacity:0.5;"></i>
                                   </div>`;
                            const techs = (pr.technologies || []).map((t) => `<span>${esc(t)}</span>`).join('');
                            let linksHtml = '';
                            if (pr.github_url || pr.live_url) {
                                linksHtml = `<div class="project-links">
                                    ${pr.github_url ? `<a href="${esc(pr.github_url)}" target="_blank" rel="noopener" class="project-link-btn"><i class="fa-brands fa-github"></i> Code</a>` : ''}
                                    ${pr.live_url ? `<a href="${esc(pr.live_url)}" target="_blank" rel="noopener" class="project-link-btn"><i class="fa-solid fa-arrow-up-right-from-square"></i> Live</a>` : ''}
                                </div>`;
                            }
                            return `
                                <div class="project-card reveal visible">
                                    <div class="project-thumb" style="background-image: ${esc(pr.thumb_gradient || 'linear-gradient(135deg, #0f172a 0%, #1e293b 50%, #0f172a 100%)')};">
                                        <span class="project-tag">${esc(pr.category)}</span>
                                        ${thumbBody}
                                    </div>
                                    <div class="project-info">
                                        <h3>${esc(pr.title)}</h3>
                                        <p>${esc(pr.description)}</p>
                                        <div class="project-tech">${techs}</div>
                                        ${linksHtml}
                                    </div>
                                </div>`;
                        })
                        .join('');
                }
            }
        }

        // 7. Experience, Education & Achievements / Certifications
        const expMeta = settings.experience_meta || {};
        const eduMeta = settings.education_meta || {};
        const achMeta = settings.achievements_meta || {};
        const expSeparate = expMeta.display_mode === 'separate';
        const eduSeparate = eduMeta.display_mode === 'separate';

        const renderExpItem = (ex) => {
            const dotContent = ex.company_logo
                ? `<img src="${esc(assetUrl(ex.company_logo))}" alt="${esc(ex.company)}">`
                : `<i class="${esc(ex.icon_class || 'fa-solid fa-building')}"></i>`;
            const dateMeta = [ex.duration_label || (ex.start_date ? `${ex.start_date}${ex.end_date ? ` – ${ex.end_date}` : ex.is_current ? ' – Present' : ''}` : ''), ex.location]
                .filter(Boolean)
                .join(' · ');
            const respHtml =
                Array.isArray(ex.responsibilities) && ex.responsibilities.length
                    ? `<ul class="achievement-bullets">${ex.responsibilities.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>`
                    : '';
            const titleText = ex.location && !ex.company.includes(ex.location.split(',')[0])
                ? `${ex.designation} — ${ex.company}, ${ex.location.split(',')[0]}`
                : `${ex.designation} — ${ex.company}`;
            return `
                <div class="achievement-item reveal visible">
                    <div class="achievement-dot">${dotContent}</div>
                    <div class="achievement-content">
                        <div class="achievement-date">${esc(ex.timeline_badge || 'Career')}${dateMeta && expSeparate ? ` · ${esc(dateMeta)}` : ''}</div>
                        <h3>${esc(titleText)}</h3>
                        <p>${esc(ex.description || '')}</p>
                        ${respHtml}
                    </div>
                </div>`;
        };

        const renderEduItem = (ed) => {
            const dotContent = ed.institution_logo
                ? `<img src="${esc(assetUrl(ed.institution_logo))}" alt="${esc(ed.institution)}">`
                : `<i class="${esc(ed.icon_class || 'fa-solid fa-graduation-cap')}"></i>`;
            const years = [ed.start_year, ed.end_year].filter(Boolean).join(' – ');
            const heading = ed.specialization ? `${ed.degree} — ${ed.specialization}` : `${ed.degree} — ${ed.institution}`;
            return `
                <div class="achievement-item reveal visible">
                    <div class="achievement-dot">${dotContent}</div>
                    <div class="achievement-content">
                        <div class="achievement-date">${esc(ed.timeline_badge || 'Education')}${years ? ` · ${esc(years)}` : ''}</div>
                        <h3>${esc(heading)}</h3>
                        ${ed.institution && ed.institution !== heading ? `<div class="achievement-subline">${esc(ed.institution)}</div>` : ''}
                        <p>${esc(ed.description || '')}</p>
                    </div>
                </div>`;
        };

        const renderCertAchItem = (item) => {
            const metaParts = [item.badge_label || (item.entry_type === 'achievement' ? 'Recognition' : 'Certifications')];
            if (item.issue_date) metaParts.push(item.issue_date);
            if (item.credential_id) metaParts.push(`ID: ${item.credential_id}`);

            let btns = '';
            if (item.credential_url) {
                btns += `<a href="${esc(item.credential_url)}" target="_blank" rel="noopener" class="btn btn-outline" style="margin-top:16px;padding:10px 20px;font-size:0.8rem;"><i class="fa-solid fa-external-link-alt"></i> ${esc(item.cta_label || 'View Certificate')}</a>`;
            }
            if (item.certificate_file) {
                btns += `<a href="${esc(assetUrl(item.certificate_file))}" target="_blank" rel="noopener" class="btn btn-outline" style="margin-top:16px;margin-left:${item.credential_url ? '10px' : '0'};padding:10px 20px;font-size:0.8rem;"><i class="fa-solid fa-file-lines"></i> Open Certificate File</a>`;
            }

            return `
                <div class="achievement-item reveal visible">
                    <div class="achievement-dot"><i class="${esc(item.icon_class || 'fa-solid fa-certificate')}"></i></div>
                    <div class="achievement-content">
                        <div class="achievement-date">${esc(metaParts.join(' · '))}</div>
                        <h3>${esc(item.title)}</h3>
                        <p>${esc(item.description || '')}</p>
                        ${btns}
                    </div>
                </div>`;
        };

        const dedicatedHost = document.getElementById('dedicatedCareerHost');
        if (dedicatedHost) {
            let dedicatedHtml = '';
            if (expSeparate && expMeta.enabled !== false && experiences.length) {
                dedicatedHtml += `
                    <section id="experience">
                        <div class="container">
                            <div class="section-header reveal visible">
                                <p class="section-label">${esc(expMeta.section_label || 'Career Path')}</p>
                                <h2 class="section-title">${esc(expMeta.section_title || 'Work Experience')}</h2>
                                <p class="section-subtitle">${esc(expMeta.section_subtitle || '')}</p>
                            </div>
                            <div class="achievements-timeline">${experiences.map(renderExpItem).join('')}</div>
                        </div>
                    </section>`;
            }
            if (eduSeparate && eduMeta.enabled !== false && education.length) {
                dedicatedHtml += `
                    <section id="education">
                        <div class="container">
                            <div class="section-header reveal visible">
                                <p class="section-label">${esc(eduMeta.section_label || 'Academic Background')}</p>
                                <h2 class="section-title">${esc(eduMeta.section_title || 'Education')}</h2>
                                <p class="section-subtitle">${esc(eduMeta.section_subtitle || '')}</p>
                            </div>
                            <div class="achievements-timeline">${education.map(renderEduItem).join('')}</div>
                        </div>
                    </section>`;
            }
            dedicatedHost.innerHTML = dedicatedHtml;
        }

        const achEl = document.getElementById('achievements');
        if (achEl) {
            achEl.classList.toggle('cms-hidden', achMeta.enabled === false);
            if (achMeta.enabled !== false) {
                const lbl = achEl.querySelector('.section-label');
                const ttl = achEl.querySelector('.section-title');
                const sub = achEl.querySelector('.section-subtitle');
                if (lbl) lbl.textContent = achMeta.section_label || 'Recognition';
                if (ttl) ttl.textContent = achMeta.section_title || 'Achievements';
                if (sub) sub.textContent = achMeta.section_subtitle || '';

                const timelineEntries = [];
                if (!expSeparate && expMeta.enabled !== false) {
                    experiences.forEach((ex) => timelineEntries.push({ order: ex.timeline_order ?? 1, subOrder: ex.sort_order ?? 0, html: renderExpItem(ex) }));
                }
                if (!eduSeparate && eduMeta.enabled !== false) {
                    education.forEach((ed) => timelineEntries.push({ order: ed.timeline_order ?? 3, subOrder: ed.sort_order ?? 0, html: renderEduItem(ed) }));
                }
                certificationsAchievements.forEach((ca) => {
                    timelineEntries.push({ order: ca.timeline_order ?? 4, subOrder: ca.sort_order ?? 0, html: renderCertAchItem(ca) });
                });
                timelineEntries.sort((a, b) => a.order - b.order || a.subOrder - b.subOrder);

                const tl = achEl.querySelector('.achievements-timeline');
                if (tl) tl.innerHTML = timelineEntries.map((x) => x.html).join('');
            }
        }

        // 8. Custom Sections
        const customHost = document.getElementById('customSectionsHost');
        if (customHost) {
            customHost.innerHTML = customSections
                .map((sec) => {
                    const items = sec.items || [];
                    let bodyHtml = '';
                    if (sec.layout_type === 'stats') {
                        bodyHtml = `<div class="custom-stats-grid">${items
                            .map(
                                (it) => `
                            <div class="skill-card reveal visible">
                                <div class="skill-icon"><i class="${esc(it.icon || 'fa-solid fa-star')}"></i></div>
                                <div class="stat-number" style="font-size:2rem;margin-bottom:6px;">${esc(it.title)}</div>
                                <h4>${esc(it.subtitle)}</h4>
                                ${it.description ? `<p>${esc(it.description)}</p>` : ''}
                            </div>`
                            )
                            .join('')}</div>`;
                    } else if (sec.layout_type === 'list') {
                        bodyHtml = `<div class="achievements-timeline">${items
                            .map(
                                (it) => `
                            <div class="achievement-item reveal visible">
                                <div class="achievement-dot"><i class="${esc(it.icon || 'fa-solid fa-star')}"></i></div>
                                <div class="achievement-content">
                                    ${it.subtitle ? `<div class="achievement-date">${esc(it.subtitle)}</div>` : ''}
                                    <h3>${esc(it.title)}</h3>
                                    ${it.description ? `<p>${esc(it.description)}</p>` : ''}
                                    ${it.link ? `<a href="${esc(it.link)}" target="_blank" rel="noopener" class="btn btn-outline" style="margin-top:12px;padding:8px 16px;font-size:0.8rem;">Learn More</a>` : ''}
                                </div>
                            </div>`
                            )
                            .join('')}</div>`;
                    } else {
                        bodyHtml = `<div class="projects-grid">${items
                            .map(
                                (it) => `
                            <div class="skill-card reveal visible" style="text-align:left;padding:28px;">
                                <div class="skill-icon" style="margin:0 0 16px 0;"><i class="${esc(it.icon || 'fa-solid fa-star')}"></i></div>
                                <h4 style="font-size:1.05rem;">${esc(it.title)}</h4>
                                ${it.subtitle ? `<div style="font-size:0.8rem;color:var(--accent);margin-bottom:10px;">${esc(it.subtitle)}</div>` : ''}
                                ${it.description ? `<p style="font-size:0.86rem;">${esc(it.description)}</p>` : ''}
                                ${it.link ? `<a href="${esc(it.link)}" target="_blank" rel="noopener" class="btn btn-outline" style="margin-top:14px;padding:8px 16px;font-size:0.78rem;">Open Link</a>` : ''}
                            </div>`
                            )
                            .join('')}</div>`;
                    }

                    return `
                        <section id="${esc(sec.slug)}">
                            <div class="container">
                                <div class="section-header reveal visible">
                                    ${sec.section_label ? `<p class="section-label">${esc(sec.section_label)}</p>` : ''}
                                    <h2 class="section-title">${esc(sec.title)}</h2>
                                    ${sec.subtitle ? `<p class="section-subtitle">${esc(sec.subtitle)}</p>` : ''}
                                </div>
                                ${bodyHtml}
                            </div>
                        </section>`;
                })
                .join('');
        }

        // 9. Contact Section
        const contactEl = document.getElementById('contact');
        const contactCfg = settings.contact || {};
        if (contactEl) {
            contactEl.classList.toggle('cms-hidden', contactCfg.enabled === false);
            if (contactCfg.enabled !== false) {
                const lbl = contactEl.querySelector('.section-label');
                const ttl = contactEl.querySelector('.section-title');
                const sub = contactEl.querySelector('.section-subtitle');
                if (lbl) lbl.textContent = contactCfg.section_label || 'Get in Touch';
                if (ttl) ttl.textContent = contactCfg.section_title || 'Contact Me';
                if (sub) sub.textContent = contactCfg.section_subtitle || '';

                const infoCard = contactEl.querySelector('.contact-info');
                if (infoCard) {
                    const contactSocials = socials.filter((s) => s.show_in_contact !== 0);
                    let itemsHtml = '';
                    if (contactCfg.location) {
                        itemsHtml += `
                            <div class="contact-item">
                                <div class="contact-icon"><i class="fa-solid fa-location-dot"></i></div>
                                <div class="contact-item-text"><span>Location</span><p>${esc(contactCfg.location)}</p></div>
                            </div>`;
                    }
                    if (contactCfg.current_role) {
                        itemsHtml += `
                            <div class="contact-item">
                                <div class="contact-icon"><i class="fa-solid fa-briefcase"></i></div>
                                <div class="contact-item-text"><span>Current Role</span><p>${esc(contactCfg.current_role)}</p></div>
                            </div>`;
                    }
                    if (contactCfg.show_email && (contactCfg.email || personalCfg.email)) {
                        const mail = contactCfg.email || personalCfg.email;
                        itemsHtml += `
                            <div class="contact-item">
                                <div class="contact-icon"><i class="fa-solid fa-envelope"></i></div>
                                <div class="contact-item-text"><span>Email</span><p><a href="mailto:${esc(mail)}">${esc(mail)}</a></p></div>
                            </div>`;
                    }
                    if (contactCfg.show_phone && (contactCfg.phone || personalCfg.phone)) {
                        const phone = contactCfg.phone || personalCfg.phone;
                        itemsHtml += `
                            <div class="contact-item">
                                <div class="contact-icon"><i class="fa-solid fa-phone"></i></div>
                                <div class="contact-item-text"><span>Phone</span><p><a href="tel:${esc(phone)}">${esc(phone)}</a></p></div>
                            </div>`;
                    }

                    infoCard.innerHTML = `
                        <h3>${esc(contactCfg.heading || "Let's Connect")}</h3>
                        <p>${esc(contactCfg.description || '')}</p>
                        ${itemsHtml}
                        <div class="contact-socials">
                            ${contactSocials
                                .map(
                                    (s) =>
                                        `<a href="${esc(s.url)}" target="_blank" rel="noopener" aria-label="${esc(s.platform)}"><i class="${esc(s.icon_class)}"></i></a>`
                                )
                                .join('')}
                        </div>
                    `;
                }

                const formCard = contactEl.querySelector('.contact-form-card');
                if (formCard) {
                    formCard.classList.toggle('cms-hidden', contactCfg.form_enabled === false);
                    const submitBtn = formCard.querySelector('.btn-submit');
                    if (submitBtn) {
                        submitBtn.innerHTML = `<i class="fa-solid fa-paper-plane"></i> ${esc(contactCfg.form_submit_label || 'Send Message')}`;
                    }
                }
            }
        }

        // 10. Footer
        const footerEl = document.querySelector('footer.footer');
        if (footerEl) {
            footerEl.classList.toggle('cms-hidden', footerCfg.enabled === false);
            if (footerCfg.enabled !== false) {
                const footerNavs = navigation.filter((n) => n.location === 'footer' || n.location === 'both');
                const footerSocials = socials.filter((s) => s.show_in_footer);
                const copyHtml = footerCfg.copyright_text || '&copy; 2026 <span>Akash Maurya</span>. All rights reserved.';
                footerEl.querySelector('.footer-content').innerHTML = `
                    <div>
                        <p class="footer-text">${copyHtml}</p>
                        ${footerCfg.description ? `<p class="footer-text" style="margin-top:4px;font-size:0.78rem;">${esc(footerCfg.description)}</p>` : ''}
                    </div>
                    <div class="footer-links">
                        ${footerCfg.show_links !== false ? footerNavs.map((n) => `<a href="${esc(n.href)}"${n.target === '_blank' ? ' target="_blank" rel="noopener"' : ''}>${esc(n.label)}</a>`).join('') : ''}
                        ${footerCfg.show_socials ? footerSocials.map((s) => `<a href="${esc(s.url)}" target="_blank" rel="noopener" aria-label="${esc(s.platform)}"><i class="${esc(s.icon_class)}"></i></a>`).join('') : ''}
                    </div>
                `;
            }
        }

        observeReveals(document);
        window.__highlightPortfolioNav?.();
    }

    let hasBackendApi = false;

    async function fetchAndApply(force = false) {
        try {
            const url = isPreview ? `/api/portfolio?preview=1&t=${Date.now()}` : `/api/portfolio?t=${Date.now()}`;
            let res = await fetch(url, { cache: 'no-store' });
            if (res.status === 401 && isPreview) {
                res = await fetch(`/api/portfolio?t=${Date.now()}`, { cache: 'no-store' });
            }
            if (!res.ok) return false;
            const ct = res.headers.get('content-type') || '';
            if (!ct.includes('application/json')) return false;
            const payload = await res.json();
            hasBackendApi = true;
            if (!force && !isPreview && currentVersion !== null && payload.version === currentVersion) {
                return true;
            }
            currentVersion = payload.version;
            applyPortfolioData(payload);
            return true;
        } catch {
            // Keep existing static HTML intact if API is unavailable (e.g. static Netlify or file://)
            return false;
        }
    }

    // Contact form live submission through backend API (with Web3Forms fallback on static hosting)
    const contactForm = document.getElementById('contactForm');
    if (contactForm) {
        contactForm.addEventListener('submit', async (e) => {
            e.preventDefault();
            const btn = contactForm.querySelector('.btn-submit');
            const origHtml = btn.innerHTML;
            btn.disabled = true;
            btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Sending...';

            let feedback = contactForm.querySelector('.form-feedback');
            if (!feedback) {
                feedback = document.createElement('div');
                feedback.className = 'form-feedback';
                contactForm.appendChild(feedback);
            }
            feedback.className = 'form-feedback';
            feedback.textContent = '';

            const payload = {
                name: document.getElementById('name').value,
                email: document.getElementById('email').value,
                subject: document.getElementById('subject').value,
                message: document.getElementById('message').value
            };

            try {
                let res = await fetch('/api/contact', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify(payload)
                });
                if (res.status === 404 || res.status === 405) {
                    const accessKey = contactForm.querySelector('input[name="access_key"]')?.value;
                    if (accessKey) {
                        res = await fetch('https://api.web3forms.com/submit', {
                            method: 'POST',
                            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
                            body: JSON.stringify({ access_key: accessKey, ...payload })
                        });
                    }
                }
                const json = await res.json().catch(() => ({}));
                if (!res.ok) throw new Error(json.error || json.message || 'Failed to send message');
                feedback.classList.add('success');
                feedback.textContent = json.message || 'Thank you! Your message has been sent.';
                contactForm.reset();
            } catch (err) {
                feedback.classList.add('error');
                feedback.textContent = err.message;
            } finally {
                btn.disabled = false;
                btn.innerHTML = origHtml;
            }
        });
    }

    // Initial load + SSE real-time sync + focus revalidation (only when backend API is present)
    fetchAndApply(true).then((apiAvailable) => {
        if (!apiAvailable || isPreview) return;

        if (typeof EventSource !== 'undefined') {
            try {
                const sse = new EventSource('/api/portfolio/events');
                sse.onmessage = (ev) => {
                    try {
                        const msg = JSON.parse(ev.data);
                        if (msg.type === 'portfolio_updated' && msg.version !== currentVersion) {
                            fetchAndApply(true);
                        }
                    } catch {}
                };
            } catch {}
        }

        window.addEventListener('focus', () => {
            if (hasBackendApi) fetchAndApply(false);
        });
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'visible' && hasBackendApi) fetchAndApply(false);
        });
    });
})();
