// RESTRICTED section: cards are stored encrypted (AES-GCM). The password unlocks them in the browser.
(function () {
  var root = document.getElementById("restricted");
  if (!root) return;
  var F = window.CodaFun, el = F.el;
  var urls = [];   // blob URLs, revoked on lock
  var session = null;   // {key, base} while unlocked, used to open Wallet passes on demand

  function base() {
    var s = document.getElementsByTagName("script");
    for (var i = 0; i < s.length; i++) if (/javascripts\/restricted\.js/.test(s[i].src)) return new URL("../restricted/", s[i].src).href;
    return "restricted/";
  }
  function hex(h) { var a = new Uint8Array(h.length / 2); for (var i = 0; i < a.length; i++) a[i] = parseInt(h.substr(i * 2, 2), 16); return a; }
  function nice(iso) {
    try { return new Date(iso + "T00:00:00").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" }); } catch (e) { return iso; }
  }

  // ---- minimal ZIP writer (stored, no compression: PNGs are already compressed) ----
  var CRC = (function () { var t = [], c, n, k; for (n = 0; n < 256; n++) { c = n; for (k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { var c = 0xFFFFFFFF; for (var i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  function zip(files) {   // files: [{name, data: Uint8Array}]
    var enc = new TextEncoder(), parts = [], central = [], offset = 0, d = new Date();
    var time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    var date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    files.forEach(function (f) {
      var name = enc.encode(f.name), crc = crc32(f.data), size = f.data.length;
      var h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, 0, true);
      h.setUint16(10, time, true); h.setUint16(12, date, true); h.setUint32(14, crc, true);
      h.setUint32(18, size, true); h.setUint32(22, size, true); h.setUint16(26, name.length, true); h.setUint16(28, 0, true);
      parts.push(h.buffer, name, f.data);
      var c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, 0, true);
      c.setUint16(12, time, true); c.setUint16(14, date, true); c.setUint32(16, crc, true);
      c.setUint32(20, size, true); c.setUint32(24, size, true); c.setUint16(28, name.length, true);
      c.setUint32(42, offset, true);
      central.push(c.buffer, name);
      offset += 30 + name.length + size;
    });
    var csize = central.reduce(function (n, p) { return n + (p.byteLength || p.length); }, 0);
    var e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
    e.setUint32(12, csize, true); e.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [e.buffer]), { type: "application/zip" });
  }

  function decryptFile(path) {
    return fetch(session.base + path).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
      var u = new Uint8Array(buf);
      return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, session.key, u.slice(12));
    });
  }
  var IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  function addToWallet(card, btn) {
    btn.disabled = true; var old = btn.textContent; btn.textContent = "Preparing...";
    decryptFile(card.pass).then(function (plain) {
      var url = URL.createObjectURL(new Blob([plain], { type: "application/vnd.apple.pkpass" }));
      if (IOS) { location.href = url; }                      // iPhone/iPad open the "Add to Apple Wallet" sheet
      else { download(url, card.download.replace(/\.png$/, ".pkpass")); }   // other devices save the file to send to an iPhone
      setTimeout(function () { URL.revokeObjectURL(url); }, 10000);
    }).catch(function () { alert("Couldn't open that pass. Try unlocking again."); })
      .then(function () { btn.disabled = false; btn.textContent = old; });
  }

  function download(url, name) {
    var a = document.createElement("a"); a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  }

  // ---- unlocking ----
  function unlock(password, status) {
    var b = base();
    return fetch(b + "cards.json").then(function (r) { return r.json(); }).then(function (m) {
      return crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]).then(function (k) {
        return crypto.subtle.deriveKey({ name: "PBKDF2", salt: hex(m.salt), iterations: m.iterations, hash: "SHA-256" }, k, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      }).then(function (key) {
        session = { key: key, base: b, manifest: m, printed: null };
        var out = [], chain = Promise.resolve();
        m.cards.forEach(function (c, i) {
          chain = chain.then(function () {
            status("Unlocking card " + (i + 1) + " of " + m.cards.length + "...");
            return fetch(b + c.file).then(function (r) { return r.arrayBuffer(); }).then(function (buf) {
              var u = new Uint8Array(buf);
              return crypto.subtle.decrypt({ name: "AES-GCM", iv: u.slice(0, 12) }, key, u.slice(12));
            }).then(function (plain) { out.push({ card: c, bytes: new Uint8Array(plain) }); });
          });
        });
        return chain.then(function () { return out; });
      });
    });
  }

  function showGate(msg) {
    root.innerHTML = "";
    var form = el("form", "rs-gate");
    form.appendChild(el("h2", "rs-h", "Restricted"));
    form.appendChild(el("p", "rs-p", "Enter the restricted password to open the ID cards."));
    var label = el("label", "", "Restricted password"), input = document.createElement("input");
    input.type = "password"; input.autocomplete = "off"; input.required = true; label.appendChild(input);
    var btn = el("button", "rs-btn", "Unlock"); btn.type = "submit";
    var err = el("div", "rs-err", msg || ""); err.setAttribute("role", "alert");
    form.appendChild(label); form.appendChild(btn); form.appendChild(err);
    form.addEventListener("submit", function (e) {
      e.preventDefault();
      btn.disabled = true; err.style.color = ""; err.textContent = "Checking...";
      unlock(input.value, function (t) { err.textContent = t; }).then(showCards, function () {
        btn.disabled = false; input.value = ""; err.style.color = ""; err.textContent = "Incorrect restricted password."; input.focus();
      });
    });
    root.appendChild(form); input.focus();
  }

  var mode = "digital";   // "digital" or "print"

  function blobUrl(bytes, type) { var u = URL.createObjectURL(new Blob([bytes], { type: type })); urls.push(u); return u; }
  function saveBlob(bytes, type, name) {
    var u = URL.createObjectURL(new Blob([bytes], { type: type })); download(u, name); setTimeout(function () { URL.revokeObjectURL(u); }, 4000);
  }

  function showCards(items) {
    items.forEach(function (it) { it.url = blobUrl(it.bytes, "image/png"); });
    root.innerHTML = "";
    var top = el("div", "rs-bar rs-bar--top");
    var tabs = el("div", "rs-toggle"); tabs.setAttribute("role", "group"); tabs.setAttribute("aria-label", "Card version");
    var tDig = el("button", "rs-tab", "Digital"), tPrint = el("button", "rs-tab", "Printable");
    tDig.type = tPrint.type = "button"; tabs.appendChild(tDig); tabs.appendChild(tPrint);
    var lock = el("button", "rs-btn rs-btn--ghost", "Lock"); lock.type = "button";
    top.appendChild(tabs); top.appendChild(lock); root.appendChild(top);
    var body = el("div", "rs-body"); root.appendChild(body);

    function render() {
      tDig.classList.toggle("rs-tab--on", mode === "digital"); tPrint.classList.toggle("rs-tab--on", mode === "print");
      tDig.setAttribute("aria-pressed", mode === "digital"); tPrint.setAttribute("aria-pressed", mode === "print");
      body.innerHTML = "";
      if (mode === "digital") renderDigital(body, items); else renderPrint(body);
    }
    tDig.addEventListener("click", function () { mode = "digital"; render(); });
    tPrint.addEventListener("click", function () { mode = "print"; render(); });
    lock.addEventListener("click", function () { urls.forEach(URL.revokeObjectURL, URL); urls = []; session = null; mode = "digital"; showGate(); });
    render();
  }

  function renderDigital(body, items) {
    var bar = el("div", "rs-bar");
    var all = el("button", "rs-btn", "Download all (.zip)"); all.type = "button";
    bar.appendChild(all); bar.appendChild(el("span", "rs-count", items.length + " digital ID cards"));
    body.appendChild(bar);
    if (!items.some(function (it) { return it.card.pass; })) {
      body.appendChild(el("p", "rs-note", "Add to Apple Wallet is switched off until the studio's Apple Developer pass certificate is set up."));
    }
    var grid = el("div", "rs-grid");
    items.forEach(function (it) {
      var c = it.card, box = el("div", "rs-card");
      var img = el("img", "rs-img"); img.src = it.url; img.alt = "ID card for " + c.name; box.appendChild(img);
      var meta = el("div", "rs-meta");
      meta.appendChild(el("div", "rs-name", c.name));
      meta.appendChild(el("div", "rs-date", "Made: " + nice(c.made)));
      meta.appendChild(el("div", "rs-date", "Updated: " + nice(c.updated)));
      if (c.note) meta.appendChild(el("div", "rs-note", "Note: " + c.note));
      var dl = el("button", "rs-btn rs-btn--small", "Download PNG"); dl.type = "button";
      dl.addEventListener("click", function () { download(it.url, c.download); });
      meta.appendChild(dl);
      var wl = el("button", "rs-btn rs-btn--small rs-btn--wallet", "Add to Apple Wallet"); wl.type = "button";
      if (c.pass) { wl.addEventListener("click", function () { addToWallet(c, wl); }); }
      else { wl.disabled = true; wl.title = "Needs the Apple Developer pass certificate (not set up yet)"; }
      meta.appendChild(wl); box.appendChild(meta); grid.appendChild(box);
    });
    body.appendChild(grid);
    all.addEventListener("click", function () {
      saveBlob(zip(items.map(function (it) { return { name: it.card.download, data: it.bytes }; })), "application/zip", "CodaCode-ID-Cards.zip");
    });
  }

  function loadPrinted(status) {
    if (session.printed) return Promise.resolve(session.printed);
    var cards = session.manifest.cards.filter(function (c) { return c.print; }), out = [], chain = Promise.resolve();
    cards.forEach(function (c, i) {
      chain = chain.then(function () {
        status("Unlocking printable card " + (i + 1) + " of " + cards.length + "...");
        return decryptFile(c.print.file).then(function (plain) {
          var bytes = new Uint8Array(plain);
          out.push({ card: c, print: c.print, bytes: bytes, url: blobUrl(bytes, "image/png") });
        });
      });
    });
    return chain.then(function () { session.printed = out; return out; });
  }

  function renderPrint(body) {
    var msg = el("p", "rs-note", "Unlocking printable cards..."); body.appendChild(msg);
    var s = session;
    loadPrinted(function (t) { msg.textContent = t; }).then(function (items) {
      if (session !== s || mode !== "print") return;
      body.innerHTML = "";
      var bar = el("div", "rs-bar");
      var all = el("button", "rs-btn", "Download all printable cards (.zip)"); all.type = "button";
      bar.appendChild(all);
      var sheet = session.manifest.sheet, sh = null, sheetCut = session.manifest.sheetCut, shc = null;
      if (sheet) {
        sh = el("button", "rs-btn rs-btn--sheet", "Download US Letter card sheet (PDF)"); sh.type = "button"; bar.appendChild(sh);
      }
      if (sheetCut) {
        shc = el("button", "rs-btn rs-btn--sheet", "Download card sheet with cut lines (PDF)"); shc.type = "button"; bar.appendChild(shc);
      }
      bar.appendChild(el("span", "rs-count", items.length + " printable cards"));
      body.appendChild(bar);
      body.appendChild(el("p", "rs-note", "Printable cards are 3.375 \u00D7 2.125 in (85.6 \u00D7 54 mm, the standard ID card size) at 600 DPI, with larger text and a bigger barcode than the digital cards." +
        (sheet ? " The US Letter sheet (landscape) puts " + sheet.cardsPerPage + " cards on each page at their true size, with crop marks (" + sheet.pages + (sheet.pages === 1 ? " page" : " pages") + ", updated " + nice(sheet.updated) + "). Print it at 100% / Actual size." + (sheetCut ? " The cut-lines version has a thin dashed gray outline around every card instead of crop marks, to cut along." : "") : "")));
      var grid = el("div", "rs-grid rs-grid--print");
      items.forEach(function (it) {
        var c = it.card, pr = it.print, box = el("div", "rs-card");
        var img = el("img", "rs-img rs-img--print"); img.src = it.url; img.alt = "Printable ID card for " + c.name; box.appendChild(img);
        var meta = el("div", "rs-meta");
        meta.appendChild(el("div", "rs-name", c.name));
        meta.appendChild(el("div", "rs-date", "Made: " + nice(pr.made)));
        meta.appendChild(el("div", "rs-date", "Updated: " + nice(pr.updated)));
        if (c.note) meta.appendChild(el("div", "rs-note", "Note: " + c.note));
        var dl = el("button", "rs-btn rs-btn--small", "Download PNG"); dl.type = "button";
        dl.addEventListener("click", function () { download(it.url, pr.download); });
        meta.appendChild(dl); box.appendChild(meta); grid.appendChild(box);
      });
      body.appendChild(grid);
      all.addEventListener("click", function () {
        saveBlob(zip(items.map(function (it) { return { name: it.print.download, data: it.bytes }; })), "application/zip", "CodaCode-Printable-ID-Cards.zip");
      });
      function wireSheet(btn, info) {
        if (!btn) return;
        btn.addEventListener("click", function () {
          btn.disabled = true; var old = btn.textContent; btn.textContent = "Preparing...";
          decryptFile(info.file).then(function (plain) { saveBlob(plain, "application/pdf", info.download); })
            .catch(function () { alert("Couldn't open the card sheet. Try unlocking again."); })
            .then(function () { btn.disabled = false; btn.textContent = old; });
        });
      }
      wireSheet(sh, sheet); wireSheet(shc, sheetCut);
    }).catch(function () { msg.textContent = "Couldn't unlock the printable cards. Try locking and unlocking again."; });
  }

  showGate();
})();
