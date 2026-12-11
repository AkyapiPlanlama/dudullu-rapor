/* Haftalık rapor sayfaları için küçük çalıştırıcı: <x-dc> şablonu + text/x-dc betiği */
(function () {
  'use strict';
  var st = document.createElement('style');
  st.textContent = 'x-dc{display:none!important}';
  document.head.appendChild(st);

  // ---------- DCLogic ----------
  function DCLogic(props) { this.props = props || {}; this.state = {}; }
  DCLogic.prototype.setState = function (u, cb) {
    var cur = this.state || {};
    var part = typeof u === 'function' ? u(cur, this.props) : u;
    if (part) this.state = Object.assign({}, cur, part);
    if (this.__schedule) this.__schedule();
    if (cb) Promise.resolve().then(cb);
  };
  DCLogic.prototype.forceUpdate = function () { if (this.__schedule) this.__schedule(); };
  window.DCLogic = DCLogic;

  // ---------- şablon derleme ----------
  var HOLE = /\{\{([\s\S]+?)\}\}/g;
  var fnCache = {};
  function exprFn(src) {
    src = src.trim();
    if (!fnCache[src]) {
      try { fnCache[src] = new Function('s', 'with(s){return (' + src + ');}'); }
      catch (e) { fnCache[src] = function () { return undefined; }; }
    }
    return fnCache[src];
  }
  function parts(str) {
    var out = [], last = 0, m; HOLE.lastIndex = 0;
    while ((m = HOLE.exec(str))) { if (m.index > last) out.push(str.slice(last, m.index)); out.push(exprFn(m[1])); last = HOLE.lastIndex; }
    if (last < str.length) out.push(str.slice(last));
    return out;
  }
  function hasHole(str) { HOLE.lastIndex = 0; return HOLE.test(str); }

  function compile(node) {
    if (node.nodeType === 3) {
      var t = node.nodeValue;
      return hasHole(t) ? { k: 'text', p: parts(t) } : { k: 'text', s: t };
    }
    if (node.nodeType !== 1) return null;
    var tag = node.localName;
    var kids = [];
    for (var c = node.firstChild; c; c = c.nextSibling) { var x = compile(c); if (x) kids.push(x); }
    if (tag === 'sc-for') return { k: 'for', list: parts(node.getAttribute('list') || ''), as: node.getAttribute('as') || 'item', kids: kids };
    if (tag === 'sc-if') return { k: 'if', val: parts(node.getAttribute('value') || ''), kids: kids };
    var attrs = [];
    for (var i = 0; i < node.attributes.length; i++) {
      var a = node.attributes[i];
      if (/^hint-placeholder/.test(a.name)) continue;
      attrs.push({ n: a.name.replace(/^dc-/, ''), raw: a.value, p: hasHole(a.value) ? parts(a.value) : null, x: (/^\s*\{\{\s*([\w.]+)\s*\}\}\s*$/.exec(a.value) || [])[1] || '' });
    }
    return { k: 'el', tag: node.tagName, ns: node.namespaceURI, attrs: attrs, kids: kids };
  }

  function evalParts(p, scope) {
    if (p.length === 1 && typeof p[0] === 'function') { try { return p[0](scope); } catch (e) { return undefined; } }
    var s = '';
    for (var i = 0; i < p.length; i++) {
      if (typeof p[i] === 'function') { var v; try { v = p[i](scope); } catch (e) { v = ''; } s += (v === undefined || v === null || v === false) ? '' : v; }
      else s += p[i];
    }
    return s;
  }

  // şablon → sanal düğümler
  function build(t, scope, out) {
    if (t.k === 'text') { var v = t.s !== undefined ? t.s : evalParts(t.p, scope); out.push({ text: v === undefined || v === null || v === false ? '' : String(v) }); return; }
    if (t.k === 'if') { if (evalParts(t.val, scope)) for (var i = 0; i < t.kids.length; i++) build(t.kids[i], scope, out); return; }
    if (t.k === 'for') {
      var list = evalParts(t.list, scope) || [];
      for (var j = 0; j < list.length; j++) {
        var sc = Object.create(scope); sc[t.as] = list[j];
        for (var q = 0; q < t.kids.length; q++) build(t.kids[q], sc, out);
      }
      return;
    }
    var props = {};
    var edit = false, hide = false;
    for (var a = 0; a < t.attrs.length; a++) {
      var at = t.attrs[a];
      if (VIEWER && at.x && /^on/i.test(at.n) && EDIT.test(at.x)) { edit = true; if (HIDE.test(at.x)) hide = true; continue; }
      props[at.n] = at.p ? evalParts(at.p, scope) : at.raw;
    }
    if (edit && (t.tag === 'INPUT' || t.tag === 'TEXTAREA')) props.readonly = true;
    if (edit && t.tag !== 'INPUT' && t.tag !== 'TEXTAREA') props.style = (props.style || '') + ';cursor:default';
    if (hide) props.style = (props.style || '') + ';display:none';
    var kids = [];
    for (var k = 0; k < t.kids.length; k++) build(t.kids[k], scope, kids);
    out.push({ tag: t.tag, ns: t.ns, props: props, kids: kids });
  }

  // ---------- DOM eşitleme ----------
  var EVT = { onclick: 'click', ondoubleclick: 'dblclick', onkeydown: 'keydown', onkeyup: 'keyup', onpaste: 'paste', onblur: 'focusout', onfocus: 'focusin', oninput: 'input',
    onpointerdown: 'pointerdown', onpointermove: 'pointermove', onpointerup: 'pointerup', onpointercancel: 'pointercancel', onmouseenter: 'mouseenter', onmouseleave: 'mouseleave', onwheel: 'wheel', onsubmit: 'submit' };
  function evName(name, el) {
    var n = name.toLowerCase();
    if (n === 'onchange') {
      var tg = el.localName, ty = (el.getAttribute('type') || '').toLowerCase();
      if ((tg === 'input' && ty !== 'file' && ty !== 'checkbox' && ty !== 'radio') || tg === 'textarea') return 'input';
      return 'change';
    }
    return EVT[n] || null;
  }
  function setHandler(el, ev, fn) {
    el.__h = el.__h || {};
    if (!el.__h[ev]) el.addEventListener(ev, function (e) { var f = el.__h[ev]; if (typeof f === 'function') f(e); });
    el.__h[ev] = fn;
  }
  function applyProps(el, v, old) {
    var p = v.props, o = old || {};
    for (var n in p) {
      var val = p[n], ln = n.toLowerCase();
      if (ln === 'ref') { if (typeof val === 'function' && !el.__ref) { el.__ref = val; (function (f) { refQueue.push(function () { f(el); }); })(val); } else if (typeof val === 'function') el.__ref = val; continue; }
      if (ln.slice(0, 2) === 'on' && (typeof val === 'function' || val === undefined || val === null)) { var ev = evName(n, el); if (ev) setHandler(el, ev, val); continue; }
      if (ln === 'value' && (el.localName === 'input' || el.localName === 'textarea' || el.localName === 'select')) {
        var sv = val === undefined || val === null ? '' : String(val);
        if (el.value !== sv) el.value = sv;
        if (el.localName === 'select') el.__val = sv;
        continue;
      }
      if (ln === 'readonly' || ln === 'disabled' || ln === 'checked') {
        var b = val === true || val === '' || val === 'true' || val === ln;
        if (ln === 'checked') el.checked = b; else el[ln === 'readonly' ? 'readOnly' : 'disabled'] = b;
        continue;
      }
      if (o[n] === val && el.hasAttribute(n) === (val !== false && val !== null && val !== undefined)) continue;
      if (val === false || val === null || val === undefined) { if (/^aria-/.test(ln) && val === false) el.setAttribute(n, 'false'); else el.removeAttribute(n); }
      else if (val === true) el.setAttribute(n, /^aria-/.test(ln) ? 'true' : '');
      else { var sv2 = String(val); if (n === 'src' && window.__ghDraftImg && /^assets\/saha\//.test(sv2)) window.__ghDraftImg(el, sv2); el.setAttribute(n, sv2); }
    }
    for (var m in o) if (!(m in p) && m.slice(0, 2).toLowerCase() !== 'on' && m !== 'ref') el.removeAttribute(m);
  }
  function create(v) {
    if (v.text !== undefined) return document.createTextNode(v.text);
    var el = v.ns && v.ns !== 'http://www.w3.org/1999/xhtml' ? document.createElementNS(v.ns, v.tag) : document.createElement(v.tag.toLowerCase());
    applyProps(el, v, null); el.__v = v;
    for (var i = 0; i < v.kids.length; i++) el.appendChild(create(v.kids[i]));
    if (el.localName === 'select' && el.__val !== undefined) el.value = el.__val;
    return el;
  }
  function same(dom, v) {
    if (v.text !== undefined) return dom.nodeType === 3;
    return dom.nodeType === 1 && dom.__v && dom.__v.tag === v.tag && dom.__v.ns === v.ns;
  }
  function dropRefs(dom) {
    if (dom.nodeType !== 1) return;
    if (dom.__ref) { try { dom.__ref(null); } catch (e) {} }
    for (var c = dom.firstChild; c; c = c.nextSibling) dropRefs(c);
  }
  function patchKids(parent, vs) {
    var doms = Array.prototype.slice.call(parent.childNodes);
    for (var i = 0; i < vs.length; i++) {
      var d = doms[i], v = vs[i];
      if (!d) { parent.appendChild(create(v)); continue; }
      if (!same(d, v)) { var n = create(v); dropRefs(d); parent.replaceChild(n, d); continue; }
      if (v.text !== undefined) { if (d.nodeValue !== v.text) d.nodeValue = v.text; continue; }
      var old = d.__v ? d.__v.props : null;
      applyProps(d, v, old); d.__v = v;
      patchKids(d, v.kids);
      if (d.localName === 'select' && d.__val !== undefined && d.value !== d.__val) d.value = d.__val;
    }
    for (var j = doms.length - 1; j >= vs.length; j--) { dropRefs(doms[j]); parent.removeChild(doms[j]); }
  }
  var refQueue = [];


  // ---------- GitHub: ortak veri deposu ----------
  // Sayfaların sakladığı veriler (yüklenen Excel/DXF sonuçları, tablolar) data/store.json'da herkes için tutulur.
  // Yazma yalnızca GitHub anahtarı girilmiş tarayıcıda olur; anahtar sadece o tarayıcıda saklanır.
  var SHARED = /^(il1_|il2_|ilerleme_toplam|blok_genel|ihale_durum|kesit3d_|iksa_dxf|personel_makine|verimlilik|plan2hafta|saha_media)/;
  var LS = window.localStorage, P = Storage.prototype;
  // görüntüleme modu: anahtarı olmayan (ve adresinde ?duzenle olmayan) tarayıcıda düzenleme araçları gizlenir
  var EDIT = /^(addRow|delRow|onStart|onStartBlur|r\.ch\w*|r\.ch\.\w+|r\.ps\w*|r\.ps\.\w+|r\.paste\w*|r\.bl\w*|r\.kd\w*|r\.key\w*|r\.fo\w*|r\.toggle|o\.pick|P\.(add|del)|M\.(add|del)|m\.on\w+|paint\w+|clearSel|clearAll|onFile|acUp|dxUp|onUp|rfUp)$/;
  var HIDE = /^(addRow|delRow|P\.(add|del)|M\.(add|del))$/;
  var _get = P.getItem, _set = P.setItem, _rem = P.removeItem;
  var STORE = {}, storeReady = null, dirty = false, saveT = null;
  var lastGesture = 0;
  ['change', 'input', 'click', 'keydown', 'paste', 'drop'].forEach(function (ev) { window.addEventListener(ev, function (e) { if (e.isTrusted) lastGesture = Date.now(); }, true); });
  var m = /^([a-z0-9-]+)\.github\.io$/i.exec(location.hostname);
  // Cloudflare Pages (şirket içi, e-posta kontrollü yayın): kaynak proje sabit
  var CF = /\.pages\.dev$/i.test(location.hostname) || window.DC_REPO;
  if (!m && CF) m = [location.hostname, 'AkyapiPlanlama'];
  if (/[?&]duzenle\b/.test(location.search)) { try { _set.call(LS, 'dc_edit', '1'); } catch (e) {} }
  var VIEWER = !!m && !(function () { try { return _get.call(LS, 'gh_token') || _get.call(LS, 'dc_edit'); } catch (e) { return false; } })();
  window.__dcViewer = VIEWER; // görüntüleme modunda 4D'de döşeme seçimi kapalı
  if (VIEWER) { var vs = document.createElement('style'); vs.textContent = 'label:has(input[type=file]){display:none!important}'; document.head.appendChild(vs); }
  var REPO = m ? (CF ? { owner: 'AkyapiPlanlama', name: 'dudullu-rapor' } : { owner: m[1], name: (location.pathname.split('/')[1] || '') }) : null;
  function token() { try { return _get.call(LS, 'gh_token') || ''; } catch (e) { return ''; } }
  P.getItem = function (k) { if (this === LS && SHARED.test(k) && Object.prototype.hasOwnProperty.call(STORE, k)) return STORE[k]; return _get.call(this, k); };
  P.setItem = function (k, v) {
    if (this === LS && SHARED.test(k)) {
      v = String(v); var ch = STORE[k] !== v; STORE[k] = v;
      // anahtar varsa kaydet; yoksa yalnızca kullanıcı az önce bir şey yaptıysa (dosya seçme, tıklama, yazma) anahtar sor
      if (ch && REPO && (token() || Date.now() - lastGesture < 20000)) { dirty = true; clearTimeout(saveT); saveT = setTimeout(saveStore, 1500); }
    }
    try { return _set.call(this, k, v); } catch (e) {}
  };
  P.removeItem = function (k) { if (this === LS && SHARED.test(k) && k in STORE) { delete STORE[k]; if (token()) { dirty = true; clearTimeout(saveT); saveT = setTimeout(saveStore, 1500); } } return _rem.call(this, k); };
  // Yayın düzeni: herkes 'main' dalındaki (yayındaki) veriyi görür. Anahtarı olan sahip ise 'taslak' dalında çalışır;
  // yaptığı her kayıt taslağa gider ve "Raporu Güncelle" düğmesine basana kadar yayına çıkmaz.
  var DRAFT = 'taslak', LIVE = 'main';
  var OWNER = !!REPO && !!token();
  function pagesStore() { return fetch('data/store.json?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : {}; }).catch(function () { return {}; }); }
  storeReady = (OWNER
    ? api('data/store.json?ref=' + DRAFT + '&t=' + Date.now(), { cache: 'no-store', headers: { 'Accept': 'application/vnd.github.raw+json' } }).then(function (r) { if (!r.ok) throw 0; return r.json(); }).catch(pagesStore)
    : pagesStore()).then(function (j) { if (j && typeof j === 'object') STORE = j; });

  function b64(str) { return btoa(unescape(encodeURIComponent(str))); }
  function blobB64(blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1]); }; r.onerror = rej; r.readAsDataURL(blob); }); }
  function api(path, opt) {
    opt = opt || {}; opt.headers = Object.assign({ 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + token() }, opt.headers || {});
    return fetch('https://api.github.com/repos/' + REPO.owner + '/' + REPO.name + '/contents/' + path, opt);
  }
  function putFile(path, contentB64, msg, tries) {
    if (!REPO) return Promise.reject(new Error('GitHub dışında kayıt yapılamaz'));
    if (!token()) return askToken().then(function () { return putFile(path, contentB64, msg, tries); });
    return api(path + '?ref=' + DRAFT + '&t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; }).then(function (cur) {
      var body = { message: msg || ('Güncelleme: ' + path), content: contentB64, branch: DRAFT }; if (cur && cur.sha) body.sha = cur.sha;
      return api(path, { method: 'PUT', body: JSON.stringify(body) });
    }).then(function (r) {
      if (r.status === 409 && (tries || 0) < 2) return putFile(path, contentB64, msg, (tries || 0) + 1);
      if (r.status === 401 || r.status === 403) { try { _rem.call(LS, 'gh_token'); } catch (e) {} throw new Error('GitHub anahtarı geçersiz veya yetkisiz'); }
      if (!r.ok) throw new Error('GitHub kaydı başarısız (' + r.status + ')');
      return r.json();
    });
  }
  function saveStore() {
    if (!dirty) return; dirty = false;
    toast('Kaydediliyor…', '#5A6572');
    putFile('data/store.json', b64(JSON.stringify(STORE)), 'Rapor verisi güncellendi').then(function () { toast('Taslağa kaydedildi · Yayınlamak için "Raporu Güncelle"', '#2FA866'); }, function (e) { dirty = true; toast(e && /girilmedi/.test(e.message) ? 'Kaydedilmedi · Değişiklik sadece bu bilgisayarda görünür' : 'Kaydedilemedi: ' + e.message, '#C9302C'); });
  }
  window.ghEnabled = function () { return !!REPO; };
  // taslakta olup henüz yayınlanmamış saha fotoğrafı: sitede yoksa sahibin anahtarıyla taslaktan çekilir (gizli projede de çalışır)
  if (OWNER) window.__ghDraftImg = function (el, p) {
    el.onerror = function () { el.onerror = null; api(p + '?ref=' + DRAFT, { headers: { 'Accept': 'application/vnd.github.raw+json' } }).then(function (r) { return r.ok ? r.blob() : null; }).then(function (b) { if (b) el.src = URL.createObjectURL(b); }).catch(function () {}); };
  };
  function gh(path, opt) {
    opt = opt || {}; opt.headers = Object.assign({ 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + token() }, opt.headers || {});
    return fetch('https://api.github.com/repos/' + REPO.owner + '/' + REPO.name + path, opt);
  }
  var pubBtn = null, pubBusy = false;
  function publish() {
    if (pubBusy) return; pubBusy = true; pubBtn.textContent = 'Güncelleniyor…'; pubBtn.style.opacity = '.75';
    var finish = function () { pubBusy = false; pubBtn.textContent = 'Raporu Güncelle'; pubBtn.style.opacity = '1'; };
    // önce bekleyen kayıt varsa taslağa yaz, sonra taslağı yayına al
    var pending = dirty ? new Promise(function (res) { clearTimeout(saveT); dirty = false; putFile('data/store.json', b64(JSON.stringify(STORE)), 'Rapor verisi güncellendi').then(res, res); }) : Promise.resolve();
    pending.then(function () { return gh('/merges', { method: 'POST', body: JSON.stringify({ base: LIVE, head: DRAFT, commit_message: 'Rapor yayınlandı' }) }); }).then(function (r) {
      if (r.status === 204) { toast('Rapor zaten güncel · Yayınlanacak yeni değişiklik yok', '#5A6572'); }
      else if (r.status === 201) { toast('Rapor güncellendi · Yaklaşık 1 dakika içinde linkte herkese yansır', '#2FA866'); }
      else throw new Error(String(r.status));
      finish();
    }).catch(function (e) { toast('Güncellenemedi (' + (e && e.message || 'hata') + ')', '#C9302C'); finish(); });
  }
  function placePub() {
    if (!pubBtn) return;
    var path = document.querySelector('path[d="M12 16V4M7 9l5-5 5 5M5 20h14"]');
    var lab = path && path.closest('label');
    if (!lab || !lab.getBoundingClientRect().width) { pubBtn.style.display = 'none'; return; }
    pubBtn.style.display = 'inline-flex';
    var w = pubBtn.offsetWidth || 130;
    // geniş ekranda sekmelerle ok arasındaki boşluğa oturur; dar ekranda ok sağa sabitlenir ve düğmeye yer açılır
    var prev = lab.previousElementSibling, free = prev ? lab.getBoundingClientRect().left - prev.getBoundingClientRect().right : 999;
    if (free < w + 16 && !lab.__pubFix) { lab.__pubFix = 1; lab.style.position = 'sticky'; lab.style.right = '0'; lab.style.marginLeft = (w + 16) + 'px'; lab.style.boxShadow = '-' + (w + 20) + 'px 0 0 0 #D5D9DE'; }
    var r = lab.getBoundingClientRect();
    pubBtn.style.top = (r.top + window.scrollY + (r.height - 40) / 2) + 'px';
    pubBtn.style.left = (r.left + window.scrollX - w - 8) + 'px';
  }
  function makePub() {
    if (!OWNER || pubBtn) return;
    pubBtn = document.createElement('button'); pubBtn.type = 'button'; pubBtn.textContent = 'Raporu Güncelle';
    pubBtn.title = 'Taslaktaki tüm değişiklikleri yayına al (sadece sizde görünür)';
    pubBtn.style.cssText = 'position:absolute;z-index:9990;height:40px;padding:0 16px;border:0;border-radius:999px;background:#FF6A13;color:#fff;font:600 11px Inter,Arial,sans-serif;cursor:pointer;display:none;align-items:center;white-space:nowrap;box-shadow:0 4px 14px rgba(255,106,19,.3);transition:opacity .2s';
    pubBtn.addEventListener('click', publish);
    document.body.appendChild(pubBtn);
    window.addEventListener('resize', placePub); window.addEventListener('scroll', placePub, true);
    setInterval(placePub, 1000);
  }
  window.__ghPlacePub = function () { makePub(); placePub(); };
  window.ghPutFile = function (path, blob, msg) { return blobB64(blob).then(function (c) { return putFile(path, c, msg); }).then(function () { return path; }); };

  var toastEl = null, toastT = null;
  function toast(txt, bg) {
    if (!toastEl) { toastEl = document.createElement('div'); toastEl.style.cssText = 'position:fixed;left:50%;bottom:22px;transform:translateX(-50%);z-index:99999;padding:10px 18px;border-radius:999px;color:#fff;font:600 13px Inter,Arial,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.25);transition:opacity .3s'; document.body.appendChild(toastEl); }
    toastEl.textContent = txt; toastEl.style.background = bg; toastEl.style.opacity = '1';
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.style.opacity = '0'; }, 5000);
  }
  function askToken() {
    return new Promise(function (res, rej) {
      var bg = document.createElement('div'); bg.style.cssText = 'position:fixed;inset:0;z-index:99998;background:rgba(27,36,51,.45);display:flex;align-items:center;justify-content:center;font-family:Inter,Arial,sans-serif';
      bg.innerHTML = '<div style="background:#fff;border-radius:20px;padding:22px 24px;width:min(440px,92vw);box-shadow:0 20px 50px rgba(0,0,0,.3);color:#1B2433"><div style="font-size:17px;font-weight:700">GitHub Anahtarı</div><div style="font-size:13px;color:#5A6572;margin:8px 0 14px;line-height:1.45">Yüklediğiniz dosyanın herkese yansıması için GitHub anahtarınızı bir kez girin. Anahtar yalnızca bu tarayıcıda saklanır.</div><input type="password" placeholder="github_pat_…" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #CBD1D7;border-radius:10px;font:14px Inter,Arial,sans-serif"><div style="display:flex;justify-content:flex-end;gap:8px;margin-top:14px"><button data-x style="padding:9px 16px;border-radius:999px;border:1px solid #CBD1D7;background:#fff;font:600 13px Inter,Arial,sans-serif;cursor:pointer">Vazgeç</button><button data-ok style="padding:9px 16px;border-radius:999px;border:0;background:#1B1B1D;color:#fff;font:600 13px Inter,Arial,sans-serif;cursor:pointer">Kaydet</button></div></div>';
      document.body.appendChild(bg);
      var inp = bg.querySelector('input'); inp.focus();
      bg.querySelector('[data-x]').onclick = function () { bg.remove(); rej(new Error('Anahtar girilmedi')); };
      bg.querySelector('[data-ok]').onclick = function () { var v = inp.value.trim(); if (!v) return; try { _set.call(LS, 'gh_token', v); } catch (e) {} bg.remove(); res(); };
    });
  }

  // ---------- başlatma ----------
  function boot() {
    var xdc = document.querySelector('x-dc'); if (!xdc) return;
    var helmet = xdc.querySelector('helmet');
    if (helmet) { while (helmet.firstChild) document.head.appendChild(helmet.firstChild); helmet.remove(); }
    var tpl = [];
    for (var c = xdc.firstChild; c; c = c.nextSibling) { var x = compile(c); if (x) tpl.push(x); }
    var sc = document.querySelector('script[type="text/x-dc"]');
    var props = {};
    if (sc) {
      try { var dp = JSON.parse(sc.getAttribute('data-props') || '{}'); Object.keys(dp).forEach(function (k) { if (k[0] !== '$' && dp[k] && typeof dp[k] === 'object' && 'default' in dp[k]) props[k] = dp[k].default; }); } catch (e) {}
    }
    var Comp = null;
    if (sc) { try { Comp = new Function('DCLogic', sc.textContent + '\n;return typeof Component !== "undefined" ? Component : null;')(DCLogic); } catch (e) { console.error(e); } }
    var inst = Comp ? new Comp(props) : new DCLogic(props);
    if (!inst.state) inst.state = {};
    var root = document.createElement('div'); root.className = 'dc-root';
    xdc.parentNode.insertBefore(root, xdc); xdc.remove();
    var queued = false;
    function render() {
      queued = false;
      var vals = {};
      try { vals = (typeof inst.renderVals === 'function' ? inst.renderVals() : {}) || {}; } catch (e) { console.error(e); }
      var scope = Object.create(window); Object.keys(vals).forEach(function (k) { scope[k] = vals[k]; });
      var vs = []; for (var i = 0; i < tpl.length; i++) build(tpl[i], scope, vs);
      patchKids(root, vs);
      if (VIEWER) Array.prototype.forEach.call(root.querySelectorAll('div'), function (d) { if (d.childElementCount === 0 && d.textContent.trim() === 'İlerleme Giriş Paneli' && d.parentElement) d.parentElement.style.display = 'none'; });
      var q = refQueue; refQueue = []; q.forEach(function (f) { try { f(); } catch (e) { console.error(e); } });
      if (window.__ghPlacePub) window.__ghPlacePub();
    }
    inst.__schedule = function () { if (!queued) { queued = true; Promise.resolve().then(render); } };
    render();
    if (typeof inst.componentDidMount === 'function') { try { inst.componentDidMount(); } catch (e) { console.error(e); } }
    window.addEventListener('pagehide', function () { if (typeof inst.componentWillUnmount === 'function') try { inst.componentWillUnmount(); } catch (e) {} });
  }
  var domReady = new Promise(function (r) { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', r); else r(); });
  Promise.all([domReady, storeReady]).then(boot);
})();
