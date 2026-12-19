(function () {
  var STORAGE_KEY = 'ziv_tv_live_channels_v1';
  var COLORS = ['#0f766e', '#e11d48', '#0284c7', '#7c3aed', '#d97706', '#059669'];
  var SPEEDS = [1, 1.25, 1.5, 2, 4, 8];

  var state = {
    channels: loadChannels(),
    searchQuery: '',
    currentIdx: -1,
    hls: null,
    speedIdx: 0,
    mutedByFf: false,
    dragging: false,
    didAutoOpen: false,
    hudTimer: null,
    toastTimer: null,
  };

  var videoEl = null;

  function loadChannels() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveChannels(list) {
    state.channels = list;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list));
  }

  function parseM3u(text) {
    var lines = String(text || '').split(/\r?\n/);
    var out = [];
    var pendingName = null;
    for (var i = 0; i < lines.length; i++) {
      var line = lines[i].trim();
      if (!line) continue;
      if (line.indexOf('#EXTINF:') === 0) {
        var comma = line.lastIndexOf(',');
        pendingName = comma >= 0 ? line.slice(comma + 1).trim() : 'ערוץ';
      } else if (line.charAt(0) !== '#' && /^https?:\/\//i.test(line)) {
        var idx = out.length;
        out.push({
          number: idx + 1,
          name: pendingName || 'ערוץ ' + (idx + 1),
          url: line,
          color: COLORS[idx % COLORS.length],
        });
        pendingName = null;
      }
    }
    return out;
  }

  function fmtTime(sec) {
    if (!Number.isFinite(sec) || sec < 0) sec = 0;
    var s = Math.floor(sec);
    var m = Math.floor(s / 60);
    var r = s % 60;
    return String(m).padStart(2, '0') + ':' + String(r).padStart(2, '0');
  }

  function updateClocks() {
    var now = new Date();
    var txt = String(now.getHours()).padStart(2, '0') + ':' + String(now.getMinutes()).padStart(2, '0');
    document.getElementById('header-clock').textContent = txt;
    document.getElementById('player-clock').textContent = txt;
  }

  function showToast(text, ms) {
    var el = document.getElementById('player-toast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(state.toastTimer);
    state.toastTimer = setTimeout(function () { el.classList.add('hidden'); }, ms || 2000);
  }

  function wakeHud() {
    var hud = document.getElementById('player-hud');
    hud.classList.remove('idle');
    clearTimeout(state.hudTimer);
    if (videoEl && !videoEl.paused) {
      state.hudTimer = setTimeout(function () { hud.classList.add('idle'); }, 4000);
    }
  }

  function isFullscreen() {
    return Boolean(document.fullscreenElement || document.webkitFullscreenElement);
  }

  function updateFsLabels() {
    var lbl = isFullscreen() ? 'צא ממסך מלא' : '⛶ מסך מלא';
    document.getElementById('btn-header-fs').textContent = lbl;
    document.getElementById('btn-player-fs').textContent = lbl;
  }

  function toggleFullscreen() {
    if (!isFullscreen()) {
      var t = document.documentElement;
      var req = t.requestFullscreen || t.webkitRequestFullscreen || t.msRequestFullscreen;
      if (req) {
        try {
          var r = req.call(t);
          if (r && r.catch) r.catch(function () {});
        } catch (_) {}
      }
    } else {
      var ex = document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen;
      if (ex) {
        try {
          var er = ex.call(document);
          if (er && er.catch) er.catch(function () {});
        } catch (_) {}
      }
    }
    updateFsLabels();
  }

  function switchTab(name) {
    document.querySelectorAll('.nav-btn').forEach(function (b) {
      b.classList.toggle('active', b.dataset.tab === name);
    });
    document.querySelectorAll('.view').forEach(function (v) {
      v.classList.toggle('active', v.id === 'view-' + name);
    });
  }

  function renderChannels() {
    var grid = document.getElementById('channels-grid');
    var searchEl = document.getElementById('input-search');
    if (searchEl) searchEl.classList.toggle('hidden', state.channels.length < 6);

    document.getElementById('header-sub').textContent =
      state.channels.length > 0
        ? state.channels.length + ' ערוצים שמורים מקומית בדפדפן'
        : 'אין ערוצים עדיין — ייבא M3U בהגדרות';

    if (state.channels.length === 0) {
      grid.innerHTML =
        '<div class="empty-box" style="grid-column:1/-1;">אין ערוצים מוגדרים עדיין.<br/>עבור ללשונית <strong>"הגדרות / ייבוא M3U"</strong> והוסף רשימה משלך.</div>';
      return;
    }

    var q = (state.searchQuery || '').toLowerCase().trim();
    grid.innerHTML = '';
    state.channels.forEach(function (ch, idx) {
      if (q && ch.name.toLowerCase().indexOf(q) === -1) return;
      var card = document.createElement('div');
      card.className = 'ch-card';
      var top = document.createElement('div');
      top.className = 'ch-top';
      var numEl = document.createElement('div');
      numEl.className = 'ch-num';
      numEl.style.background = ch.color || '#0284c7';
      numEl.textContent = String(ch.number || idx + 1);
      var delEl = document.createElement('button');
      delEl.className = 'ch-del';
      delEl.type = 'button';
      delEl.textContent = 'מחק';
      top.appendChild(numEl);
      top.appendChild(delEl);
      var nameEl = document.createElement('h3');
      nameEl.className = 'ch-name';
      nameEl.textContent = String(ch.name || '');
      card.appendChild(top);
      card.appendChild(nameEl);

      card.addEventListener('click', function (ev) {
        if (ev.target && ev.target.classList.contains('ch-del')) return;
        playIndex(idx);
      });
      card.querySelector('.ch-del').addEventListener('click', function (ev) {
        ev.stopPropagation();
        state.channels.splice(idx, 1);
        saveChannels(state.channels);
        renderChannels();
      });
      grid.appendChild(card);
    });
  }

  function updatePrevNext() {
    var list = state.channels;
    if (list.length === 0) return;
    var prev = list[(state.currentIdx - 1 + list.length) % list.length];
    var next = list[(state.currentIdx + 1) % list.length];
    document.getElementById('btn-prev').textContent = '‹ ' + prev.name;
    document.getElementById('btn-next').textContent = next.name + ' ›';
  }

  function destroyHls() {
    if (state.hls) {
      try { state.hls.destroy(); } catch (_) {}
      state.hls = null;
    }
    videoEl.pause();
    videoEl.removeAttribute('src');
    videoEl.load();
  }

  function safePlay() {
    videoEl.play().catch(function () {
      videoEl.muted = true;
      videoEl.play().then(function () {
        showToast('לחץ על המסך להפעלת שמע', 2600);
        var unmute = function () {
          videoEl.muted = false;
          document.removeEventListener('click', unmute);
        };
        document.addEventListener('click', unmute, { once: true });
      }).catch(function () {});
    });
  }

  function playIndex(idx) {
    if (state.channels.length === 0) return;
    state.currentIdx = (idx + state.channels.length) % state.channels.length;
    var ch = state.channels[state.currentIdx];

    destroyHls();
    state.speedIdx = 0;
    videoEl.playbackRate = 1;
    if (state.mutedByFf) { videoEl.muted = false; state.mutedByFf = false; }
    document.getElementById('btn-speed').textContent = '1x';

    var screen = document.getElementById('player-screen');
    screen.classList.remove('hidden');
    document.getElementById('player-loading').classList.remove('hidden');
    document.getElementById('hud-badge').textContent = ch.number || state.currentIdx + 1;
    document.getElementById('hud-badge').style.background = ch.color || '#0284c7';
    document.getElementById('hud-title').textContent = ch.name;
    updatePrevNext();

    var canNative = videoEl.canPlayType('application/vnd.apple.mpegurl') !== '';
    var hasHlsJs = Boolean(window.Hls && window.Hls.isSupported());

    function tryNativeFallback() {
      if (!canNative) {
        document.getElementById('player-loading').classList.add('hidden');
        return false;
      }
      if (state.hls) {
        try { state.hls.destroy(); } catch (_) {}
        state.hls = null;
      }
      videoEl.src = ch.url;
      videoEl.addEventListener('loadedmetadata', safePlay, { once: true });
      return true;
    }

    if (hasHlsJs) {
      var mediaRecoverTries = 0;
      var networkRecoverTries = 0;
      state.hls = new window.Hls({
        enableWorker: false,
        lowLatencyMode: false,
        liveDurationInfinity: true,
        backBufferLength: 60,
        maxBufferLength: 30,
        liveSyncDurationCount: 3,
        manifestLoadingMaxRetry: 4,
        fragLoadingMaxRetry: 6,
      });
      state.hls.loadSource(ch.url);
      state.hls.attachMedia(videoEl);
      state.hls.on(window.Hls.Events.MANIFEST_PARSED, safePlay);
      state.hls.on(window.Hls.Events.ERROR, function (_e, data) {
        if (!data || !data.fatal) return;
        if (data.type === window.Hls.ErrorTypes.NETWORK_ERROR && networkRecoverTries < 3) {
          networkRecoverTries += 1;
          showToast('מנסה להתחבר מחדש לזרם...', 1800);
          setTimeout(function () { if (state.hls) state.hls.startLoad(); }, 1000);
          return;
        }
        if (data.type === window.Hls.ErrorTypes.MEDIA_ERROR && mediaRecoverTries < 2) {
          mediaRecoverTries += 1;
          if (mediaRecoverTries === 2) state.hls.swapAudioCodec();
          state.hls.recoverMediaError();
          return;
        }
        if (!tryNativeFallback()) {
          showToast('שגיאה בזרם: ' + (data.details || 'לא נתמך'), 3500);
        }
      });
    } else if (canNative) {
      videoEl.src = ch.url;
      videoEl.addEventListener('loadedmetadata', safePlay, { once: true });
    } else {
      showToast('הדפדפן לא תומך בניגון HLS', 3000);
      document.getElementById('player-loading').classList.add('hidden');
    }
    wakeHud();
  }

  function closePlayer() {
    destroyHls();
    clearTimeout(state.hudTimer);
    document.getElementById('player-screen').classList.add('hidden');
  }

  function getRange() {
    if (videoEl.seekable && videoEl.seekable.length > 0) {
      return { start: videoEl.seekable.start(0), end: videoEl.seekable.end(videoEl.seekable.length - 1) };
    }
    return { start: 0, end: Number.isFinite(videoEl.duration) ? videoEl.duration : 0 };
  }

  function updateTimeline() {
    var r = getRange();
    var tot = Math.max(0, r.end - r.start);
    var cur = Math.max(0, videoEl.currentTime - r.start);
    var pct = tot > 0 ? Math.min(100, (cur / tot) * 100) : 0;
    document.getElementById('time-cur').textContent = fmtTime(cur);
    document.getElementById('time-tot').textContent = tot > 0 ? fmtTime(tot) : 'LIVE';
    if (!state.dragging) {
      document.getElementById('timeline-fill').style.width = pct + '%';
      document.getElementById('timeline-thumb').style.left = pct + '%';
    }
    document.getElementById('btn-play').textContent = videoEl.paused ? '▶' : '❚❚';
  }

  function seekBy(delta) {
    var r = getRange();
    var target = videoEl.currentTime + delta;
    if (r.end > r.start) target = Math.max(r.start, Math.min(r.end - 2, target));
    videoEl.currentTime = target;
    showToast((delta > 0 ? '+' : '') + delta + 'ש', 1100);
    wakeHud();
  }

  function cycleSpeed() {
    state.speedIdx = (state.speedIdx + 1) % SPEEDS.length;
    var rate = SPEEDS[state.speedIdx];
    videoEl.playbackRate = rate;
    if (rate >= 4 && !videoEl.muted) { videoEl.muted = true; state.mutedByFf = true; }
    else if (rate < 4 && state.mutedByFf) { videoEl.muted = false; state.mutedByFf = false; }
    document.getElementById('btn-speed').textContent = rate + 'x';
    showToast('מהירות: ' + rate + 'x' + (rate >= 4 ? ' (שקט)' : ''), 1300);
    wakeHud();
  }

  function setMsg(txt) { document.getElementById('settings-msg').textContent = txt; }

  function loadM3uFromUrl(url, filterTerms) {
    setMsg('טוען פלייליסט...');
    return fetch(url)
      .then(function (r) { if (!r.ok) throw new Error('HTTP ' + r.status); return r.text(); })
      .then(function (txt) {
        var parsed = parseM3u(txt);
        if (Array.isArray(filterTerms) && filterTerms.length > 0) {
          var lowered = filterTerms.map(function (t) { return t.toLowerCase().trim(); }).filter(Boolean);
          var filtered = [];
          lowered.forEach(function (term) {
            parsed.forEach(function (ch) {
              if (ch.name.toLowerCase().indexOf(term) >= 0 && filtered.indexOf(ch) === -1) {
                filtered.push(ch);
              }
            });
          });
          if (filtered.length > 0) parsed = filtered;
        }
        if (parsed.length === 0) throw new Error('לא נמצאו ערוצים תקינים');
        saveChannels(parsed);
        renderChannels();
        setMsg('נטענו ' + parsed.length + ' ערוצים בהצלחה!');
        return parsed.length;
      })
      .catch(function (err) {
        setMsg('שגיאה בטעינה: ' + err.message);
        return 0;
      });
  }

  function init() {
    videoEl = document.getElementById('tv-video');
    updateClocks();
    setInterval(updateClocks, 15000);
    renderChannels();

    document.querySelectorAll('.nav-btn').forEach(function (btn) {
      btn.addEventListener('click', function () { switchTab(btn.dataset.tab); });
    });
    document.getElementById('btn-header-fs').addEventListener('click', toggleFullscreen);
    document.getElementById('btn-player-fs').addEventListener('click', function (e) { e.stopPropagation(); toggleFullscreen(); });
    document.addEventListener('fullscreenchange', updateFsLabels);
    document.addEventListener('webkitfullscreenchange', updateFsLabels);

    document.getElementById('btn-back').addEventListener('click', closePlayer);
    document.getElementById('btn-prev').addEventListener('click', function () { playIndex(state.currentIdx - 1); });
    document.getElementById('btn-next').addEventListener('click', function () { playIndex(state.currentIdx + 1); });
    document.getElementById('btn-play').addEventListener('click', function () {
      if (videoEl.paused) safePlay(); else videoEl.pause();
      wakeHud();
    });
    document.getElementById('btn-speed').addEventListener('click', cycleSpeed);
    document.getElementById('btn-live').addEventListener('click', function () {
      var r = getRange();
      if (r.end > 4) videoEl.currentTime = Math.max(0, r.end - 4);
      safePlay();
      showToast('שידור חי', 1200);
    });
    document.querySelectorAll('.ctrl-btn[data-seek]').forEach(function (btn) {
      btn.addEventListener('click', function () { seekBy(Number(btn.dataset.seek)); });
    });

    videoEl.addEventListener('timeupdate', updateTimeline);
    videoEl.addEventListener('playing', function () {
      document.getElementById('player-loading').classList.add('hidden');
      wakeHud();
    });
    videoEl.addEventListener('waiting', function () {
      document.getElementById('player-loading').classList.remove('hidden');
    });

    var pScreen = document.getElementById('player-screen');
    pScreen.addEventListener('mousemove', wakeHud);
    pScreen.addEventListener('click', wakeHud);

    var hit = document.getElementById('timeline-hit');
    var preview = document.getElementById('timeline-preview');
    function ratioOf(ev) {
      var rect = hit.getBoundingClientRect();
      return Math.max(0, Math.min(1, (ev.clientX - rect.left) / rect.width));
    }
    hit.addEventListener('pointerdown', function (ev) {
      state.dragging = true;
      try { hit.setPointerCapture(ev.pointerId); } catch (_) {}
    });
    hit.addEventListener('pointermove', function (ev) {
      var r = getRange();
      if (r.end <= r.start) return;
      var ratio = ratioOf(ev);
      preview.textContent = fmtTime((r.end - r.start) * ratio);
      preview.style.left = (ratio * 100) + '%';
      preview.classList.remove('hidden');
      if (state.dragging) {
        document.getElementById('timeline-fill').style.width = (ratio * 100) + '%';
        document.getElementById('timeline-thumb').style.left = (ratio * 100) + '%';
      }
    });
    hit.addEventListener('pointerup', function (ev) {
      if (!state.dragging) return;
      state.dragging = false;
      var r = getRange();
      if (r.end > r.start) videoEl.currentTime = r.start + (r.end - r.start) * ratioOf(ev);
      preview.classList.add('hidden');
      wakeHud();
    });
    hit.addEventListener('pointerleave', function () { if (!state.dragging) preview.classList.add('hidden'); });

    document.getElementById('btn-load-m3u-url').addEventListener('click', function () {
      var url = document.getElementById('input-m3u-url').value.trim();
      if (url) loadM3uFromUrl(url);
    });
    document.getElementById('input-m3u-file').addEventListener('change', function (ev) {
      var f = ev.target.files && ev.target.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () {
        var parsed = parseM3u(reader.result);
        if (parsed.length === 0) return setMsg('לא נמצאו ערוצים בקובץ');
        saveChannels(parsed);
        renderChannels();
        switchTab('channels');
      };
      reader.readAsText(f);
    });
    document.getElementById('btn-parse-m3u').addEventListener('click', function () {
      var parsed = parseM3u(document.getElementById('input-m3u-text').value);
      if (parsed.length === 0) return setMsg('לא נמצאו קישורי HLS תקינים בטקסט');
      saveChannels(parsed);
      renderChannels();
      setMsg('נשמרו ' + parsed.length + ' ערוצים!');
    });
    document.getElementById('btn-clear-channels').addEventListener('click', function () {
      saveChannels([]);
      renderChannels();
      setMsg('הרשימה נוקתה.');
    });
    document.getElementById('btn-add-channel').addEventListener('click', function () {
      var num = parseInt(document.getElementById('ch-num').value, 10) || state.channels.length + 1;
      var name = document.getElementById('ch-name').value.trim();
      var url = document.getElementById('ch-url').value.trim();
      if (!name || !/^https?:\/\//i.test(url)) return setMsg('הזן שם וכתובת HLS תקינה');
      state.channels.push({ number: num, name: name, url: url, color: COLORS[state.channels.length % COLORS.length] });
      saveChannels(state.channels);
      renderChannels();
      document.getElementById('ch-name').value = '';
      document.getElementById('ch-url').value = '';
      setMsg('הערוץ "' + name + '" נוסף.');
    });

    document.addEventListener('keydown', function (ev) {
      if (document.activeElement && /^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) return;
      if (ev.key === 'f' || ev.key === 'F') toggleFullscreen();
      if (!document.getElementById('player-screen').classList.contains('hidden')) {
        if (ev.key === 'Escape') closePlayer();
        if (ev.key === ' ') { ev.preventDefault(); if (videoEl.paused) safePlay(); else videoEl.pause(); }
        if (ev.key === 'ArrowLeft') seekBy(-15);
        if (ev.key === 'ArrowRight') seekBy(30);
      }
    });

    var searchEl = document.getElementById('input-search');
    if (searchEl) {
      searchEl.addEventListener('input', function () {
        state.searchQuery = searchEl.value;
        renderChannels();
      });
    }

    function decodeBase64UrlUtf8(token) {
      var b64 = token.replace(/-/g, '+').replace(/_/g, '/');
      while (b64.length % 4) b64 += '=';
      var bin = atob(b64);
      var bytes = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return new TextDecoder('utf-8').decode(bytes);
    }

    function applyUrlParams() {
      var raw = (window.location.hash || '').replace(/^#/, '') || (window.location.search || '').replace(/^\?/, '');
      if (!raw) return false;
      var params = new URLSearchParams(raw);

      // Generic direct channels loader: ?channels=<base64url JSON array of {number,name,url,color}>
      var chToken = params.get('channels');
      if (chToken) {
        try {
          var list = JSON.parse(decodeBase64UrlUtf8(chToken));
          if (Array.isArray(list)) {
            var clean = list
              .filter(function (c) { return c && typeof c.url === 'string' && /^https?:\/\//i.test(c.url); })
              .map(function (c, idx) {
                return {
                  number: Number(c.number) || idx + 1,
                  name: String(c.name || 'ערוץ ' + (idx + 1)),
                  url: c.url.trim(),
                  color: /^#[0-9a-fA-F]{6}$/.test(c.color || '') ? c.color : COLORS[idx % COLORS.length],
                };
              });
            if (clean.length > 0) {
              saveChannels(clean);
              renderChannels();
              state.didAutoOpen = true;
              var startIdx = clean.findIndex(function (c) { return c.number === 12; });
              playIndex(startIdx >= 0 ? startIdx : 0);
              return true;
            }
          }
        } catch (_) {}
      }

      var m3uUrl = params.get('m3u');
      if (!m3uUrl) return false;
      var rawFilter = params.get('filter');
      var filterTerms = rawFilter
        ? rawFilter.replace(/\+/g, ' ').split(',').map(function (t) { return t.trim(); }).filter(Boolean)
        : null;
      loadM3uFromUrl(m3uUrl, filterTerms).then(function (count) {
        if (count > 0) {
          state.didAutoOpen = true;
          playIndex(0);
        }
      });
      return true;
    }

    window.addEventListener('hashchange', applyUrlParams);

    // PWA Service Worker + Install Prompt (Windows Chrome/Edge & Android Chrome)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(function () {});
    }

    var deferredInstall = null;
    var installBtn = document.getElementById('btn-install-app');
    window.addEventListener('beforeinstallprompt', function (ev) {
      ev.preventDefault();
      deferredInstall = ev;
      if (installBtn) installBtn.classList.remove('hidden');
    });
    window.addEventListener('appinstalled', function () {
      deferredInstall = null;
      if (installBtn) installBtn.classList.add('hidden');
    });
    if (installBtn) {
      installBtn.addEventListener('click', function () {
        if (!deferredInstall) return;
        deferredInstall.prompt();
        deferredInstall.userChoice.then(function () {
          deferredInstall = null;
          installBtn.classList.add('hidden');
        }).catch(function () {});
      });
    }

    if (!applyUrlParams() && state.channels.length > 0 && !state.didAutoOpen) {
      state.didAutoOpen = true;
      playIndex(0);
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
