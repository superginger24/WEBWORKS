/* Renders the home page case studies, concept gallery, and score rings from projects.js */
(function () {
  const projects = window.PROJECTS || [];
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g,
    c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const host = url => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
  const shotFor = p => p.image || (p.url ? 'https://image.thum.io/get/width/1280/crop/800/noanimate/' + p.url : '');

  const SCORE_LABELS = [
    ['performance', 'Performance', 'How quickly the page loads and responds.'],
    ['accessibility', 'Accessibility', 'Whether everyone can use it, including with a screen reader.'],
    ['bestPractices', 'Best practices', 'Security and general code quality.'],
    ['seo', 'SEO', 'Whether Google can read and index the page.']
  ];

  // Circle with r=26 has a circumference of ~163.4
  const ring = (value, label, size) =>
    '<div class="ring' + (size ? ' ' + size : '') + '" style="--v:' + Number(value) + '">' +
      '<svg viewBox="0 0 60 60" aria-hidden="true"><circle class="track" cx="30" cy="30" r="26"/><circle class="bar" cx="30" cy="30" r="26"/></svg>' +
      '<b>' + esc(value) + '</b><span>' + esc(label) + '</span></div>';

  const frame = (p, eager) => {
    const shot = shotFor(p);
    if (!shot) return '';
    return '<div class="frame"><div class="frame-bar"><i></i><i></i><i></i><span>' + esc(host(p.url) || p.name) + '</span></div>' +
      '<img src="' + esc(shot) + '" alt="' + esc(p.name) + ' website preview"' + (eager ? '' : ' loading="lazy"') + ' decoding="async"></div>';
  };

  /* ---- Case studies ---- */
  const cases = document.getElementById('cases');
  const real = projects.filter(p => !p.concept);
  if (cases) {
    real.forEach((p, i) => {
      const el = document.createElement('article');
      el.className = 'case reveal';
      const media = p.url
        ? '<a class="case-media" href="' + esc(p.url) + '" target="_blank" rel="noopener" aria-label="' + esc(p.name) + ' (opens live site)">' + frame(p, i === 0) + '</a>'
        : '<div class="case-media">' + frame(p, i === 0) + '</div>';
      const s = p.scores;
      el.innerHTML = media +
        '<div class="case-body">' +
          (p.industry ? '<p class="case-meta">' + esc(p.industry) + '</p>' : '') +
          '<h3>' + esc(p.name) + '</h3>' +
          '<p class="case-lede">' + esc(p.description) + '</p>' +
          (p.brief ? '<div class="case-block"><h4>The brief</h4><p>' + esc(p.brief) + '</p></div>' : '') +
          ((p.built || []).length ? '<div class="case-block"><h4>What we built</h4><ul class="checks">' + p.built.map(b => '<li>' + esc(b) + '</li>').join('') + '</ul></div>' : '') +
          (s ? '<div class="case-scores">' + SCORE_LABELS.map(([k, l]) => s[k] != null ? ring(s[k], l, 'sm') : '').join('') + '</div>' +
               '<p class="score-note left">Google Lighthouse, mobile' + (s.measured ? ', ' + esc(s.measured) : '') + '</p>' : '') +
          (p.testimonial && p.testimonial.quote ? '<blockquote class="quote"><p>&ldquo;' + esc(p.testimonial.quote) + '&rdquo;</p><footer>' + esc(p.testimonial.name) + (p.testimonial.role ? ', ' + esc(p.testimonial.role) : '') + '</footer></blockquote>' : '') +
          (p.url ? '<a class="btn-outline case-link" href="' + esc(p.url) + '" target="_blank" rel="noopener">Visit live site <span aria-hidden="true">&nearr;</span></a>' : '') +
        '</div>';
      cases.appendChild(el);
    });
  }

  /* ---- Concept gallery ---- */
  const grid = document.getElementById('concepts-grid');
  if (grid) {
    projects.filter(p => p.concept).forEach(p => {
      const el = document.createElement(p.link ? 'a' : 'article');
      el.className = 'concept-card reveal';
      if (p.link) { el.href = p.link; el.target = '_blank'; el.rel = 'noopener'; el.setAttribute('aria-label', p.name + ' concept (opens in a new tab)'); }
      const shot = shotFor(p);
      el.innerHTML =
        (shot ? '<div class="concept-media"><img src="' + esc(shot) + '" alt="" loading="lazy" decoding="async"></div>' : '') +
        '<div class="concept-body">' +
          '<div class="concept-top"><h3>' + esc(p.name) + '</h3>' +
            ((p.palette || []).length ? '<span class="swatches" aria-hidden="true">' + p.palette.map(c => '<i style="background:' + esc(c) + '"></i>').join('') + '</span>' : '') +
          '</div>' +
          '<p>' + esc(p.description) + '</p>' +
          '<div class="concept-foot">' + (p.fonts ? '<span class="concept-type">' + esc(p.fonts) + '</span>' : '') +
            (p.link ? '<span class="text-link">View concept <span aria-hidden="true">&nearr;</span></span>' : '') + '</div>' +
        '</div>';
      grid.appendChild(el);
    });
  }

  /* ---- Results rings: the first real project that has measured scores ---- */
  const rings = document.getElementById('rings');
  const featured = real.find(p => p.scores);
  if (rings) {
    const section = document.getElementById('results');
    if (!featured) {
      rings.remove();
    } else {
      rings.innerHTML = SCORE_LABELS.map(([k, l, d]) => featured.scores[k] != null
        ? '<div class="ring-item">' + ring(featured.scores[k], l, 'lg') + '<p>' + esc(d) + '</p></div>' : '').join('');
      const note = document.getElementById('ringsNote');
      if (note) note.textContent = featured.name + ', mobile' + (featured.scores.measured ? ', measured ' + featured.scores.measured : '') + '. Scores are out of 100.';
    }
    if (section && !featured) section.classList.add('no-scores');
  }

})();
