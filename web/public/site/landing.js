// Astra College OS — product page behaviour. Progressive enhancement only:
// every section is readable and every link works with this file disabled.
(function () {
  'use strict';

  var doc = document.documentElement;
  doc.classList.add('js');
  var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Signed-in visitors go straight back to their work. The app keeps its
  // refresh token under this key; its presence is only a hint, the app still
  // validates the session.
  try {
    if (localStorage.getItem('aco.refresh')) {
      document.querySelectorAll('[data-signin]').forEach(function (a) {
        a.textContent = 'Go to dashboard';
        a.setAttribute('href', '/dashboard');
      });
    }
  } catch (e) { /* storage blocked: keep "Sign in" */ }

  var year = document.querySelector('[data-year]');
  if (year) year.textContent = String(new Date().getFullYear());

  // Navigation: glass background once scrolled, mobile sheet.
  var nav = document.querySelector('[data-nav]');
  var toggle = document.querySelector('[data-nav-toggle]');
  function onScroll() { nav.classList.toggle('scrolled', window.scrollY > 12); }
  onScroll();
  window.addEventListener('scroll', onScroll, { passive: true });
  function setOpen(open) {
    nav.classList.toggle('open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
  }
  toggle.addEventListener('click', function () { setOpen(!nav.classList.contains('open')); });
  document.querySelectorAll('[data-nav-sheet] a').forEach(function (a) {
    a.addEventListener('click', function () { setOpen(false); });
  });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') setOpen(false); });

  // Reveal on scroll.
  var reveals = document.querySelectorAll('.reveal');
  if ('IntersectionObserver' in window && !reduceMotion) {
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('in');
          io.unobserve(entry.target);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: 0.08 });
    reveals.forEach(function (el) { io.observe(el); });
  } else {
    reveals.forEach(function (el) { el.classList.add('in'); });
  }

  // Rotating word in the headline.
  var rotate = document.querySelector('[data-rotate]');
  if (rotate && !reduceMotion) {
    var words = rotate.getAttribute('data-rotate').split('|');
    var idx = 0;
    setInterval(function () {
      rotate.classList.add('swap');
      setTimeout(function () {
        idx = (idx + 1) % words.length;
        rotate.textContent = words[idx];
        rotate.classList.remove('swap');
      }, 350);
    }, 2800);
  }

  // Cursor-following glow on module cards.
  document.querySelectorAll('.module').forEach(function (card) {
    card.addEventListener('pointermove', function (e) {
      var r = card.getBoundingClientRect();
      card.style.setProperty('--mx', (e.clientX - r.left) + 'px');
      card.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  });

  // Hero screenshot tilts gently toward the pointer on large screens.
  var tilt = document.querySelector('[data-tilt] .browser');
  if (tilt && !reduceMotion && window.matchMedia('(min-width: 1081px) and (pointer: fine)').matches) {
    var hero = document.querySelector('.hero');
    hero.addEventListener('pointermove', function (e) {
      var x = e.clientX / window.innerWidth - 0.5;
      var y = e.clientY / window.innerHeight - 0.5;
      tilt.style.transform = 'rotateY(' + (-8 + x * 6).toFixed(2) + 'deg) rotateX(' + (4 - y * 4).toFixed(2) + 'deg)';
    });
    hero.addEventListener('pointerleave', function () { tilt.style.transform = ''; });
  }

  // Starfield: a few dozen slow points, paused when the hero is off screen.
  var canvas = document.querySelector('[data-stars]');
  if (canvas && canvas.getContext && !reduceMotion) {
    var ctx = canvas.getContext('2d');
    var stars = [];
    var running = true;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var resize = function () {
      canvas.width = canvas.offsetWidth * dpr;
      canvas.height = canvas.offsetHeight * dpr;
      var count = Math.round((canvas.offsetWidth * canvas.offsetHeight) / 22000);
      stars = [];
      for (var i = 0; i < count; i += 1) {
        stars.push({
          x: Math.random() * canvas.width,
          y: Math.random() * canvas.height,
          r: (Math.random() * 1.1 + 0.3) * dpr,
          a: Math.random(),
          s: Math.random() * 0.006 + 0.002,
          v: (Math.random() * 0.08 + 0.02) * dpr,
        });
      }
    };
    var draw = function () {
      if (!running) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (var i = 0; i < stars.length; i += 1) {
        var st = stars[i];
        st.a += st.s;
        st.y -= st.v;
        if (st.y < 0) { st.y = canvas.height; st.x = Math.random() * canvas.width; }
        ctx.globalAlpha = 0.25 + Math.abs(Math.sin(st.a)) * 0.6;
        ctx.fillStyle = '#cfe3ff';
        ctx.beginPath();
        ctx.arc(st.x, st.y, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      requestAnimationFrame(draw);
    };
    resize();
    window.addEventListener('resize', resize);
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        var visible = entries[0].isIntersecting;
        if (visible && !running) { running = true; requestAnimationFrame(draw); }
        running = visible;
      }).observe(canvas);
    }
    requestAnimationFrame(draw);
  }

  // Portal tabs (WAI-ARIA tabs pattern with arrow-key navigation).
  var tabs = document.querySelector('[data-tabs]');
  if (tabs) {
    var buttons = Array.prototype.slice.call(tabs.querySelectorAll('[role="tab"]'));
    var select = function (btn, focus) {
      buttons.forEach(function (b) {
        var on = b === btn;
        b.setAttribute('aria-selected', String(on));
        b.tabIndex = on ? 0 : -1;
        document.getElementById(b.getAttribute('aria-controls')).hidden = !on;
      });
      if (focus) btn.focus();
    };
    buttons.forEach(function (b, i) {
      b.addEventListener('click', function () { select(b); });
      b.addEventListener('keydown', function (e) {
        var next = null;
        if (e.key === 'ArrowRight') next = buttons[(i + 1) % buttons.length];
        if (e.key === 'ArrowLeft') next = buttons[(i - 1 + buttons.length) % buttons.length];
        if (e.key === 'Home') next = buttons[0];
        if (e.key === 'End') next = buttons[buttons.length - 1];
        if (next) { e.preventDefault(); select(next, true); }
      });
    });
  }

  // The AI answer "types" in when it scrolls into view.
  var typing = document.querySelector('[data-typing]');
  if (typing && !reduceMotion && 'IntersectionObserver' in window) {
    typing.classList.add('typing');
    var cursor = document.createElement('span');
    cursor.className = 'cursor';
    var parts = Array.prototype.slice.call(typing.children);
    var texts = parts.map(function (p) { return p.innerHTML; });
    new IntersectionObserver(function (entries, obs) {
      if (!entries[0].isIntersecting) return;
      obs.disconnect();
      parts.forEach(function (p) { p.innerHTML = ''; });
      typing.classList.remove('typing');
      var pi = 0;
      var step = function () {
        if (pi >= parts.length) { if (cursor.parentNode) cursor.parentNode.removeChild(cursor); return; }
        var el = parts[pi];
        var full = texts[pi];
        var shown = 0;
        var tick = function () {
          // Skip over whole tags so markup never renders half-written.
          if (full.charAt(shown) === '<') shown = full.indexOf('>', shown) + 1;
          else if (full.charAt(shown) === '&') shown = full.indexOf(';', shown) + 1;
          else shown += 1;
          el.innerHTML = full.slice(0, shown);
          el.appendChild(cursor);
          if (shown < full.length) setTimeout(tick, el.tagName === 'PRE' ? 8 : 16);
          else { pi += 1; setTimeout(step, 220); }
        };
        tick();
      };
      setTimeout(step, 500);
    }, { threshold: 0.5 }).observe(typing);
  }

  // Demo request form.
  var form = document.querySelector('[data-demo-form]');
  if (form) {
    var status = form.querySelector('[data-form-status]');
    var submit = form.querySelector('button[type="submit"]');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      status.className = 'form-status';
      status.textContent = '';

      var firstBad = null;
      Array.prototype.forEach.call(form.elements, function (el) {
        if (!el.name || !el.willValidate) return;
        var bad = !el.checkValidity();
        el.classList.toggle('invalid', bad);
        el.setAttribute('aria-invalid', String(bad));
        if (bad && !firstBad) firstBad = el;
      });
      if (firstBad) {
        status.className = 'form-status err';
        status.textContent = firstBad.type === 'email' && firstBad.value
          ? 'Please enter a valid email address.'
          : 'Please fill in your name, email and institution.';
        firstBad.focus();
        return;
      }

      var body = {};
      new FormData(form).forEach(function (v, k) { body[k] = typeof v === 'string' ? v.trim() : v; });
      submit.disabled = true;
      var label = submit.innerHTML;
      submit.textContent = 'Sending…';

      fetch('/api/public/demo-request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      })
        .then(function (res) {
          return res.json().catch(function () { return {}; }).then(function (data) {
            if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
            return data;
          });
        })
        .then(function () {
          var name = (body.full_name || '').split(' ')[0];
          form.innerHTML =
            '<div class="form-done" role="status">' +
            '<svg class="ic" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>' +
            '<h3>Thank you' + (name ? ', ' + name.replace(/[<>&"]/g, '') : '') + '</h3>' +
            '<p>Your request has reached our team. We will contact you by email to arrange the demo.</p>' +
            '</div>';
        })
        .catch(function (err) {
          submit.disabled = false;
          submit.innerHTML = label;
          status.className = 'form-status err';
          status.textContent = err.message === 'Failed to fetch'
            ? 'Could not reach the server. Check your connection, or email mail@astracloud.host.'
            : err.message;
        });
    });
    form.addEventListener('input', function (e) {
      if (e.target.classList.contains('invalid') && e.target.checkValidity()) {
        e.target.classList.remove('invalid');
        e.target.setAttribute('aria-invalid', 'false');
      }
    });
  }
})();
