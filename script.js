(() => {
  const FRAME_COUNT = 97;
  const FRAME_DIR = 'frames';
  const FRAME_PREFIX = 'ezgif-frame-';
  const FRAME_EXT = '.png';

  // Trim the baked-in top and bottom black letterbox bars from the 1280x720 source frames.
  const CROP_TOP = 55;
  const CROP_BOTTOM = 55;

  const SMOOTHING = 10;
  const CONCURRENCY = 6;
  const MAX_DPR = 2;
  const MAX_CANVAS_DIM = 4096;
  const PORTRAIT_MIN_WIDTH_FRACTION = 0.44;

  const canvas = document.getElementById('sequenceCanvas');
  const progressBar = document.getElementById('scrollProgress');
  const pageContent = document.getElementById('pageContent');
  const ctx = canvas ? canvas.getContext('2d', { alpha: false }) : null;

  if (!canvas || !ctx) return;

  const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const frames = new Array(FRAME_COUNT).fill(null);
  const loaded = new Array(FRAME_COUNT).fill(false);

  let targetProgress = 0;
  let currentFrame = 0;
  let lastDrawnIndex = -1;
  let rafId = null;
  let lastTime = 0;

  let canvasWidth = 0;
  let canvasHeight = 0;

  function frameSrc(index) {
    const padded = String(index + 1).padStart(3, '0');
    return `${FRAME_DIR}/${FRAME_PREFIX}${padded}${FRAME_EXT}`;
  }

  function getScrollProgress() {
    const docHeight = Math.max(
      document.documentElement.scrollHeight,
      document.body.scrollHeight
    );
    const maxScroll = docHeight - window.innerHeight;
    if (maxScroll <= 0) return 0;
    return Math.min(1, Math.max(0, window.scrollY / maxScroll));
  }

  function updateScrollEffects(progress) {
    // Update glowing 2px top progress bar.
    if (progressBar) {
      progressBar.style.transform = `scaleX(${progress.toFixed(4)})`;
    }
  }

  function findNearestLoaded(index) {
    if (loaded[index]) return index;
    for (let offset = 1; offset < FRAME_COUNT; offset++) {
      const prev = index - offset;
      if (prev >= 0 && loaded[prev]) return prev;
      const next = index + offset;
      if (next < FRAME_COUNT && loaded[next]) return next;
    }
    return -1;
  }

  function resizeCanvas() {
    const widthCss = Math.max(1, document.documentElement.clientWidth || window.innerWidth);
    const heightCss = Math.max(1, window.innerHeight);
    const baseDpr = Math.min(window.devicePixelRatio || 1, MAX_DPR);
    const scaleCap = Math.min(
      1,
      MAX_CANVAS_DIM / (widthCss * baseDpr),
      MAX_CANVAS_DIM / (heightCss * baseDpr)
    );
    const dpr = baseDpr * scaleCap;
    const nextWidth = Math.max(1, Math.round(widthCss * dpr));
    const nextHeight = Math.max(1, Math.round(heightCss * dpr));

    if (nextWidth === canvasWidth && nextHeight === canvasHeight) return;

    canvasWidth = nextWidth;
    canvasHeight = nextHeight;
    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';

    lastDrawnIndex = -1;
    renderFrame(Math.round(currentFrame));
  }

  function renderFrame(requestedIndex) {
    const clamped = Math.min(FRAME_COUNT - 1, Math.max(0, requestedIndex));
    const drawIndex = findNearestLoaded(clamped);
    if (drawIndex === -1 || drawIndex === lastDrawnIndex) return;

    const img = frames[drawIndex];
    if (!img) return;

    const srcX = 0;
    const srcY = CROP_TOP;
    const srcW = img.naturalWidth;
    const srcH = img.naturalHeight - CROP_TOP - CROP_BOTTOM;

    const srcAspect = srcW / srcH;
    const dstAspect = canvasWidth / canvasHeight;

    let drawW;
    let drawH;
    let drawX;
    let drawY;

    ctx.fillStyle = '#08080c';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    if (dstAspect > srcAspect) {
      drawH = canvasHeight;
      drawW = canvasHeight * srcAspect;
      drawX = (canvasWidth - drawW) * 0.5;
      drawY = 0;

      const leftW = Math.ceil(drawX) + 1;
      const rightStart = Math.floor(drawX + drawW) - 1;
      const rightW = canvasWidth - rightStart;

      if (leftW > 0) {
        ctx.drawImage(img, 0, srcY, 3, srcH, 0, 0, leftW, canvasHeight);
      }
      if (rightW > 0) {
        ctx.drawImage(img, srcW - 3, srcY, 3, srcH, rightStart, 0, rightW, canvasHeight);
      }

      ctx.drawImage(img, srcX, srcY, srcW, srcH, drawX, drawY, drawW, drawH);

      const leftFalloff = ctx.createLinearGradient(0, 0, Math.max(1, drawX), 0);
      leftFalloff.addColorStop(0, 'rgba(8, 8, 12, 0.68)');
      leftFalloff.addColorStop(1, 'rgba(8, 8, 12, 0)');
      ctx.fillStyle = leftFalloff;
      ctx.fillRect(0, 0, Math.max(0, drawX), canvasHeight);

      const rightEdgeWidth = Math.max(1, canvasWidth - (drawX + drawW));
      const rightFalloff = ctx.createLinearGradient(drawX + drawW, 0, canvasWidth, 0);
      rightFalloff.addColorStop(0, 'rgba(8, 8, 12, 0)');
      rightFalloff.addColorStop(1, 'rgba(8, 8, 12, 0.68)');
      ctx.fillStyle = rightFalloff;
      ctx.fillRect(drawX + drawW, 0, rightEdgeWidth, canvasHeight);
    } else {
      const minFitAspect = srcAspect * PORTRAIT_MIN_WIDTH_FRACTION;
      if (dstAspect < minFitAspect) {
        drawW = canvasWidth / PORTRAIT_MIN_WIDTH_FRACTION;
        drawH = drawW / srcAspect;
        drawX = (canvasWidth - drawW) * 0.5;
        drawY = (canvasHeight - drawH) * 0.44;
      } else {
        drawH = canvasHeight;
        drawW = canvasHeight * srcAspect;
        drawX = (canvasWidth - drawW) * 0.5;
        drawY = 0;
      }

      ctx.drawImage(img, srcX, srcY, srcW, srcH, drawX, drawY, drawW, drawH);

      if (drawY > 0) {
        const feather = drawH * 0.16;
        const topFade = ctx.createLinearGradient(0, drawY, 0, drawY + feather);
        topFade.addColorStop(0, '#08080c');
        topFade.addColorStop(1, 'rgba(8, 8, 12, 0)');
        ctx.fillStyle = topFade;
        ctx.fillRect(0, drawY - 1, canvasWidth, feather + 1);
      }

      const bottomEdge = drawY + drawH;
      if (bottomEdge < canvasHeight) {
        const feather = drawH * 0.18;
        const bottomFade = ctx.createLinearGradient(0, bottomEdge - feather, 0, bottomEdge);
        bottomFade.addColorStop(0, 'rgba(8, 8, 12, 0)');
        bottomFade.addColorStop(1, '#08080c');
        ctx.fillStyle = bottomFade;
        ctx.fillRect(0, bottomEdge - feather, canvasWidth, feather + 1);
      }
    }

    lastDrawnIndex = drawIndex;
  }

  function tick(now) {
    const dt = lastTime ? Math.min(0.05, (now - lastTime) / 1000) : 1 / 60;
    lastTime = now;

    const targetFrame = targetProgress * (FRAME_COUNT - 1);

    if (prefersReducedMotion) {
      currentFrame = targetFrame;
      renderFrame(Math.round(currentFrame));
      rafId = null;
      lastTime = 0;
      return;
    }

    const diff = targetFrame - currentFrame;
    const alpha = 1 - Math.exp(-SMOOTHING * dt);
    currentFrame += diff * alpha;

    if (Math.abs(targetFrame - currentFrame) < 0.01) {
      currentFrame = targetFrame;
      renderFrame(Math.round(currentFrame));
      rafId = null;
      lastTime = 0;
      return;
    }

    renderFrame(Math.round(currentFrame));
    rafId = window.requestAnimationFrame(tick);
  }

  function startLoop() {
    if (rafId !== null) return;
    lastTime = 0;
    rafId = window.requestAnimationFrame(tick);
  }

  function onScroll() {
    targetProgress = getScrollProgress();
    updateScrollEffects(targetProgress);
    startLoop();
  }

  function onResize() {
    resizeCanvas();
    targetProgress = getScrollProgress();
    updateScrollEffects(targetProgress);
    startLoop();
  }

  function buildLoadOrder() {
    const order = [];
    const seen = new Set();
    const push = (idx) => {
      if (idx >= 0 && idx < FRAME_COUNT && !seen.has(idx)) {
        seen.add(idx);
        order.push(idx);
      }
    };

    push(0);
    push(FRAME_COUNT - 1);
    for (const stride of [16, 8, 4, 2, 1]) {
      for (let i = 0; i < FRAME_COUNT; i += stride) {
        push(i);
      }
    }
    return order;
  }

  function loadFrame(index) {
    return new Promise((resolve) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = frameSrc(index);

      const finalize = () => {
        frames[index] = img;
        loaded[index] = true;

        const desired = Math.round(currentFrame);
        if (lastDrawnIndex === -1 || Math.abs(index - desired) < Math.abs(lastDrawnIndex - desired)) {
          lastDrawnIndex = -1;
          renderFrame(desired);
        }
        resolve();
      };

      img.onload = () => {
        if (typeof img.decode === 'function') {
          img.decode().then(finalize, finalize);
        } else {
          finalize();
        }
      };

      img.onerror = () => resolve();
    });
  }

  async function preloadFrames() {
    const order = buildLoadOrder();
    if (order.length === 0) return;

    await loadFrame(order.shift());

    let cursor = 0;
    async function worker() {
      while (cursor < order.length) {
        const idx = order[cursor++];
        await loadFrame(idx);
      }
    }

    const workers = [];
    for (let i = 0; i < CONCURRENCY; i++) {
      workers.push(worker());
    }
    await Promise.all(workers);
  }

  targetProgress = getScrollProgress();
  currentFrame = targetProgress * (FRAME_COUNT - 1);
  updateScrollEffects(targetProgress);
  resizeCanvas();

  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('resize', onResize, { passive: true });
  window.addEventListener('orientationchange', onResize, { passive: true });
  window.addEventListener('load', onScroll, { passive: true });

  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', onResize, { passive: true });
  }

  if (pageContent && typeof ResizeObserver === 'function') {
    const ro = new ResizeObserver(() => {
      targetProgress = getScrollProgress();
      updateScrollEffects(targetProgress);
      startLoop();
    });
    ro.observe(pageContent);
  }

  preloadFrames();

  // Smooth count-up animation for the impact metrics (supports decimals like 7.98).
  const statValues = document.querySelectorAll('.stat-value[data-target]');
  if (statValues.length > 0 && !prefersReducedMotion && typeof IntersectionObserver === 'function') {
    const animateStat = (el) => {
      const target = Number(el.dataset.target);
      const suffix = el.dataset.suffix || '';
      const decimals = Number(el.dataset.decimals || 0);
      const duration = 1100;
      const start = performance.now();

      const step = (now) => {
        const t = Math.min(1, (now - start) / duration);
        const eased = 1 - Math.pow(1 - t, 3);
        const value = decimals > 0
          ? (eased * target).toFixed(decimals)
          : String(Math.round(eased * target));
        el.textContent = `${value}${suffix}`;
        if (t < 1) {
          window.requestAnimationFrame(step);
        }
      };

      window.requestAnimationFrame(step);
    };

    const statsObserver = new IntersectionObserver(
      (entries, observer) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          animateStat(entry.target);
          observer.unobserve(entry.target);
        });
      },
      { threshold: 0.35 }
    );

    statValues.forEach((el) => statsObserver.observe(el));
  }

  // FormSubmit contact form submission with validation & UX states (zero API key required).
  const inquiryForm = document.getElementById('inquiryForm');
  const inquiryStatus = document.getElementById('inquiryStatus');
  if (inquiryForm && inquiryStatus) {
    const submitBtn = inquiryForm.querySelector('.inquiry-submit');
    const submitLabel = submitBtn ? submitBtn.querySelector('.pill-btn__label') : null;
    const defaultLabel = submitLabel ? submitLabel.textContent : 'Send Message';
    const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

    const setStatus = (message, tone) => {
      inquiryStatus.textContent = message;
      inquiryStatus.classList.remove('inquiry-status--success', 'inquiry-status--error');
      if (tone === 'success') inquiryStatus.classList.add('inquiry-status--success');
      if (tone === 'error') inquiryStatus.classList.add('inquiry-status--error');
    };

    inquiryForm.addEventListener('submit', async (event) => {
      event.preventDefault();

      const name = (inquiryForm.elements.name?.value || '').trim();
      const phone = (inquiryForm.elements.phone?.value || '').trim();
      const email = (inquiryForm.elements.email?.value || '').trim();
      const organization = (inquiryForm.elements.organization?.value || '').trim();
      const opportunity_type = (inquiryForm.elements.opportunity?.value || '').trim();
      const focus_area = (inquiryForm.elements.focus?.value || '').trim();
      const timeline = (inquiryForm.elements.timeline?.value || '').trim();
      const contact_method = (inquiryForm.elements.contactMethod?.value || '').trim();
      const botcheck = Boolean(inquiryForm.elements.botcheck?.checked);

      if (!name || !phone || !email || !emailPattern.test(email)) {
        setStatus('Please complete your name, number, and a valid email address.', 'error');
        return;
      }

      if (botcheck) {
        return;
      }

      if (submitBtn) submitBtn.disabled = true;
      if (submitLabel) submitLabel.textContent = 'Sending...';
      setStatus('', null);

      const formData = new FormData();
      formData.append('_subject', 'New Portfolio Inquiry — Nithin M N');
      formData.append('_captcha', 'false');
      formData.append('name', name);
      formData.append('phone', phone);
      formData.append('email', email);
      formData.append('organization', organization);
      formData.append('opportunity_type', opportunity_type);
      formData.append('focus_area', focus_area);
      formData.append('timeline', timeline);
      formData.append('contact_method', contact_method);

      try {
        const response = await fetch('https://formsubmit.co/ajax/35cf46b5248cce89815708672e0b16ac', {
          method: 'POST',
          headers: {
            Accept: 'application/json',
          },
          body: formData,
        });

        let data = null;
        try {
          data = await response.json();
        } catch {
          data = null;
        }

        const isSuccess = response.ok && data && (data.success === true || data.success === 'true');
        if (isSuccess) {
          inquiryForm.reset();
          setStatus("Message sent! I'll get back to you soon.", 'success');
        } else {
          const errorMessage =
            (data && data.message) ||
            `Submission failed (HTTP ${response.status}). Please try again or email mnnithin388@gmail.com directly.`;
          setStatus(errorMessage, 'error');
        }
      } catch (err) {
        const errorMessage =
          (err && err.message) || 'Network error while sending message. Please try again.';
        setStatus(errorMessage, 'error');
      } finally {
        if (submitBtn) submitBtn.disabled = false;
        if (submitLabel) submitLabel.textContent = defaultLabel;
      }
    });
  }

  // Certificate Lightbox Modal
  const openCertBtn = document.getElementById('openCertBtn');
  const openCertTextBtn = document.getElementById('openCertTextBtn');
  const closeCertBtn = document.getElementById('closeCertBtn');
  const certModal = document.getElementById('certModal');
  let lastCertTrigger = null;

  function openCertificate(triggerEl) {
    if (!certModal || !closeCertBtn) return;
    lastCertTrigger = triggerEl || openCertBtn;
    certModal.hidden = false;
    document.body.style.overflow = 'hidden';
    closeCertBtn.focus();
  }

  function closeCertificate() {
    if (!certModal) return;
    certModal.hidden = true;
    document.body.style.overflow = '';
    if (lastCertTrigger && typeof lastCertTrigger.focus === 'function') {
      lastCertTrigger.focus();
    }
  }

  if (openCertBtn) openCertBtn.addEventListener('click', () => openCertificate(openCertBtn));
  if (openCertTextBtn) openCertTextBtn.addEventListener('click', () => openCertificate(openCertTextBtn));
  if (closeCertBtn) closeCertBtn.addEventListener('click', closeCertificate);
  if (certModal) {
    certModal.addEventListener('click', (event) => {
      if (event.target === certModal) closeCertificate();
    });
  }

  // Interactive Project Case Study Modal
  const PROJECTS = {
    navisonic: {
      kicker: 'Published Research · Paper ID: JOT-8475',
      title: 'NAVISONIC — Assistive AI Platform',
      image: 'assets/work-navisonic.jpg',
      alt: 'NAVISONIC smartphone app performing live object detection and voice feedback',
      problem:
        'Visually impaired individuals face constant barriers navigating unfamiliar streets, reading printed documents, identifying people nearby, and accessing real-time spatial context without relying on sighted assistance.',
      arch:
        'Engineered a voice-driven multimodal Flask web application combining real-time YOLOv5s object detection for obstacle avoidance, EasyOCR + Cohere command-r7b for intelligent document summarization, dlib facial recognition, GraphHopper GPS routing, and Google TTS audio responses.',
      tags: ['Python', 'Flask', 'PyTorch', 'YOLOv5s', 'EasyOCR', 'Cohere command-r7b', 'dlib', 'GraphHopper API', 'Google TTS'],
      impact:
        'Published as a peer-reviewed research paper in the Journal of Technology (Vol. 13, Issue 12, December 2025 · UGC-CARE Group-2 · ISSN 10123407 · Impact Factor 5.1).',
      actions: [
        { label: 'View Certificate', kind: 'cert', style: 'pill-btn--accent' },
        { label: 'GitHub', href: 'https://github.com/nithingowda1710', external: true, style: 'pill-btn--ghost' },
      ],
    },
    healthcare: {
      kicker: 'AI / ML & Full-Stack Web App',
      title: 'AI-Based Healthcare Diagnostic System',
      image: 'assets/work-healthcare.jpg',
      alt: 'AI Healthcare Diagnostic System smartphone UI and stethoscope',
      problem:
        'Patients often struggle to interpret early symptoms and locate the right specialist quickly, resulting in delayed consultations and fragmented appointment booking.',
      arch:
        'Built an end-to-end diagnostic and doctor recommendation platform using Python and Node.js. Implemented structured data preprocessing, feature mapping, and ML classification pipelines integrated with a responsive scheduling interface.',
      tags: ['Python', 'Node.js', 'Scikit-learn', 'ML Classification', 'Data Preprocessing', 'REST API'],
      impact:
        'Streamlines symptom-to-specialist triage with automated disease prediction workflows, doctor recommendations, and direct web-based appointment scheduling.',
      actions: [
        { label: 'GitHub', href: 'https://github.com/nithingowda1710', external: true, style: 'pill-btn--accent' },
        { label: 'Discuss Project', href: '#contact', close: true, style: 'pill-btn--ghost' },
      ],
    },
    analytics: {
      kicker: 'Business Intelligence & Analytics',
      title: 'HR & Sales Insights Dashboards',
      image: 'assets/work-analytics.jpg',
      alt: 'Executive Power BI HR and Sales dashboards on dark laptop',
      problem:
        'Organizations often sit on raw HR and transactional sales records without unified visibility into employee attrition drivers, compensation equity, or monthly revenue performance.',
      arch:
        'Designed SQL and Python ETL pipelines to extract, clean, and transform relational datasets, then modeled interactive Power BI and Excel dashboards tracking demographics, salary distributions, attrition cohorts, and sales forecasting KPIs.',
      tags: ['SQL', 'Power BI', 'Python', 'Excel', 'Pandas', 'EDA', 'KPI Modeling'],
      impact:
        'Analyzed 1,470+ employee workforce records and customer sales trends to surface retention levers, departmental benchmarks, and data-backed planning insights.',
      actions: [
        { label: 'GitHub', href: 'https://github.com/nithingowda1710', external: true, style: 'pill-btn--accent' },
        { label: 'Discuss Project', href: '#contact', close: true, style: 'pill-btn--ghost' },
      ],
    },
  };

  const projectModal = document.getElementById('projectModal');
  const closeProjectBtn = document.getElementById('closeProjectBtn');
  const projectModalImg = document.getElementById('projectModalImg');
  const projectModalKicker = document.getElementById('projectModalKicker');
  const projectModalTitle = document.getElementById('projectModalTitle');
  const projectModalProblem = document.getElementById('projectModalProblem');
  const projectModalArch = document.getElementById('projectModalArch');
  const projectModalTags = document.getElementById('projectModalTags');
  const projectModalImpact = document.getElementById('projectModalImpact');
  const projectModalActions = document.getElementById('projectModalActions');
  let lastProjectTrigger = null;

  function closeProjectModal() {
    if (!projectModal) return;
    projectModal.hidden = true;
    document.body.style.overflow = '';
    if (lastProjectTrigger && typeof lastProjectTrigger.focus === 'function') {
      lastProjectTrigger.focus();
    }
  }

  function openProjectModal(key, triggerEl) {
    const data = PROJECTS[key];
    if (!data || !projectModal) return;
    lastProjectTrigger = triggerEl;

    projectModalImg.src = data.image;
    projectModalImg.alt = data.alt;
    projectModalKicker.textContent = data.kicker;
    projectModalTitle.textContent = data.title;
    projectModalProblem.textContent = data.problem;
    projectModalArch.textContent = data.arch;
    projectModalImpact.textContent = data.impact;

    projectModalTags.innerHTML = '';
    data.tags.forEach((tag) => {
      const span = document.createElement('span');
      span.className = 'service-tag';
      span.textContent = tag;
      projectModalTags.appendChild(span);
    });

    projectModalActions.innerHTML = '';
    data.actions.forEach((action) => {
      if (action.kind === 'cert') {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `pill-btn ${action.style}`;
        btn.innerHTML = `<span class="pill-btn__label">${action.label}</span><span class="pill-btn__icon" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><path d="M3.5 8H12.5M12.5 8L8.5 4M12.5 8L8.5 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg></span>`;
        btn.addEventListener('click', () => {
          projectModal.hidden = true;
          openCertificate(triggerEl);
        });
        projectModalActions.appendChild(btn);
      } else {
        const link = document.createElement('a');
        link.href = action.href;
        link.className = `pill-btn ${action.style}`;
        if (action.external) {
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
        }
        if (action.style === 'pill-btn--accent') {
          link.innerHTML = `<span class="pill-btn__label">${action.label}</span><span class="pill-btn__icon" aria-hidden="true"><svg viewBox="0 0 16 16" fill="none"><path d="M3.5 8H12.5M12.5 8L8.5 4M12.5 8L8.5 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" /></svg></span>`;
        } else {
          link.textContent = action.label;
        }
        if (action.close) {
          link.addEventListener('click', () => closeProjectModal());
        }
        projectModalActions.appendChild(link);
      }
    });

    projectModal.hidden = false;
    document.body.style.overflow = 'hidden';
    closeProjectBtn.focus();
  }

  document.querySelectorAll('.showcase-card[data-project]').forEach((card) => {
    const key = card.dataset.project;
    card.addEventListener('click', () => openProjectModal(key, card));
    card.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openProjectModal(key, card);
      }
    });
  });

  if (closeProjectBtn) closeProjectBtn.addEventListener('click', closeProjectModal);
  if (projectModal) {
    projectModal.addEventListener('click', (event) => {
      if (event.target === projectModal) closeProjectModal();
    });
  }

  window.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (certModal && !certModal.hidden) {
      closeCertificate();
    } else if (projectModal && !projectModal.hidden) {
      closeProjectModal();
    } else if (experienceModal && !experienceModal.hidden) {
      closeExperienceModal();
    } else if (credentialModal && !credentialModal.hidden) {
      closeCredentialModal();
    }
  });

  // ==========================================================
  // Interactive Experience & Credentials Logo Brief Modal
  // ==========================================================
  const EXPERIENCES = {
    llf: {
      badge: 'Current Role · Full-Time',
      org: 'Learning Links Foundation (ISO 9001:2015 Certified)',
      role: 'Senior Officer, Technology & Innovation (Grade G4)',
      duration: 'Nov 2026 – Present · Anekal / Bengaluru, Karnataka',
      highlights: [
        'Leading hands-on technology & innovation initiatives across AI, ML, Robotics, AutoCAD, and 3D Printing.',
        'Architecting innovation lab workflows and mentoring builders on applied engineering projects.',
        'Driving structured technical execution and program delivery in the Technology & Innovation department.',
      ],
    },
    vidrava: {
      badge: 'Data Analytics Internship',
      org: 'Vidrava Technologies',
      role: 'Data Analyst Intern',
      duration: 'Completed',
      highlights: [
        'Cleaned, transformed, and analyzed backend and application-generated datasets using SQL to uncover business trends.',
        'Prepared structured, reporting-ready datasets powering Power BI dashboards and business intelligence workflows.',
        'Translated raw operational data into actionable insights supporting data-driven decision-making.',
      ],
    },
    topper: {
      badge: '90-Day Internship · VTU Mandatory',
      org: 'Topper IAS Innovation Hub (EdTech Startup)',
      role: 'Generative AI Intern — Gen AI Music & Visual Media',
      duration: 'Completed May 2026',
      highlights: [
        'Built Generative AI workflows for automated audio, visual, and AI-assisted media content creation and digital publishing.',
        'Designed and optimized prompts for LLM-based applications to improve response quality, relevance, and consistency.',
        'Developed AI-powered web applications connecting frontend, backend, and database systems, supporting testing and deployment.',
      ],
    },
    mvjce: {
      badge: 'First Class with Distinction',
      org: 'MVJ College of Engineering, Bengaluru (Autonomous · VTU)',
      role: 'Bachelor of Engineering — Computer Science & Engineering',
      duration: '2022 – June 2026 (USN: 1MJ22CS134)',
      highlights: [
        'Graduated First Class with Distinction (CGPA: 7.98) with core foundations in AI/ML, NLP, Computer Vision, and Databases.',
        'Engineered & published NAVISONIC (Paper ID: JOT-8475, Journal of Technology), a voice-driven AI accessibility tool using YOLOv5s, EasyOCR, dlib, Cohere LLM API, and Flask.',
        'Completed Hands-on NLP Workshop and technical certifications across IBM Skills Network, IIT Bombay, NPTEL, and Anthropic.',
      ],
    },
  };

  const experienceModal = document.getElementById('experienceModal');
  const closeExpBtn = document.getElementById('closeExpBtn');
  const expModalBadge = document.getElementById('expModalBadge');
  const expModalOrg = document.getElementById('expModalOrg');
  const expModalRole = document.getElementById('expModalRole');
  const expModalDuration = document.getElementById('expModalDuration');
  const expModalHighlights = document.getElementById('expModalHighlights');
  let lastExpTrigger = null;

  function openExperienceModal(key, triggerEl) {
    const data = EXPERIENCES[key];
    if (!data || !experienceModal) return;
    lastExpTrigger = triggerEl || null;

    expModalBadge.textContent = data.badge;
    expModalOrg.textContent = data.org;
    expModalRole.textContent = data.role;
    expModalDuration.textContent = data.duration;
    expModalHighlights.innerHTML = data.highlights
      .map(
        (item) =>
          `<li><span class="accent-dot" aria-hidden="true"></span><span>${item}</span></li>`
      )
      .join('');

    experienceModal.hidden = false;
    document.body.style.overflow = 'hidden';
    closeExpBtn.focus();
  }

  function closeExperienceModal() {
    if (!experienceModal) return;
    experienceModal.hidden = true;
    document.body.style.overflow = '';
    if (lastExpTrigger && typeof lastExpTrigger.focus === 'function') {
      lastExpTrigger.focus();
    }
  }

  document.querySelectorAll('.brand-item--logo[data-exp]').forEach((item) => {
    const key = item.dataset.exp;
    item.addEventListener('click', () => openExperienceModal(key, item));
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        openExperienceModal(key, item);
      }
    });
  });

  if (closeExpBtn) closeExpBtn.addEventListener('click', closeExperienceModal);
  if (experienceModal) {
    experienceModal.addEventListener('click', (event) => {
      if (event.target === experienceModal) closeExperienceModal();
    });
  }

  // ==========================================================
  // Interactive Skill Pill -> Credential Brief Modal
  // (No raw images/PDFs, no exam marks/grades/percentages)
  // ==========================================================
  const CREDENTIALS = {
    'waste-mgmt': {
      status: 'Elite Certified',
      statusClass: 'cred-badge--elite',
      title: 'Integrated Waste Management for a Smart City',
      issuer: 'NPTEL — IIT Kharagpur (SWAYAM)',
      date: 'Jul–Oct 2025 · 12-week course',
      points: [
        'Explored sustainable smart-city engineering frameworks, lifecycle waste systems, and circular-economy planning.',
        'Strengthened systems-thinking and urban sustainability insight applicable to technology and innovation programs.',
      ],
      credentialId: 'NPTEL25CE122S752603783',
    },
    'sw-testing': {
      status: 'Certified',
      statusClass: '',
      title: 'Software Testing',
      issuer: 'NPTEL — IIIT Bangalore & IIT Madras (SWAYAM)',
      date: 'Jul–Oct 2025 · 12-week course',
      points: [
        'Mastered systematic test design, boundary-value analysis, coverage criteria, and automated defect detection.',
        'Practiced unit, integration, and verification testing workflows for reliable production software systems.',
      ],
      credentialId: 'NPTEL25CS113S152600008',
    },
    'ibm-guardrails': {
      status: 'Verified',
      statusClass: 'cred-badge--verified',
      title: 'Build Guardrails for Your AI with Open Source',
      issuer: 'IBM Skills Network — Cognitive Class',
      date: 'January 22, 2026',
      points: [
        'Designed safety, moderation, and policy-enforcement guardrails for open-source LLM deployments.',
        'Applied prompt-injection defense, hallucination mitigation, and structured validation for reliable AI systems.',
      ],
      verifyUrl: 'https://courses.cognitiveclass.ai/certificates/3f84c4ec8853447dbda41cc1110ca8dd',
    },
    'ibm-art-prompt': {
      status: 'Verified',
      statusClass: 'cred-badge--verified',
      title: 'The Art of Prompt Engineering',
      issuer: 'IBM Skills Network — Cognitive Class',
      date: 'January 22, 2026',
      points: [
        'Applied advanced prompting strategies including few-shot reasoning, chain-of-thought structuring, and role conditioning.',
        'Refined iterative prompt optimization workflows to maximize contextual relevance and output consistency.',
      ],
      verifyUrl: 'https://courses.cognitiveclass.ai/certificates/5ab783ba6d424e549c654dfb574f2821',
    },
    'ibm-prompt-everyone': {
      status: 'Verified',
      statusClass: 'cred-badge--verified',
      title: 'Prompt Engineering for Everyone',
      issuer: 'IBM Skills Network — Cognitive Class',
      date: 'January 22, 2026',
      points: [
        'Built foundational fluency in crafting clear, deterministic prompts for generative text, analysis, and automation.',
        'Practiced patterns for guiding foundation models reliably across research and software engineering workflows.',
      ],
      verifyUrl: 'https://courses.cognitiveclass.ai/certificates/a514262c3680416d8ee476aa5593204c',
    },
    'ibm-chatgpt-oss': {
      status: 'Verified',
      statusClass: 'cred-badge--verified',
      title: 'Create Your Own ChatGPT-like Website with Open Source LLMs',
      issuer: 'IBM Skills Network — Cognitive Class',
      date: 'January 22, 2026',
      points: [
        'Architected and deployed an interactive conversational web application backed by open-source LLMs.',
        'Connected responsive frontend chat interfaces to backend inference endpoints for full-stack AI delivery.',
      ],
      verifyUrl: 'https://courses.cognitiveclass.ai/certificates/ad465cd31d8c480b9ac5920f2d0d84fd',
    },
    'hubspot-smm': {
      status: 'Certified',
      statusClass: '',
      title: 'Social Media Certified',
      issuer: 'HubSpot Academy',
      date: 'Valid Feb 2026 – Mar 2028',
      points: [
        'Developed end-to-end inbound social strategy covering content systems, monitoring, and audience engagement.',
        'Learned governance policy creation, channel analytics, and reporting measurable ROI to stakeholders.',
      ],
      credentialId: 'b822207b5461450ca142b7baf489ec32',
    },
    'be10x-ai': {
      status: 'Verified',
      statusClass: 'cred-badge--verified',
      title: 'AI Tools & ChatGPT Workshop',
      issuer: 'be10x',
      date: 'January 4, 2026',
      points: [
        'Accelerated technical presentations, structured documentation, and exploratory data analysis using AI workflows.',
        'Applied AI-assisted coding and debugging practices to compress engineering iteration cycles.',
      ],
    },
    'telusko-spring': {
      status: 'Certified',
      statusClass: '',
      title: 'Master Java Spring Development Course',
      issuer: 'Telusko',
      date: 'Completed · Verified Certificate',
      points: [
        'Built backend engineering depth across Java, Spring architecture, dependency injection, and REST API design.',
        'Strengthened clean server-side structure and scalable relational database integration patterns.',
      ],
      verifyUrl: 'https://courses.telusko.com/learn/certificate/11435626-191618',
    },
    'itech-analytics': {
      status: 'Certified',
      statusClass: '',
      title: 'AI-Powered Data Analytics & Reporting',
      issuer: 'iTech Analytic Solutions · iTech Info Kannada',
      date: 'Nov 1–10, 2026 · Issued Nov 14, 2026',
      points: [
        'Combined AI-assisted analytical workflows with structured reporting and executive visualization techniques.',
        'Focused on translating raw multi-source datasets into clear, decision-ready business insights.',
      ],
      credentialId: 'ITAS-KR2026-0100',
    },
    'topper-ias-genai': {
      status: 'Certified',
      statusClass: '',
      title: '90-Day Internship — Gen AI Music & Visual Media',
      issuer: 'Topper IAS / VTU (Sangeeta Sudha)',
      date: '90-Day Program · May 18, 2026',
      points: [
        'Applied generative AI tools and prompt engineering across automated audio, visual, and multimodal media creation.',
        'Built practical audio-video production workflows and digital publishing automation under real delivery timelines.',
      ],
      credentialId: '2026/SangeetaSudha/VTU/Free/18',
    },
    'iitb-kotlin': {
      status: 'Certified',
      statusClass: '',
      title: 'Android App Using Kotlin Training',
      issuer: 'Spoken Tutorial — IIT Bombay (EduPyramids, SINE)',
      date: 'November 11, 2025',
      points: [
        'Completed structured mobile development training covering Kotlin fundamentals, Android UI, and app lifecycle.',
        'Validated practical Android engineering competence through a proctored IIT Bombay online assessment.',
      ],
      credentialId: '3861112WWF',
    },
    'excelr-program': {
      status: 'Certified · Training Completed',
      statusClass: '',
      title: 'Data Analyst & Business Analyst Program',
      issuer: 'ExcelR',
      date: '',
      points: [
        'Completed comprehensive hands-on training in SQL, Excel, Power BI, Tableau, Python (Pandas/NumPy), EDA, and KPI reporting.',
        'Completed the NASSCOM certification examination (credential issuance in progress).',
      ],
    },
    'excelr-intern': {
      status: 'Completed Internship · 3 Months',
      statusClass: 'cred-badge--verified',
      title: 'Data Analytics Intern — Olist Store Data Analysis',
      issuer: 'ExcelR',
      date: '',
      points: [
        'Executed end-to-end e-commerce data cleaning, transformation, and exploratory analysis across the Olist Store dataset.',
        'Built structured dashboards and visual reports tracking sales performance, customer behavior, and operational KPIs.',
      ],
    },
    'vidrava-intern': {
      status: 'Completed Internship',
      statusClass: 'cred-badge--verified',
      title: 'Data Analyst Intern',
      issuer: 'Vidrava Technologies',
      date: '',
      points: [
        'Cleaned, transformed, and analyzed backend and application-generated datasets using SQL to uncover business trends.',
        'Prepared reporting-ready datasets powering Power BI dashboards and data-driven business intelligence workflows.',
      ],
    },
  };

  const SKILL_BRIEFS = {
    RAG: {
      type: 'project',
      summary: 'Applied retrieval-augmented context workflows alongside Cohere command-r7b summarization in Navisonic.',
      target: '#projects',
    },
    KAG: {
      type: 'project',
      summary: 'Explored knowledge-augmented generation patterns for structured domain-grounded LLM responses.',
      target: '#projects',
    },
    MCP: {
      type: 'project',
      summary: 'Applied Model Context Protocol patterns to connect AI agents cleanly to external tools and APIs.',
      target: '#projects',
    },
    'Agentic AI': {
      type: 'creds',
      items: ['be10x-ai', 'ibm-chatgpt-oss', 'ibm-guardrails'],
    },
    'A2A / Multi-Agent': {
      type: 'project',
      summary: 'Designed multi-agent orchestration concepts coordinating specialized AI tasks across modular services.',
      target: '#projects',
    },
    'AI Evals & Observability': {
      type: 'creds',
      items: ['ibm-guardrails'],
    },
    PyTorch: {
      type: 'project',
      summary: 'Applied in Navisonic for deep-learning model inference and real-time computer vision pipelines.',
      target: '#projects',
    },
    YOLOv5s: {
      type: 'project',
      summary: 'Applied in Navisonic (JOT-8475) — real-time indoor obstacle detection (92% accuracy, 80–120ms latency).',
      target: '#projects',
    },
    EasyOCR: {
      type: 'project',
      summary: 'Applied in Navisonic for document text extraction feeding Cohere command-r7b summarization (94% well-lit).',
      target: '#projects',
    },
    'Scikit-learn': {
      type: 'project',
      summary: 'Applied in the AI-Based Healthcare Diagnostic System for preprocessing and ML classification pipelines.',
      target: '#projects',
    },
    'Cohere API': {
      type: 'project',
      summary: 'Integrated Cohere command-r7b inside Navisonic (published in Journal of Technology, JOT-8475).',
      target: '#research',
    },
    'Claude AI': {
      type: 'creds',
      items: ['ibm-art-prompt', 'ibm-prompt-everyone', 'be10x-ai'],
    },
    'Power BI': {
      type: 'creds',
      items: ['excelr-program', 'excelr-intern', 'vidrava-intern', 'itech-analytics'],
    },
    Tableau: {
      type: 'creds',
      items: ['excelr-program', 'excelr-intern', 'vidrava-intern', 'itech-analytics'],
    },
    'SQL & Excel': {
      type: 'creds',
      items: ['excelr-program', 'excelr-intern', 'vidrava-intern', 'itech-analytics'],
    },
    'Pandas & NumPy': {
      type: 'creds',
      items: ['excelr-program', 'excelr-intern', 'vidrava-intern', 'itech-analytics'],
    },
    'React & Node.js': {
      type: 'creds',
      items: ['ibm-chatgpt-oss', 'telusko-spring', 'iitb-kotlin'],
    },
    'Flask & MySQL': {
      type: 'creds',
      items: ['telusko-spring', 'ibm-chatgpt-oss'],
    },
    'LLM Guardrails': {
      type: 'creds',
      items: ['ibm-guardrails'],
    },
    'Prompt Eng.': {
      type: 'creds',
      items: ['ibm-art-prompt', 'ibm-prompt-everyone', 'topper-ias-genai'],
    },
    'IIT Bombay · NPTEL': {
      type: 'creds',
      items: ['waste-mgmt', 'sw-testing', 'iitb-kotlin'],
    },
    'IBM · Anthropic · HubSpot': {
      type: 'creds',
      items: ['hubspot-smm', 'ibm-guardrails', 'ibm-art-prompt', 'ibm-prompt-everyone', 'ibm-chatgpt-oss'],
    },
  };

  const credentialModal = document.getElementById('credentialModal');
  const closeCredBtn = document.getElementById('closeCredBtn');
  const credModalSkill = document.getElementById('credModalSkill');
  const credTabs = document.getElementById('credTabs');
  const credPrevBtn = document.getElementById('credPrevBtn');
  const credNextBtn = document.getElementById('credNextBtn');
  const credCounter = document.getElementById('credCounter');
  const credCardBody = document.getElementById('credCardBody');

  let activeCredList = [];
  let activeCredIndex = 0;
  let lastSkillTrigger = null;

  function renderCredentialBrief(cred) {
    if (!credCardBody || !cred) return;
    const badgeClass = cred.statusClass ? `cred-badge ${cred.statusClass}` : 'cred-badge';

    const bulletsHtml = cred.points
      .map(
        (point) =>
          `<li><span class="accent-dot" aria-hidden="true"></span><span>${point}</span></li>`
      )
      .join('');

    const idHtml = cred.credentialId
      ? `<p class="cred-id">Credential ID: ${cred.credentialId}</p>`
      : '';

    const verifyHtml = cred.verifyUrl
      ? `<div class="cred-actions">
          <a href="${cred.verifyUrl}" target="_blank" rel="noopener noreferrer" class="pill-btn pill-btn--accent">
            <span class="pill-btn__label">Verify Credential</span>
            <span class="pill-btn__icon" aria-hidden="true">
              <svg viewBox="0 0 16 16" fill="none">
                <path d="M3.5 8H12.5M12.5 8L8.5 4M12.5 8L8.5 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
          </a>
        </div>`
      : '';

    const dateHtml = cred.date ? `<span class="cred-date">${cred.date}</span>` : '';

    credCardBody.innerHTML = `
      <span class="${badgeClass}">${cred.status}</span>
      <h3 class="cred-title">${cred.title}</h3>
      <div class="cred-meta">
        <span class="cred-issuer">${cred.issuer}</span>
        ${dateHtml}
      </div>
      <ul class="cred-bullets">${bulletsHtml}</ul>
      ${idHtml}
      ${verifyHtml}
    `;
  }

  function renderProjectBrief(skillName, brief) {
    if (!credCardBody) return;
    const targetHref = brief.target || '#projects';
    const buttonLabel = targetHref === '#research' ? 'View Research Paper' : 'View Related Project';

    credCardBody.innerHTML = `
      <span class="cred-badge cred-badge--project">Project Applied</span>
      <h3 class="cred-title">${skillName}</h3>
      <p class="cred-summary">${brief.summary}</p>
      <div class="cred-actions">
        <a href="${targetHref}" class="pill-btn pill-btn--accent" id="credProjectLink">
          <span class="pill-btn__label">${buttonLabel}</span>
          <span class="pill-btn__icon" aria-hidden="true">
            <svg viewBox="0 0 16 16" fill="none">
              <path d="M3.5 8H12.5M12.5 8L8.5 4M12.5 8L8.5 12" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" />
            </svg>
          </span>
        </a>
      </div>
    `;

    const projectLink = document.getElementById('credProjectLink');
    if (projectLink) {
      projectLink.addEventListener('click', () => closeCredentialModal());
    }
  }

  function updateCredView() {
    if (!activeCredList.length) return;
    const cred = CREDENTIALS[activeCredList[activeCredIndex]];
    renderCredentialBrief(cred);
    if (activeCredList.length > 1) {
      credTabs.hidden = false;
      credCounter.textContent = `${activeCredIndex + 1} / ${activeCredList.length}`;
    } else {
      credTabs.hidden = true;
    }
  }

  function openCredentialModal(skillName, triggerEl) {
    const brief = SKILL_BRIEFS[skillName];
    if (!brief || !credentialModal) return;

    lastSkillTrigger = triggerEl || null;
    credModalSkill.textContent = skillName;

    if (brief.type === 'creds' && brief.items && brief.items.length > 0) {
      activeCredList = brief.items;
      activeCredIndex = 0;
      updateCredView();
    } else {
      activeCredList = [];
      credTabs.hidden = true;
      renderProjectBrief(skillName, brief);
    }

    credentialModal.hidden = false;
    document.body.style.overflow = 'hidden';
    closeCredBtn.focus();
  }

  function closeCredentialModal() {
    if (!credentialModal) return;
    credentialModal.hidden = true;
    document.body.style.overflow = '';
    if (lastSkillTrigger && typeof lastSkillTrigger.focus === 'function') {
      lastSkillTrigger.focus();
    }
  }

  document.querySelectorAll('button.service-tag[data-skill]').forEach((btn) => {
    btn.addEventListener('click', () => openCredentialModal(btn.dataset.skill, btn));
  });

  if (credPrevBtn) {
    credPrevBtn.addEventListener('click', () => {
      if (activeCredList.length <= 1) return;
      activeCredIndex = (activeCredIndex - 1 + activeCredList.length) % activeCredList.length;
      updateCredView();
    });
  }

  if (credNextBtn) {
    credNextBtn.addEventListener('click', () => {
      if (activeCredList.length <= 1) return;
      activeCredIndex = (activeCredIndex + 1) % activeCredList.length;
      updateCredView();
    });
  }

  if (closeCredBtn) closeCredBtn.addEventListener('click', closeCredentialModal);
  if (credentialModal) {
    credentialModal.addEventListener('click', (event) => {
      if (event.target === credentialModal) closeCredentialModal();
    });
  }

  // Interactive Morphing "Let's connect" Action Bar
  const connectMorph = document.getElementById('connectMorph');
  const connectTrigger = document.getElementById('connectTrigger');
  const writeNoteBtn = document.getElementById('writeNoteBtn');
  if (connectMorph && connectTrigger) {
    const setOpen = (open) => {
      connectMorph.classList.toggle('is-open', open);
      connectTrigger.setAttribute('aria-expanded', String(open));
    };

    connectTrigger.addEventListener('click', (event) => {
      event.stopPropagation();
      setOpen(!connectMorph.classList.contains('is-open'));
    });

    document.addEventListener('click', (event) => {
      if (!connectMorph.contains(event.target)) {
        setOpen(false);
      }
    });

    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && connectMorph.classList.contains('is-open')) {
        setOpen(false);
        connectTrigger.focus();
      }
    });

    if (writeNoteBtn && inquiryForm) {
      writeNoteBtn.addEventListener('click', () => {
        setOpen(false);
        inquiryForm.scrollIntoView({ behavior: 'smooth', block: 'center' });
        inquiryForm.classList.add('is-highlighted');
        const nameInput = inquiryForm.querySelector('input[name="name"]');
        if (nameInput) {
          window.setTimeout(() => nameInput.focus(), 220);
        }
        window.setTimeout(() => inquiryForm.classList.remove('is-highlighted'), 1400);
      });
    }
  }

  // Hero pillar shortcuts (#01–#04) -> smooth scroll to matching Engineering Pillar card + 1.5s border pulse
  document.querySelectorAll('.service-item[data-target-pillar]').forEach((item) => {
    const jumpToPillar = () => {
      const targetId = item.dataset.targetPillar;
      const targetCard = targetId ? document.getElementById(targetId) : null;
      if (!targetCard) return;

      targetCard.scrollIntoView({ behavior: 'smooth', block: 'center' });
      targetCard.classList.remove('is-highlighted');
      // Force reflow so rapid repeated clicks re-trigger the 1.5s pulse cleanly.
      void targetCard.offsetWidth;
      targetCard.classList.add('is-highlighted');

      window.setTimeout(() => {
        targetCard.classList.remove('is-highlighted');
      }, 1520);
    };

    item.addEventListener('click', jumpToPillar);
    item.addEventListener('keydown', (event) => {
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault();
        jumpToPillar();
      }
    });
  });
})();
