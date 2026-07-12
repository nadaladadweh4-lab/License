// ============================================================
// license-signature.js
// التوقيع الإلكتروني + الختم + QR Code لرخصة الإعمار
// أضفه في license.html بعد: <script src="license-app.js">
// <script src="license-signature.js"></script>
// ============================================================

(function () {
    'use strict';

    // ══ وضع العرض الأول: إخفاء التوقيعات والختم — يبقى QR فقط ══
    // لتفعيل التوقيعات لاحقاً: غيّر القيمة إلى false
    const SIGNATURES_HIDDEN = true;

    const QR_LIB_URL  = 'https://cdnjs.cloudflare.com/ajax/libs/qrcodejs/1.0.0/qrcode.min.js';
    const SIG_LIB_URL = 'https://cdnjs.cloudflare.com/ajax/libs/signature_pad/4.1.7/signature_pad.umd.min.js';

    // ── رابط صفحة التحقق — يفتح صفحة الرخصة مباشرة ─────────
    const VERIFY_BASE_URL = window.location.origin + '/license.html';

    // ── تحميل مكتبة خارجية ديناميكياً ───────────────────────
    function loadScript(url) {
        return new Promise((resolve, reject) => {
            if (document.querySelector(`script[src="${url}"]`)) { resolve(); return; }
            const s = document.createElement('script');
            s.src = url; s.onload = resolve; s.onerror = reject;
            document.head.appendChild(s);
        });
    }

    // ── حقن CSS + HTML قسم التوقيع (شاشة فقط) ──────────────
    function injectSignatureSection() {
        if (document.getElementById('lsig-wrapper')) return;

        const wrapper = document.createElement('div');
        wrapper.id = 'lsig-wrapper';
        wrapper.className = 'no-print';
        wrapper.innerHTML = `
<style>
#lsig-wrapper {
    margin: 16px auto 0; max-width: 860px;
    padding: 14px 18px; background: #fdfaf4;
    border: 1.5px solid #b8975a; border-radius: 10px;
    font-family: 'Cairo', sans-serif; direction: rtl;
}
#lsig-wrapper h3 {
    text-align:center; color:#3D1F1A; font-size:1em;
    margin:0 0 12px; border-bottom:1px solid #d4b87a; padding-bottom:6px;
}
.lsig-grid {
    display:grid; grid-template-columns:1fr 1fr 1fr 1fr; gap:12px; align-items:start;
}
.lsig-box { display:flex; flex-direction:column; gap:6px; }
.lsig-box label { font-size:.78em; color:#555; font-weight:600; }
.lsig-canvas-wrap {
    position:relative; border:1.5px dashed #b8975a; border-radius:6px;
    background:#fff; height:90px; overflow:hidden; cursor:crosshair;
}
.lsig-canvas-wrap canvas { position:absolute; top:0; left:0; width:100%; height:100%; }
.lsig-sig-name {
    width:100%; padding:5px 8px; font-size:.78em;
    border:1px solid #ccc; border-radius:6px; font-family:'Cairo',sans-serif;
}
.lsig-btn-row { display:flex; gap:6px; justify-content:flex-end; }
.lsig-btn {
    padding:4px 12px; font-size:.75em; border:1px solid #b8975a;
    border-radius:6px; background:#fff; color:#3D1F1A;
    cursor:pointer; font-family:'Cairo',sans-serif;
}
.lsig-btn:hover { background:#f5ead0; }
.lsig-btn.primary { background:#3D1F1A; color:#f5d89a; border-color:#3D1F1A; }
.lsig-btn.primary:hover { background:#5a2e22; }
#lsig-stamp-preview {
    width:110px; height:110px; border:4px double #1a5276;
    border-radius:50%; display:flex; flex-direction:column;
    align-items:center; justify-content:center;
    margin:0 auto; background:#fff; opacity:.2; transition:opacity .35s;
}
#lsig-stamp-preview.stamped { opacity:1; }
#lsig-stamp-inner {
    width:94px; height:94px; border:2px solid #1a5276; border-radius:50%;
    display:flex; flex-direction:column; align-items:center;
    justify-content:center; text-align:center; padding:6px; gap:2px;
}
.sl { font-size:8px; font-weight:700; color:#1a5276; line-height:1.2; }
.sn { font-size:9px; font-weight:800; color:#c0392b; border-top:1px solid #1a5276; padding-top:2px; width:80%; text-align:center; }
.sd { font-size:7px; color:#1a5276; }
#lsig-qr-box { display:flex; flex-direction:column; align-items:center; gap:6px; }
#lsig-qr-canvas { width:90px; height:90px; }
#lsig-qr-hint { font-size:.68em; color:#888; text-align:center; line-height:1.4; }
#lsig-status { text-align:center; font-size:.78em; margin-top:10px; min-height:18px; color:#27ae60; font-weight:600; }
#lsig-applyall-row { display:flex; justify-content:center; margin-top:10px; }
#lsig-save-row { display:flex; justify-content:center; margin-top:10px; }
#lsig-save-btn {
    padding:8px 28px; font-size:.88em; font-family:'Cairo',sans-serif;
    background:#1a7a3a; color:#fff; border:none; border-radius:8px;
    cursor:pointer; font-weight:700; display:flex; align-items:center; gap:6px;
    transition:background .2s; box-shadow:0 2px 6px rgba(0,0,0,.18);
}
#lsig-save-btn:hover { background:#145f2c; }
#lsig-save-btn:disabled { background:#888; cursor:not-allowed; }
#lsig-save-indicator { font-size:.75em; color:#555; text-align:center; margin-top:4px; min-height:16px; }
</style>

<h3>🖊 التوقيع الإلكتروني · الختم الرسمي · رمز التحقق QR</h3>
<div class="lsig-grid">

  <!-- عمود 1: توقيع رئيس اللجنة -->
  <div class="lsig-box">
    <label>توقيع رئيس اللجنة (ارسم بالماوس أو اللمس)</label>
    <div class="lsig-canvas-wrap" id="lsig-canvas-wrap-chair"><canvas id="lsig-canvas-chair"></canvas></div>
    <input id="lsig-sig-name-chair" class="lsig-sig-name" type="text" placeholder="اسم رئيس اللجنة (اختياري)" />
    <div class="lsig-btn-row">
      <button class="lsig-btn" onclick="lsigClear('chair')">مسح</button>
    </div>
  </div>

  <!-- عمود 2: توقيع السكرتير -->
  <div class="lsig-box">
    <label>توقيع السكرتير (ارسم بالماوس أو اللمس)</label>
    <div class="lsig-canvas-wrap" id="lsig-canvas-wrap-sec"><canvas id="lsig-canvas-sec"></canvas></div>
    <input id="lsig-sig-name-sec" class="lsig-sig-name" type="text" placeholder="اسم السكرتير (اختياري)" />
    <div class="lsig-btn-row">
      <button class="lsig-btn" onclick="lsigClear('sec')">مسح</button>
    </div>
  </div>

  <!-- عمود 3: الختم -->
  <div class="lsig-box" style="align-items:center;">
    <label style="text-align:center;">الختم الإلكتروني الرسمي</label>
    <div id="lsig-stamp-preview" style="width:150px;height:120px;border:none;background:transparent;opacity:.2;transition:opacity .35s;margin:0 auto;">
      <svg id="lsig-stamp-svg" viewBox="0 0 190 150" xmlns="http://www.w3.org/2000/svg" width="150" height="120" style="display:block;" direction="rtl">
        <rect x="3" y="3" width="184" height="144" fill="none" stroke="#1a5276" stroke-width="3" rx="3"/>
        <rect x="10" y="10" width="170" height="130" fill="none" stroke="#1a5276" stroke-width="1.2" rx="2"/>
        <text x="95" y="36" font-family="Cairo,sans-serif" font-size="13" font-weight="800" fill="#1a5276" text-anchor="middle">دولة فلسطـين</text>
        <text x="95" y="56" font-family="Cairo,sans-serif" font-size="11" font-weight="700" fill="#1a5276" text-anchor="middle">وزارة الحكم المحلي</text>
        <text x="95" y="74" font-family="Cairo,sans-serif" font-size="9.5" font-weight="700" fill="#1a5276" text-anchor="middle" id="lsig-stamp-gov">رئيس اللجنة الاقليمية لمحافظة _______</text>
        <line x1="25" y1="83" x2="165" y2="83" stroke="#1a5276" stroke-width="0.8"/>
        <text x="95" y="103" font-family="Cairo,sans-serif" font-size="14" font-weight="800" fill="#c0392b" text-anchor="middle" id="lsig-stamp-num">──────</text>
        <text x="95" y="130" font-family="Cairo,sans-serif" font-size="10" fill="#1a5276" text-anchor="middle" id="lsig-stamp-date-label">التاريخ:</text>
      </svg>
    </div>
    <button class="lsig-btn primary" style="margin-top:8px;" onclick="lsigApplyStamp()">🔖 تطبيق الختم</button>
  </div>

  <!-- عمود 4: QR -->
  <div class="lsig-box">
    <label style="text-align:center;">رمز QR للتحقق الميداني</label>
    <div id="lsig-qr-box">
      <div id="lsig-qr-canvas"></div>
      <span id="lsig-qr-hint">امسح الكود للتحقق من صحة الرخصة</span>
    </div>
  </div>

</div>
<div id="lsig-applyall-row">
  <button class="lsig-btn primary" onclick="lsigApplyAll()">✔ تطبيق الكل (التوقيعَين + الختم + QR)</button>
</div>
<div id="lsig-status"></div>
<div id="lsig-save-row">
  <button id="lsig-save-btn" onclick="lsigSaveToDb()" disabled>
    💾 حفظ في قاعدة البيانات
  </button>
</div>
<div id="lsig-save-indicator"></div>`;


        const controls = document.querySelector('.controls.no-print');
        controls
            ? controls.parentNode.insertBefore(wrapper, controls)
            : document.querySelector('.license-document').appendChild(wrapper);
    }

    // ── حقن منطقة الطباعة (مخفية شاشة، ظاهرة طابعة) ────────
    function injectPrintZone() {
        if (document.getElementById('lsig-print-zone')) return;

        const zone = document.createElement('div');
        zone.id = 'lsig-print-zone';
        zone.innerHTML = `
<style>
#lsig-print-zone { display:none; margin-top:10px; }
@media print {
    #lsig-print-zone { display:block !important; }
    #lsig-wrapper    { display:none  !important; }
}
.lsig-print-row {
    display:flex; justify-content:space-between; align-items:flex-end;
    gap:10px; margin-top:8px; padding-top:8px; border-top:1px solid #c8a96e;
}
/* التوقيع المطبوع */
.lsig-print-sig-wrap { text-align:center; }
.lsig-print-sig-wrap img {
    max-width:110px; max-height:50px; display:block;
    margin:0 auto 3px; border-bottom:1px solid #333;
}
.lsig-print-sig-name { font-size:7.5pt; color:#333; font-family:'Cairo',sans-serif; }
.lsig-print-sig-role { font-size:7pt; color:#888; font-family:'Cairo',sans-serif; margin-top:1px; }
/* الختم المطبوع */
.lsig-print-stamp {
    width:95px; height:95px; border:3.5px double #1a5276;
    border-radius:50%; display:flex; flex-direction:column;
    align-items:center; justify-content:center; flex-shrink:0;
}
.lsig-print-stamp-inner {
    width:82px; height:82px; border:2px solid #1a5276; border-radius:50%;
    display:flex; flex-direction:column; align-items:center;
    justify-content:center; text-align:center; padding:5px; gap:1px;
}
.ps-l { font-size:7pt; font-weight:700; color:#1a5276; line-height:1.2; font-family:'Cairo',sans-serif; }
.ps-n { font-size:7.5pt; font-weight:800; color:#c0392b; border-top:1px solid #1a5276; padding-top:1px; width:80%; text-align:center; font-family:'Cairo',sans-serif; }
.ps-d { font-size:6pt; color:#1a5276; font-family:'Cairo',sans-serif; }
/* QR المطبوع */
.lsig-print-qr-wrap { text-align:center; }
.lsig-print-qr-wrap img { width:80px; height:80px; display:block; margin:0 auto 2px; }
.lsig-print-qr-wrap span { font-size:6.5pt; color:#555; font-family:'Cairo',sans-serif; }
@media print {
    .lsig-print-row {
        justify-content: flex-end !important;
    }
}
</style>

<div class="lsig-print-row">
  <!-- توقيع رئيس اللجنة -->
  <div class="lsig-print-sig-wrap">
    <img id="lsig-print-sig-img-chair" src="" alt="توقيع رئيس اللجنة" style="display:none;" />
    <div class="lsig-print-sig-name" id="lsig-print-sig-name-chair"></div>
    <div class="lsig-print-sig-role">رئيس اللجنة</div>
  </div>
  <!-- توقيع السكرتير -->
  <div class="lsig-print-sig-wrap">
    <img id="lsig-print-sig-img-sec" src="" alt="توقيع السكرتير" style="display:none;" />
    <div class="lsig-print-sig-name" id="lsig-print-sig-name-sec"></div>
    <div class="lsig-print-sig-role">السكرتير</div>
  </div>
  <!-- الختم -->
  <div id="lsig-print-stamp" style="visibility:hidden; flex-shrink:0;">
    <svg viewBox="0 0 190 150" xmlns="http://www.w3.org/2000/svg" width="170" height="135" style="display:block;" direction="rtl">
      <rect x="3" y="3" width="184" height="144" fill="none" stroke="#1a5276" stroke-width="3" rx="3"/>
      <rect x="10" y="10" width="170" height="130" fill="none" stroke="#1a5276" stroke-width="1.2" rx="2"/>
      <text x="95" y="36" font-family="Cairo,sans-serif" font-size="13" font-weight="800" fill="#1a5276" text-anchor="middle">دولة فلسطـين</text>
      <text x="95" y="56" font-family="Cairo,sans-serif" font-size="11" font-weight="700" fill="#1a5276" text-anchor="middle">وزارة الحكم المحلي</text>
      <text x="95" y="74" font-family="Cairo,sans-serif" font-size="9.5" font-weight="700" fill="#1a5276" text-anchor="middle" id="lsig-print-stamp-gov">رئيس اللجنة الاقليمية لمحافظة _______</text>
      <line x1="25" y1="83" x2="165" y2="83" stroke="#1a5276" stroke-width="0.8"/>
      <text x="95" y="103" font-family="Cairo,sans-serif" font-size="14" font-weight="800" fill="#c0392b" text-anchor="middle" id="lsig-print-stamp-num"></text>
      <text x="95" y="130" font-family="Cairo,sans-serif" font-size="10" fill="#1a5276" text-anchor="middle" id="lsig-print-stamp-date-label">التاريخ:</text>
    </svg>
  </div>
  <!-- QR -->
  <div class="lsig-print-qr-wrap">
    <img id="lsig-print-qr-img" src="" alt="QR" style="display:none;" />
    <span>امسح للتحقق</span>
  </div>
</div>`;

        const controls = document.querySelector('.controls.no-print');
        controls
            ? controls.parentNode.insertBefore(zone, controls)
            : document.querySelector('.license-document').appendChild(zone);
    }

    // ── signature_pad (رئيس اللجنة + السكرتير) ─────────────────
    let sigPadChair = null;
    let sigPadSec   = null;

    function initOneSigPad(canvasId, wrapId) {
        const canvas = document.getElementById(canvasId);
        if (!canvas) return null;

        function resize(pad) {
            const wrap  = document.getElementById(wrapId);
            const ratio = window.devicePixelRatio || 1;
            canvas.width  = wrap.offsetWidth  * ratio;
            canvas.height = wrap.offsetHeight * ratio;
            canvas.getContext('2d').scale(ratio, ratio);
            if (pad) pad.clear();
        }

        const pad = new SignaturePad(canvas, {
            penColor: '#1a1a2e', minWidth: 0.8, maxWidth: 2.5, velocityFilterWeight: 0.7
        });

        resize(null);
        window.addEventListener('resize', () => resize(pad));

        return pad;
    }

    function initSigPad() {
        if (!sigPadChair) sigPadChair = initOneSigPad('lsig-canvas-chair', 'lsig-canvas-wrap-chair');
        if (!sigPadSec)   sigPadSec   = initOneSigPad('lsig-canvas-sec',   'lsig-canvas-wrap-sec');
    }

    // ── هل الصفحة بصدد تحميل رخصة محددة عن طريق API؟ ─────────
    function isLoadingSpecificLicense() {
        const params = new URLSearchParams(window.location.search);
        return !!(params.get('edit') || params.get('id'));
    }

    // ── قراءة رقم الرخصة من الصفحة ──────────────────────────
    function getLicenseId() {
        // إذا الصفحة بصدد تحميل رخصة محددة (edit=/id= بالرابط)،
        // الأولوية القصوى لـ window.applicationData (بيانات الـ API الحقيقية).
        // ما نرجع قيمة DOM الافتراضية (Hardcoded) إلا إذا تأكدنا إنها أصلاً
        // مأخوذة من applicationData، وإلا بيتولد QR برقم خطأ قبل اكتمال التحميل.
        if (isLoadingSpecificLicense()) {
            if (window.applicationData) {
                const d = window.applicationData;
                const fromData = d.LicenseID || d.licenseId || d.paperLicenseNumber;
                if (fromData) return String(fromData);
            }
            return 'UNKNOWN'; // البيانات لسا ما وصلت — لا تستخدم قيمة DOM الافتراضية
        }

        const selectors = ['#licenseId', '.lr-num', '[id="lr-num"]'];
        for (const sel of selectors) {
            const el = document.querySelector(sel);
            const txt = el && (el.value || el.textContent || '').trim();
            if (txt && !/^_+$/.test(txt)) return txt;
        }
        // fallback: applicationData من license-app.js
        if (window.applicationData) {
            const d = window.applicationData;
            return d.LicenseID || d.licenseId || d.paperLicenseNumber || 'UNKNOWN';
        }
        return 'UNKNOWN';
    }


    // ── استخراج LicenseID الرقمي من الصفحة ──────────────────
    function getNumericLicenseId() {
        // 1. يحاول أولاً window.applicationData (كل الحقول الممكنة)
        if (window.applicationData) {
            const d = window.applicationData;
            const candidates = [d.LicenseID, d.licenseId, d.paperLicenseNumber, d.licenseNumber];
            for (const val of candidates) {
                const n = parseInt(val);
                if (!isNaN(n) && n > 0) return n;
            }
        }
        // 2. يبحث في الـ URL
        const params = new URLSearchParams(window.location.search);
        const fromUrl = params.get('edit') || params.get('id') || params.get('licenseId');
        if (fromUrl && !isNaN(parseInt(fromUrl))) return parseInt(fromUrl);
        // 3. يقرأ من الـ DOM (نفس منطق getLicenseId)
        const selectors = ['#licenseId', '.lr-num', '[id="lr-num"]'];
        for (const sel of selectors) {
            const el = document.querySelector(sel);
            const txt = el && (el.value || el.textContent || '').trim();
            const n = parseInt(txt);
            if (!isNaN(n) && n > 0) return n;
        }
        return null;
    }

    // ── حفظ التوقيعين والختم في قاعدة البيانات ────────────────
    async function saveSignatureToDb(sigChairUrl, signerNameChair, sigSecUrl, signerNameSec, stampAppliedVal, stampDateVal) {
        const numId = getNumericLicenseId();
        if (!numId) {
            console.warn('license-signature: لا يمكن تحديد LicenseID الرقمي — التوقيع لن يُحفظ في DB');
            setSaveIndicator('⚠ لم يتم حفظه — رقم الرخصة غير موجود');
            return;
        }

        const today = new Date().toLocaleDateString('ar-PS', { year: 'numeric', month: '2-digit', day: '2-digit' });

        try {
            const resp = await fetch(`/api/applications/${numId}/signature`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    signatureImageChair:     sigChairUrl || null,
                    signerNameChair:         signerNameChair || null,
                    signatureImageSecretary: sigSecUrl || null,
                    signerNameSecretary:     signerNameSec || null,
                    stampApplied:   stampAppliedVal ? 1 : 0,
                    stampDate:      stampDateVal || today,
                    printDate:      today,
                })
            });
            const json = await resp.json();
            if (json.success) {
                setSaveIndicator('✔ تم الحفظ في قاعدة البيانات بنجاح');
            } else {
                setSaveIndicator('⚠ خطأ في الحفظ: ' + (json.error || 'غير معروف'));
                console.error('signature save error:', json);
            }
        } catch (err) {
            setSaveIndicator('⚠ تعذر الاتصال: ' + err.message);
            console.error('signature fetch error:', err);
        }
    }

    // ── مسح التوقيع ──────────────────────────────────────────
    window.lsigClear = function (which) {
        if (which === 'sec') {
            if (sigPadSec) sigPadSec.clear();
        } else {
            if (sigPadChair) sigPadChair.clear();
        }
        setStatus('');
    };

    // ── تطبيق الختم ──────────────────────────────────────────
    window.lsigApplyStamp = function () {
        const id   = getLicenseId();
        const today = new Date().toLocaleDateString('ar-PS',
            { year: 'numeric', month: '2-digit', day: '2-digit' });

        // قراءة المحافظة
        const govEl  = document.getElementById('governorate');
        const gov    = govEl ? (govEl.textContent || govEl.innerText || '').trim() : '';
        const govTxt = 'رئيس اللجنة الاقليمية لمحافظة ' + (gov && !/^_+$/.test(gov) ? gov : '_______');

        // شاشة
        document.getElementById('lsig-stamp-num').textContent = id;
        const sg = document.getElementById('lsig-stamp-gov');
        if (sg) sg.textContent = govTxt;
        const sl = document.getElementById('lsig-stamp-date-label');
        if (sl) sl.textContent = 'التاريخ: ' + today;
        document.getElementById('lsig-stamp-preview').classList.add('stamped');

        // طباعة
        document.getElementById('lsig-print-stamp-num').textContent = id;
        const pg = document.getElementById('lsig-print-stamp-gov');
        if (pg) pg.textContent = govTxt;
        const pl = document.getElementById('lsig-print-stamp-date-label');
        if (pl) pl.textContent = 'التاريخ: ' + today;
        document.getElementById('lsig-print-stamp').style.visibility = 'visible';

        setStatus('✔ تم تطبيق الختم');
    };

    // ── توليد QR Code ─────────────────────────────────────────
    window.lsigGenerateQR = function () {
        const id  = getLicenseId();
        const url = `${VERIFY_BASE_URL}?edit=${encodeURIComponent(id)}`;

        const box = document.getElementById('lsig-qr-canvas');
        box.innerHTML = '';

        new QRCode(box, {
            text: url, width: 90, height: 90,
            colorDark: '#1a1a2e', colorLight: 'rgba(255,255,255,0)',
            correctLevel: QRCode.CorrectLevel.M
        });

        setTimeout(() => {
            const qc = box.querySelector('canvas');
            if (qc) {
                const printImg = document.getElementById('lsig-print-qr-img');
                printImg.src = qc.toDataURL('image/png');
                printImg.style.display = 'block';
            }
            document.getElementById('lsig-qr-hint').textContent =
                `رابط التحقق يحتوي على رقم: ${id}`;
            setStatus('✔ تم توليد رمز QR');
        }, 300);
    };

    // ── تطبيق الكل (محلياً فقط — يفعّل زر الحفظ) ──────────────
    window.lsigApplyAll = function () {
        const msgs = [];

        // توقيع رئيس اللجنة
        if (sigPadChair && !sigPadChair.isEmpty()) {
            const img  = document.getElementById('lsig-print-sig-img-chair');
            img.src    = sigPadChair.toDataURL('image/png');
            img.style.display = 'block';
            const name = document.getElementById('lsig-sig-name-chair').value.trim();
            document.getElementById('lsig-print-sig-name-chair').textContent = name;
            msgs.push('توقيع الرئيس ✔');
        } else {
            msgs.push('⚠ توقيع الرئيس فارغ');
        }

        // توقيع السكرتير
        if (sigPadSec && !sigPadSec.isEmpty()) {
            const img  = document.getElementById('lsig-print-sig-img-sec');
            img.src    = sigPadSec.toDataURL('image/png');
            img.style.display = 'block';
            const name = document.getElementById('lsig-sig-name-sec').value.trim();
            document.getElementById('lsig-print-sig-name-sec').textContent = name;
            msgs.push('توقيع السكرتير ✔');
        } else {
            msgs.push('⚠ توقيع السكرتير فارغ');
        }

        lsigApplyStamp();   msgs.push('الختم ✔');
        lsigGenerateQR();   msgs.push('QR ✔');

        setStatus(msgs.join(' · '));

        // تفعيل زر الحفظ
        const saveBtn = document.getElementById('lsig-save-btn');
        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.style.animation = 'none';
            saveBtn.style.background = '#1a7a3a';
        }
        setSaveIndicator('✔ جاهز للحفظ — اضغط "حفظ في قاعدة البيانات"');
    };

    // ── حفظ في DB (يُستدعى من زر الحفظ) ────────────────────
    window.lsigSaveToDb = async function () {
        const saveBtn = document.getElementById('lsig-save-btn');
        if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = '⏳ جاري الحفظ...'; }
        setSaveIndicator('');

        // تطبيق تلقائي إذا لم يضغط المستخدم "تطبيق الكل" مسبقاً
        const chairImgEl = document.getElementById('lsig-print-sig-img-chair');
        const secImgEl   = document.getElementById('lsig-print-sig-img-sec');
        const alreadyApplied = (chairImgEl && chairImgEl.src.startsWith('data:'))
                            || (secImgEl   && secImgEl.src.startsWith('data:'));
        if (!alreadyApplied) {
            lsigApplyAll();
        }

        const sigChairUrl    = chairImgEl && chairImgEl.src.startsWith('data:') ? chairImgEl.src : null;
        const signerNameChair = (document.getElementById('lsig-sig-name-chair') || {}).value?.trim() || '';

        const sigSecUrl      = secImgEl && secImgEl.src.startsWith('data:') ? secImgEl.src : null;
        const signerNameSec  = (document.getElementById('lsig-sig-name-sec') || {}).value?.trim() || '';

        // قراءة تاريخ الختم — العنصر SVG <text> أو fallback لليوم
        const stampDateLabel = document.getElementById('lsig-stamp-date-label');
        const rawStampDate   = stampDateLabel
            ? (stampDateLabel.textContent || stampDateLabel.innerHTML || '').replace('التاريخ:', '').trim()
            : '';
        const today = new Date().toLocaleDateString('ar-PS', { year: 'numeric', month: '2-digit', day: '2-digit' });
        const stampDate = rawStampDate || today;

        await saveSignatureToDb(sigChairUrl, signerNameChair, sigSecUrl, signerNameSec, true, stampDate);

        if (saveBtn) {
            saveBtn.disabled = false;
            saveBtn.innerHTML = '✅ تم الحفظ';
            saveBtn.style.background = '#0e5c28';
        }
    };

    // ── رسالة الحالة ─────────────────────────────────────────
    function setStatus(msg) {
        const el = document.getElementById('lsig-status');
        if (el) el.textContent = msg;
    }

    function setSaveIndicator(msg) {
        const el = document.getElementById('lsig-save-indicator');
        if (el) el.textContent = msg;
    }

    // ── Hook على printLicense ─────────────────────────────────
    (function patchPrint() {
        const orig = window.printLicense;
        window.printLicense = function () {
            typeof orig === 'function' ? orig() : window.print();
        };
    })();

    // ── التهيئة الرئيسية ─────────────────────────────────────
    async function init() {
        try {
            await Promise.all([loadScript(SIG_LIB_URL), loadScript(QR_LIB_URL)]);
        } catch (e) {
            console.error('license-signature: فشل تحميل المكتبات', e);
            return;
        }
        injectSignatureSection();
        injectPrintZone();
        initSigPad();

        // ── إخفاء التوقيعات والختم إذا كان وضع العرض الأول مفعّلاً ──
        if (SIGNATURES_HIDDEN) {
            const hideStyle = document.createElement('style');
            hideStyle.id = 'lsig-hidden-mode';
            hideStyle.textContent = `
                /* SIGNATURES_HIDDEN=true: إخفاء التوقيعات والختم، إبقاء QR */
                #lsig-wrapper h3 {
                    display: none !important;
                }
                /* إخفاء أعمدة التوقيع والختم (أول 3 أعمدة من الـ grid) */
                .lsig-grid .lsig-box:nth-child(1),
                .lsig-grid .lsig-box:nth-child(2),
                .lsig-grid .lsig-box:nth-child(3) {
                    display: none !important;
                }
                /* اجعل QR يتمركز */
                .lsig-grid {
                    grid-template-columns: 1fr !important;
                    justify-items: center;
                }
                /* إخفاء أزرار "تطبيق الكل" و"حفظ" */
                #lsig-applyall-row,
                #lsig-save-row,
                #lsig-save-indicator,
                #lsig-status {
                    display: none !important;
                }
                /* في الطباعة: إخفاء التوقيعات والختم، إبقاء QR */
                @media print {
                    .lsig-print-sig-wrap,
                    #lsig-print-stamp {
                        display: none !important;
                        visibility: hidden !important;
                    }
                    .lsig-print-row {
                        justify-content: center !important;
                    }
                }
            `;
            document.head.appendChild(hideStyle);

            // توليد QR تلقائياً — ننتظر حتى تكون البيانات جاهزة
            function waitForDataAndGenerateQR(attempts) {
                attempts = attempts || 0;
                // إذا الصفحة بصدد تحميل رخصة محددة (edit=/id=)، لازم ننتظر
                // وصول window.applicationData تحديداً قبل توليد QR، وإلا
                // بيتولد برقم رخصة افتراضي/قديم قبل اكتمال تحميل البيانات الحقيقية.
                if (isLoadingSpecificLicense() && !window.applicationData) {
                    if (attempts < 40) {
                        setTimeout(() => waitForDataAndGenerateQR(attempts + 1), 250);
                    } else {
                        // fallback بعد 10 ثواني حتى لو البيانات ما أجت
                        try { lsigGenerateQR(); } catch(e) {}
                    }
                    return;
                }
                const id = getLicenseId();
                // إذا البيانات جاهزة (ID موجود ومش UNKNOWN) ولّد QR
                if (id && id !== 'UNKNOWN' && !/^_+$/.test(id)) {
                    try { lsigGenerateQR(); } catch(e) {}
                } else if (attempts < 40) {
                    // استنى 250ms وحاول مرة ثانية (max 10 ثواني)
                    setTimeout(() => waitForDataAndGenerateQR(attempts + 1), 250);
                } else {
                    // fallback بعد 10 ثواني حتى لو البيانات ما أجت
                    try { lsigGenerateQR(); } catch(e) {}
                }
            }
            setTimeout(() => waitForDataAndGenerateQR(0), 300);
        }
    }

    document.readyState === 'loading'
        ? document.addEventListener('DOMContentLoaded', init)
        : init();

})();