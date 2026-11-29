// The packs' shared widget kit, put in front of every widget's own main.js when a pack is built.
// It sits on Lightair's widget bridge (window.lightair, /lightair.js) and gives each widget:
//   - its settings applied live: every field as a CSS variable on <html> (--accent, --textSize)
//     and as a data attribute (data-palette="aqua", data-reduce-motion="true"), on load and
//     whenever the streamer changes one (Lightair sends new values without reloading the page);
//   - small helpers for names, amounts, chat lines, time and storage;
//   - Kit.alerts(): the alert flow for a skin of Lightair's alert box (one alert at a time from
//     Lightair's queue, per-kind on/off and minimums, read-aloud, Skip).
var Kit = (function () {
  var root = document.documentElement;
  var listeners = [];
  var fields = {};

  function kebab(k) { return String(k).replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase(); }

  function apply(f) {
    fields = f || {};
    Object.keys(fields).forEach(function (k) {
      var v = fields[k];
      if (typeof v === 'number') root.style.setProperty('--' + k, String(v));
      else if (typeof v === 'string' && /^(#[0-9a-f]{3,8}|rgba?\(|hsla?\()/i.test(v.trim())) root.style.setProperty('--' + k, v.trim());
      if (typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40 && !/[\n<>"]/.test(v))) {
        root.setAttribute('data-' + kebab(k), String(v));
      }
    });
    var reduce = fields.reduceMotion === true ||
      (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);
    root.classList.toggle('reduce-motion', !!reduce);
    listeners.forEach(function (fn) { try { fn(fields); } catch (e) { console.error(e); } });
  }

  if (window.lightair) {
    lightair.on('load', function (api) { apply(api.fields); });
    lightair.on('reload', function (api) { apply(api.fields); });
    lightair.on('fields', apply);
  }

  function esc(s) { return window.lightair ? lightair.escape(s) : String(s == null ? '' : s); }

  // what kind of event: follow, sub, paid, cheer, raid, redeem, message, deletion, notice
  function kind(e) {
    if (!e) return '';
    if (e.kind && e.kind.type === 'notice' && e.paid && e.paid.currency === 'CHANNEL_POINTS') return 'redeem';
    if (e.kind && e.kind.type === 'deletion') return 'deletion';
    return window.lightair ? lightair.kindOf(e) : (e.kind && e.kind.type) || '';
  }

  function name(e) { return (e && e.user && (e.user.display_name || e.user.login)) || (e && e.name) || ''; }

  // an event's amount as shown: "$25.00", "500 bits", "84 viewers", "7 months"
  function amount(e) {
    var k = kind(e);
    if (k === 'raid') return (e.kind.viewers || 0) + ' viewers';
    if (e.paid && e.paid.display) return e.paid.display;
    if (k === 'sub' && e.headline) {
      var m = /(\d+)\s*months?/i.exec(e.headline);
      if (m) return m[1] + (m[1] === '1' ? ' month' : ' months');
    }
    return '';
  }

  // the roles Lightair gives a user: broadcaster, moderator, vip, subscriber, member, verified
  function roles(e) { return (e && e.user && e.user.roles || []).map(function (r) { return String(r).toLowerCase(); }); }

  // the most important role, for a badge: broadcaster, mod, vip, sub, or ''
  function badge(e) {
    var r = roles(e);
    if (r.indexOf('broadcaster') >= 0) return 'host';
    if (r.indexOf('moderator') >= 0) return 'mod';
    if (r.indexOf('vip') >= 0) return 'vip';
    if (r.indexOf('subscriber') >= 0 || r.indexOf('member') >= 0) return 'sub';
    return '';
  }

  // a message as safe HTML: text, emotes as pictures, never the sender's own HTML
  function message(e, emoteSize) { return window.lightair ? lightair.render(e, emoteSize) : esc(e && e.text); }

  function icon(platform) { return window.lightair ? lightair.icon(platform) : ''; }

  // "{name} gave {amount}" with an event's values
  function format(template, e) { return window.lightair ? lightair.format(template, e) : String(template || ''); }

  // "2m", "1h", "now"
  function ago(ts, now) {
    var s = Math.max(0, Math.round(((now || Date.now()) - ts) / 1000));
    if (s < 45) return 'now';
    if (s < 3600) return Math.round(s / 60) + 'm';
    if (s < 86400) return Math.round(s / 3600) + 'h';
    return Math.round(s / 86400) + 'd';
  }

  // 3725 s -> "1:02:05"; 125 s -> "2:05"
  function clock(totalSeconds, alwaysHours) {
    var t = Math.max(0, Math.floor(totalSeconds));
    var h = Math.floor(t / 3600), m = Math.floor(t % 3600 / 60), s = t % 60;
    var mm = (h || alwaysHours) && m < 10 ? '0' + m : String(m);
    return (h || alwaysHours ? h + ':' : '') + mm + ':' + (s < 10 ? '0' + s : s);
  }

  function get(k, fallback) {
    var v = window.lightair && lightair.storage ? lightair.storage[k] : undefined;
    return v === undefined || v === null ? fallback : v;
  }
  function put(k, v) { if (window.lightair) lightair.store(k, v); }

  // every event Lightair has sent so far (the recent ones first given on load, then live),
  // oldest first, without repeats; fn(list, newest) runs each time it changes
  function history(fn, max) {
    var list = [], seen = {};
    max = max || 100;
    function add(e) {
      if (!e || seen[e.id]) return false;
      seen[e.id] = true;
      if (kind(e) === 'deletion') {
        var k = e.kind;
        list = list.filter(function (x) {
          return !((k.native_id && x.native_id === k.native_id) || (k.user_id && x.user && x.user.id === k.user_id));
        });
        return true;
      }
      list.push(e);
      if (list.length > max) list.shift();
      return true;
    }
    if (window.lightair) {
      lightair.on('load', function (api) { (api.recents || []).forEach(add); fn(list, null); });
      lightair.on('event', function (e) { if (add(e)) fn(list, e); });
    }
    return { list: function () { return list; } };
  }

  // The alert flow for a skin of Lightair's alert box. opts:
  //   show(e, kind, fields): put the alert on screen (return nothing)
  //   hide(): start taking it off
  //   outMs: how long hide's exit takes (default 500)
  // Fields it reads (the built-in alert box's names): duration, speak, <kind>Enabled, paidMin,
  // cheerMin, <kind>Text, <kind>Sound, volume.
  function alerts(opts) {
    var timer = null, showing = false, audio = new Audio();
    function end() {
      if (!showing) return;
      showing = false;
      clearTimeout(timer);
      try { opts.hide(); } catch (err) { console.error(err); }
      setTimeout(function () { lightair.done(); }, opts.outMs == null ? 500 : opts.outMs);
    }
    if (!window.lightair) return;
    lightair.on('skip', end);
    lightair.on('sound', function (m) {
      var a = new Audio(lightair.file(m.file));
      a.volume = Math.min(1, (+m.volume || 100) / 100);
      a.play().catch(function () {});
    });
    lightair.on('alert', function (e) {
      var f = fields, k = kind(e);
      var min = k === 'paid' ? +f.paidMin || 0 : k === 'cheer' ? +f.cheerMin || 0 : 0;
      if (f[k + 'Enabled'] === false || (e.paid && e.paid.amount < min)) return lightair.done();
      showing = true;
      try { opts.show(e, k, f); } catch (err) { console.error(err); }
      var snd = f[k + 'Sound'];
      if (snd) {
        audio.src = lightair.file(snd);
        audio.volume = Math.min(1, (+f.volume || 0) / 100);
        audio.play().catch(function () {});
      }
      if (f.speak && e.text && (k === 'paid' || k === 'cheer')) lightair.speak(e.text);
      clearTimeout(timer);
      timer = setTimeout(end, Math.max(1, +f.duration || 8) * 1000);
    });
  }

  return {
    onFields: function (fn) { listeners.push(fn); if (window.lightair && lightair.loaded) fn(fields); },
    fields: function () { return fields; },
    esc: esc, kind: kind, name: name, amount: amount, roles: roles, badge: badge, message: message,
    icon: icon, format: format, ago: ago, clock: clock, get: get, put: put, history: history, alerts: alerts
  };
})();

// Sunset Grid's theme (palette, plates, glow) and its line icons, shared by every widget.
var SG = (function () {
  var root = document.documentElement;
  var PAL = { dusk: ['#22E7FF', '29,10,66'], neon: ['#39FFB4', '18,8,58'], ember: ['#FFD166', '36,10,30'] };
  function num(v, d) { v = +v; return isFinite(v) && v === v ? v : d; }
  function theme(f) {
    var q = PAL[f.palette] || PAL.dusk, set = function (k, v) { root.style.setProperty(k, v); };
    set('--m', f.accent || '#FF3DA8');
    set('--cy', q[0]);
    set('--sun', f.sunColor || '#FF9A3C');
    set('--plate', 'rgba(' + q[1] + ',' + (num(f.plateOpacity, 90) / 100) + ')');
    set('--fs', String(num(f.textSize, 100) / 100));
    set('--g', String(num(f.glow, 14)));
  }
  Kit.onFields(theme);

  var P = {
    follow: '<circle cx="12" cy="12" r="10"/><path d="M12 7v10M7 12h10"/>',
    sub: '<polygon points="12,3 14.8,9 21,9.7 16.3,14 17.8,20.5 12,17 6.2,20.5 7.7,14 3,9.7 9.2,9"/>',
    paid: '<circle cx="12" cy="12" r="9"/><path d="M12 6v12M9.5 9.5c0-1.2 1.2-2 2.5-2s2.5.8 2.5 2-1.2 1.8-2.5 2-2.5.8-2.5 2 1.2 2 2.5 2 2.5-.8 2.5-2"/>',
    cheer: '<path d="M6 4h12l4 6-10 11L2 10z M2 10h20 M9 4l-2 6 5 11 5-11-2-6"/>',
    raid: '<path d="M4 6l7 6-7 6M12 6l7 6-7 6"/>',
    redeem: '<path d="M3 7h18v3a2 2 0 000 4v3H3v-3a2 2 0 000-4z M15 7v10"/>',
    mod: '<path d="M12 3l8 3v6c0 5-4 8-8 9-4-1-8-4-8-9V6z"/>',
    host: '<circle cx="12" cy="12" r="7"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M5 5l2 2M17 17l2 2M19 5l-2 2M7 17l-2 2"/>',
    vip: '<path d="M6 4h12l4 6-10 11L2 10z M2 10h20 M9 4l-2 6 5 11 5-11-2-6"/>',
    link: '<path d="M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1"/>'
  };
  P.sub_badge = P.sub;
  function icon(name, cls, style) {
    return '<svg class="ic ' + (cls || '') + '" viewBox="0 0 24 24" aria-hidden="true"' + (style ? ' style="' + style + '"' : '') + '>' + (P[name] || '') + '</svg>';
  }
  function months(e) { var m = /(\d+)/.exec(Kit.amount(e) || ''); return m ? +m[1] : 0; }
  function two(n) { return n < 10 ? '0' + n : String(n); }
  return { icon: icon, months: months, two: two };
})();

// Sunset Grid chat: each message on a skewed plate, newest at the bottom, the badge says the role.
var list = document.getElementById('list');
var BADGE = { host: ['host', 'var(--sun)'], mod: ['mod', '#7CF5D4'], vip: ['vip', 'var(--cy)'], sub: ['sub', 'var(--cy)'] };
var NAMEC = ['#FF9AD8', '#7CF5D4', 'var(--sun)', '#FFD166', '#B7A4FF', '#8AFFC1'];
function shown(e, f) {
  if (Kit.kind(e) !== 'message' || !e.user) return false;
  if (f.hideCommands !== false && /^\s*!/.test(e.text || '')) return false;
  var hidden = String(f.hideUsers || '').toLowerCase().split(',').map(function (s) { return s.trim(); }).filter(Boolean);
  return hidden.indexOf(Kit.name(e).toLowerCase()) < 0 && hidden.indexOf((e.user.login || '').toLowerCase()) < 0;
}
function nameColour(n) { var h = 0; for (var i = 0; i < n.length; i++) h = (h * 31 + n.charCodeAt(i)) >>> 0; return NAMEC[h % NAMEC.length]; }
function row(e, f) {
  var d = document.createElement('div');
  d.className = 'pl cm';
  d.dataset.id = e.native_id || e.id;
  d.dataset.user = e.user.id;
  var b = f.showBadges !== false ? BADGE[Kit.badge(e)] : null;
  var col = f.ownColours && e.user.color ? Kit.esc(e.user.color) : nameColour(Kit.name(e));
  d.innerHTML = '<div class="h">' + (b ? SG.icon(b[0], '', 'stroke:' + b[1]) : '') +
    '<span class="dp n cl" style="color:' + col + '">' + Kit.esc(Kit.name(e)) + '</span>' +
    (f.showPlatform !== false && e.platform ? '<img class="pfi" alt="" src="' + Kit.icon(e.platform) + '">' : '') +
    '</div><div class="t">' + Kit.message(e, '28px') + '</div>';
  return d;
}
function add(e, animate) {
  var f = Kit.fields();
  if (!shown(e, f)) return;
  var d = row(e, f);
  if (animate) d.classList.add('new');
  list.appendChild(d);
  var max = Math.max(1, +f.maxMessages || 6);
  while (list.children.length > max) list.removeChild(list.firstChild);
  var life = +f.lifetime || 0;
  if (life > 0) setTimeout(function () { d.classList.add('gone'); setTimeout(function () { d.remove(); }, 320); }, life * 1000);
}
function remove(e) {
  var k = e.kind || {};
  Array.prototype.slice.call(list.children).forEach(function (d) {
    if ((k.native_id && d.dataset.id === k.native_id) || (k.user_id && d.dataset.user === k.user_id)) d.remove();
  });
}
lightair.on('load', function (api) {
  list.innerHTML = '';
  if (!(+Kit.fields().lifetime > 0)) (api.recents || []).forEach(function (e) { add(e, false); });
});
lightair.on('event', function (e) {
  if (Kit.kind(e) === 'deletion') remove(e);
  else add(e, true);
});
