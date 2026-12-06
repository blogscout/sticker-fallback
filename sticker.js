/* Sticker page get.blogscout.app: one page, screens swap in place (concept ReiseApp/06-Marketing/Konzept-Landing-Hook-Sticker.md,
   "Für den GM: Bau-Zusammenfassung"; IC32 to IC40). Plain JS, no cookies, no browser storage (only the own-device flag of M27 A for us), nothing external.
   API: POST text/plain JSON to the BlogScout webhook (no CORS preflight, same trick as the landing page).
   Runde 13 (Moritz 27.11.2026): after a share the page may be reloaded by the phone; the end screen comes back from the URL hash
   (#done=<answers or skip>, never the email address). */
(function () {
  'use strict';

  // OUTAGE FALLBACK (06.12.2026, E61 A): static copy on GitHub Pages. Only the sign-up goes out, into the Supabase queue
  // (answers {"ok":true}); every other call (resend, confirm links ?t=) fails at once, step counting is off.
  var API = 'https://hecylomubsqrfyqoaryb.supabase.co/functions/v1/sticker-queue';
  var params = new URLSearchParams(location.search);
  // Dev-only mock (localhost / 127.0.0.1): answers the API from dev-mock.js, never on get.blogscout.app
  var DEV = location.hostname === 'localhost' || location.hostname === '127.0.0.1';
  var TEST = params.get('bstest') === '1';
  // M27 A (Moritz 05.12.2026): own devices (Moritz, testers, our chats) never count in visits and steps. Only someone who opens
  // get.blogscout.app/?me=1 (short: blogscout.app/me) gets the flag "1" in this browser, nothing about the person; ?me=0 removes it.
  // Every other visitor still gets no storage at all.
  var ME = false, ME_SET = params.get('me');
  try {
    if (ME_SET === '1') localStorage.setItem('bs_me', '1'); else if (ME_SET === '0') localStorage.removeItem('bs_me');
    ME = localStorage.getItem('bs_me') === '1';
  } catch (e) { /* storage blocked: counts as a normal visitor */ }
  // E592 D (Moritz 27.11.2026): hostel-type duel; the friend's type travels in the link (?vs=night-people-budget), nothing personal
  var VS = /^(bar|street|bunk)-(meet|mid|sleep)-(cheap|fair|comfort)$/.exec(params.get('vs') || '');

  var UTM = {};
  ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content'].forEach(function (k) { UTM[k] = (params.get(k) || '').slice(0, 100); });
  var CAMPAIGN = UTM.utm_campaign ? UTM.utm_campaign.slice(0, 40)
    : (UTM.utm_source === 'challenge' || params.has('c')) ? 'challenge' : 'direct';

  // Hostel type: name from question 1 x question 3, line below from question 2 (✅ Moritz 20.11.2026, approval image 3)
  var NIGHT = { bar: 'Night Owl', street: 'Wanderer', bunk: 'Early Bird' };
  var BUDGET = { cheap: 'Thrifty', fair: 'Easygoing', comfort: 'Comfy' };
  var PEOPLE = { meet: 'Here to meet people.', mid: 'Friendly, but with headphones.', sleep: 'Here to sleep.' };
  function typeName(n, b) { return NIGHT[n] && BUDGET[b] ? 'The ' + BUDGET[b] + ' ' + NIGHT[n] : 'Your hostel type'; }

  var state = { q_night: '', q_people: '', q_budget: '', email: '', token: '', skipped: false, held: false, inbox: true, lastResend: 0 };
  // Variante D (E611 D, Moritz 28.11.2026): start without email; play or "Get direct access"; the email screen comes last, every skip lands there.
  // E693 A (Moritz 29.11.2026): no city question any more (the app asks it); 3 questions, then the email screen.
  // E691 (Moritz 29.11.2026): light or dark follows the phone's system setting, the same on every screen.
  var DARK = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  function theme() {
    var on = !!(DARK && DARK.matches);
    document.body.classList.toggle('dark', on);
    $$('.screen').forEach(function (s) { s.classList.toggle('dark', on); });
  }
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };

  /* ---------- network ---------- */
  function post(body) {
    if (body.step !== 'signup') return Promise.reject(new Error('offline')); // fallback: no n8n
    if (TEST) body.test = true;
    if (DEV && window.__bsMock) return window.__bsMock(body);
    var ctl = 'AbortController' in window ? new AbortController() : null;
    var timer = ctl ? setTimeout(function () { ctl.abort(); }, 15000) : null;
    return fetch(API, { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify(body), signal: ctl ? ctl.signal : undefined })
      .then(function (r) { if (!r.ok) throw new Error('http ' + r.status); return r.json(); })
      .then(function (res) { // queue answer: success = mail comes later, never held, no token
        return res && res.ok ? { ok: true, held: false, inbox: true } : res;
      })
      .finally(function () { if (timer) clearTimeout(timer); });
  }

  // Visit (E581 B, E583 A, E584 A, Moritz 27.11.2026): a random visit number, new on every page load, kept only in memory (no cookie,
  // no storage), never sent with the sign-up: start time (UTC) + 4 random characters, e.g. 20261127T211205Z-k3f9.
  var T0 = Date.now();
  var VISIT = (function () {
    var abc = 'abcdefghijklmnopqrstuvwxyz0123456789', out = '', buf = new Uint8Array(4);
    try { (window.crypto || window.msCrypto).getRandomValues(buf); } catch (e) { for (var j = 0; j < 4; j++) buf[j] = Math.floor(Math.random() * 256); }
    for (var i = 0; i < 4; i++) out += abc[buf[i] % abc.length];
    return new Date(T0).toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z-' + out;
  })();
  var STEP_API = 'https://hecylomubsqrfyqoaryb.supabase.co/functions/v1/sticker-queue'; // outage 06.12.2026: steps counted in Supabase (sticker_steps)
  function beacon(payload) {
    if (ME) return; // M27 A: own device, never counted
    payload.v = VISIT; payload.t = Date.now() - T0;
    if (TEST) payload.test = true;
    if (DEV) { (window.__steps = window.__steps || []).push(payload); console.debug('[step]', payload); return; }
    var s = JSON.stringify(payload);
    try { if (navigator.sendBeacon && navigator.sendBeacon(STEP_API, s)) return; } catch (e) { /* fall through */ }
    try { fetch(STEP_API, { method: 'POST', body: s, keepalive: true, headers: { 'Content-Type': 'text/plain' } }).catch(function () {}); } catch (e) { /* ignore */ }
  }
  // Time per screen: one event whenever a screen opens, '_away' when the page is hidden (another app, tab closed), the screen again on return
  var lastScreen = '';
  function screenEvt(name) {
    if (!name || name === lastScreen) return;
    lastScreen = name;
    beacon({ screen: name, campaign: CAMPAIGN });
  }
  // M27 A: short note when the flag was just set or removed (only for us, never for normal visitors)
  if (ME_SET === '1' || ME_SET === '0') {
    var meNote = document.createElement('div');
    meNote.textContent = ME ? 'Own device: not counted any more' : 'This device counts again';
    meNote.setAttribute('role', 'status');
    meNote.style.cssText = 'position:fixed;left:50%;bottom:16px;transform:translateX(-50%);z-index:99;background:#3a2a20;color:#fff;padding:8px 14px;border-radius:999px;font:600 13px system-ui,sans-serif';
    document.body.appendChild(meNote);
    setTimeout(function () { meNote.remove(); }, 4000);
  }
  document.addEventListener('visibilitychange', function () { screenEvt(document.visibilityState === 'hidden' ? '_away' : current); });
  window.addEventListener('pagehide', function () { screenEvt('_away'); });

  // Step counter (IC40 A, per visit since E581 B): each step counts once per page load
  var counted = {};
  function step(name) {
    if (counted[name]) return;
    counted[name] = true;
    beacon({ step: name, campaign: CAMPAIGN });
  }

  /* ---------- screens ---------- */
  var current = '';
  function show(id, mode) { // mode: 'push' (default), 'replace', 'none'
    $$('.screen').forEach(function (s) { s.hidden = s.id !== id; });
    current = id;
    screenEvt(id);
    window.scrollTo(0, 0);
    if (mode !== 'none') {
      var href = id === 'done' ? location.href : location.href.replace(/#done=.*$/, ''); // the end-screen hash only belongs to the end screen
      try { history[mode === 'replace' ? 'replaceState' : 'pushState']({ s: id }, '', href); } catch (e) { /* ignore */ }
    }
    var h = $('#' + id + ' h1, #' + id + ' h2');
    if (h && mode !== 'replace') { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }
  window.addEventListener('popstate', function (e) {
    var s = e.state && e.state.s;
    if (!s || s === current) return;
    if (s === 's7' && !params.get('t') && !state.token) return;
    if (s === 'done' && !state.email) s = 's1';
    // R6-K-08 (B.0.61 point 19): after the email went out, Back never leads to the filled email screen again (no second send), it goes to the start
    if (state.sent && s !== 'done' && s !== 's7') s = 's1';
    show(s, 'none');
  });

  function fill() {
    $$('[data-fill="type"]').forEach(function (el) { el.textContent = typeName(state.q_night, state.q_budget); });
    $$('[data-fill="typesub"]').forEach(function (el) { el.textContent = PEOPLE[state.q_people] || ''; });
    $$('[data-fill="email"]').forEach(function (el) { el.textContent = state.email || 'your address'; });
  }

  /* ---------- 1 start: play or get direct access; 5 email (Variante D, E611 D, Moritz 28.11.2026) ---------- */
  var emailIn = $('#email'), emailErr = $('#email-err'), sendBtn = $('#send');
  function setErr(msg) {
    emailErr.textContent = msg || '';
    emailErr.hidden = !msg;
    emailIn.setAttribute('aria-invalid', msg ? 'true' : 'false');
  }
  emailIn.addEventListener('input', function () { if (!emailErr.hidden) setErr(''); });
  function takeEmail() {
    var email = emailIn.value.trim();
    if (!email) { setErr('Please enter your email address.'); emailIn.focus(); return false; } // E921 A (Moritz 03.12.2026): empty field
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) { setErr('Please check your email address.'); emailIn.focus(); return false; }
    setErr('');
    state.email = email;
    return true;
  }
  function answersDone() { return !!(state.q_night && state.q_people && state.q_budget); }
  // Lauf-7 block 23 (E977 A, F1014, B.0.69 K2 BL-034, BL-046): "While you wait" after the email went out (the after-game): the questions
  // show no "3 quick taps…" / "Skip my type…" line, and the email screen asks to send the type to the address just given
  function setAfter(on) {
    state.after = !!on;
    $$('.skipnote').forEach(function (n) { n.hidden = state.after; });
  }
  function toMail() {
    $('#m-title').textContent = state.after ? 'Send your hostel type to the same email?' : 'Where should we send it?';
    sendBtn.textContent = state.after ? 'Send' : 'Send me the email →';
    if (state.after && state.email) emailIn.value = state.email;
    $('#m-sub').textContent = state.skipped || !answersDone() ? 'Your access to the BlogScout app comes by email.' : 'Your hostel type and your access to the BlogScout app come by email.';
    // E789 A (Moritz 01.12.2026): the bar counts 3 questions + the email; the direct way from the start page has no bar
    $('#mail .progress').hidden = !!state.direct;
    show('mail');
  }
  $('#start').addEventListener('click', function () { step('s1_tap'); state.sent = false; state.skipped = false; state.direct = false; setAfter(false); show('q1'); });
  $('#skip').addEventListener('click', function () { step('skip_s1'); state.sent = false; state.skipped = true; state.direct = true; setAfter(false); toMail(); });
  $('#signup').addEventListener('submit', function (e) {
    e.preventDefault();
    if (!takeEmail()) return;
    signup(state.skipped || !answersDone(), sendBtn);
  });

  /* ---------- 2-4 questions ---------- */
  var NEXT = { q1: 'q2', q2: 'q3' };
  $$('.opts').forEach(function (box) {
    var key = box.getAttribute('data-q'), sec = box.closest('.screen').id;
    $$('.opt', box).forEach(function (b) {
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', function () {
        $$('.opt', box).forEach(function (x) { x.setAttribute('aria-pressed', String(x === b)); });
        state[key] = b.getAttribute('data-v');
        step(sec);
        setTimeout(function () { if (NEXT[sec]) show(NEXT[sec]); else { state.skipped = false; toMail(); } }, 220);
      });
    });
  });

  // Moritz 01.12.2026: a Back link on every step but the start page (the browser's own back step, so the history stays right)
  $$('.link.back').forEach(function (b) { b.addEventListener('click', function () { history.back(); }); });
  // E779 B / E781 draft (Moritz 01.12.2026): "Help / What’s this?" opens a short explanation per question (no slider on this page)
  var HELP = {
    q1: 'This helps us figure out what kind of hostel you want. Lively or quiet after dark?',
    q2: 'This helps us figure out what kind of hostel you want. How social should it be? It’s about people, not private rooms.',
    q3: 'This helps us figure out what kind of hostel you want. How much should the bed price matter?'
  };
  var helpBox = $('#help'), helpBg = $('#help-bg');
  function helpClose() { helpBox.hidden = true; helpBg.hidden = true; }
  $$('.link.help').forEach(function (b) {
    b.addEventListener('click', function () {
      var sec = b.closest('.screen').id;
      step('help_' + sec);
      $('#help-text').textContent = HELP[sec] || '';
      helpBox.hidden = false; helpBg.hidden = false;
      $('#help-ok').focus();
    });
  });
  $('#help-ok').addEventListener('click', helpClose);
  helpBg.addEventListener('click', helpClose);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !helpBox.hidden) helpClose(); });
  $$('.skiptype').forEach(function (b) {
    b.addEventListener('click', function () { step('skip_' + b.closest('.screen').id); state.skipped = true; toMail(); });
  });

  /* ---------- sign-up (one call; the mail goes out now: with the hostel type after the game, without it after a skip) ---------- */
  var busy = false;
  function signup(skip, btn) {
    if (busy) return;
    busy = true;
    if (btn) { btn.classList.add('busy'); btn.disabled = true; }
    $('#sending').hidden = false; // Moritz 27.11.2026: visible wait, no double taps
    var body = { step: 'signup', email: state.email, skip: !!skip,
      utm_source: UTM.utm_source, utm_medium: UTM.utm_medium, utm_campaign: UTM.utm_campaign, utm_content: UTM.utm_content,
      website: $('#website').value };
    if (!skip) {
      body.q_night = state.q_night; body.q_people = state.q_people; body.q_budget = state.q_budget;
      body.keep_answers = false; // R4 (Moritz 27.11.2026): the "keep my answers" box is gone
    }
    post(body).then(function (res) {
      if (!res || !res.ok) {
        show('mail');
        setErr(res && res.error === 'email' ? 'Please check your email address.' : 'Something went wrong. Please try again.');
        return;
      }
      state.skipped = !!skip;
      state.sent = true; // R6-K-08
      state.held = !!res.held; // spam hold (27.11.2026): Moritz checks the address before the app opens
      state.inbox = res.inbox !== false; // E578 A: held addresses get the waiting-list mail too (not after the bot trap)
      state.token = res.confirmed && res.t ? String(res.t) : '';
      step(skip ? 'email_sent_skip' : 'email_sent');
      fill();
      if (state.token) { openTop3(state.token, 'push'); return; } // already confirmed: straight into the app (or the waiting-list note)
      showDone();
    }).catch(function () {
      show('mail'); setErr('No connection. Please try again.');
    }).finally(function () {
      busy = false;
      $('#sending').hidden = true;
      if (btn) { btn.classList.remove('busy'); btn.disabled = false; }
    });
  }

  /* ---------- end: check your inbox + challenge ---------- */
  function showDone() {
    state.sent = true; // R6-K-08
    var played = !state.skipped && answersDone();
    $('#d-type').hidden = !played;
    $('#d-step-app').hidden = state.held;
    $('#d-step-held').hidden = !state.held;
    $('#d-play').hidden = played;
    var noMail = state.held && !state.inbox;
    $('#d-inbox').hidden = $('#d-steps').hidden = noMail;
    $('#d-resend-wrap').hidden = noMail || !state.email;
    $('#d-held').hidden = $('#d-held-text').hidden = !noMail;
    $('#chal-text').textContent = played ? 'Send this to a friend. Same hostel type as you?' : 'Send this to a friend: which hostel type are they?';
    if (VS && played) {
      var same = VS[1] === state.q_night && VS[3] === state.q_budget;
      $('#duel-res').textContent = 'Your friend: ' + typeName(VS[1], VS[3]) + (same ? ' · same type 🤝' : ' · different type ⚔️ Tell them!');
      $('#duel-res').hidden = false;
    } else $('#duel-res').hidden = true;
    show('done');
    // keep the end screen when the phone reloads the page after a share (answers only, never the address)
    try { history.replaceState({ s: 'done' }, '', location.pathname + location.search + '#done=' + (played ? [state.q_night, state.q_people, state.q_budget].join('-') : 'skip') + (state.held ? '-h' : '')); } catch (e) { /* ignore */ }
  }
  var resendBtn = $('#resend');
  resendBtn.addEventListener('click', function () {
    var now = Date.now();
    if (now - state.lastResend < 60000) return;
    state.lastResend = now;
    resendBtn.disabled = true;
    resendBtn.textContent = 'Sent again';
    post({ step: 'resend', email: state.email }).catch(function () { return null; });
    setTimeout(function () { resendBtn.disabled = false; resendBtn.textContent = 'Send again'; }, 60000);
  });
  $('#wrong').addEventListener('click', function () {
    state.sent = false; // a corrected address may be sent again
    setAfter(false);
    toMail();
    emailIn.focus(); emailIn.select();
  });
  $('#playnow').addEventListener('click', function () { step('play_after_skip'); state.sent = false; state.skipped = false; state.direct = false; setAfter(true); show('q1'); });

  /* ---------- 7 confirm (link from the mail): opens the app, or the waiting-list note for held addresses ---------- */
  var lastToken = '';
  function top3Error(msg, retry) {
    $('#t-loading').hidden = true;
    $('#t-error-msg').textContent = msg;
    $('#t-retry').hidden = !retry;
    $('#t-error').hidden = false;
  }
  function openTop3(t, mode) {
    lastToken = t;
    try {
      var u = new URL(location.href);
      u.search = ''; u.searchParams.set('t', t); if (TEST) u.searchParams.set('bstest', '1');
      history[mode === 'push' ? 'pushState' : 'replaceState']({ s: 's7' }, '', u.toString());
    } catch (e) { /* ignore */ }
    show('s7', 'none');
    $('#t-loading').hidden = false; $('#t-error').hidden = true; $('#t-app').hidden = true; $('#t-held').hidden = true;
    post({ step: 'top3', t: t }).then(function (res) {
      if (!res || !res.ok) {
        var err = res && res.error;
        top3Error(err === 'app' ? 'Something went wrong. Please try again.' : err === 'expired' ? 'This link has expired. Please sign up again.' : 'We couldn’t find this link. Please sign up again.', err === 'app');
        return;
      }
      // E576 A: confirmed, open the app (personal invite link from the server); held addresses wait for Moritz' release
      // E732 A (Moritz 30.11.2026): our test addresses (blogscout26+…) get the Beta link on the programming host; real users keep alpha.blogscout.app
      if (res.app && res.app_url && /^https:\/\/(alpha\.blogscout\.app\/|blogscout-alpha\.sliplane\.app\/[A-Za-z0-9]+-beta\/)/.test(res.app_url)) {
        $('#t-app-link').href = res.app_url; // E694 A (Moritz 29.11.2026): no "Email confirmed" screen, the spinner stays until the app opens
        step('confirm_app');
        if (DEV) { $('#t-loading').hidden = true; $('#t-app').hidden = false; return; } // dev mock (localhost): show the link instead of leaving the machine
        location.replace(res.app_url);
        return;
      }
      if (res.held) { $('#t-loading').hidden = true; $('#t-held').hidden = false; step('confirm_held'); return; }
      top3Error('Something went wrong. Please try again.', true);
    }).catch(function () {
      top3Error('Couldn’t confirm your email. Please check your connection.', true);
    });
  }
  $('#t-retry').addEventListener('click', function () { openTop3(lastToken, 'replace'); });
  $('#t-restart').addEventListener('click', function () {
    try { history.replaceState({ s: 's1' }, '', location.pathname + (TEST ? '?bstest=1' : '')); } catch (e) { /* ignore */ }
    state.token = ''; params.delete('t');
    show('s1', 'none');
    step('s1_view');
  });

  // Challenge a friend: link with a short random code, counted as challenge_open when it is opened
  function code6() {
    var abc = 'abcdefghijklmnopqrstuvwxyz0123456789', out = '', buf = new Uint8Array(6);
    (window.crypto || window.msCrypto).getRandomValues(buf);
    for (var i = 0; i < 6; i++) out += abc[buf[i] % abc.length];
    return out;
  }
  var challengeCode = code6();
  function duelLink() { // with my type after the game, without it after a skip
    var played = !state.skipped && state.q_night && state.q_people && state.q_budget;
    return { played: !!played, url: 'https://get.blogscout.app/?c=' + challengeCode + '&utm_source=challenge' + (played ? '&vs=' + [state.q_night, state.q_people, state.q_budget].join('-') : '') + (TEST ? '&bstest=1' : '') };
  }
  var sent = 0;
  function markSent(btn) {
    step('challenge_sent');
    if (btn.id !== 'chal-btn') return;
    sent++;
    btn.textContent = 'Sent ✓ Send to one more →';
  }
  $$('.challenge-btn').forEach(function (btn) {
    var copied = btn.parentNode.querySelector('.copied');
    btn.addEventListener('click', function () {
      if (navigator.share) {
        var dl = duelLink();
        var msg = dl.played ? 'Hostel-type duel ⚔️ I\'m ' + typeName(state.q_night, state.q_budget) + '. Which hostel type are you? Tell me!' : 'Hostel-type duel ⚔️ Which hostel type are you? 3 taps, then tell me!';
        navigator.share({ title: 'BlogScout', text: msg, url: dl.url }).then(function () { markSent(btn); }).catch(function () { /* cancelled */ });
        return;
      }
      var challengeUrl = duelLink().url;
      var done = function () { copied.textContent = 'Link copied: ' + challengeUrl; copied.hidden = false; markSent(btn); };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(challengeUrl).then(done).catch(function () { copied.textContent = challengeUrl; copied.hidden = false; markSent(btn); });
      } else { copied.textContent = challengeUrl; copied.hidden = false; markSent(btn); }
    });
  });

  /* ---------- start ---------- */
  function init() {
    theme();
    if (DARK && DARK.addEventListener) DARK.addEventListener('change', theme);
    if (TEST) $('#testbadge').hidden = false;
    if (params.has('c')) step('challenge_open');
    // E896 A (Moritz 03.12.2026): headline per channel; stickers (s2/s3, typed) and direct keep "You found my sticker 👀",
    // social short links (utm_medium=social: ig, youtube, tiktok, reddit, threads) and the website buttons (utm_source=site) say "You found BlogScout 👀",
    // a challenge link without a type says "A friend challenged you ⚔️" (with a type: set below)
    if (CAMPAIGN === 'challenge') $('#found').textContent = 'A friend challenged you ⚔️';
    // E939 A (Moritz 03.12.2026): the app's share links (utm_source=share) say "You found BlogScout 👀" too
    else if (UTM.utm_medium === 'social' || UTM.utm_source === 'site' || UTM.utm_source === 'share') $('#found').textContent = 'You found BlogScout 👀';
    if (VS) {
      $('#found').textContent = 'A friend challenged you ⚔️';
      var d = $('#duel'); d.textContent = '';
      d.append('They\'re '); var b = document.createElement('b'); b.textContent = typeName(VS[1], VS[3]); d.append(b, '. Same hostel type as you?');
      d.hidden = false;
    }
    var t = params.get('t');
    if (t) { openTop3(t.slice(0, 200), 'replace'); return; }
    var m = /^#done=(?:(bar|street|bunk)-(meet|mid|sleep)-(cheap|fair|comfort)|skip)(-h)?$/.exec(location.hash || '');
    if (m) { // back from WhatsApp & co.: the phone reloaded the page
      state.q_night = m[1] || ''; state.q_people = m[2] || ''; state.q_budget = m[3] || ''; state.skipped = !m[1]; state.held = !!m[4];
      fill(); showDone(); return;
    }
    show('s1', 'replace');
    step('s1_view');
  }
  if (DEV) {
    var sc = document.createElement('script');
    sc.src = 'dev-mock.js';
    sc.onload = init; sc.onerror = init;
    document.body.appendChild(sc);
  } else {
    init();
  }
})();
