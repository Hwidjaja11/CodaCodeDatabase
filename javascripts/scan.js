// CodaScan: reads the 16-digit Code 128 barcode on a CodaCode ID card or Apple Wallet pass.
// Works from a camera or from a photo/screenshot, entirely in the browser (nothing is uploaded).
(function () {
  var P = ["212222","222122","222221","121223","121322","131222","122213","122312","132212","221213","221312","231212","112232","122132","122231","113222","123122","123221","223211","221132","221231","213212","223112","312131","311222","321122","321221","312212","322112","322211","212123","212321","232121","111323","131123","131321","112313","132113","132311","211313","231113","231311","112133","112331","132131","113123","113321","133121","313121","211331","231131","213113","213311","213131","311123","311321","331121","312113","312311","332111","314111","221411","431111","111224","111422","121124","121421","141122","141221","112214","112412","122114","122411","142112","142211","241211","221114","413111","241112","134111","111242","121142","121241","114212","124112","124211","411212","421112","421211","212141","214121","412121","111143","111341","131141","114113","114311","411113","411311","113141","114131","311141","411131","211412","211214","211232","2331112"];
  var N = P.map(function (s) { return s.split("").map(Number); });

  // ---- decoder ----
  function sym(runs, i, n) {
    var t = 0, k;
    for (k = 0; k < n; k++) t += runs[i + k];
    var m = t / (n === 7 ? 13 : 11);
    if (m < 0.8) return -1;
    var lo = n === 7 ? 106 : 0, hi = n === 7 ? 106 : 105, best = -1, bestErr = 1e9;
    for (var v = lo; v <= hi; v++) {
      var p = N[v], err = 0, dev = 0;
      for (k = 0; k < n; k++) { var d = Math.abs(runs[i + k] / m - p[k]); err += d * d; if (d > dev) dev = d; }
      if (dev < 1.0 && err < bestErr) { bestErr = err; best = v; }
    }
    return best;
  }

  function decodeRuns(runs) {
    for (var s = 0; s + 13 <= runs.length; s += 2) {
      if (sym(runs, s, 6) !== 105) continue;       // start code C
      var vals = [105], pos = s + 6, ok = false;
      while (pos + 6 <= runs.length) {
        if (pos + 7 <= runs.length && sym(runs, pos, 7) === 106) { ok = true; break; }
        var v = sym(runs, pos, 6);
        if (v < 0 || v > 99) break;
        vals.push(v); pos += 6;
      }
      if (!ok || vals.length < 3) continue;
      var check = vals.pop(), sum = 105, digits = "";
      for (var i = 1; i < vals.length; i++) { sum += vals[i] * i; digits += (vals[i] < 10 ? "0" : "") + vals[i]; }
      if (sum % 103 === check) return digits;
    }
    return null;
  }

  function otsu(row) {
    var h = new Array(256).fill(0), n = row.length, i;
    for (i = 0; i < n; i++) h[row[i]]++;
    var sum = 0; for (i = 0; i < 256; i++) sum += i * h[i];
    var wB = 0, sB = 0, best = -1, thr = 128;
    for (i = 0; i < 256; i++) {
      wB += h[i]; if (!wB) continue;
      var wF = n - wB; if (!wF) break;
      sB += i * h[i];
      var mB = sB / wB, mF = (sum - sB) / wF, between = wB * wF * (mB - mF) * (mB - mF);
      if (between > best) { best = between; thr = i; }
    }
    return thr;
  }

  function rowToRuns(row) {
    var thr = otsu(row), runs = [], cur = -1, len = 0, started = false;
    for (var i = 0; i < row.length; i++) {
      var dark = row[i] <= thr ? 1 : 0;
      if (!started) { if (!dark) continue; started = true; cur = 1; len = 0; }
      if (dark === cur) len++; else { runs.push(len); cur = dark; len = 1; }
    }
    if (started) runs.push(len);
    return runs;
  }

  function tryRow(row) {
    var runs = rowToRuns(row);
    if (runs.length < 50 || runs.length > 3000) return null;
    var d = decodeRuns(runs);
    if (!d) { runs.reverse(); if (runs.length % 2 === 0) runs.shift(); d = decodeRuns(runs); }
    return d;
  }

  function good(d) { return d && d.length === 16 && (!window.CodaBarcode || window.CodaBarcode.valid(d)) ? d : null; }

  // gray: Uint8 array (w*h)
  function decodeGray(gray, w, h) {
    var y, x, row = new Uint8Array(w), r;
    for (var pass = 0; pass < 2; pass++) {
      var len = pass ? h : w, count = pass ? w : h;       // second pass reads columns (rotated barcode)
      row = new Uint8Array(len);
      for (var f = 0.1; f <= 0.9; f += 0.02) {
        var at = Math.min(count - 2, Math.max(1, Math.round(count * f)));
        for (var i = 0; i < len; i++) {
          if (!pass) row[i] = (gray[(at - 1) * w + i] + gray[at * w + i] + gray[(at + 1) * w + i]) / 3;
          else row[i] = (gray[i * w + at - 1] + gray[i * w + at] + gray[i * w + at + 1]) / 3;
        }
        r = good(tryRow(row)); if (r) return r;
      }
    }
    return null;
  }

  function decodeCanvas(canvas) {
    var w = canvas.width, h = canvas.height;
    var d = canvas.getContext("2d").getImageData(0, 0, w, h).data, g = new Uint8Array(w * h);
    for (var i = 0, j = 0; j < g.length; i += 4, j++) g[j] = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    return decodeGray(g, w, h);
  }

  function scaled(src, sw, sh, scale) {
    var c = document.createElement("canvas");
    c.width = Math.max(50, Math.round(sw * scale)); c.height = Math.max(50, Math.round(sh * scale));
    var x = c.getContext("2d", { willReadFrequently: true });
    x.imageSmoothingEnabled = true; x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(src, 0, 0, c.width, c.height);
    return c;
  }

  function decodeImage(src, sw, sh) {
    var base = Math.min(1, 1800 / sw), tries = [base, base * 2, base * 0.5, base * 0.35], r;
    for (var i = 0; i < tries.length; i++) {
      if (sw * tries[i] > 3600 || sw * tries[i] < 200) continue;
      r = decodeCanvas(scaled(src, sw, sh, tries[i])); if (r) return r;
    }
    return null;
  }

  // ---- Apple Wallet pass files (.pkpass): a zip whose pass.json lists the pass's barcode text ----
  function inflateRaw(bytes) {
    var ds = new DecompressionStream("deflate-raw");
    var w = ds.writable.getWriter(); w.write(bytes); w.close();
    return new Response(ds.readable).arrayBuffer().then(function (b) { return new Uint8Array(b); });
  }
  function readZipEntry(buf, wanted) {
    var dv = new DataView(buf), u8 = new Uint8Array(buf), i, eocd = -1;
    for (i = buf.byteLength - 22; i >= Math.max(0, buf.byteLength - 66000); i--) { if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; } }
    if (eocd < 0) return null;
    var count = dv.getUint16(eocd + 10, true), p = dv.getUint32(eocd + 16, true), dec = new TextDecoder();
    for (i = 0; i < count; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) return null;
      var method = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true), nlen = dv.getUint16(p + 28, true),
          xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true), off = dv.getUint32(p + 42, true),
          name = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      if (name === wanted) {
        var lh = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true), data = u8.subarray(lh, lh + csize);
        return method === 0 ? Promise.resolve(data) : method === 8 ? inflateRaw(data) : null;
      }
      p += 46 + nlen + xlen + clen;
    }
    return null;
  }
  function scanPass(file) {
    return file.arrayBuffer().then(function (buf) {
      var entry = readZipEntry(buf, "pass.json");
      if (!entry) return null;
      return entry.then(function (bytes) {
        var pj = JSON.parse(new TextDecoder().decode(bytes)), c = [];
        (pj.barcodes || []).forEach(function (b) { c.push(b.message); });
        if (pj.barcode) c.push(pj.barcode.message);
        c.push(pj.serialNumber);
        for (var i = 0; i < c.length; i++) { var d = good(String(c[i] || "").replace(/\D/g, "")); if (d) return d; }
        return null;
      });
    }).catch(function () { return null; });
  }

  // Other barcode types (QR, PDF417...) on a photo, only where the browser has a built-in detector.
  function nativeDetect(img) {
    if (!window.BarcodeDetector) return Promise.resolve(null);
    return new BarcodeDetector().detect(img).then(function (list) {
      for (var i = 0; i < list.length; i++) { var d = good(String(list[i].rawValue || "").replace(/\D/g, "")); if (d) return d; }
      return null;
    }).catch(function () { return null; });
  }

  function scanFile(file) {
    if (/\.pkpass$/i.test(file.name || "") || file.type === "application/vnd.apple.pkpass") return scanPass(file);
    return new Promise(function (resolve) {
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var r = decodeImage(img, img.naturalWidth, img.naturalHeight);
        if (r) { URL.revokeObjectURL(url); resolve(r); return; }
        nativeDetect(img).then(function (d) { URL.revokeObjectURL(url); resolve(d); });
      };
      img.onerror = function () { URL.revokeObjectURL(url); resolve(null); };
      img.src = url;
    });
  }

  // ---- camera ----
  function openCamera(onFound) {
    var modal = document.createElement("div");
    modal.className = "scan-modal";
    modal.innerHTML = '<div class="scan-box"><video class="scan-video" playsinline muted></video>' +
      '<p class="scan-msg">Starting the camera...</p><button type="button" class="scan-cancel">Cancel</button></div>';
    document.body.appendChild(modal);
    var video = modal.querySelector("video"), msg = modal.querySelector(".scan-msg"), stream = null, stopped = false, timer = null, n = 0;
    function stop() { stopped = true; clearTimeout(timer); if (stream) stream.getTracks().forEach(function (t) { t.stop(); }); modal.remove(); }
    modal.querySelector(".scan-cancel").addEventListener("click", stop);
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) { msg.textContent = "This browser can't open the camera here. Use \"Upload a photo\" instead."; return; }
    navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: "environment" }, width: { ideal: 1280 } }, audio: false }).then(function (s) {
      if (stopped) { s.getTracks().forEach(function (t) { t.stop(); }); return; }
      stream = s; video.srcObject = s; video.play();
      msg.textContent = "Point the camera at the barcode on your ID card or Wallet pass.";
      (function loop() {
        if (stopped) return;
        if (video.videoWidth) {
          var c = scaled(video, video.videoWidth, video.videoHeight, Math.min(1, 1280 / video.videoWidth));
          var r = decodeCanvas(c);
          if (!r && n % 3 === 2) r = decodeCanvas(scaled(video, video.videoWidth, video.videoHeight, Math.min(2, 1600 / video.videoWidth)));
          n++;
          if (r) { stop(); onFound(r); return; }
        }
        timer = setTimeout(loop, 120);
      })();
    }, function () { msg.textContent = "Couldn't open the camera. Allow camera access, or use \"Upload a photo\" instead."; });
  }


  // ---- Success feedback: a beep, then an animated check circle with a "ding" ----
  var SCRIPT = document.currentScript && document.currentScript.src;
  var DING_URL = SCRIPT ? new URL("../sounds/scan-success.mp3", SCRIPT).href : "sounds/scan-success.mp3";
  var actx = null, ding = null;
  function beep() {
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      actx = actx || new AC(); if (actx.state === "suspended") actx.resume();
      var o = actx.createOscillator(), g = actx.createGain(), t = actx.currentTime;
      o.type = "square"; o.frequency.value = 1800;
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.06, t + 0.01); g.gain.setValueAtTime(0.06, t + 0.1); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
      o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + 0.14);
    } catch (e) {}
  }
  // Called inside a tap/click so the browser (iPhone especially) lets the ding play later, when the scan finishes.
  var failSnd = null, FAIL_URL = SCRIPT ? new URL("../sounds/scan-error.mp3", SCRIPT).href : "sounds/scan-error.mp3";
  function primeOne(a) {
    a.muted = true;
    var p = a.play(), done = function () { a.pause(); a.currentTime = 0; a.muted = false; };
    if (p && p.then) p.then(done, function () { a.muted = false; }); else done();
  }
  function prime() {
    try {
      if (!failSnd) { failSnd = new Audio(FAIL_URL); failSnd.preload = "auto"; failSnd.volume = 1; }
      primeOne(failSnd);
      if (!ding) { ding = new Audio(DING_URL); ding.preload = "auto"; ding.volume = 1; }
      ding.muted = true;
      var p = ding.play();
      var done = function () { ding.pause(); ding.currentTime = 0; ding.muted = false; };
      if (p && p.then) p.then(done, function () { ding.muted = false; }); else done();
      var AC = window.AudioContext || window.webkitAudioContext;
      if (AC) { actx = actx || new AC(); if (actx.state === "suspended") actx.resume(); }
    } catch (e) {}
  }
  function playDing() {
    try {
      ding = ding || new Audio(DING_URL); ding.muted = false; ding.volume = 1; ding.currentTime = 0;
      var p = ding.play(); if (p && p.catch) p.catch(function () {});
    } catch (e) {}
  }
  // Short synthesized tones: [frequency Hz, start s, length s, wave, volume]
  function tones(list) {
    try {
      var AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      actx = actx || new AC(); if (actx.state === "suspended") actx.resume();
      var t0 = actx.currentTime;
      list.forEach(function (n) {
        var o = actx.createOscillator(), g = actx.createGain(), t = t0 + n[1];
        o.type = n[3]; o.frequency.setValueAtTime(n[0], t);
        if (n[5]) o.frequency.linearRampToValueAtTime(n[5], t + n[2]);
        g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(n[4], t + 0.015);
        g.gain.setValueAtTime(n[4], t + n[2] - 0.03); g.gain.exponentialRampToValueAtTime(0.0001, t + n[2]);
        o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + n[2] + 0.02);
      });
    } catch (e) {}
  }
  var ICONS = {
    ok: '<circle class="scan-ok__ring" cx="50" cy="50" r="42" fill="none" stroke="#34c759" stroke-width="6" stroke-linecap="round"/>' +
        '<path class="scan-ok__tick" d="M30 52 L45 66 L71 36" fill="none" stroke="#34c759" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>',
    error: '<circle class="scan-ok__ring" cx="50" cy="50" r="42" fill="none" stroke="#ff3b30" stroke-width="6" stroke-linecap="round" style="stroke:#ff3b30"/>' +
        '<path class="scan-ok__tick" d="M35 35 L65 65 M65 35 L35 65" fill="none" stroke="#ff3b30" stroke-width="7" stroke-linecap="round"/>',
    warn: '<path class="scan-ok__ring" d="M50 12 L90 82 L10 82 Z" fill="none" stroke="#ff9500" stroke-width="6" stroke-linejoin="round" stroke-linecap="round" style="stroke-dasharray:264"/>' +
        '<path class="scan-ok__tick" d="M50 38 L50 60" fill="none" stroke="#ff9500" stroke-width="7" stroke-linecap="round"/>' +
        '<circle class="scan-ok__dot" cx="50" cy="72" r="4.2" fill="#ff9500"/>'
  };
  function popup(kind, caption, delay, hold) {
    setTimeout(function () {
      var old = document.querySelector(".scan-ok"); if (old) old.remove();
      var box = document.createElement("div"); box.className = "scan-ok scan-ok--" + kind; box.setAttribute("role", "status");
      box.setAttribute("aria-label", caption || "Barcode scanned");
      box.innerHTML = '<div class="scan-ok__card"><svg viewBox="0 0 100 100" width="100" height="100" aria-hidden="true">' + ICONS[kind] + '</svg>' +
        (caption ? '<div class="scan-ok__text">' + caption + '</div>' : '') + '</div>';
      document.body.appendChild(box);
      setTimeout(function () { box.classList.add("scan-ok--out"); }, hold);
      setTimeout(function () { box.remove(); }, hold + 400);
    }, delay);
  }
  // Barcode found: beep, a short pause, then the check circle with the "ding".
  function success() {
    tones([[1800, 0, 0.13, "square", 0.05]]);
    setTimeout(playDing, 650);
    popup("ok", "", 650, 1700);
  }
  // Barcode not recognized: the "failed" sound and a red X.
  function error(caption) {
    try {
      failSnd = failSnd || new Audio(FAIL_URL); failSnd.muted = false; failSnd.volume = 1; failSnd.currentTime = 0;
      var fp = failSnd.play(); if (fp && fp.catch) fp.catch(function () {});
    } catch (e) {}
    popup("error", caption || "Not recognized", 0, 2000);
  }
  // Barcode recognized but out of date: two-tone alert and an amber warning.
  function warn(caption) {
    tones([[740, 0, 0.16, "triangle", 0.16], [520, 0.2, 0.3, "triangle", 0.16]]);
    popup("warn", caption || "Out of date", 0, 2200);
  }

  // Adds "Scan with camera" and "Upload a photo or screenshot" buttons into `container`.
  // onDigits(digits) is called with the 16 digits; setStatus(text, isError) shows messages.
  function mount(container, onDigitsRaw, setStatus, opts) {
    function onDigits(d) { if (!(opts && opts.silent)) success(); onDigitsRaw(d); }
    var row = document.createElement("div"); row.className = "scan-row";
    var cam = document.createElement("button"); cam.type = "button"; cam.className = "scan-btn"; cam.textContent = "Scan with camera";
    var up = document.createElement("button"); up.type = "button"; up.className = "scan-btn"; up.textContent = "Upload a photo, screenshot or Wallet pass";
    var file = document.createElement("input"); file.type = "file"; file.accept = "image/*,.pkpass,application/vnd.apple.pkpass"; file.hidden = true; file.className = "scan-file";
    row.appendChild(cam); row.appendChild(up); row.appendChild(file); container.appendChild(row);
    cam.addEventListener("click", function () { prime(); setStatus("", false); openCamera(function (d) { onDigits(d); }); });
    up.addEventListener("click", function () { prime(); file.click(); });
    file.addEventListener("change", function () {
      var f = file.files && file.files[0]; file.value = "";
      if (!f) return;
      setStatus("Reading the barcode...", false);
      scanFile(f).then(function (d) {
        if (d) onDigits(d); else { error("Not recognized"); setStatus("Couldn't find a CodaCode barcode number in that file. For a photo, make sure the whole barcode is visible and sharp. A Wallet pass must be a CodaCode ID pass.", true); }
      });
    });
  }

  window.CodaScan = { decodeGray: decodeGray, decodeCanvas: decodeCanvas, scanFile: scanFile, mount: mount, success: success, error: error, warn: warn, prime: prime };
})();
