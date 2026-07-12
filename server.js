console.log("TEST: NEW VERSION LOADED - M2 2026");
const express = require('express');
const sql = require('mssql/msnodesqlv8');
const cors = require('cors');
const bodyParser = require('body-parser');
const https = require('https');
const path = require('path');   // ← جديد: لبناء مسارات مطلقة

const app = express();
const PORT = process.env.PORT || 3000;

// ── تشخيص: يطبع مكان تشغيل السيرفر الفعلي عند كل إقلاع ──
console.log('📁 __dirname:', __dirname);
console.log('📁 process.cwd():', process.cwd());

// Middleware
app.use(cors());
app.use(bodyParser.json());

// ✅ خدمة الملفات الثابتة بمسار مطلق (لا يعتمد على مجلد التشغيل الحالي)
// أولاً: لو ملفاتك داخل مجلد فرعي اسمه public
app.use(express.static(path.join(__dirname, 'public')));

// ثانياً: لو login.html و search.html بجانب server.js مباشرة
app.use(express.static(__dirname));

// ── ضمان إرجاع JSON صريح لكل /api/* حتى لا يعترضها IIS ──
app.use('/api', (req, res, next) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    // السماح بـ PUT و DELETE عبر IIS (يمنع مشكلة WebDAV)
    res.setHeader('Allow', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    next();
});

// ── معالجة OPTIONS preflight لطلبات PUT/DELETE ──
app.options(/.*/, (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,PATCH,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type,Authorization');
    res.sendStatus(204);
});

// SQL Server Connection Configuration
const config = {
    connectionString: 'Driver={SQL Server};Server=ANALYTICS;Database=licenses;UID=sa;PWD=Israa@123;TrustServerCertificate=yes;',
    requestTimeout: 30000,
    connectionTimeout: 30000
};


// Database connection pool
let pool;
let dbConnecting = null;

// ══════════════════════════════════════════════════════════════
// Tile Proxy — Orthophotos WB 2025 (credentials hidden server-side)
// ══════════════════════════════════════════════════════════════
const TILE_USER    = 'geomolg';
const TILE_PASS    = 'Geomolg@mtit#2020';
const TILE_HOST    = 'orthophotos.geomolg.ps';
const TILE_SERVICE = 'Orthophotos_WB_2025_15cm_tif_PG1923';
const TILE_TOKEN_PATH = '/adaptor/tokens/generateToken';
const TILE_REFERER    = 'https://orthophotos.geomolg.ps/';

let _arcgisToken    = null;
let _arcgisTokenExp = 0;

function fetchArcGISToken() {
    return new Promise((resolve, reject) => {
        // client=requestip — الأنسب لـ server-side proxy (لا يتطلب referer محدد)
        const body = 'username=' + encodeURIComponent(TILE_USER)
            + '&password=' + encodeURIComponent(TILE_PASS)
            + '&client=requestip'
            + '&expiration=120&f=json';

        const options = {
            hostname:           TILE_HOST,
            port:               443,
            path:               TILE_TOKEN_PATH,
            method:             'POST',
            rejectUnauthorized: false,
            headers: {
                'Content-Type':   'application/x-www-form-urlencoded',
                'Content-Length': Buffer.byteLength(body),
                'User-Agent':     'Mozilla/5.0',
                'Referer':        TILE_REFERER,
            },
        };

        const req = https.request(options, (res2) => {
            let raw = '';
            res2.on('data', (c) => raw += c);
            res2.on('end', () => {
                try {
                    const json = JSON.parse(raw);
                    if (json && json.token) {
                        _arcgisToken    = json.token;
                        const expMs     = json.expires ? json.expires - 30000 : Date.now() + 90000;
                        _arcgisTokenExp = expMs;
                        console.log('✅ ArcGIS token OK — valid for', Math.round((expMs - Date.now())/1000), 's');
                        resolve(_arcgisToken);
                    } else {
                        console.error('❌ Token response (no token field):', raw.slice(0, 500));
                        reject(new Error('No token: ' + raw.slice(0, 300)));
                    }
                } catch (e) {
                    reject(new Error('Bad JSON: ' + raw.slice(0, 120)));
                }
            });
        });
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

async function getToken() {
    if (_arcgisToken && Date.now() < _arcgisTokenExp) return _arcgisToken;
    return fetchArcGISToken();
}

fetchArcGISToken().catch((e) => console.error('❌ Initial token fetch failed:', e.message));

// ══════════════════════════════════════════════════════════════
// /api/arcgis-token — يرجع توكن ArcGIS للـ client (map.html)
// يُضاف في server.js بعد سطر: fetchArcGISToken().catch(...)
// ══════════════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════
// /api/arcgis-proxy/* — proxy شامل تحت /api/ ليمر عبر IIS
// يضيف التوكن ويمرر كل طلبات ArcGIS SDK (metadata + tiles)
// ══════════════════════════════════════════════════════
app.use('/api/arcgis-proxy', async (req, res) => {
    let token;
    try { token = await getToken(); } catch(e) {
        return res.status(502).json({ error: e.message });
    }
    const sep = req.url.includes('?') ? '&' : '?';
    const targetPath = req.url + sep + 'token=' + encodeURIComponent(token);
    const opts = {
        hostname: TILE_HOST, port: 443,
        path: targetPath, method: req.method,
        rejectUnauthorized: false,
        headers: { 'User-Agent': 'Mozilla/5.0', 'Referer': 'https://' + TILE_HOST + '/' }
    };
    const pr = https.request(opts, (proxyRes) => {
        if (proxyRes.statusCode === 498 || proxyRes.statusCode === 499) {
            _arcgisToken = null; _arcgisTokenExp = 0;
            proxyRes.resume();
            return res.status(401).json({ error: 'Token expired' });
        }
        const ct = proxyRes.headers['content-type'];
        if (ct) res.setHeader('Content-Type', ct);
        res.setHeader('Cache-Control', 'public, max-age=3600');
        res.setHeader('Access-Control-Allow-Origin', '*');
        res.statusCode = proxyRes.statusCode;
        proxyRes.pipe(res);
    });
    pr.on('error', (e) => { if (!res.headersSent) res.status(502).end(); });
    if (req.method === 'POST') req.pipe(pr); else pr.end();
});

app.get('/api/arcgis-token', async (req, res) => {
    try {
        const token = await getToken();
        res.json({
            token,
            server: `https://${TILE_HOST}/adaptor/rest/services`,
            imageServerUrl: `https://${TILE_HOST}/adaptor/rest/services/System/${TILE_SERVICE}/ImageServer`
        });
    } catch (e) {
        console.error('❌ /api/arcgis-token error:', e.message);
        res.status(502).json({ error: e.message });
    }
});

// ── نقطة تشخيص: تحقق من التوكن واكتشف مسار الخدمة ──────────────────────
app.get('/api/tile-debug', async (req, res) => {
    const results = { tokenStatus: 'unknown', paths: [] };
    let token;
    try {
        token = await getToken();
        results.tokenStatus = 'ok';
        results.tokenPreview = token.slice(0, 20) + '...';
    } catch (e) {
        results.tokenStatus = 'FAILED: ' + e.message;
        return res.json(results);
    }

    // جرّب المسارات المحتملة للخدمة
    const pathsToTry = [
        `/adaptor/rest/services/${TILE_SERVICE}/ImageServer?f=json&token=${token}`,
        `/adaptor/rest/services/System/${TILE_SERVICE}/ImageServer?f=json&token=${token}`,
        `/adaptor/rest/services/${TILE_SERVICE}/MapServer?f=json&token=${token}`,
        `/adaptor/rest/services?f=json&token=${token}`,
    ];

    for (const p of pathsToTry) {
        await new Promise(resolve => {
            const r = https.request({ hostname: TILE_HOST, port: 443, path: p, rejectUnauthorized: false, headers: { 'User-Agent': 'Mozilla/5.0' } }, (resp) => {
                let body = '';
                resp.on('data', c => body += c);
                resp.on('end', () => {
                    results.paths.push({ path: p, status: resp.statusCode, preview: body.slice(0, 200) });
                    resolve();
                });
            });
            r.on('error', e => { results.paths.push({ path: p, error: e.message }); resolve(); });
            r.end();
        });
    }
    res.json(results);
});

app.get('/tile-proxy', async (req, res) => {
    const { z, y, x } = req.query;
    if (!z || !y || !x) return res.status(400).end();

    let token;
    try {
        token = await getToken();
    } catch (e) {
        console.error('Token error:', e.message);
        return res.status(502).end();
    }

    // ImageServer يستخدم نفس مسار الـ tile: /ImageServer/tile/z/y/x
    // جرّب أولاً المسار المباشر (بدون مجلد) ثم مع مجلد System إذا فشل
const tilePath = `/adaptor/rest/services/${TILE_SERVICE}/MapServer/tile/${z}/${y}/${x}?token=${token}`;
    const options = {
        hostname:           TILE_HOST,
        port:               443,
        path:               tilePath,
        method:             'GET',
        rejectUnauthorized: false,
        headers: {
            'User-Agent': 'Mozilla/5.0',
            'Referer':    TILE_REFERER,
        },
    };

    const proxyReq = https.request(options, (proxyRes) => {
        if (proxyRes.statusCode === 498 || proxyRes.statusCode === 499) {
            _arcgisToken = null; _arcgisTokenExp = 0;
            let errBody = '';
            proxyRes.on('data', c => errBody += c);
            proxyRes.on('end', () => console.warn('⚠️ Token rejected (' + proxyRes.statusCode + '):', errBody.slice(0, 200)));
            return res.status(503).end();
        }
        // إذا لم يُعثر على الخدمة، جرّب مع مجلد System/
        if (proxyRes.statusCode === 404 && !options._triedSystem) {
            options._triedSystem = true;
const fallbackPath = `/adaptor/rest/services/System/${TILE_SERVICE}/MapServer/tile/${z}/${y}/${x}?token=${token}`;            console.log('🔄 Tile 404 — retrying with System/ folder:', fallbackPath);
            const retryReq = https.request({ ...options, path: fallbackPath }, (retryRes) => {
                if (retryRes.statusCode !== 200) {
                    console.warn('Tile (System/) HTTP', retryRes.statusCode, 'z/y/x:', z, y, x);
                    return res.status(retryRes.statusCode).end();
                }
                res.writeHead(200, {
                    'Content-Type':  retryRes.headers['content-type'] || 'image/png',
                    'Cache-Control': 'public, max-age=86400',
                });
                retryRes.pipe(res);
            });
            retryReq.on('error', (err) => { console.error('Tile retry error:', err.message); res.status(502).end(); });
            retryReq.end();
            // consume original response
            proxyRes.resume();
            return;
        }
        if (proxyRes.statusCode !== 200) {
            console.warn('Tile HTTP', proxyRes.statusCode, 'z/y/x:', z, y, x);
            return res.status(proxyRes.statusCode).end();
        }
        res.writeHead(200, {
            'Content-Type':  proxyRes.headers['content-type'] || 'image/png',
            'Cache-Control': 'public, max-age=86400',
        });
        proxyRes.pipe(res);
    });

    proxyReq.on('error', (err) => {
        console.error('Tile proxy error:', err.message);
        res.status(502).end();
    });
    proxyReq.end();
});

// Helper: get available columns for a table (preserve original names)
async function getTableColumns(tableName, schema = 'dbo') {
    const result = await pool.request()
        .input('tbl', sql.NVarChar, tableName)
        .input('schema', sql.NVarChar, schema)
        .query(`
            SELECT COLUMN_NAME
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_NAME = @tbl AND TABLE_SCHEMA = @schema
        `);
    return result.recordset.map(r => r.COLUMN_NAME);
}

// خريطة الترجمة من العربي للإنجليزي (تُستخدم لمطابقة أسماء الأعمدة العربية في قاعدة البيانات)
const ARABIC_TO_ENGLISH_COLUMN_MAP = {
    'هليوجدإعفاء':              'feeExempt',
    'سببالإعفاء':               'feeExemptReason',
    'نوعالاستعمال':             'usageType',
    'نوعالإجراء':               'procedureType',
    'البلدة':                   'community',
    'المحافظة':                 'governorate',
    'المدينةالقرية':            'city',
    'الحي':                     'district',
    'الشارع':                   'street',
    'رقمالحوض':                 'basinNumber',
    'رقمالقسيمة':               'parcelNumber',
    'مساحةالأرض':               'plotArea',
    'مساحةالبناء':              'buildingArea',
    'اسمصاحبالرخصة':            'ownerName',
    'رقمهويةصاحبالرخصة':        'ownerId',
    'عنوانصاحبالرخصة':          'ownerAddress',
    'هاتفصاحبالرخصة':           'ownerPhone',
    'بريدصاحبالرخصة':           'ownerEmail',
    'واتسابصاحبالرخصة':         'ownerWhatsapp',
    'اسمالمصمم':                'designerName',
    'رقمهويةالمصمم':            'designerId',
    'عنوانالمصمم':              'designerAddress',
    'هاتفالمصمم':               'designerPhone',
    'اسمالمهندسالمشرف':         'supervisorName',
    'رقمهويةالمشرف':            'supervisorId',
    'عنوانالمشرف':              'supervisorAddress',
    'هاتفالمشرف':               'supervisorPhone',
    'رقمالمصادقة':              'approvalNumber',
    'تاريخالمصادقة':            'approvalDate',
    'نصالترخيص':                'licenseAllowedText',
    'الشروطالخاصة':             'specialConditionsText',
    'تاريخإصدارالرخصة':         'licenseIssueDate',
    'ترخيصالبناء':              'licenseIssueDate',
    'رقمالجلسة':                'sessionNumber',
    'تاريخالجلسة':              'sessionDate',
    'رقمالملف':                 'fileNumber',
    'تاريخالرسومغيرالمستردة':    'nonRefundableFeeDate',
    'وصلالرسومغيرالمستردة':      'nonRefundableFeeReceipt',
    'تاريخبقيةالرسوم':          'remainingFeeDate',
    'وصلبقيةالرسوم':            'remainingFeeReceipt',
    'نسبةالمطبقة':              'communityRate',
    'تصنيفالهيئةالمحلية':       'classification',
    'موقعالبناء':               'constructionSiteLocation',
    'تصنيفالأرض':               'landClassification',
    'نوعالبناءخارجالمخطط':      'outsidePlanBuildingType',
    'التصنيفالزراعي':           'agriculturalClassification',
    'رقمالرخصةالورقية':         'paperLicenseNumber',
    'غرضالبناء':                'buildingPurpose',
    'نوعالملكية':               'ownershipType',
    'تصنيفالصلاحيات':           'areaClassification',
};

function buildColumnLookup(columns) {
    const lookup = new Map();
    columns.forEach((column) => {
        if (!column) return;
        const normalizedActual = normalizeColumnName(column);
        // الاسم الفعلي للعمود
        lookup.set(normalizedActual, column);
        // إذا كان الاسم بالعربي، أضف alias بالإنجليزي أيضاً
        const englishAlias = ARABIC_TO_ENGLISH_COLUMN_MAP[normalizedActual];
        if (englishAlias) {
            lookup.set(normalizeColumnName(englishAlias), column);
        }
    });
    return lookup;
}

function normalizeColumnName(name) {
    return String(name || '').replace(/[\s_]+/g, '').toLowerCase();
}

// ── تحويل مفاتيح السجل العربية إلى إنجليزية لاستخدامها في Frontend ──
function mapRecordToEnglish(record) {
    if (!record || typeof record !== 'object') return record;
    const map = {
        'نوع_الاستعمال':            'usageType',
        'نوع الاستعمال':            'usageType',
        'نوع_الإجراء':              'procedureType',
        'نوع الإجراء':              'procedureType',
        'البلدة':                   'community',
        'المحافظة':                 'governorate',
        'المدينة_القرية':           'city',
        'المدينة القرية':           'city',
        'الحي':                     'district',
        'الشارع':                   'street',
        'مساحة_الأرض':              'plotArea',
        'مساحة الأرض':              'plotArea',
        'رقم_الحوض':                'basinNumber',
        'رقم الحوض':                'basinNumber',
        'رقم_القسيمة':              'parcelNumber',
        'رقم القسيمة':              'parcelNumber',
        'اسم_صاحب_الرخصة':          'ownerName',
        'اسم صاحب الرخصة':          'ownerName',
        'هوية_صاحب_الرخصة':         'ownerId',
        'هوية صاحب الرخصة':         'ownerId',
        'عنوان_صاحب_الرخصة':        'ownerAddress',
        'عنوان صاحب الرخصة':        'ownerAddress',
        'هاتف_صاحب_الرخصة':         'ownerPhone',
        'هاتف صاحب الرخصة':         'ownerPhone',
        'اسم_المكتب_المصمم':         'designerName',
        'اسم المكتب المصمم':         'designerName',
        'هوية_المكتب_المصمم':        'designerId',
        'هوية المكتب المصمم':        'designerId',
        'عنوان_المكتب_المصمم':       'designerAddress',
        'عنوان المكتب المصمم':       'designerAddress',
        'هاتف_المكتب_المصمم':        'designerPhone',
        'هاتف المكتب المصمم':        'designerPhone',
        'اسم_المهندس_المشرف':        'supervisorName',
        'اسم المهندس المشرف':        'supervisorName',
        'هوية_المهندس_المشرف':       'supervisorId',
        'هوية المهندس المشرف':       'supervisorId',
        'عنوان_المهندس_المشرف':      'supervisorAddress',
        'عنوان المهندس المشرف':      'supervisorAddress',
        'هاتف_المهندس_المشرف':       'supervisorPhone',
        'هاتف المهندس المشرف':       'supervisorPhone',
        'رقم_قرار_اللجنة':           'approvalNumber',
        'رقم قرار اللجنة':           'approvalNumber',
        'تاريخ_القرار':              'approvalDate',
        'تاريخ القرار':              'approvalDate',
        'نص_الموافقة':               'licenseAllowedText',
        'نص الموافقة':               'licenseAllowedText',
        'الشروط_الخاصة':             'specialConditionsText',
        'الشروط الخاصة':             'specialConditionsText',
        'تاريخ_إصدار_الرخصة':        'licenseIssueDate',
        'تاريخ إصدار الرخصة':        'licenseIssueDate',
        'ترخيص_البناء':              'licenseIssueDate',
        'رقم_الجلسة':                'sessionNumber',
        'رقم الجلسة':                'sessionNumber',
        'تاريخ_الجلسة':              'sessionDate',
        'تاريخ الجلسة':              'sessionDate',
        'رقم_الملف':                 'fileNumber',
        'رقم الملف':                 'fileNumber',
        'تاريخ_الرسوم_غير_المستردة': 'nonRefundableFeeDate',
        'تاريخ الرسوم غير المستردة': 'nonRefundableFeeDate',
        'وصل_الرسوم_غير_المستردة':   'nonRefundableFeeReceipt',
        'وصل الرسوم غير المستردة':   'nonRefundableFeeReceipt',
        'تاريخ_بقية_الرسوم':         'remainingFeeDate',
        'تاريخ بقية الرسوم':         'remainingFeeDate',
        'وصل_بقية_الرسوم':           'remainingFeeReceipt',
        'وصل بقية الرسوم':           'remainingFeeReceipt',
        'نسبة_المطبقة':              'communityRate',
        'نسبة المطبقة':              'communityRate',
        'هل_يوجد_إعفاء':             'feeExempt',
        'هل يوجد إعفاء':             'feeExempt',
        'سبب_الإعفاء':               'feeExemptReason',
        'سبب الإعفاء':               'feeExemptReason',
        'تصنيف_الهيئة_المحلية':      'classification',
        'تصنيف الهيئة المحلية':      'classification',
        'موقع_البناء':               'constructionSiteLocation',
        'موقع البناء':               'constructionSiteLocation',
        'تصنيف_الأرض':               'landClassification',
        'تصنيف الأرض':               'landClassification',
        'نوع_البناء_خارج_المخطط': 'outsidePlanBuildingType',
        'نوع البناء':                 'outsidePlanBuildingType',
        'التصنيف_الزراعي':            'agriculturalClassification',
        'التصنيف الزراعي':            'agriculturalClassification',
        'رقم_الرخصة_الورقية':          'paperLicenseNumber',
        'رقم الرخصة الورقية':          'paperLicenseNumber',
        'غرض_البناء':               'buildingPurpose',
        'غرض البناء':               'buildingPurpose',
        'نوع_الملكية':               'ownershipType',
        'نوع الملكية':               'ownershipType',
        'تصنيف_الصلاحيات':          'areaClassification',
        'تصنيف الصلاحيات':          'areaClassification',
    };
    const result = Object.assign({}, record);
    for (const [arabicKey, englishKey] of Object.entries(map)) {
        if (record[arabicKey] !== undefined && record[arabicKey] !== null) {
            if (result[englishKey] === undefined || result[englishKey] === null || result[englishKey] === '') {
                result[englishKey] = record[arabicKey];
            }
        }
    }

    // ── استرجاع otherFeesJson ────────────────────────────────────────────────────
    const otherFeesCol = record['otherFeesJson'] || record['OtherFeesJson'];
    if (otherFeesCol) {
        try {
            const parsedOtherFees = JSON.parse(otherFeesCol);
            if (Array.isArray(parsedOtherFees)) {
                result.otherFees = parsedOtherFees;
            }
        } catch (_) {}
    }
    // ─────────────────────────────────────────────────────────────────────────────

    // ── إعادة بناء fixedFeeServices ──────────────────────────────────────────
    // أولاً: جرّب fixedFeeServicesJson (الأدق لأنه يحفظ الأسماء الحقيقية)
    const jsonCol = record['fixedFeeServicesJson'] || record['FixedFeeServicesJson'];
    if (jsonCol) {
        try {
            const parsed = JSON.parse(jsonCol);
            if (Array.isArray(parsed) && parsed.length > 0) {
                result.fixedFeeServices = parsed;
            }
        } catch (_) {}
    }
    // ثانياً: إذا لم يكن fixedFeeServicesJson موجوداً، جرّب إعادة البناء من otherFeesJson (type === 'fixed')
    if (!result.fixedFeeServices || result.fixedFeeServices.length === 0) {
        const otherFeesRaw = record['otherFeesJson'] || record['OtherFeesJson'];
        if (otherFeesRaw) {
            try {
                const parsedOther = JSON.parse(otherFeesRaw);
                if (Array.isArray(parsedOther)) {
                    const fixedFromOther = parsedOther
                        .filter(f => f && f.type === 'fixed' && f.feeName)
                        .map(f => ({ name: f.feeName, value: parseFloat(f.total ?? f.price ?? 0) || 0 }));
                    if (fixedFromOther.length > 0) result.fixedFeeServices = fixedFromOther;
                }
            } catch (_) {}
        }
    }
    // ثالثاً: إذا لا يزال فارغاً، أعد البناء من الأعمدة المنفصلة (سجلات قديمة جداً)
    if (!result.fixedFeeServices || result.fixedFeeServices.length === 0) {
        const fixedFeeColumns = [
            { col: 'licensingRequestFees',   name: 'رسوم طلب الترخيص' },
            { col: 'organizationalPlanFees', name: 'رسوم المخطط التنظيمي' },
            { col: 'subdivisionFees',        name: 'رسوم التقسيم' },
            { col: 'inspectionFees',         name: 'رسوم الكشف' },
        ];
        const rebuilt = [];
        for (const { col, name } of fixedFeeColumns) {
            const val = record[col] ?? record[col.charAt(0).toUpperCase() + col.slice(1)];
            if (val !== null && val !== undefined && val !== '') {
                const numVal = parseFloat(String(val).replace(/,/g, '.'));
                if (!isNaN(numVal) && numVal > 0) {
                    rebuilt.push({ name, value: numVal });
                }
            }
        }
        if (rebuilt.length > 0) result.fixedFeeServices = rebuilt;
    }
    // ─────────────────────────────────────────────────────────────────────────

    // ── بناء كائن calculations المتوقع من صفحة الطباعة (license-app.js) ──
    // الواجهة تقرأ رسوم التجاوزات من data.calculations.violations
    // وتقرأ رسوم التسهيلات/تغيير الاسم/التجديد من data.calculations.fees.*
    // بينما الـ API كان يضع هذه القيم في الجذر فقط (record.violations, record.facilitiesFees...)
    // فكانت تختفي بمجرد جلب البيانات من الداتابيس (عند مسح الباركود أو الدخول عبر ?id=)
    result.calculations = Object.assign({}, result.calculations, {
        violations: Array.isArray(record.violations) ? record.violations : (result.calculations?.violations || []),
        fees: Object.assign({}, result.calculations?.fees, {
            facilitiesFees:    result.facilitiesFees    ?? result.calculations?.fees?.facilitiesFees,
            nameChangeFees:    result.nameChangeFees    ?? result.calculations?.fees?.nameChangeFees,
            renewal1YearFees:  result.renewal1YearFees  ?? result.calculations?.fees?.renewal1YearFees,
            renewal3YearFees:  result.renewal3YearFees  ?? result.calculations?.fees?.renewal3YearFees,
            replacementFees:   result.replacementFees   ?? result.calculations?.fees?.replacementFees,
            areaFees:          result.areaFees           ?? result.calculations?.fees?.areaFees,
            fixedFees:         result.totalFixedFees     ?? result.calculations?.fees?.fixedFees,
            violationFees:     result.totalViolationFees ?? result.calculations?.fees?.violationFees,
            total:             result.grandTotal         ?? result.calculations?.fees?.total,
        })
    });
    // ─────────────────────────────────────────────────────────────────────────

    return result;
}

// ── دالة مساعدة: تبني fixedFeeServicesJson من otherFees(fixed) فقط — المصدر الوحيد الموثوق ──
function buildFixedFeeServicesJson(applicationData) {
    // ✅ otherFees هي المصدر الوحيد — لا ندمج مع fixedFeeServices لأن ذلك يُعيد المحذوف
    const AUTO_EXCLUDED = new Set(['replacement_auto','facilities_auto','namechange_auto','renewal1year_auto','renewal3year_auto']);
    const fromOther = Array.isArray(applicationData.otherFees)
        ? applicationData.otherFees
            .filter(f => f && f.type === 'fixed' && f.feeName && !AUTO_EXCLUDED.has(f.id) && !f._autoFee)
            .map(f => ({ name: f.feeName, value: parseFloat(f.total ?? f.price ?? 0) || 0 }))
        : [];
    // null = otherFees لم تُرسل أصلاً → السيرفر يحتفظ بالقديم
    // '[]' = أُرسلت فاضية (المستخدم حذف كل الرسوم) → يُحفظ كـ []
    if (!Array.isArray(applicationData.otherFees)) return null;
    return JSON.stringify(fromOther);
}

function parseDecimalValue(value) {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;

    const normalized = String(value)
        .replace(/,/g, '.')
        .replace(/\s+/g, '')
        .trim();

    const parsed = parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
}

// ── تحويل آمن لقيم Decimal — يمنع NaN/Infinity/null من الوصول إلى SQL Server ──
function safeDecimal(value) {
    if (value === null || value === undefined || value === '' || value === false) return null;
    const parsed = parseFloat(String(value).replace(/,/g, '.').replace(/\s+/g, ''));
    return Number.isFinite(parsed) ? parsed : null;
}

async function connectToDatabase() {
    if (pool) return pool;
    if (dbConnecting) return dbConnecting;

    dbConnecting = (async () => {
        try {
            pool = await sql.connect(config);
            console.log('✅ Connected to SQL Server successfully');
            return pool;
        } catch (err) {
            pool = null;
            console.error('❌ Database connection failed:', err);
            return null;
        } finally {
            dbConnecting = null;
        }
    })();

    return dbConnecting;
}

async function runMigrations() {
    if (!pool) return;
    const migrations = [
        { table: 'applications_elements', column: 'usageType',                def: 'NVARCHAR(255) NULL' },
        { table: 'applications',          column: 'ownerEmail',               def: 'NVARCHAR(255) NULL' },
        { table: 'applications',          column: 'ownerWhatsapp',            def: 'NVARCHAR(50)  NULL' },
        { table: 'applications',          column: 'landClassification',       def: 'NVARCHAR(255) NULL' },
        { table: 'applications',          column: 'outsidePlanBuildingType',  def: 'NVARCHAR(255) NULL' },
        { table: 'applications',          column: 'agriculturalClassification',def:'NVARCHAR(255) NULL' },
        { table: 'applications',          column: 'paperLicenseNumber',        def: 'NVARCHAR(100) NULL' },
        { table: 'applications',          column: 'buildingPurpose',           def: 'NVARCHAR(255) NULL' },
        { table: 'applications',          column: 'ownershipType',             def: 'NVARCHAR(255) NULL' },
        { table: 'applications',          column: 'areaClassification',        def: 'NVARCHAR(255) NULL' },
        { table: 'applications',          column: 'X_Coordinate',              def: 'FLOAT NULL' },
        { table: 'applications',          column: 'Y_Coordinate',              def: 'FLOAT NULL' },
        { table: 'applications',          column: 'Projection_System',         def: 'NVARCHAR(50) NULL' },
        { table: 'applications',          column: 'fixedFeeServicesJson',       def: 'NVARCHAR(MAX) NULL' },
        { table: 'applications',          column: 'otherFeesJson',              def: 'NVARCHAR(MAX) NULL' },
        { table: 'applications',          column: 'facilitiesFeesEnabled',      def: 'BIT NULL' },
        { table: 'applications',          column: 'nameChangeFeesEnabled',      def: 'BIT NULL' },
        { table: 'applications',          column: 'renewal1YearFeesEnabled',    def: 'BIT NULL' },
        { table: 'applications',          column: 'renewal1YearDelayYears',     def: 'INT NULL' },
        { table: 'applications',          column: 'renewal3YearFeesEnabled',    def: 'BIT NULL' },
        { table: 'applications',          column: 'facilitiesFees',             def: 'FLOAT NULL' },
        { table: 'applications',          column: 'nameChangeFees',             def: 'FLOAT NULL' },
        { table: 'applications',          column: 'renewal1YearFees',           def: 'FLOAT NULL' },
        { table: 'applications',          column: 'renewal3YearFees',           def: 'FLOAT NULL' },
        { table: 'applications',          column: 'parkingSpaces',              def: 'INT NULL' },
        { table: 'applications',          column: 'parkingFees',                def: 'FLOAT NULL' },
        { table: 'applications_elements',  column: 'isParking',                  def: 'BIT NULL' },
        { table: 'applications_elements',  column: 'excludedArea',               def: 'FLOAT NULL' },
        { table: 'applications',          column: 'bldDetailsText',             def: 'NVARCHAR(MAX) NULL' },
        { table: 'applications',          column: 'ministerDiscountEnabled',    def: 'BIT NULL' },
        { table: 'applications',          column: 'ministerDiscountPercent',    def: 'FLOAT NULL' },
        { table: 'applications',          column: 'isLocked',                   def: 'BIT NOT NULL DEFAULT 0' },
        { table: 'applications',          column: 'customFieldsJson',           def: 'NVARCHAR(MAX) NULL' },
        { table: 'applications',          column: 'signatureImageChair',        def: 'NVARCHAR(MAX) NULL' },
        { table: 'applications',          column: 'signerNameChair',            def: 'NVARCHAR(255) NULL' },
        { table: 'applications',          column: 'signatureImageSecretary',    def: 'NVARCHAR(MAX) NULL' },
        { table: 'applications',          column: 'signerNameSecretary',        def: 'NVARCHAR(255) NULL' },
    ];
    // إنشاء جداول الـ Lookup إذا لم تكن موجودة
    const lookupTables = [
        {
            name: 'applications_building_details',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'applications_building_details')
                  BEGIN
                    CREATE TABLE [dbo].[applications_building_details] (
                        [DetailID]    INT IDENTITY(1,1) PRIMARY KEY,
                        [LicenseID]   INT NOT NULL,
                        [Floor]       NVARCHAR(100) NULL,
                        [Apt]         NVARCHAR(20)  NULL,
                        [Area]        NVARCHAR(20)  NULL,
                        [Bedroom]     NVARCHAR(20)  NULL,
                        [Salon]       NVARCHAR(20)  NULL,
                        [Living]      NVARCHAR(20)  NULL,
                        [Guest]       NVARCHAR(20)  NULL,
                        [Kitchen]     NVARCHAR(20)  NULL,
                        [Bathroom]    NVARCHAR(20)  NULL,
                        [Toilet]      NVARCHAR(20)  NULL,
                        [Laundry]     NVARCHAR(20)  NULL,
                        [Balcony]     NVARCHAR(20)  NULL,
                        [Stair]       NVARCHAR(20)  NULL,
                        [Elevator]    NVARCHAR(20)  NULL,
                        [Shaft]       NVARCHAR(20)  NULL,
                        [Storage]     NVARCHAR(20)  NULL,
                        [StorageArea] NVARCHAR(20)  NULL,
                        [Office]      NVARCHAR(20)  NULL,
                        [Material]    NVARCHAR(100) NULL,
                        [Other]       NVARCHAR(500) NULL
                    )
                  END
                  ELSE
                  BEGIN
                    IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                                   WHERE TABLE_NAME = 'applications_building_details' AND COLUMN_NAME = 'Other')
                    BEGIN
                        ALTER TABLE [dbo].[applications_building_details] ADD [Other] NVARCHAR(500) NULL
                    END
                  END`
        },
        {
            name: 'applications_owners',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'applications_owners')
                  BEGIN
                    CREATE TABLE [dbo].[applications_owners] (
                        [OwnerID]       INT IDENTITY(1,1) PRIMARY KEY,
                        [LicenseID]     INT NOT NULL,
                        [OwnerOrder]    INT NOT NULL DEFAULT 1,
                        [OwnerName]     NVARCHAR(255) NULL,
                        [OwnerNatID]    NVARCHAR(20)  NULL,
                        [OwnerAddress]  NVARCHAR(255) NULL,
                        [OwnerPhone]    NVARCHAR(30)  NULL,
                        [OwnerEmail]    NVARCHAR(255) NULL,
                        [OwnerWhatsapp] NVARCHAR(30)  NULL,
                        [CreatedAt]     NVARCHAR(30)  NULL
                    );
                    CREATE INDEX [IX_owners_license]
                        ON [dbo].[applications_owners] ([LicenseID]);
                  END`
        },
        {
            name: 'Lookup_BuildingPurpose',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'Lookup_BuildingPurpose')
                  BEGIN
                    CREATE TABLE [dbo].[Lookup_BuildingPurpose] (
                        [ID] INT IDENTITY(1,1) PRIMARY KEY,
                        [BuildingPurpose] NVARCHAR(255) NOT NULL
                    );
                    INSERT INTO [dbo].[Lookup_BuildingPurpose] ([BuildingPurpose]) VALUES
                        (N'سكني'),
                        (N'سكني وتجاري'),
                        (N'صناعي'),
                        (N'زراعي'),
                        (N'تجاري'),
                        (N'تعليمي'),
                        (N'صحي'),
                        (N'خدماتي');
                  END`
        },
        {
            name: 'Lookup_OwnershipType',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'Lookup_OwnershipType')
                  BEGIN
                    CREATE TABLE [dbo].[Lookup_OwnershipType] (
                        [ID] INT IDENTITY(1,1) PRIMARY KEY,
                        [OwnershipType] NVARCHAR(255) NOT NULL
                    );
                    INSERT INTO [dbo].[Lookup_OwnershipType] ([OwnershipType]) VALUES
                        (N'خاص'),
                        (N'عام'),
                        (N'تعاوني'),
                        (N'خيري');
                  END`
        },
        {
            name: 'Lookup_AreaClassification',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'Lookup_AreaClassification')
                  BEGIN
                    CREATE TABLE [dbo].[Lookup_AreaClassification] (
                        [ID] INT IDENTITY(1,1) PRIMARY KEY,
                        [AreaClassification] NVARCHAR(255) NOT NULL
                    );
                    INSERT INTO [dbo].[Lookup_AreaClassification] ([AreaClassification]) VALUES
                        (N'Area A'),
                        (N'Area B'),
                        (N'Area C');
                  END`
        },
        // ── جدول سجل التعديلات — يُنشأ تلقائياً إذا لم يكن موجوداً ──
        {
            name: 'Application_Edit_History',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'Application_Edit_History')
                  BEGIN
                    CREATE TABLE [dbo].[Application_Edit_History] (
                        [HistoryID]         INT IDENTITY(1,1) PRIMARY KEY,
                        [LicenseID]         INT NOT NULL,
                        [OriginalCreatedBy] NVARCHAR(255) NULL,
                        [EditedBy]          NVARCHAR(255) NULL,
                        [EditDate]          NVARCHAR(30)  NULL,
                        [FieldName]         NVARCHAR(255) NULL,
                        [FieldLabel]        NVARCHAR(255) NULL,
                        [OldValue]          NVARCHAR(MAX) NULL,
                        [NewValue]          NVARCHAR(MAX) NULL
                    );
                    CREATE INDEX [IX_edit_history_license]
                        ON [dbo].[Application_Edit_History] ([LicenseID]);
                  END`
        }
    ,
        // ── جدول عناصر البناء — يُنشأ تلقائياً إذا لم يكن موجوداً ──
        {
            name: 'Building_Elements',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'Building_Elements')
                  BEGIN
                    CREATE TABLE [dbo].[Building_Elements] (
                        [ElementID]    INT IDENTITY(1,1) PRIMARY KEY,
                        [OptionValue]  NVARCHAR(100)  NOT NULL,
                        [DisplayName]  NVARCHAR(255)  NOT NULL,
                        [DbColumn]     NVARCHAR(255)  NOT NULL,
                        [CalcField]    NVARCHAR(50)   NULL,
                        [Unit]         NVARCHAR(20)   NOT NULL DEFAULT N'م²',
                        [Note]         NVARCHAR(100)  NULL,
                        [SortOrder]    INT            NOT NULL DEFAULT 0
                    );
                    -- Seed: العناصر الافتراضية من app.js
                    INSERT INTO [dbo].[Building_Elements] ([OptionValue],[DisplayName],[DbColumn],[CalcField],[Unit],[Note],[SortOrder]) VALUES
                        (N'GROUND_FLOOR_LICENSE',            N'طابق أرضي',                               N'ترخيص الطابق الأرضي والسدد',        N'groundFloor', N'م²', NULL, 10),
                        (N'SETBACKS_LICENSE',                N'سدة',                                     N'ترخيص الطابق الأرضي والسدد',        N'groundFloor', N'م²', NULL, 15),
                        (N'OTHER_FLOOR_1',                   N'طابق أول',                                N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 20),
                        (N'OTHER_FLOOR_2',                   N'طابق ثاني',                               N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 30),
                        (N'OTHER_FLOOR_3',                   N'طابق ثالث',                               N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 40),
                        (N'OTHER_FLOOR_4',                   N'طابق رابع',                               N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 50),
                        (N'OTHER_FLOOR_5',                   N'طابق خامس',                               N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 60),
                        (N'STAIR_REPEAT_LICENSE',            N'بيت درج',                                 N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 70),
                        (N'BASEMENT_FIRST_LICENSE',          N'طابق قبو أول',                            N'ترخيص القبو',                        N'basement',    N'م²', NULL, 80),
                        (N'BASEMENT_SECOND_LICENSE',         N'طابق قبو ثاني',                           N'ترخيص القبو',                        N'basement',    N'م²', NULL, 90),
                        (N'FENCE_RETAINING_WALL_LICENSE',    N'سور وجدران استنادية',                     N'ترخيص الأسوار',                      NULL,           N'م',  NULL, 100),
                        (N'ترخيص مواقف السيارات المسقوفة',  N'موقف سيارات مسقوف',                       N'ترخيص مواقف السيارات المسقوفة',      NULL,           N'م²', N'isParking', 110),
                        (N'COVERED_PARKING_SUB_LICENSE',     N'بناء فرعي',                               N'ترخيص مواقف السيارات المسقوفة',      NULL,           N'م²', N'isParking', 120),
                        (N'WATER_WELL_POOL_LICENSE',         N'بئر ماء (رسوم بركة سباحة)',               N'ترخيص برك السباحة',                  NULL,           N'م²', NULL, 130),
                        (N'WATER_WELL_BASEMENT_LICENSE',     N'بئر ماء (رسوم قبو)',                      N'ترخيص الطوابق الأخرى',               N'basement',    N'م²', NULL, 140),
                        (N'WATER_WELL_FLOOR_LICENSE',        N'بئر ماء (رسوم طابق)',                     N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 150),
                        (N'BALCONY_FRONT_SETBACK',           N'شرفات على الارتداد الأمامي (إجمالي)',      N'شرفات على الارتداد الأمامي',         NULL,           N'م²', N'isBalcony', 160),
                        (N'BALCONY_STREET_RIGHT_OF_WAY',     N'شرفات على حرم الشارع (إجمالي)',           N'شرفات على حرم الشارع',               NULL,           N'م²', N'isBalcony', 170),
                        (N'PROTRUSION_FRONT_SETBACK',        N'بروزات على الارتداد الأمامي (إجمالي)',    N'بروزات على الارتداد الأمامي',        NULL,           N'م²', N'isProtrusion', 180),
                        (N'PROTRUSION_STREET_RIGHT_OF_WAY',  N'بروزات على حرم الشارع (إجمالي)',          N'بروزات على حرم الشارع',              NULL,           N'م²', N'isProtrusion', 190),
                        (N'SUSPENDED_CORRIDOR_LICENSE',      N'ممر معلق',                                N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 200),
                        (N'EXTERNAL_STAIRS_LICENSE',         N'ادراج خارجية',                            N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 210),
                        (N'FACILITIES_LICENSE',              N'مرافق',                                   N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 220),
                        (N'ROOF_FLOOR_LICENSE',              N'طابق طيارة (رووف)',                       N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 230),
                        (N'SERVICES_FLOOR_LICENSE',          N'طابق خدمات',                              N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 240),
                        (N'ROOF_SERVICES_FLOOR_LICENSE',     N'طابق سطح لخدمة البناء',                  N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 250),
                        (N'MEZZANINE_FLOOR_LICENSE',         N'طابق ميزانين',                            N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 260),
                        (N'BARRACKS_LICENSE',                N'بركس',                                    N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 270),
                        (N'ANIMAL_FARM_LICENSE',             N'مزرعة حيوانية',                           N'ترخيص الطوابق الأخرى',               N'groundFloor', N'م²', NULL, 280),
                        (N'ANIMAL_FARM_BUILDING_LICENSE',    N'مبنى مزرعة حيوانية',                      N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 290),
                        (N'ROOF_ROOM_STAIR_LICENSE',         N'غرفة سطح وبيت درج',                      N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 300),
                        (N'SERVICE_ROOM_STAIR_LICENSE',      N'غرفة خدمات وبيت درج',                    N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 310),
                        (N'ENTRANCE_LANDING_LICENSE',        N'بسطة مدخل',                               N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 320),
                        (N'PARKING_LANDING_LICENSE',         N'بسطة مواقف',                              N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', NULL, 330),
                        (N'UNLICENSED_GROUND_LICENSE',       N'زيادة غير مرخصة على الطابق الأرضي',      N'ترخيص الطابق الأرضي والسدد',        N'groundFloor', N'م²', N'isUnlicensedAddition', 340),
                        (N'UNLICENSED_FLOOR1_LICENSE',       N'زيادة غير مرخصة على الطابق الأول',       N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', N'isUnlicensedAddition', 350),
                        (N'UNLICENSED_FLOOR2_LICENSE',       N'زيادة غير مرخصة على الطابق الثاني',      N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', N'isUnlicensedAddition', 360),
                        (N'UNLICENSED_FLOOR3_LICENSE',       N'زيادة غير مرخصة على الطابق الثالث',      N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', N'isUnlicensedAddition', 370),
                        (N'UNLICENSED_FLOOR4_LICENSE',       N'زيادة غير مرخصة على الطابق الرابع',      N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', N'isUnlicensedAddition', 380),
                        (N'UNLICENSED_FLOOR5_LICENSE',       N'زيادة غير مرخصة على الطابق الخامس',      N'ترخيص الطوابق الأخرى',               N'otherFloors', N'م²', N'isUnlicensedAddition', 390);
                  END`
        },
        {
            // ── إعدادات تخصيص حقول النموذج (تسميات / ترتيب / إظهار / خيارات) ──
            name: 'UI_FieldConfig',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'UI_FieldConfig')
                  BEGIN
                    CREATE TABLE [dbo].[UI_FieldConfig] (
                        [FieldKey]     NVARCHAR(150) PRIMARY KEY,
                        [LabelText]    NVARCHAR(500) NULL,
                        [Visible]      BIT NULL,
                        [SortOrder]    INT NULL,
                        [OptionsJson]  NVARCHAR(MAX) NULL,
                        [UpdatedAt]    NVARCHAR(30) NULL,
                        [UpdatedBy]    NVARCHAR(255) NULL
                    );
                  END`
        },
        {
            // ── الحقول الإضافية المُنشأة من لوحة الإدارة (بدون كود) ──
            name: 'UI_CustomFields',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'UI_CustomFields')
                  BEGIN
                    CREATE TABLE [dbo].[UI_CustomFields] (
                        [CustomFieldID] INT IDENTITY(1,1) PRIMARY KEY,
                        [FieldKey]      NVARCHAR(150) NOT NULL UNIQUE,
                        [Label]         NVARCHAR(500) NOT NULL,
                        [FieldType]     NVARCHAR(30)  NOT NULL DEFAULT 'text',
                        [OptionsJson]   NVARCHAR(MAX) NULL,
                        [Placeholder]   NVARCHAR(255) NULL,
                        [Required]      BIT NOT NULL DEFAULT 0,
                        [Zone]          NVARCHAR(100) NOT NULL DEFAULT 'extra',
                        [AnchorKey]     NVARCHAR(150) NULL,
                        [AnchorPos]     NVARCHAR(10)  NULL,
                        [SortOrder]     INT NOT NULL DEFAULT 0,
                        [Visible]       BIT NOT NULL DEFAULT 1,
                        [CreatedAt]     NVARCHAR(30)  NULL,
                        [CreatedBy]     NVARCHAR(255) NULL
                    );
                  END`
        },
        ];
    for (const lt of lookupTables) {
        try {
            await pool.request().query(lt.sql);
            console.log('✅ Lookup table ready: ' + lt.name);
        } catch (err) {
            console.warn('⚠️ Lookup table warning (' + lt.name + '):', err.message);
        }
    }

    // ══ جداول نظام الأدوار والصلاحيات ══
    const rolesAndPermTables = [
        {
            name: 'App_Roles',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'App_Roles')
                  BEGIN
                    CREATE TABLE [dbo].[App_Roles] (
                        [RoleID]    NVARCHAR(100) PRIMARY KEY,
                        [RoleName]  NVARCHAR(255) NOT NULL,
                        [RoleColor] NVARCHAR(20)  NULL,
                        [Scope]     NVARCHAR(10)  NOT NULL DEFAULT 'gov',
                        [CreatedAt] NVARCHAR(30)  NULL,
                        [CreatedBy] NVARCHAR(255) NULL
                    );
                    INSERT INTO [dbo].[App_Roles] ([RoleID],[RoleName],[RoleColor],[Scope],[CreatedAt]) VALUES
                        ('admin',       N'Admin — مدير النظام',  '#27ae60', 'all', CONVERT(NVARCHAR,GETDATE(),120)),
                        ('molg',        N'Molg_ — مشرف وطني',   '#C9A84C', 'all', CONVERT(NVARCHAR,GETDATE(),120)),
                        ('directorate', N'مديرية المحافظة',      '#e67e22', 'gov', CONVERT(NVARCHAR,GETDATE(),120)),
                        ('auditor',     N'مدقق',                '#2980b9', 'gov', CONVERT(NVARCHAR,GETDATE(),120)),
                        ('viewer',      N'مُطَّلِع',             '#8e44ad', 'gov', CONVERT(NVARCHAR,GETDATE(),120));
                  END`
        },
        {
            name: 'App_RolePermissions',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'App_RolePermissions')
                  BEGIN
                    CREATE TABLE [dbo].[App_RolePermissions] (
                        [PermID]    INT IDENTITY(1,1) PRIMARY KEY,
                        [RoleID]    NVARCHAR(100) NOT NULL,
                        [Module]    NVARCHAR(50)  NOT NULL,
                        [CanView]   BIT NOT NULL DEFAULT 0,
                        [CanAdd]    BIT NOT NULL DEFAULT 0,
                        [CanUpdate] BIT NOT NULL DEFAULT 0,
                        [CanDelete] BIT NOT NULL DEFAULT 0
                    );
                    INSERT INTO [dbo].[App_RolePermissions] ([RoleID],[Module],[CanView],[CanAdd],[CanUpdate],[CanDelete]) VALUES
                        ('admin','licenses',1,1,1,1),('admin','reports',1,1,1,1),('admin','users',1,1,1,1),('admin','audit',1,0,0,0),
                        ('molg','licenses',1,1,1,0),('molg','reports',1,0,0,0),('molg','users',1,1,1,0),('molg','audit',1,0,0,0),
                        ('directorate','licenses',1,1,1,0),('directorate','reports',1,0,0,0),('directorate','users',0,0,0,0),('directorate','audit',0,0,0,0),
                        ('auditor','licenses',1,0,0,0),('auditor','reports',1,0,0,0),('auditor','users',0,0,0,0),('auditor','audit',1,0,0,0),
                        ('viewer','licenses',1,0,0,0),('viewer','reports',1,0,0,0),('viewer','users',0,0,0,0),('viewer','audit',0,0,0,0);
                  END`
        },
        {
            name: 'App_UserRoles',
            sql: `IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'App_UserRoles')
                  BEGIN
                    CREATE TABLE [dbo].[App_UserRoles] (
                        [UserRoleID]  INT IDENTITY(1,1) PRIMARY KEY,
                        [Username]    NVARCHAR(255) NOT NULL,
                        [RoleID]      NVARCHAR(100) NOT NULL,
                        [Governorate] NVARCHAR(255) NULL,
                        [FullName]    NVARCHAR(255) NULL,
                        [Status]      NVARCHAR(20)  NOT NULL DEFAULT 'active',
                        [CreatedAt]   NVARCHAR(30)  NULL,
                        [CreatedBy]   NVARCHAR(255) NULL
                    );
                    CREATE INDEX [IX_userroles_username] ON [dbo].[App_UserRoles] ([Username]);
                  END`
        }
    ];
    for (const t of rolesAndPermTables) {
        try {
            await pool.request().query(t.sql);
            console.log('✅ Roles/Perms table ready: ' + t.name);
        } catch (err) {
            console.warn('⚠️ Roles/Perms table warning (' + t.name + '):', err.message);
        }
    }

    for (const m of migrations) {
        try {
            await pool.request().query(`
                IF NOT EXISTS (
                    SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                    WHERE TABLE_SCHEMA = 'dbo'
                      AND TABLE_NAME   = '${m.table}'
                      AND COLUMN_NAME  = '${m.column}'
                )
                BEGIN
                    ALTER TABLE [dbo].[${m.table}] ADD [${m.column}] ${m.def}
                END
            `);
            console.log('✅ Migration ready: ' + m.table + '.' + m.column);
        } catch (err) {
            console.warn('⚠️ Migration warning (' + m.column + '):', err.message);
        }
    }
}

// ── حفظ تفاصيل البناء في جدول applications_building_details ──
async function saveBuildingDetails(licenseId, detailsJson) {
    if (!licenseId) return;
    await pool.request().query(`
        IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME = 'applications_building_details')
        BEGIN
            CREATE TABLE [dbo].[applications_building_details] (
                [DetailID]    INT IDENTITY(1,1) PRIMARY KEY,
                [LicenseID]   INT NOT NULL,
                [Floor]       NVARCHAR(100) NULL,
                [Apt]         NVARCHAR(20)  NULL,
                [Area]        NVARCHAR(20)  NULL,
                [Bedroom]     NVARCHAR(20)  NULL,
                [Salon]       NVARCHAR(20)  NULL,
                [Living]      NVARCHAR(20)  NULL,
                [Guest]       NVARCHAR(20)  NULL,
                [Kitchen]     NVARCHAR(20)  NULL,
                [Bathroom]    NVARCHAR(20)  NULL,
                [Toilet]      NVARCHAR(20)  NULL,
                [Laundry]     NVARCHAR(20)  NULL,
                [Balcony]     NVARCHAR(20)  NULL,
                [Stair]       NVARCHAR(20)  NULL,
                [Elevator]    NVARCHAR(20)  NULL,
                [Shaft]       NVARCHAR(20)  NULL,
                [Storage]     NVARCHAR(20)  NULL,
                [StorageArea] NVARCHAR(20)  NULL,
                [Office]      NVARCHAR(20)  NULL,
                [Material]    NVARCHAR(100) NULL,
                [Other]       NVARCHAR(500) NULL
            )
        END
        ELSE
        BEGIN
            IF NOT EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.COLUMNS
                           WHERE TABLE_NAME = 'applications_building_details' AND COLUMN_NAME = 'Other')
            BEGIN
                ALTER TABLE [dbo].[applications_building_details]
                ADD [Other] NVARCHAR(500) NULL
            END
        END
    `);
    await pool.request()
        .input('lid', sql.Int, parseInt(licenseId))
        .query('DELETE FROM [dbo].[applications_building_details] WHERE [LicenseID] = @lid');

    if (!detailsJson) return;
    let rows = [];
    try { rows = JSON.parse(detailsJson); } catch(e) { return; }
    if (!Array.isArray(rows) || rows.length === 0) return;

    for (const r of rows) {
        await pool.request()
            .input('lid',         sql.Int,     parseInt(licenseId))
            .input('floor',       sql.NVarChar, r.floor       || null)
            .input('apt',         sql.NVarChar, r.apt         || null)
            .input('area',        sql.NVarChar, r.area        || null)
            .input('bedroom',     sql.NVarChar, r.bedroom     || null)
            .input('salon',       sql.NVarChar, r.salon       || null)
            .input('living',      sql.NVarChar, r.living      || null)
            .input('guest',       sql.NVarChar, r.guest       || null)
            .input('kitchen',     sql.NVarChar, r.kitchen     || null)
            .input('bathroom',    sql.NVarChar, r.bathroom    || null)
            .input('toilet',      sql.NVarChar, r.toilet      || null)
            .input('laundry',     sql.NVarChar, r.laundry     || null)
            .input('balcony',     sql.NVarChar, r.balcony     || null)
            .input('stair',       sql.NVarChar, r.stair       || null)
            .input('elevator',    sql.NVarChar, r.elevator    || null)
            .input('shaft',       sql.NVarChar, r.shaft       || null)
            .input('storage',     sql.NVarChar, r.storage     || null)
            .input('storageArea', sql.NVarChar, r.storageArea || null)
            .input('office',      sql.NVarChar, r.office      || null)
            .input('material',    sql.NVarChar, r.material    || null)
            .input('other',       sql.NVarChar, r.other       || null)
            .query(`INSERT INTO [dbo].[applications_building_details]
                ([LicenseID],[Floor],[Apt],[Area],[Bedroom],[Salon],[Living],[Guest],
                 [Kitchen],[Bathroom],[Toilet],[Laundry],[Balcony],[Stair],[Elevator],
                 [Shaft],[Storage],[StorageArea],[Office],[Material],[Other])
                VALUES (@lid,@floor,@apt,@area,@bedroom,@salon,@living,@guest,
                 @kitchen,@bathroom,@toilet,@laundry,@balcony,@stair,@elevator,
                 @shaft,@storage,@storageArea,@office,@material,@other)`);
    }
    console.log('✅ حفظ ' + rows.length + ' سطر في applications_building_details للرخصة ' + licenseId);
}

// ── جلب تفاصيل البناء ──
async function getBuildingDetails(licenseId) {
    try {
        const result = await pool.request()
            .input('lid', sql.Int, parseInt(licenseId))
            .query(`SELECT [Floor],[Apt],[Area],[Bedroom],[Salon],[Living],[Guest],
                           [Kitchen],[Bathroom],[Toilet],[Laundry],[Balcony],[Stair],
                           [Elevator],[Shaft],[Storage],[StorageArea],[Office],[Material],[Other]
                    FROM [dbo].[applications_building_details]
                    WHERE [LicenseID] = @lid ORDER BY [DetailID]`);
        return result.recordset.map(row => ({
            floor:       row.Floor,       apt:         row.Apt,
            area:        row.Area,        bedroom:     row.Bedroom,
            salon:       row.Salon,       living:      row.Living,
            guest:       row.Guest,       kitchen:     row.Kitchen,
            bathroom:    row.Bathroom,    toilet:      row.Toilet,
            laundry:     row.Laundry,     balcony:     row.Balcony,
            stair:       row.Stair,       elevator:    row.Elevator,
            shaft:       row.Shaft,       storage:     row.Storage,
            storageArea: row.StorageArea, office:      row.Office,
            material:    row.Material,    other:       row.Other
        }));
    } catch(e) { return []; }
}

// ── حفظ عناصر البناء في جدول applications_elements ──
async function saveApplicationElements(licenseId, elements) {
    if (!licenseId || !Array.isArray(elements) || elements.length === 0) return;

    await pool.request()
        .input('lid', sql.Int, parseInt(licenseId))
        .query('DELETE FROM [dbo].[applications_elements] WHERE [LicenseID] = @lid');

    for (const el of elements) {
        const qty   = parseDecimalValue(el.value);
        const price = parseDecimalValue(el.unitPrice);
        const total = qty * price;
        const elUsageType = el.usageType || el.feesUsageType || null;
        await pool.request()
            .input('LicenseID',  sql.Int,          parseInt(licenseId))
            .input('desc',       sql.NVarChar,      el.name           || null)
            .input('status',     sql.NVarChar,      el.buildingStatus || null)
            .input('licSt',      sql.NVarChar,      el.licenseStatus  || null)
            .input('qty',        sql.Float, Number.isFinite(qty)   ? qty   : null)
            .input('unit',       sql.NVarChar,      el.unit           || null)
            .input('height',     sql.Float, Number.isFinite(parseDecimalValue(el.height)) ? parseDecimalValue(el.height) : null)
            .input('price',      sql.Float, Number.isFinite(price) ? price : null)
            .input('total',      sql.Float, Number.isFinite(total) ? total : null)
            .input('optVal',     sql.NVarChar,      el.optionValue    || null)
            .input('colName',    sql.NVarChar,      el.columnName     || null)
            .input('calcFld',    sql.NVarChar,      el.calcField      || null)
            .input('usageType',  sql.NVarChar,      elUsageType)
            .input('isParking',  sql.Bit,           el.isParking === true ? 1 : 0)
            .input('exclArea',   sql.Float, Number.isFinite(parseDecimalValue(el.excludedArea)) ? parseDecimalValue(el.excludedArea) : null)
            .query(`INSERT INTO [dbo].[applications_elements]
                ([LicenseID],[name],[buildingStatus],[licenseStatus],
                 [value],[unit],[height],
                 [unitPrice],[lineTotal],
                 [optionValue],[columnName],[calcField],[usageType],[isParking],[excludedArea])
                VALUES
                (@LicenseID,@desc,@status,@licSt,
                 @qty,@unit,@height,
                 @price,@total,
                 @optVal,@colName,@calcFld,@usageType,@isParking,@exclArea)`);
    }
    console.log('✅ تم حفظ ' + elements.length + ' عنصر في applications_elements للرخصة ' + licenseId);
}

// ── جلب عناصر البناء من جدول applications_elements ──
async function getApplicationElements(licenseId) {
    const result = await pool.request()
        .input('lid', sql.Int, parseInt(licenseId))
        .query(`SELECT [ElementID],[name],[buildingStatus],[licenseStatus],
               [value],[unit],[height],
               [unitPrice],[lineTotal],
               [optionValue],[columnName],[calcField],[usageType],[isParking],[excludedArea]
               FROM [dbo].[applications_elements]
               WHERE [LicenseID] = @lid
               ORDER BY [ElementID]`);

    return result.recordset.map(function(row) {
        return {
            name:           row['name'],
            buildingStatus: row['buildingStatus'],
            licenseStatus:  row['licenseStatus'],
            value:          row['value'],
            unit:           row['unit'],
            height:         row['height'],
            unitPrice:      row['unitPrice'],
            lineTotal:      row['lineTotal'],
            optionValue:    row['optionValue'],
            columnName:     row['columnName'],
            calcField:      row['calcField'],
            usageType:      row['usageType'] || null,
            isParking:      row['isParking'] === true || row['isParking'] === 1 || false,
            excludedArea:   row['excludedArea'] || 0
        };
    });
}

// ── حفظ رسوم التجاوزات في جدول applications_violations ──
async function saveApplicationViolations(licenseId, violations) {
    if (!licenseId || !Array.isArray(violations) || violations.length === 0) return;

    await pool.request()
        .input('lid', sql.Int, parseInt(licenseId))
        .query('DELETE FROM [dbo].[applications_violations] WHERE [LicenseID] = @lid');

    for (const v of violations) {
        const qty   = parseDecimalValue(v.qty);
        const price = parseDecimalValue(v.price);
        const total = parseDecimalValue(v.value);
        await pool.request()
            .input('LicenseID',  sql.Int,          parseInt(licenseId))
            .input('name',       sql.NVarChar,      v.name  || null)
            .input('qty',        sql.Float, Number.isFinite(qty)   ? qty   : null)
            .input('unit',       sql.NVarChar,      v.unit  || null)
            .input('price',      sql.Float, Number.isFinite(price) ? price : null)
            .input('total',      sql.Float, Number.isFinite(total) ? total : null)
            .query([
                'INSERT INTO [dbo].[applications_violations]',
                '    ([LicenseID],[name],[qty],[unit],',
                '     [price],[value])',
                'VALUES',
                '    (@LicenseID,@name,@qty,@unit,@price,@total)'
            ].join('\n'));
    }
    console.log('✅ تم حفظ ' + violations.length + ' تجاوز في applications_violations للرخصة ' + licenseId);
}

// ── جلب رسوم التجاوزات من جدول applications_violations ──
async function getApplicationViolations(licenseId) {
    const result = await pool.request()
        .input('lid', sql.Int, parseInt(licenseId))
        .query([
            'SELECT [ViolationID],[name],[qty],[unit],',
            '       [price],[value]',
            'FROM [dbo].[applications_violations]',
            'WHERE [LicenseID] = @lid',
            'ORDER BY [ViolationID]'
        ].join('\n'));

    return result.recordset.map(function(row) {
        return {
            name:  row['name'],
            qty:   row['qty'],
            unit:  row['unit'],
            price: row['price'],
            value: row['value']
        };
    });
}

// ── حفظ أصحاب الرخصة في جدول applications_owners ──
async function saveOwners(licenseId, owners) {
    console.log('🟢 saveOwners START - licenseId:', licenseId, 'type:', typeof licenseId, 'owners count:', owners?.length);
    if (!licenseId) {
        console.error('❌ saveOwners: licenseId فارغ!');
        return;
    }

    await pool.request().query(`
        IF NOT EXISTS (
            SELECT 1 FROM INFORMATION_SCHEMA.TABLES
            WHERE TABLE_NAME = 'applications_owners'
        )
        BEGIN
            CREATE TABLE [dbo].[applications_owners] (
                [OwnerID]       INT IDENTITY(1,1) PRIMARY KEY,
                [LicenseID]     INT NOT NULL,
                [OwnerOrder]    INT NOT NULL DEFAULT 1,
                [OwnerName]     NVARCHAR(255) NULL,
                [OwnerNatID]    NVARCHAR(20)  NULL,
                [OwnerAddress]  NVARCHAR(255) NULL,
                [OwnerPhone]    NVARCHAR(30)  NULL,
                [OwnerEmail]    NVARCHAR(255) NULL,
                [OwnerWhatsapp] NVARCHAR(30)  NULL,
                [CreatedAt]     NVARCHAR(30)  NULL
            );
            CREATE INDEX [IX_owners_license]
                ON [dbo].[applications_owners] ([LicenseID]);
        END
    `);

    await pool.request()
        .input('lid', sql.Int, parseInt(licenseId))
        .query('DELETE FROM [dbo].[applications_owners] WHERE [LicenseID] = @lid');

    if (!Array.isArray(owners) || owners.length === 0) return;

    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

    for (let i = 0; i < owners.length; i++) {
        const o = owners[i];
        if (!o || (!o.ownerName && !o.ownerId && !o.ownerPhone && !o.ownerEmail)) continue;

        await pool.request()
            .input('lid',       sql.Int,      parseInt(licenseId))
            .input('order',     sql.Int,      i + 1)
            .input('name',      sql.NVarChar, o.ownerName     || null)
            .input('natId',     sql.NVarChar, o.ownerId       || null)
            .input('address',   sql.NVarChar, o.ownerAddress  || null)
            .input('phone',     sql.NVarChar, o.ownerPhone    || null)
            .input('email',     sql.NVarChar, o.ownerEmail    || null)
            .input('whatsapp',  sql.NVarChar, o.ownerWhatsapp || null)
            .input('createdAt', sql.NVarChar, now)
            .query(`
                INSERT INTO [dbo].[applications_owners]
                    ([LicenseID],[OwnerOrder],[OwnerName],[OwnerNatID],[OwnerAddress],
                     [OwnerPhone],[OwnerEmail],[OwnerWhatsapp],[CreatedAt])
                VALUES
                    (@lid,@order,@name,@natId,@address,
                     @phone,@email,@whatsapp,@createdAt)
            `);
    }

    console.log(`✅ حفظ ${owners.length} مالك في applications_owners للرخصة ${licenseId}`);
}

// ── جلب أصحاب الرخصة ──
async function getOwners(licenseId) {
    try {
        const result = await pool.request()
            .input('lid', sql.Int, parseInt(licenseId))
            .query(`
                SELECT [OwnerID],[OwnerOrder],[OwnerName],[OwnerNatID],
                       [OwnerAddress],[OwnerPhone],[OwnerEmail],[OwnerWhatsapp]
                FROM [dbo].[applications_owners]
                WHERE [LicenseID] = @lid
                ORDER BY [OwnerOrder]
            `);

        return result.recordset.map(row => ({
            ownerName:     row.OwnerName,
            ownerId:       row.OwnerNatID,
            ownerAddress:  row.OwnerAddress,
            ownerPhone:    row.OwnerPhone,
            ownerEmail:    row.OwnerEmail,
            ownerWhatsapp: row.OwnerWhatsapp
        }));
    } catch (e) {
        console.warn('⚠️ getOwners:', e.message);
        return [];
    }
}

// ══════════════════════════════════════════════════════════════
// API Routes
// ══════════════════════════════════════════════════════════════

// محاولة اتصال تلقائي قبل أي طلب API
app.use('/api', async (req, res, next) => {
    if (!pool) {
        await connectToDatabase();
    }
    if (!pool) {
        return res.status(503).json({
            success: false,
            message: 'قاعدة البيانات غير متاحة حالياً. تأكد من تشغيل SQL Server ثم أعد المحاولة.'
        });
    }
    next();
});

// 1. Authentication Route
app.post('/api/auth/login', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();
        if (!pool) {
            return res.status(503).json({
                success: false,
                message: 'قاعدة البيانات غير متاحة حالياً.'
            });
        }

        const { username, password } = req.body;
        console.log('🔐 Login attempt:', { username, passwordLength: password ? password.length : 0 });

        if (!username || !password) {
            return res.status(400).json({ success: false, message: 'يرجى إدخال كافة البيانات' });
        }

        const result = await pool.request()
            .input('username', sql.NVarChar, username.trim())
            .input('password', sql.NVarChar, password.trim())
            .query(`
                SELECT [User Name], [Password]
                FROM [dbo].[Users_Geomolg]
                WHERE [User Name] = @username AND [Password] = @password
            `);

        console.log('🔍 Query result:', result.recordset.length);

        if (result.recordset.length === 0) {
            console.log('❌ Login failed - user not found');
            return res.status(401).json({ success: false, message: 'اسم المستخدم أو كلمة المرور غير صحيحة' });
        }

        const uname = result.recordset[0]['User Name'];
        const isMolg = uname.startsWith('Molg_') || uname.endsWith('_admin');

        let role = null, scope = null, governorate = null, roleName = '', permissions = {};

        try {
            const permResult = await pool.request()
                .input('uname', sql.NVarChar, uname)
                .query(`
                    SELECT ur.[RoleID], ur.[Governorate],
                           r.[Scope], r.[RoleName], r.[RoleColor],
                           rp.[Module], rp.[CanView], rp.[CanAdd], rp.[CanUpdate], rp.[CanDelete]
                    FROM [dbo].[App_UserRoles] ur
                    JOIN [dbo].[App_Roles] r ON r.[RoleID] = ur.[RoleID]
                    LEFT JOIN [dbo].[App_RolePermissions] rp ON rp.[RoleID] = ur.[RoleID]
                    WHERE ur.[Username] = @uname AND ur.[Status] = 'active'
                `);

            if (permResult.recordset.length > 0) {
                const first = permResult.recordset[0];
                role        = first.RoleID;
                scope       = first.Scope;
                governorate = first.Governorate;
                roleName    = first.RoleName;
                permResult.recordset.forEach(row => {
                    if (row.Module) {
                        permissions[row.Module] = {
                            view:   !!row.CanView,
                            add:    !!row.CanAdd,
                            update: !!row.CanUpdate,
                            delete: !!row.CanDelete
                        };
                    }
                });
            }
        } catch (permErr) {
            console.warn('⚠️ Could not load permissions (tables may not exist yet):', permErr.message);
        }

        if (!role) {
            if (isMolg) {
                role = 'admin'; scope = 'all'; roleName = 'Admin';
                permissions = {
                    licenses: { view: true, add: true, update: true, delete: true },
                    reports:  { view: true, add: true, update: true, delete: true },
                    users:    { view: true, add: true, update: true, delete: true },
                    audit:    { view: true, add: false, update: false, delete: false }
                };
            } else {
                role = 'viewer'; scope = 'gov'; roleName = 'مُطَّلِع';
                permissions = { licenses: { view: true, add: false, update: false, delete: false } };
            }
        }

        console.log('✅ Login successful:', uname, '| Role:', role, '| Gov:', governorate || 'all');

        res.json({
            success: true,
            user: {
                username:    uname,
                role,
                roleName,
                scope,
                governorate: governorate || null,
                isAdmin:     scope === 'all',
                permissions
            }
        });
    } catch (error) {
        console.error('❌ Login error:', error);
        res.status(500).json({ success: false, message: 'تعذر الاتصال بقاعدة البيانات' });
    }
});

// 2. Load System Data Route
app.get('/api/system-data', async (req, res) => {
    try {
        const data = {};

        const areaBasedResult = await pool.request().query('SELECT * FROM [dbo].[Area_based_Fees]');
        data.areaBased = areaBasedResult.recordset;

        const regulationResult = await pool.request().query('SELECT * FROM [dbo].[Regulation_Limits]');
        data.regulationLimits = regulationResult.recordset;

        const violationResult = await pool.request().query('SELECT * FROM [dbo].[Violation_Fees]');
        data.violationFees = violationResult.recordset;

        const fixedFeesResult = await pool.request().query('SELECT * FROM [dbo].[Fixed_Procedure_Fees]');
        data.fixedFees = fixedFeesResult.recordset;

        const lguResult = await pool.request().query('SELECT * FROM [dbo].[LGUs]');
        console.log('🔍 LGU Data query result:', lguResult.recordset.length, 'records');
        data.lguData = lguResult.recordset;

        const buildingElementsResult = await pool.request()
            .query('SELECT * FROM [dbo].[Building_Elements] ORDER BY [SortOrder],[ElementID]');
        data.buildingElements = buildingElementsResult.recordset;

        res.json(data);
    } catch (error) {
        console.error('❌ Error loading system data:', error);
        res.status(500).json({ error: 'Failed to load system data' });
    }
});

// Debug: Inspect applications table schema and triggers
app.get('/api/debug/applications-schema', async (req, res) => {
    try {
        const columnsResult = await pool.request().query(`
            SELECT COLUMN_NAME,
                   COLUMNPROPERTY(OBJECT_ID('dbo.applications'), COLUMN_NAME, 'IsIdentity') AS IsIdentity
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_NAME = 'applications';
        `);

        const triggersResult = await pool.request().query(`
            SELECT name AS TriggerName,
                   OBJECT_DEFINITION(object_id) AS TriggerSQL
            FROM sys.triggers
            WHERE parent_id = OBJECT_ID('dbo.applications');
        `);

        res.json({
            columns: columnsResult.recordset,
            triggers: triggersResult.recordset
        });
    } catch (error) {
        console.error('❌ Error fetching applications schema:', error);
        res.status(500).json({ error: 'Failed to fetch applications schema', message: error?.message });
    }
});

// DEBUG: Check ministerDiscount columns in DB
app.get('/api/debug/minister', async (req, res) => {
    try {
        const cols = await getTableColumns('applications', 'dbo');
        const mdCols = cols.filter(c => c.toLowerCase().includes('minister'));
        const row = await pool.request().query('SELECT TOP 1 * FROM [dbo].[applications] WHERE ministerDiscountEnabled = 1 ORDER BY LicenseID DESC');
        const rec = row.recordset[0] || null;
        const recKeys = rec ? Object.keys(rec).filter(k => k.toLowerCase().includes('minister')) : [];
        res.json({ ministerColumnsInSchema: mdCols, ministerKeysInRecord: recKeys, rawValues: rec ? { enabled: rec['ministerDiscountEnabled'], percent: rec['ministerDiscountPercent'] } : null });
    } catch(e) { res.json({ error: e.message }); }
});

// 3. Save Application Route
app.post('/api/applications', async (req, res) => {
    try {
        const applicationData = req.body;
        console.log('🔵 [POST] ministerDiscountEnabled:', applicationData.ministerDiscountEnabled, '| ministerDiscountPercent:', applicationData.ministerDiscountPercent);

        const tableColumns = await getTableColumns('applications', 'dbo');
        const columnLookup = buildColumnLookup(tableColumns);
        const hasColumn = (name) => columnLookup.has(normalizeColumnName(name));
        const getColumn = (name) => columnLookup.get(normalizeColumnName(name));
        const licenseColumnExists = hasColumn('licenseNumber');
        const licenseIdColumnExists = hasColumn('LicenseID');
        const licenseNumberColumnName = licenseColumnExists ? getColumn('licenseNumber') : null;
        const licenseIdColumnName = licenseIdColumnExists ? getColumn('LicenseID') : null;

        let nextLicenseId = null;
        if (licenseColumnExists) {
            const counterResult = await pool.request().query(
                `SELECT CAST(MAX([${licenseNumberColumnName}]) AS NVARCHAR(50)) as maxNum FROM [dbo].[applications]`
            );
            nextLicenseId = parseInt(counterResult.recordset[0].maxNum || 2992, 10) + 1;
        }

        const columnMap = {
            'classification':            { type: sql.NVarChar,      value: applicationData.classification || null },
            'constructionSiteLocation':  { type: sql.NVarChar,      value: applicationData.constructionSiteLocation || null },
            'usageType':                 { type: sql.NVarChar,      value: applicationData.usageType || null },
            'plotArea':                  { type: sql.Float, value: safeDecimal(applicationData.plotArea) },
            'feeExempt':                 { type: sql.Int,           value: (applicationData.feeExempt === true || applicationData.feeExempt === 1 || applicationData.feeExempt === 'true') ? 1 : 0 },
            'feeExemptReason':           { type: sql.NVarChar,      value: applicationData.feeExemptReason || null },
            'communityRate':             { type: sql.NVarChar,      value: applicationData.communityRate || null },
            'licenseIssueDate':          { type: sql.NVarChar,      value: applicationData.licenseIssueDate || null },
            'printDate':                 { type: sql.NVarChar,      value: applicationData.printDate || null },
            'sessionNumber':             { type: sql.NVarChar,      value: applicationData.sessionNumber || null },
            'sessionDate':               { type: sql.NVarChar,      value: applicationData.sessionDate || null },
            'fileNumber':                { type: sql.NVarChar,      value: applicationData.fileNumber || null },
            'governorate':               { type: sql.NVarChar,      value: applicationData.governorate || null },
            'community':                 { type: sql.NVarChar,      value: applicationData.community || null },
            'city':                      { type: sql.NVarChar,      value: applicationData.city || null },
            'district':                  { type: sql.NVarChar,      value: applicationData.district || null },
            'street':                    { type: sql.NVarChar,      value: applicationData.street || null },
            'basinNumber':               { type: sql.NVarChar,      value: applicationData.basinNumber || null },
            'parcelNumber':              { type: sql.NVarChar,      value: applicationData.parcelNumber || null },
            'ownerName':                 { type: sql.NVarChar,      value: applicationData.ownerName || null },
            'ownerId':                   { type: sql.NVarChar,      value: applicationData.ownerId || null },
            'ownerAddress':              { type: sql.NVarChar,      value: applicationData.ownerAddress || null },
            'ownerPhone':                { type: sql.NVarChar,      value: applicationData.ownerPhone || null },
            'ownerEmail':                { type: sql.NVarChar,      value: applicationData.ownerEmail || null },
            'ownerWhatsapp':             { type: sql.NVarChar,      value: applicationData.ownerWhatsapp || null },
            'paperLicenseNumber':         { type: sql.NVarChar,      value: applicationData.paperLicenseNumber || null },
            'buildingPurpose':            { type: sql.NVarChar,      value: applicationData.buildingPurpose || null },
            'ownershipType':              { type: sql.NVarChar,      value: applicationData.ownershipType || null },
            'areaClassification':         { type: sql.NVarChar,      value: applicationData.areaClassification || null },
            'landClassification':        { type: sql.NVarChar,      value: applicationData.landClassification || null },
            'outsidePlanBuildingType':   { type: sql.NVarChar,      value: applicationData.outsidePlanBuildingType || null },
            'agriculturalClassification':{ type: sql.NVarChar,      value: applicationData.agriculturalClassification || null },
            'designerName':              { type: sql.NVarChar,      value: applicationData.designerName || null },
            'designerId':                { type: sql.NVarChar,      value: applicationData.designerId || null },
            'designerAddress':           { type: sql.NVarChar,      value: applicationData.designerAddress || null },
            'designerPhone':             { type: sql.NVarChar,      value: applicationData.designerPhone || null },
            'supervisorName':            { type: sql.NVarChar,      value: applicationData.supervisorName || null },
            'supervisorId':              { type: sql.NVarChar,      value: applicationData.supervisorId || null },
            'supervisorAddress':         { type: sql.NVarChar,      value: applicationData.supervisorAddress || null },
            'supervisorPhone':           { type: sql.NVarChar,      value: applicationData.supervisorPhone || null },
            'approvalNumber':            { type: sql.NVarChar,      value: applicationData.approvalNumber || null },
            'approvalDate':              { type: sql.NVarChar,      value: applicationData.approvalDate || null },
            'licenseAllowedText':        { type: sql.NVarChar,      value: applicationData.licenseAllowedText || null },
            'specialConditionsText':     { type: sql.NVarChar,      value: applicationData.specialConditionsText || null },
            'bldDetailsText':            { type: sql.NVarChar,      value: applicationData.bldDetailsText || null },
            'generalConditionsText':     { type: sql.NVarChar,      value: applicationData.generalConditionsText || null },
            'additionalConditionsText':  { type: sql.NVarChar,      value: applicationData.additionalConditionsText || null },
            'procedureType':             { type: sql.NVarChar,      value: applicationData.procedureType || null },
            'frontageLength':            { type: sql.Float, value: safeDecimal(applicationData.frontageLength) },
            'areaFees':                  { type: sql.Float, value: safeDecimal(applicationData.fees?.areaFees ?? applicationData.calculations?.fees?.areaFees) },
            'totalFixedFees':            { type: sql.Float, value: safeDecimal(applicationData.fees?.fixedFees ?? applicationData.calculations?.fees?.fixedFees) },
            'totalViolationFees':        { type: sql.Float, value: safeDecimal(applicationData.fees?.violationFees ?? applicationData.calculations?.fees?.violationFees) },
            'grandTotal':                { type: sql.Float, value: safeDecimal(applicationData.fees?.total ?? applicationData.calculations?.fees?.total) },
            'ministerDiscountEnabled':   { type: sql.Bit,   value: applicationData.ministerDiscountEnabled ? 1 : 0 },
            'ministerDiscountPercent':   { type: sql.Float, value: safeDecimal(applicationData.ministerDiscountPercent) },
            'licensingRequestFees':      { type: sql.NVarChar,      value: (() => { const s = applicationData.fixedFeeServices; if (!Array.isArray(s)) return null; const m = s.find(x => x && x.name && (String(x.name).includes('طلب') || String(x.name).includes('ترخيص'))); return m && m.value != null ? String(m.value) : null; })() },
            'organizationalPlanFees':    { type: sql.NVarChar,      value: (() => { const s = applicationData.fixedFeeServices; if (!Array.isArray(s)) return null; const m = s.find(x => x && x.name && (String(x.name).includes('تنظيم') || String(x.name).includes('مخطط'))); return m && m.value != null ? String(m.value) : null; })() },
            'subdivisionFees':           { type: sql.NVarChar,      value: (() => { const s = applicationData.fixedFeeServices; if (!Array.isArray(s)) return null; const m = s.find(x => x && x.name && String(x.name).includes('تقسيم')); return m && m.value != null ? String(m.value) : null; })() },
            'inspectionFees':            { type: sql.NVarChar,      value: (() => { const s = applicationData.fixedFeeServices; if (!Array.isArray(s)) return null; const m = s.find(x => x && x.name && (String(x.name).includes('كشف') || String(x.name).includes('معاينة'))); return m && m.value != null ? String(m.value) : null; })() },
            'fixedFeeServicesJson':      { type: sql.NVarChar,      value: buildFixedFeeServicesJson(applicationData) },
            'otherFeesJson':             { type: sql.NVarChar,      value: Array.isArray(applicationData.otherFees) && applicationData.otherFees.length > 0 ? JSON.stringify(applicationData.otherFees) : null },
            'replacementFees':           { type: sql.NVarChar,      value: (applicationData.calculations?.fees?.replacementFees ?? applicationData.fees?.replacementFees) != null ? String(applicationData.calculations?.fees?.replacementFees ?? applicationData.fees?.replacementFees) : null },
            'facilitiesFeesEnabled':     { type: sql.Bit,           value: applicationData.facilitiesFeesEnabled ? 1 : 0 },
            'nameChangeFeesEnabled':     { type: sql.Bit,           value: applicationData.nameChangeFeesEnabled ? 1 : 0 },
            'renewal1YearFeesEnabled':   { type: sql.Bit,           value: applicationData.renewal1YearFeesEnabled ? 1 : 0 },
            'renewal1YearDelayYears':    { type: sql.Int,           value: parseInt(applicationData.renewal1YearDelayYears) || 1 },
            'renewal3YearFeesEnabled':   { type: sql.Bit,           value: applicationData.renewal3YearFeesEnabled ? 1 : 0 },
            'facilitiesFees':            { type: sql.Float,         value: safeDecimal(applicationData.calculations?.fees?.facilitiesFees ?? applicationData.fees?.facilitiesFees) },
            'nameChangeFees':            { type: sql.Float,         value: safeDecimal(applicationData.calculations?.fees?.nameChangeFees ?? applicationData.fees?.nameChangeFees) },
            'renewal1YearFees':          { type: sql.Float,         value: safeDecimal(applicationData.calculations?.fees?.renewal1YearFees ?? applicationData.fees?.renewal1YearFees) },
            'renewal3YearFees':          { type: sql.Float,         value: safeDecimal(applicationData.calculations?.fees?.renewal3YearFees ?? applicationData.fees?.renewal3YearFees) },
            'parkingSpaces':             { type: sql.Int,           value: (() => { const p = (applicationData.otherFees || []).find(f => f.id === 'parking_auto'); return p ? (parseInt(p.qty) || 0) : 0; })() },
            'parkingFees':               { type: sql.Float,         value: (() => { const p = (applicationData.otherFees || []).find(f => f.id === 'parking_auto'); return p ? safeDecimal(p.total) : 0; })() },
            'nonRefundableFeeDate':      { type: sql.NVarChar,      value: applicationData.nonRefundableFeeDate || null },
            'nonRefundableFeeReceipt':   { type: sql.NVarChar,      value: applicationData.nonRefundableFeeReceipt || null },
            'remainingFeeDate':          { type: sql.NVarChar,      value: applicationData.remainingFeeDate || null },
            'remainingFeeReceipt':       { type: sql.NVarChar,      value: applicationData.remainingFeeReceipt || null },
            'createdBy':                 { type: sql.NVarChar,      value: applicationData.createdBy || null },
            'createdAt':                 { type: sql.NVarChar,      value: new Date().toISOString().slice(0, 19).replace('T', ' ') },
            'customFieldsJson':          { type: sql.NVarChar,      value: (typeof applicationData.customFieldsJson === 'string' && applicationData.customFieldsJson) ? applicationData.customFieldsJson : null },
            'X_Coordinate':              { type: sql.Float, value: safeDecimal(applicationData.X_Coordinate ?? applicationData.x_coordinate ?? applicationData.xCoordinate) },
            'Y_Coordinate':              { type: sql.Float, value: safeDecimal(applicationData.Y_Coordinate ?? applicationData.y_coordinate ?? applicationData.yCoordinate) },
            'Projection_System':         { type: sql.NVarChar,      value: applicationData.Projection_System || applicationData.projectionSystem || null },
        };

        const insertColumns = [];
        const insertValues = [];
        const request = pool.request();

        console.log('🔍 === DEBUG columnMap values ===');
        Object.entries(columnMap).forEach(([col, cfg]) => {
            if (hasColumn(col)) {
                const v = cfg.value;
                const t = typeof cfg.type === 'function' ? 'Decimal/Float' : (cfg.type?.declaration || cfg.type?.type || String(cfg.type));
                console.log(`  [${col}] type=${t} jsType=${typeof v} value=${JSON.stringify(v)}`);
            }
        });
        console.log('🔍 === END DEBUG ===');

        Object.entries(columnMap).forEach(([column, config]) => {
            if (hasColumn(column)) {
                const actualColumn = getColumn(column);
                insertColumns.push(`[${actualColumn}]`);
                insertValues.push(`@${column}`);
                request.input(column, config.type, config.value);
            }
        });

        if (!insertColumns.length) {
            throw new Error('No matching columns found in applications table for insert');
        }

        const insertQuery = `
            INSERT INTO [dbo].[applications]
            (${insertColumns.join(', ')})
            VALUES (${insertValues.join(', ')});
        `;

        const insertResult = await request.query(insertQuery + '\nSELECT CAST(SCOPE_IDENTITY() AS INT) AS newId;');
        let newId = insertResult.recordset?.[0]?.newId || null;

        if (!newId) {
            const idResult = await pool.request().query(
                `SELECT CAST(MAX([${licenseIdColumnExists ? licenseIdColumnName : licenseNumberColumnName}]) AS NVARCHAR(50)) AS newId FROM [dbo].[applications]`
            );
            newId = idResult.recordset?.[0]?.newId || nextLicenseId || null;
        }

        const applicationId = newId ? parseInt(newId) : null;
        const licenseId = applicationId;

        console.log('🔑 applicationId (SCOPE_IDENTITY):', applicationId);
        console.log('✅ Application saved successfully with ID:', applicationId);

        const elementsToSave = Array.isArray(applicationData.elements) ? applicationData.elements : [];
        if (elementsToSave.length > 0 && applicationId) {
            try {
                await saveApplicationElements(applicationId, elementsToSave);
            } catch (elErr) {
                console.error('⚠️ تحذير: فشل حفظ عناصر البناء:', elErr.message);
            }
        }

        const violationsToSave = Array.isArray(applicationData.violations) ? applicationData.violations : [];
        if (violationsToSave.length > 0 && applicationId) {
            try {
                await saveApplicationViolations(applicationId, violationsToSave);
            } catch (vErr) {
                console.error('⚠️ تحذير: فشل حفظ رسوم التجاوزات:', vErr.message);
            }
        }

        if (applicationId) {
            try {
                // buildingDetails array من app.js أو licenseAllowedText كـ fallback
                const _bd1 = Array.isArray(applicationData.buildingDetails) && applicationData.buildingDetails.length > 0
                    ? JSON.stringify(applicationData.buildingDetails)
                    : (applicationData.licenseAllowedText || null);
                console.log('🏗️ BD to save:', _bd1);
                await saveBuildingDetails(applicationId, _bd1);
            } catch (bdErr) {
                console.error('⚠️ تحذير: فشل حفظ تفاصيل البناء:', bdErr.message);
            }
        }

        console.log('🔴 owners from body:', JSON.stringify(applicationData.owners));
        console.log('🔴 ownerName from body:', applicationData.ownerName);
        console.log('🔴 applicationId for owners:', applicationId);

        if (applicationId) {
            try {
                let ownersToSave = Array.isArray(applicationData.owners) ? applicationData.owners : [];

                if (ownersToSave.length === 0 && (applicationData.ownerName || applicationData.ownerId)) {
                    ownersToSave = [{
                        ownerName:     applicationData.ownerName     || null,
                        ownerId:       applicationData.ownerId       || null,
                        ownerAddress:  applicationData.ownerAddress  || null,
                        ownerPhone:    applicationData.ownerPhone    || null,
                        ownerEmail:    applicationData.ownerEmail    || null,
                        ownerWhatsapp: applicationData.ownerWhatsapp || null,
                    }];
                }

                console.log('🔴 ownersToSave:', JSON.stringify(ownersToSave));

                if (ownersToSave.length > 0) {
                    await saveOwners(applicationId, ownersToSave);
                } else {
                    console.warn('⚠️ لا توجد بيانات أوناز للحفظ - owners فارغة وownerName فارغ');
                }
            } catch (ownerErr) {
                console.error('❌ فشل حفظ أصحاب الرخصة:', ownerErr.message, ownerErr.stack);
            }
        } else {
            console.error('❌ applicationId = null - لن يتم حفظ الأوناز');
        }

        res.json({
            success: true,
            licenseNumber: applicationId,
            LicenseID: applicationId,
            applicationId: applicationId
        });
    } catch (error) {
        console.error('❌ Error saving application:', error.message);
        console.error('❌ Full error:', JSON.stringify(error, Object.getOwnPropertyNames(error)));
        res.status(500).json({ success: false, message: error?.message || 'Failed to save application', stack: error?.stack });
    }
});

// 4. Update Application by LicenseID (Edit Mode)
async function updateApplicationHandler(req, res) {
    try {
        const { LicenseID } = req.params;
        const numericLicenseId = parseInt(LicenseID, 10);

        if (!Number.isFinite(numericLicenseId)) {
            return res.status(400).json({ success: false, message: 'رقم LicenseID غير صالح' });
        }

        // ── فحص القفل: إذا كانت الرخصة مغلقة يُرفض أي تعديل ──────────────────
        try {
            const _lockCheck = await pool.request()
                .input('_lockId', sql.Int, numericLicenseId)
                .query('SELECT TOP 1 isLocked FROM [dbo].[applications] WHERE [LicenseID] = @_lockId');
            if (_lockCheck.recordset[0]?.isLocked === true || _lockCheck.recordset[0]?.isLocked === 1) {
                console.warn('🔒 [UPDATE BLOCKED] الرخصة مغلقة — LicenseID:', numericLicenseId);
                return res.status(403).json({
                    success: false,
                    message: '🔒 الرخصة مغلقة ولا يمكن تعديلها. يرجى التواصل مع المشرف لفتح القفل.'
                });
            }
        } catch (_lockErr) {
            // إذا فشل الفحص (مثلاً العمود غير موجود بعد) نكمل بشكل طبيعي
            console.warn('⚠️ [LOCK CHECK] تعذر التحقق من حالة القفل:', _lockErr.message);
        }
        // ────────────────────────────────────────────────────────────────────────

        const applicationData = req.body || {};
        console.log('🟡 [UPDATE] ministerDiscountEnabled:', applicationData.ministerDiscountEnabled, '| ministerDiscountPercent:', applicationData.ministerDiscountPercent);

        const tableColumns = await getTableColumns('applications', 'dbo');
        const columnLookup = buildColumnLookup(tableColumns);
        const hasColumn = (name) => columnLookup.has(normalizeColumnName(name));
        const getColumn = (name) => columnLookup.get(normalizeColumnName(name));

        const licenseColumnExists = hasColumn('licenseNumber');
        const licenseIdColumnExists = hasColumn('LicenseID');
        const licenseNumberColumnName = licenseColumnExists ? getColumn('licenseNumber') : null;
        const licenseIdColumnName = licenseIdColumnExists ? getColumn('LicenseID') : null;

        if (!licenseColumnExists && !licenseIdColumnExists) {
            return res.status(500).json({ success: false, message: 'تعذر العثور على عمود LicenseID أو licenseNumber في جدول applications' });
        }

        // ── جلب الصف القديم أولاً للاستخدام كـ fallback لحقول JSON ──
        console.log('🔵 [UPDATE] Fetching existing row for LicenseID:', numericLicenseId);
        const _existingRowResult = await pool.request()
            .input('_existingLid', sql.Int, numericLicenseId)
            .query('SELECT TOP 1 fixedFeeServicesJson, otherFeesJson, customFieldsJson FROM [dbo].[applications] WHERE [LicenseID] = @_existingLid');
        const _existingRow = _existingRowResult.recordset[0] || {};

        // ── customFieldsJson: لو الـ frontend أرسل بيانات جديدة → استخدمها، وإلا احتفظ بالمحفوظ في الداتابيس ──
        const _finalCustomFieldsJson = (typeof applicationData.customFieldsJson === 'string' && applicationData.customFieldsJson)
            ? applicationData.customFieldsJson
            : (_existingRow['customFieldsJson'] || _existingRow['CustomFieldsJson'] || null);

        // ── fixedFeeServicesJson: لو الـ frontend أرسل بيانات جديدة → استخدمها، وإلا احتفظ بالمحفوظ في الداتابيس ──
        const _newFixedFeeJson = buildFixedFeeServicesJson(applicationData);
        const _finalFixedFeeJson = _newFixedFeeJson !== null
            ? _newFixedFeeJson
            : (_existingRow['fixedFeeServicesJson'] || _existingRow['FixedFeeServicesJson'] || null);
        console.log('🟡 [UPDATE] fixedFeeServicesJson — new:', _newFixedFeeJson ? 'HAS DATA' : 'null', '| final:', _finalFixedFeeJson ? 'HAS DATA' : 'null');

        // ── otherFeesJson: إذا أُرسلت مصفوفة (حتى فاضية []) → احفظها مباشرة — [] تعني حذف كل الرسوم ──
        const _newOtherFeesJson = Array.isArray(applicationData.otherFees)
            ? JSON.stringify(applicationData.otherFees)
            : null;
        const _finalOtherFeesJson = _newOtherFeesJson !== null
            ? _newOtherFeesJson
            : (_existingRow['otherFeesJson'] || _existingRow['OtherFeesJson'] || null);

        const columnMap = {
            'classification':            { type: sql.NVarChar,      value: applicationData.classification || null },
            'constructionSiteLocation':  { type: sql.NVarChar,      value: applicationData.constructionSiteLocation || null },
            'usageType':                 { type: sql.NVarChar,      value: applicationData.usageType || null },
            'plotArea':                  { type: sql.Float, value: safeDecimal(applicationData.plotArea) },
            'feeExempt':                 { type: sql.Int,           value: (applicationData.feeExempt === true || applicationData.feeExempt === 1 || applicationData.feeExempt === 'true') ? 1 : 0 },
            'feeExemptReason':           { type: sql.NVarChar,      value: applicationData.feeExemptReason || null },
            'communityRate':             { type: sql.NVarChar,      value: applicationData.communityRate || null },
            'licenseIssueDate':          { type: sql.NVarChar,      value: applicationData.licenseIssueDate || null },
            'printDate':                 { type: sql.NVarChar,      value: applicationData.printDate || null },
            'sessionNumber':             { type: sql.NVarChar,      value: applicationData.sessionNumber || null },
            'sessionDate':               { type: sql.NVarChar,      value: applicationData.sessionDate || null },
            'fileNumber':                { type: sql.NVarChar,      value: applicationData.fileNumber || null },
            'governorate':               { type: sql.NVarChar,      value: applicationData.governorate || null },
            'community':                 { type: sql.NVarChar,      value: applicationData.community || null },
            'city':                      { type: sql.NVarChar,      value: applicationData.city || null },
            'district':                  { type: sql.NVarChar,      value: applicationData.district || null },
            'street':                    { type: sql.NVarChar,      value: applicationData.street || null },
            'basinNumber':               { type: sql.NVarChar,      value: applicationData.basinNumber || null },
            'parcelNumber':              { type: sql.NVarChar,      value: applicationData.parcelNumber || null },
            'ownerName':                 { type: sql.NVarChar,      value: applicationData.ownerName || null },
            'ownerId':                   { type: sql.NVarChar,      value: applicationData.ownerId || null },
            'ownerAddress':              { type: sql.NVarChar,      value: applicationData.ownerAddress || null },
            'ownerPhone':                { type: sql.NVarChar,      value: applicationData.ownerPhone || null },
            'ownerEmail':                { type: sql.NVarChar,      value: applicationData.ownerEmail || null },
            'ownerWhatsapp':             { type: sql.NVarChar,      value: applicationData.ownerWhatsapp || null },
            'paperLicenseNumber':         { type: sql.NVarChar,      value: applicationData.paperLicenseNumber || null },
            'buildingPurpose':            { type: sql.NVarChar,      value: applicationData.buildingPurpose || null },
            'ownershipType':              { type: sql.NVarChar,      value: applicationData.ownershipType || null },
            'areaClassification':         { type: sql.NVarChar,      value: applicationData.areaClassification || null },
            'landClassification':        { type: sql.NVarChar,      value: applicationData.landClassification || null },
            'outsidePlanBuildingType':   { type: sql.NVarChar,      value: applicationData.outsidePlanBuildingType || null },
            'agriculturalClassification':{ type: sql.NVarChar,      value: applicationData.agriculturalClassification || null },
            'designerName':              { type: sql.NVarChar,      value: applicationData.designerName || null },
            'designerId':                { type: sql.NVarChar,      value: applicationData.designerId || null },
            'designerAddress':           { type: sql.NVarChar,      value: applicationData.designerAddress || null },
            'designerPhone':             { type: sql.NVarChar,      value: applicationData.designerPhone || null },
            'supervisorName':            { type: sql.NVarChar,      value: applicationData.supervisorName || null },
            'supervisorId':              { type: sql.NVarChar,      value: applicationData.supervisorId || null },
            'supervisorAddress':         { type: sql.NVarChar,      value: applicationData.supervisorAddress || null },
            'supervisorPhone':           { type: sql.NVarChar,      value: applicationData.supervisorPhone || null },
            'approvalNumber':            { type: sql.NVarChar,      value: applicationData.approvalNumber || null },
            'approvalDate':              { type: sql.NVarChar,      value: applicationData.approvalDate || null },
            'licenseAllowedText':        { type: sql.NVarChar,      value: applicationData.licenseAllowedText || null },
            'specialConditionsText':     { type: sql.NVarChar,      value: applicationData.specialConditionsText || null },
            'bldDetailsText':            { type: sql.NVarChar,      value: applicationData.bldDetailsText || null },
            'generalConditionsText':     { type: sql.NVarChar,      value: applicationData.generalConditionsText || null },
            'additionalConditionsText':  { type: sql.NVarChar,      value: applicationData.additionalConditionsText || null },
            'procedureType':             { type: sql.NVarChar,      value: applicationData.procedureType || null },
            'frontageLength':            { type: sql.Float, value: safeDecimal(applicationData.frontageLength) },
            'areaFees':                  { type: sql.Float, value: safeDecimal(applicationData.fees?.areaFees ?? applicationData.calculations?.fees?.areaFees) },
            'totalFixedFees':            { type: sql.Float, value: safeDecimal(applicationData.fees?.fixedFees ?? applicationData.calculations?.fees?.fixedFees) },
            'totalViolationFees':        { type: sql.Float, value: safeDecimal(applicationData.fees?.violationFees ?? applicationData.calculations?.fees?.violationFees) },
            'grandTotal':                { type: sql.Float, value: safeDecimal(applicationData.fees?.total ?? applicationData.calculations?.fees?.total) },
            'ministerDiscountEnabled':   { type: sql.Bit,   value: applicationData.ministerDiscountEnabled ? 1 : 0 },
            'ministerDiscountPercent':   { type: sql.Float, value: safeDecimal(applicationData.ministerDiscountPercent) },
            'licensingRequestFees':      { type: sql.NVarChar,      value: (() => { const s = applicationData.fixedFeeServices; if (!Array.isArray(s)) return null; const m = s.find(x => x && x.name && (String(x.name).includes('طلب') || String(x.name).includes('ترخيص'))); return m && m.value != null ? String(m.value) : null; })() },
            'organizationalPlanFees':    { type: sql.NVarChar,      value: (() => { const s = applicationData.fixedFeeServices; if (!Array.isArray(s)) return null; const m = s.find(x => x && x.name && (String(x.name).includes('تنظيم') || String(x.name).includes('مخطط'))); return m && m.value != null ? String(m.value) : null; })() },
            'subdivisionFees':           { type: sql.NVarChar,      value: (() => { const s = applicationData.fixedFeeServices; if (!Array.isArray(s)) return null; const m = s.find(x => x && x.name && String(x.name).includes('تقسيم')); return m && m.value != null ? String(m.value) : null; })() },
            'inspectionFees':            { type: sql.NVarChar,      value: (() => { const s = applicationData.fixedFeeServices; if (!Array.isArray(s)) return null; const m = s.find(x => x && x.name && (String(x.name).includes('كشف') || String(x.name).includes('معاينة'))); return m && m.value != null ? String(m.value) : null; })() },
            'fixedFeeServicesJson':      { type: sql.NVarChar,      value: _finalFixedFeeJson },
            'otherFeesJson':             { type: sql.NVarChar,      value: _finalOtherFeesJson },
            'replacementFees':           { type: sql.NVarChar,      value: (applicationData.calculations?.fees?.replacementFees ?? applicationData.fees?.replacementFees) != null ? String(applicationData.calculations?.fees?.replacementFees ?? applicationData.fees?.replacementFees) : null },
            'facilitiesFeesEnabled':     { type: sql.Bit,           value: applicationData.facilitiesFeesEnabled ? 1 : 0 },
            'nameChangeFeesEnabled':     { type: sql.Bit,           value: applicationData.nameChangeFeesEnabled ? 1 : 0 },
            'renewal1YearFeesEnabled':   { type: sql.Bit,           value: applicationData.renewal1YearFeesEnabled ? 1 : 0 },
            'renewal1YearDelayYears':    { type: sql.Int,           value: parseInt(applicationData.renewal1YearDelayYears) || 1 },
            'renewal3YearFeesEnabled':   { type: sql.Bit,           value: applicationData.renewal3YearFeesEnabled ? 1 : 0 },
            'facilitiesFees':            { type: sql.Float,         value: safeDecimal(applicationData.calculations?.fees?.facilitiesFees ?? applicationData.fees?.facilitiesFees) },
            'nameChangeFees':            { type: sql.Float,         value: safeDecimal(applicationData.calculations?.fees?.nameChangeFees ?? applicationData.fees?.nameChangeFees) },
            'renewal1YearFees':          { type: sql.Float,         value: safeDecimal(applicationData.calculations?.fees?.renewal1YearFees ?? applicationData.fees?.renewal1YearFees) },
            'renewal3YearFees':          { type: sql.Float,         value: safeDecimal(applicationData.calculations?.fees?.renewal3YearFees ?? applicationData.fees?.renewal3YearFees) },
            'parkingSpaces':             { type: sql.Int,           value: (() => { const p = (applicationData.otherFees || []).find(f => f.id === 'parking_auto'); return p ? (parseInt(p.qty) || 0) : 0; })() },
            'parkingFees':               { type: sql.Float,         value: (() => { const p = (applicationData.otherFees || []).find(f => f.id === 'parking_auto'); return p ? safeDecimal(p.total) : 0; })() },
            'nonRefundableFeeDate':      { type: sql.NVarChar,      value: applicationData.nonRefundableFeeDate || null },
            'nonRefundableFeeReceipt':   { type: sql.NVarChar,      value: applicationData.nonRefundableFeeReceipt || null },
            'remainingFeeDate':          { type: sql.NVarChar,      value: applicationData.remainingFeeDate || null },
            'remainingFeeReceipt':       { type: sql.NVarChar,      value: applicationData.remainingFeeReceipt || null },
            'editedBy':                  { type: sql.NVarChar,      value: applicationData.editedBy || null },
            'editedAt':                  { type: sql.NVarChar,      value: new Date().toISOString().slice(0, 19).replace('T', ' ') },
            'customFieldsJson':          { type: sql.NVarChar,      value: _finalCustomFieldsJson },
            'X_Coordinate':              { type: sql.Float, value: safeDecimal(applicationData.X_Coordinate ?? applicationData.x_coordinate ?? applicationData.xCoordinate) },
            'Y_Coordinate':              { type: sql.Float, value: safeDecimal(applicationData.Y_Coordinate ?? applicationData.y_coordinate ?? applicationData.yCoordinate) },
            'Projection_System':         { type: sql.NVarChar,      value: applicationData.Projection_System || applicationData.projectionSystem || null },
        };

        console.log('🔵 [HISTORY] Fetching old row for LicenseID:', numericLicenseId);
        const _oldRowResult = await pool.request()
            .input('_preLid', sql.Int, numericLicenseId)
            .query('SELECT TOP 1 * FROM [dbo].[applications] WHERE [LicenseID] = @_preLid');
        const _oldRow = _oldRowResult.recordset[0] || {};
        if (!_oldRowResult.recordset.length) {
            console.warn('⚠️ [HISTORY] Old row not found for LicenseID:', numericLicenseId);
        }

        const request = pool.request();
        const setClauses = [];

        Object.entries(columnMap).forEach(([column, config]) => {
            if (hasColumn(column)) {
                const actualColumn = getColumn(column);
                setClauses.push(`[${actualColumn}] = @${column}`);
                request.input(column, config.type, config.value);
            }
        });

        if (!setClauses.length) {
            throw new Error('No matching columns found in applications table for update');
        }

        request.input('licenseIdParam', sql.Int, numericLicenseId);

        let whereClause;
        if (licenseIdColumnExists) {
            whereClause = `[${licenseIdColumnName}] = @licenseIdParam`;
        } else {
            whereClause = `[${licenseNumberColumnName}] = @licenseIdParam`;
        }

        const updateQuery = `
            UPDATE [dbo].[applications]
            SET ${setClauses.join(', ')}
            WHERE ${whereClause};
        `;

        await request.query(updateQuery);

        const checkResult = await pool.request()
            .input('checkId', sql.Int, numericLicenseId)
            .query(`SELECT TOP 1 1 AS found FROM [dbo].[applications] WHERE [${licenseIdColumnExists ? licenseIdColumnName : licenseNumberColumnName}] = @checkId`);
        let affectedRows = checkResult.recordset?.length > 0 ? 1 : 0;

        if (!affectedRows && licenseColumnExists) {
            const fallbackRequest = pool.request();
            Object.entries(columnMap).forEach(([column, config]) => {
                if (hasColumn(column)) {
                    fallbackRequest.input(column, config.type, config.value);
                }
            });
            fallbackRequest.input('licenseIdParam', sql.Int, numericLicenseId);

            const fallbackWhereClause = `[${licenseNumberColumnName}] = @licenseIdParam`;
            const fallbackQuery = `
                UPDATE [dbo].[applications]
                SET ${setClauses.join(', ')}
                WHERE ${fallbackWhereClause};
            `;

            await fallbackRequest.query(fallbackQuery);
            affectedRows = 1;
        }

        if (!affectedRows) {
            return res.status(404).json({ success: false, message: 'لم يتم العثور على سجل مطابق للتعديل' });
        }

        // ── حفظ سجل التعديلات في Application_Edit_History ──
        try {
            const FIELD_LABELS = {
                'classification':            'تصنيف الهيئة المحلية',
                'constructionSiteLocation':  'موقع البناء',
                'usageType':                 'نوع الاستعمال',
                'plotArea':                  'مساحة الأرض',
                'feeExempt':                 'الإعفاء من الرسوم',
                'feeExemptReason':           'سبب الإعفاء',
                'communityRate':             'نسبة التصنيف',
                'licenseIssueDate':          'تاريخ إصدار الرخصة',
                'printDate':                 'تاريخ الطباعة',
                'sessionNumber':             'رقم الجلسة',
                'sessionDate':               'تاريخ الجلسة',
                'fileNumber':                'رقم الملف',
                'governorate':               'المحافظة',
                'community':                 'البلدة',
                'city':                      'المدينة / القرية',
                'district':                  'الحي',
                'street':                    'الشارع',
                'basinNumber':               'رقم الحوض',
                'parcelNumber':              'رقم القسيمة',
                'ownerName':                 'اسم صاحب الرخصة',
                'ownerId':                   'هوية صاحب الرخصة',
                'ownerAddress':              'عنوان صاحب الرخصة',
                'ownerPhone':                'هاتف صاحب الرخصة',
                'ownerEmail':                'بريد صاحب الرخصة',
                'ownerWhatsapp':             'واتساب صاحب الرخصة',
                'paperLicenseNumber':         'رقم الرخصة الورقية',
                'buildingPurpose':            'غرض البناء',
                'ownershipType':              'نوع الملكية',
                'areaClassification':         'تصنيف الصلاحيات',
                'landClassification':         'تصنيف الأرض',
                'outsidePlanBuildingType':    'نوع البناء خارج المخطط',
                'agriculturalClassification': 'التصنيف الزراعي',
                'designerName':              'اسم المكتب المصمم',
                'designerId':                'هوية المكتب المصمم',
                'designerAddress':           'عنوان المكتب المصمم',
                'designerPhone':             'هاتف المكتب المصمم',
                'supervisorName':            'اسم المهندس المشرف',
                'supervisorId':              'هوية المهندس المشرف',
                'supervisorAddress':         'عنوان المهندس المشرف',
                'supervisorPhone':           'هاتف المهندس المشرف',
                'approvalNumber':            'رقم قرار اللجنة',
                'approvalDate':              'تاريخ القرار',
                'licenseAllowedText':        'نص الموافقة',
                'specialConditionsText':     'الشروط الخاصة',
                'generalConditionsText':     'الشروط العامة',
                'additionalConditionsText':  'الشروط الإضافية',
                'procedureType':             'نوع الإجراء',
                'frontageLength':            'طول الواجهة',
                'areaFees':                  'رسوم المساحة',
                'totalFixedFees':            'الرسوم الثابتة إجمالي',
                'totalViolationFees':        'رسوم التجاوزات إجمالي',
                'grandTotal':                'المجموع الإجمالي',
                'licensingRequestFees':      'رسوم طلب الترخيص',
                'organizationalPlanFees':    'رسوم المخطط التنظيمي',
                'subdivisionFees':           'رسوم التقسيم',
                'inspectionFees':            'رسوم الكشف',
                'replacementFees':           'رسوم الاستبدال',
                'nonRefundableFeeDate':      'تاريخ الرسوم غير المستردة',
                'nonRefundableFeeReceipt':   'وصل الرسوم غير المستردة',
                'remainingFeeDate':          'تاريخ بقية الرسوم',
                'remainingFeeReceipt':       'وصل بقية الرسوم',
            };

            const editedBy   = applicationData.editedBy || applicationData.createdBy || null;
            const editDate   = new Date().toISOString().slice(0, 19).replace('T', ' ');
            const originalCreatedBy = _oldRow['createdBy'] || _oldRow['CreatedBy'] || null;

            const changedEntries = [];

            // الفيلدات التي لها قيمة افتراضية في columnMap حتى لو لم يرسلها المستخدم
            // نتجاهلها في سجل التعديلات إذا لم تكن موجودة فعلاً في البيانات المرسلة
            const fieldsWithDefaults = [
                'ministerDiscountEnabled',
                'ministerDiscountPercent',
                'facilitiesFeesEnabled',
                'nameChangeFeesEnabled',
                'renewal1YearFeesEnabled',
                'renewal1YearDelayYears',
                'renewal3YearFeesEnabled',
                'facilitiesFees',
                'nameChangeFees',
                'renewal1YearFees',
                'renewal3YearFees',
                'parkingSpaces',
                'parkingFees',
            ];

            const skipFields = new Set([
                'editedby', 'editedat', 'createdat', 'createdby',
                // تجاهل الفيلدات التي لها defaults إذا لم يرسلها المستخدم
                ...fieldsWithDefaults.filter(f => !(f in applicationData) && !(f.toLowerCase() in Object.fromEntries(Object.keys(applicationData).map(k => [k.toLowerCase(), k]))))
            ]);

            function normalizeForCompare(val) {
                if (val === null || val === undefined || val === '') return null;
                const s = String(val).trim();
                if (s === '') return null;
                if (s === 'true'  || s === '1') return '1';
                if (s === 'false' || s === '0') return '0';
                return s;
            }

            for (const [colName, config] of Object.entries(columnMap)) {
                const normalized = normalizeColumnName(colName);
                if (skipFields.has(normalized)) continue;
                if (!hasColumn(colName)) continue;

                const actualColName = getColumn(colName);
                const rawOld = _oldRow[actualColName];
                const oldNorm = normalizeForCompare(rawOld);
                const newNorm = normalizeForCompare(config.value);

                if (newNorm !== oldNorm) {
                    changedEntries.push({
                        fieldName:  colName,
                        fieldLabel: FIELD_LABELS[colName] || colName,
                        oldValue:   rawOld != null ? String(rawOld).trim() : null,
                        newValue:   config.value != null ? String(config.value).trim() : null
                    });
                }
            }

            console.log('🔵 [HISTORY-DEBUG] changedEntries count:', changedEntries.length);
            if (changedEntries.length > 0) {
                for (const ch of changedEntries) {
                    await pool.request()
                        .input('LID', sql.Int,      numericLicenseId)
                        .input('OCB', sql.NVarChar,  originalCreatedBy || null)
                        .input('EB',  sql.NVarChar,  editedBy          || null)
                        .input('ED',  sql.NVarChar,  editDate)
                        .input('FN',  sql.NVarChar,  ch.fieldName)
                        .input('FL',  sql.NVarChar,  ch.fieldLabel)
                        .input('OV',  sql.NVarChar,  ch.oldValue)
                        .input('NV',  sql.NVarChar,  ch.newValue)
                        .query('INSERT INTO [dbo].[Application_Edit_History] ([LicenseID],[OriginalCreatedBy],[EditedBy],[EditDate],[FieldLabel],[OldValue],[NewValue]) VALUES (@LID,@OCB,@EB,@ED,@FL,@OV,@NV)');
                }
                console.log(`📝 Edit history saved: ${changedEntries.length} fields changed for LicenseID: ${numericLicenseId}`);
            } else {
                console.log(`📝 Edit history: no changes detected for LicenseID: ${numericLicenseId}`);
            }
        } catch (histErr) {
            console.error('⚠️ فشل حفظ سجل التعديلات:', histErr.message);
        }

        let licenseId = null;
        if (licenseIdColumnExists) {
            const idResult = await pool.request()
                .input('licenseIdParam', sql.Int, numericLicenseId)
                .query(`
                    SELECT TOP 1 [${licenseIdColumnName}] as LicenseID
                    FROM [dbo].[applications]
                    WHERE [${licenseIdColumnName}] = @licenseIdParam
                `);
            licenseId = idResult.recordset?.[0]?.LicenseID || null;
        }

        let currentLicenseNumber = null;
        if (licenseColumnExists && licenseNumberColumnName) {
            const licenseNumberResult = await pool.request()
                .input('licenseIdParam', sql.Int, numericLicenseId)
                .query(`
                    SELECT TOP 1 [${licenseNumberColumnName}] as licenseNumber
                    FROM [dbo].[applications]
                    WHERE ${licenseIdColumnExists
                        ? `[${licenseIdColumnName}] = @licenseIdParam`
                        : `[${licenseNumberColumnName}] = @licenseIdParam`}
                `);
            currentLicenseNumber = licenseNumberResult.recordset?.[0]?.licenseNumber || null;
        }

        const elementsToUpdate = Array.isArray(applicationData.elements) ? applicationData.elements : [];
        if (elementsToUpdate.length > 0) {
            try {
                await saveApplicationElements(numericLicenseId, elementsToUpdate);
            } catch (elErr) {
                console.error('⚠️ تحذير: فشل تحديث عناصر البناء:', elErr.message);
            }
        }

        const violationsToUpdate = Array.isArray(applicationData.violations) ? applicationData.violations : [];
        if (violationsToUpdate.length > 0) {
            try {
                await saveApplicationViolations(numericLicenseId, violationsToUpdate);
            } catch (vErr) {
                console.error('⚠️ تحذير: فشل تحديث رسوم التجاوزات:', vErr.message);
            }
        }

        try {
            const _bd2 = Array.isArray(applicationData.buildingDetails) && applicationData.buildingDetails.length > 0
                ? JSON.stringify(applicationData.buildingDetails)
                : (applicationData.licenseAllowedText || null);
            console.log('🏗️ BD to save:', _bd2);
            await saveBuildingDetails(numericLicenseId, _bd2);
        } catch (bdErr) {
            console.error('⚠️ تحذير: فشل تحديث تفاصيل البناء:', bdErr.message);
        }

        console.log('🔴 [UPDATE] owners from body:', JSON.stringify(applicationData.owners));
        console.log('🔴 [UPDATE] ownerName from body:', applicationData.ownerName);
        try {
            let ownersToUpdate = Array.isArray(applicationData.owners) ? applicationData.owners : [];
            if (ownersToUpdate.length === 0 && (applicationData.ownerName || applicationData.ownerId)) {
                ownersToUpdate = [{
                    ownerName:     applicationData.ownerName     || null,
                    ownerId:       applicationData.ownerId       || null,
                    ownerAddress:  applicationData.ownerAddress  || null,
                    ownerPhone:    applicationData.ownerPhone    || null,
                    ownerEmail:    applicationData.ownerEmail    || null,
                    ownerWhatsapp: applicationData.ownerWhatsapp || null,
                }];
            }
            console.log('🔴 [UPDATE] ownersToUpdate:', JSON.stringify(ownersToUpdate));
            if (ownersToUpdate.length > 0) {
                await saveOwners(numericLicenseId, ownersToUpdate);
            } else {
                console.warn('⚠️ [UPDATE] لا توجد بيانات أوناز للتحديث');
            }
        } catch (ownerErr) {
            console.error('❌ [UPDATE] فشل تحديث أصحاب الرخصة:', ownerErr.message, ownerErr.stack);
        }

        res.json({
            success: true,
            licenseNumber: currentLicenseNumber,
            LicenseID: licenseId
        });
    } catch (error) {
        console.error('❌ Error updating application:', error);
        // ضمان إرجاع JSON حتى لو IIS يحاول اعتراض الـ 500
        if (!res.headersSent) {
            res.setHeader('Content-Type', 'application/json; charset=utf-8');
            res.status(500).json({
                success: false,
                message: error?.message || 'Failed to update application'
            });
        }
    }
}

app.put('/api/applications/:LicenseID', updateApplicationHandler);
app.patch('/api/applications/:LicenseID', updateApplicationHandler);
app.put('/api/applications/update/:LicenseID', updateApplicationHandler);
app.patch('/api/applications/update/:LicenseID', updateApplicationHandler);
// 25002500 POST 0628062f064a0644 06440640 PUT 2014 064a062a062c062706480632 IIS 062706440630064a 064a062d062c0628 PUT 25002500
app.post('/api/applications/update/:LicenseID', updateApplicationHandler);
app.post('/api/applications/:LicenseID/update', updateApplicationHandler);

// ── إغلاق الرخصة ────────────────────────────────────────────────────────────
app.post('/api/applications/lock/:id', async (req, res) => {
    try {
        const licenseId = parseInt(req.params.id, 10);
        if (!Number.isFinite(licenseId)) {
            return res.status(400).json({ success: false, message: 'معرّف الرخصة غير صالح' });
        }
        await pool.request()
            .input('lid', sql.Int, licenseId)
            .query('UPDATE [dbo].[applications] SET [isLocked] = 1 WHERE [LicenseID] = @lid');
        console.log('🔒 [LOCK] تم إغلاق الرخصة ID=' + licenseId);
        return res.json({ success: true, message: 'تم إغلاق الرخصة بنجاح' });
    } catch (err) {
        console.error('❌ [LOCK] خطأ في إغلاق الرخصة:', err);
        return res.status(500).json({ success: false, message: err.message });
    }
});

// ── فتح قفل الرخصة (للأدمن وموظفي جيومولج فقط) ─────────────────────────────
app.post('/api/applications/unlock/:id', async (req, res) => {
    try {
        const licenseId = parseInt(req.params.id, 10);
        if (!Number.isFinite(licenseId)) {
            return res.status(400).json({ success: false, message: 'معرّف الرخصة غير صالح' });
        }

        // التحقق من صلاحية المستخدم
        let isPrivileged = false;
        try {
            const rawUser = req.headers['x-current-user'] || req.headers['x-user'];
            if (rawUser) {
                const u = JSON.parse(decodeURIComponent(rawUser));
                const username = u.username || u.Username || u['User Name'] || '';
                isPrivileged = (
                    u.isAdmin === true ||
                    u.scope === 'all' ||
                    username.startsWith('Molg_') ||
                    username.endsWith('_admin')
                );
            }
        } catch (_e) {}

        if (!isPrivileged) {
            console.warn('🚫 [UNLOCK] محاولة فتح قفل بدون صلاحية — LicenseID:', licenseId);
            return res.status(403).json({ success: false, message: 'ليس لديك صلاحية فتح قفل الرخصة' });
        }

        await pool.request()
            .input('lid', sql.Int, licenseId)
            .query('UPDATE [dbo].[applications] SET [isLocked] = 0 WHERE [LicenseID] = @lid');
        console.log('🔓 [UNLOCK] تم فتح قفل الرخصة ID=' + licenseId);
        return res.json({ success: true, message: 'تم فتح قفل الرخصة بنجاح' });
    } catch (err) {
        console.error('❌ [UNLOCK] خطأ في فتح القفل:', err);
        return res.status(500).json({ success: false, message: err.message });
    }
});

// ── GET عناصر البناء لرخصة معينة ──
app.get('/api/applications/:licenseId/elements', async (req, res) => {
    try {
        const licId = parseInt(req.params.licenseId, 10);
        if (!Number.isFinite(licId)) {
            return res.status(400).json({ error: 'رقم الرخصة غير صالح' });
        }
        const elements = await getApplicationElements(licId);
        res.json(elements);
    } catch (error) {
        console.error('❌ Error fetching elements:', error);
        res.status(500).json({ error: 'Failed to fetch elements' });
    }
});

// ── GET رسوم التجاوزات لرخصة معينة ──
app.get('/api/applications/:licenseId/violations', async (req, res) => {
    try {
        const licId = parseInt(req.params.licenseId, 10);
        if (!Number.isFinite(licId)) {
            return res.status(400).json({ error: 'رقم الرخصة غير صالح' });
        }
        const violations = await getApplicationViolations(licId);
        res.json(violations);
    } catch (error) {
        console.error('❌ Error fetching violations:', error);
        res.status(500).json({ error: 'Failed to fetch violations' });
    }
});

// ── GET أصحاب الرخصة ──
app.get('/api/applications/:licenseId/owners', async (req, res) => {
    try {
        const licId = parseInt(req.params.licenseId, 10);
        if (!Number.isFinite(licId)) {
            return res.status(400).json({ error: 'رقم الرخصة غير صالح' });
        }
        const owners = await getOwners(licId);
        res.json(owners);
    } catch (error) {
        console.error('❌ Error fetching owners:', error);
        res.status(500).json({ error: 'Failed to fetch owners' });
    }
});

// ── POST حفظ/تحديث أصحاب الرخصة ──
app.post('/api/applications/:licenseId/owners', async (req, res) => {
    try {
        const licId = parseInt(req.params.licenseId, 10);
        if (!Number.isFinite(licId)) {
            return res.status(400).json({ success: false, message: 'رقم الرخصة غير صالح' });
        }
        const { owners } = req.body;
        if (!Array.isArray(owners)) {
            return res.status(400).json({ success: false, message: 'يجب إرسال مصفوفة owners' });
        }
        await saveOwners(licId, owners);
        res.json({ success: true, message: `تم حفظ ${owners.length} مالك بنجاح` });
    } catch (error) {
        console.error('❌ Error saving owners:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// 5. Get Application by License Number (or LicenseID fallback)
app.get('/api/applications/:licenseNumber', async (req, res) => {
    try {
        const { licenseNumber } = req.params;
        const numericLicenseNumber = parseInt(licenseNumber, 10);

        if (!Number.isFinite(numericLicenseNumber)) {
            return res.status(400).json({ success: false, message: 'رقم الرخصة غير صالح' });
        }

        const tableColumns = await getTableColumns('applications', 'dbo');
        const columnLookup = buildColumnLookup(tableColumns);
        const hasColumn = (name) => columnLookup.has(normalizeColumnName(name));
        const getColumn = (name) => columnLookup.get(normalizeColumnName(name));

        const licenseColumnExists = hasColumn('licenseNumber');
        const licenseIdColumnExists = hasColumn('LicenseID');

        if (!licenseColumnExists && !licenseIdColumnExists) {
            return res.status(500).json({ success: false, message: 'تعذر العثور على عمود LicenseID أو licenseNumber في جدول applications' });
        }

        const whereParts = [];
        if (licenseColumnExists) {
            const licenseNumberColumnName = getColumn('licenseNumber');
            whereParts.push(`[${licenseNumberColumnName}] = @licenseNumber`);
        }
        if (licenseIdColumnExists) {
            const licenseIdColumnName = getColumn('LicenseID');
            whereParts.push(`[${licenseIdColumnName}] = @licenseNumber`);
        }

        // ── ابحث بـ LicenseID أولاً (الأدق)، ثم بـ licenseNumber كـ fallback ──
        let result = null;
        if (licenseIdColumnExists) {
            const licenseIdColumnName = getColumn('LicenseID');
            result = await pool.request()
                .input('licenseNumber', sql.Int, numericLicenseNumber)
                .query(`SELECT TOP 1 * FROM [dbo].[applications] WHERE [${licenseIdColumnName}] = @licenseNumber`);
        }
        // fallback: ابحث بـ licenseNumber إذا LicenseID ما رجع نتيجة
        if ((!result || !result.recordset.length) && licenseColumnExists) {
            const licenseNumberColumnName = getColumn('licenseNumber');
            result = await pool.request()
                .input('licenseNumber', sql.Int, numericLicenseNumber)
                .query(`SELECT TOP 1 * FROM [dbo].[applications] WHERE [${licenseNumberColumnName}] = @licenseNumber`);
        }

        if (result && result.recordset.length > 0) {
            const record = result.recordset[0];
            // ضمان إن LicenseID دايماً موجود في الـ response
            if (!record['LicenseID'] && record['licenseNumber']) {
                record['LicenseID'] = record['licenseNumber'];
            }
            try {
                const licId = record['LicenseID'] || record['licenseNumber'] || numericLicenseNumber;
                const elements = await getApplicationElements(licId);
                if (elements.length > 0) {
                    record.elements = elements;
                }
                const violations = await getApplicationViolations(licId);
                if (violations.length > 0) {
                    record.violations = violations;
                }
                const buildingDetails = await getBuildingDetails(licId);
                if (buildingDetails.length > 0) {
                    record.buildingDetails = buildingDetails;
                    record.licenseAllowedText = JSON.stringify(buildingDetails);
                }
                const owners = await getOwners(licId);
                if (owners.length > 0) {
                    record.owners = owners;
                    record.ownerName    = owners[0].ownerName;
                    record.ownerId      = owners[0].ownerId;
                    record.ownerAddress = owners[0].ownerAddress;
                    record.ownerPhone   = owners[0].ownerPhone;
                }
            } catch (elErr) {
                console.warn('⚠️ تعذر جلب عناصر البناء أو التجاوزات:', elErr.message);
            }
            res.json(mapRecordToEnglish(record));
        } else {
            res.status(404).json({ error: 'Application not found' });
        }
    } catch (error) {
        console.error('❌ Error fetching application:', error);
        res.status(500).json({ error: 'Failed to fetch application' });
    }
});

// 6. Get Usage Types
app.get('/api/usage-types', async (req, res) => {
    try {
        const result = await pool.request().query(`
            SELECT DISTINCT [نوع الاستعمال] 
            FROM [dbo].[Regulation_Limits] 
            WHERE [نوع الاستعمال] IS NOT NULL
        `);
        res.json(result.recordset.map(row => row['نوع الاستعمال']));
    } catch (error) {
        console.error('❌ Error fetching usage types:', error);
        res.status(500).json({ error: 'Failed to fetch usage types' });
    }
});

// 7. Get Violation Types
app.get('/api/violation-types', async (req, res) => {
    try {
        const result = await pool.request().query(`
            SELECT DISTINCT [نوع التجاوز] 
            FROM [dbo].[Violation_Fees] 
            WHERE [نوع التجاوز] IS NOT NULL
        `);
        res.json(result.recordset.map(row => row['نوع التجاوز']));
    } catch (error) {
        console.error('❌ Error fetching violation types:', error);
        res.status(500).json({ error: 'Failed to fetch violation types' });
    }
});

// 8. Get Governorates
app.get('/api/governorates', async (req, res) => {
    try {
        const result = await pool.request().query(`
            SELECT DISTINCT [GovernorateName_Arabic] 
            FROM [dbo].[LGUs] 
            WHERE [GovernorateName_Arabic] IS NOT NULL
        `);
        res.json(result.recordset.map(row => row['GovernorateName_Arabic']));
    } catch (error) {
        console.error('❌ Error fetching governorates:', error);
        res.status(500).json({ error: 'Failed to fetch governorates' });
    }
});

// 9. Get Communities by Governorate
app.get('/api/communities/:governorate', async (req, res) => {
    try {
        const { governorate } = req.params;

        const result = await pool.request()
            .input('governorate', sql.NVarChar, governorate)
            .query(`
                SELECT [CommunityName_Arabic], [CommunityCategory_Arabic], [CommunityClassification_Arabic]
                FROM [dbo].[LGUs] 
                WHERE [GovernorateName_Arabic] = @governorate
            `);

        res.json(result.recordset.map(row => ({
            name: row['CommunityName_Arabic'],
            category: row['CommunityCategory_Arabic'] || 'غير محدد',
            classification: row['CommunityClassification_Arabic'] || 'غير محدد'
        })));
    } catch (error) {
        console.error('❌ Error fetching communities:', error);
        res.status(500).json({ error: 'Failed to fetch communities' });
    }
});

// 10. Get Fixed Fees by Usage Type
app.get('/api/fixed-fees/:usageType', async (req, res) => {
    try {
        const { usageType } = req.params;

        if (!usageType || usageType === 'undefined' || usageType === 'null') {
            return res.json([]);
        }

        const result = await pool.request()
            .input('usageType', sql.NVarChar, usageType)
            .query(`
                SELECT * FROM [dbo].[Fixed_Procedure_Fees] 
                WHERE [نوع الاستعمال] = @usageType
            `);

        if (result.recordset.length > 0) {
            const fees = result.recordset[0];
            const feeList = [];
            const seenFees = new Set();

            Object.keys(fees).forEach(key => {
                if (key !== 'نوع الاستعمال' && key !== 'id' && fees[key] !== null) {
                    const feeName = String(key || '').trim();
                    const feeValue = parseDecimalValue(fees[key]);
                    const uniqueKey = `${feeName}::${feeValue}`;
                    if (!feeName || seenFees.has(uniqueKey)) return;
                    seenFees.add(uniqueKey);

                    feeList.push({
                        name: feeName,
                        value: feeValue
                    });
                }
            });

            res.json(feeList);
        } else {
            res.json([]);
        }
    } catch (error) {
        console.error('❌ Error fetching fixed fees:', error);
        res.status(500).json({ error: 'Failed to fetch fixed fees' });
    }
});

// 11. Get Violation Fee by Usage Type and Violation Type
app.get('/api/violation-fee/:usageType/:violationType', async (req, res) => {
    try {
        const { usageType, violationType } = req.params;

        const result = await pool.request()
            .input('usageType', sql.NVarChar, usageType)
            .query(`
                SELECT * FROM [dbo].[Violation_Fees] 
                WHERE [نوع الاستعمال] = @usageType
            `);

        if (result.recordset.length > 0) {
            const row = result.recordset[0];
            const matchedKey = Object.keys(row).find(k =>
                k.trim().toLowerCase() === violationType.trim().toLowerCase()
            );
            if (matchedKey && row[matchedKey] !== null && row[matchedKey] !== undefined) {
                res.json({ fee: parseDecimalValue(row[matchedKey]) });
            } else {
                res.json({ fee: 0 });
            }
        } else {
            res.json({ fee: 0 });
        }
    } catch (error) {
        console.error('❌ Error fetching violation fee:', error);
        res.status(500).json({ error: 'Failed to fetch violation fee' });
    }
});

// 12. Save License Entry
app.post('/api/license-entries', async (req, res) => {
    try {
        const licenseData = req.body;
        console.log('📝 Saving license entry:', licenseData);

        const requiredFields = ['Governorate', 'Community', 'Classification', 'LicenseType', 'LicenseID'];
        for (const field of requiredFields) {
            if (!licenseData[field] || String(licenseData[field]).trim() === '') {
                return res.status(400).json({
                    success: false,
                    message: `الحقل ${field} مطلوب`
                });
            }
        }

        const licenseIdValue = licenseData.LicenseID || licenseData.LicenseNumber || null;

        const result = await pool.request()
            .input('Governorate', sql.NVarChar, licenseData.Governorate)
            .input('Community', sql.NVarChar, licenseData.Community)
            .input('Classification', sql.NVarChar, licenseData.Classification)
            .input('LicenseType', sql.NVarChar, licenseData.LicenseType)
            .input('LicenseNumber', sql.NVarChar, licenseIdValue)
            .input('LicenseDate', sql.NVarChar, licenseData.LicenseDate ? new Date(licenseData.LicenseDate).toISOString().slice(0,19).replace('T',' ') : new Date().toISOString().slice(0,19).replace('T',' '))
            .input('ApplicantName', sql.NVarChar, licenseData.ApplicantName || null)
            .input('ApplicantID', sql.NVarChar, licenseData.ApplicantID || null)
            .input('PlotArea', sql.Float, licenseData.PlotArea || null)
            .input('BuildingArea', sql.Float, licenseData.BuildingArea || null)
            .input('NumberOfFloors', sql.Int, licenseData.NumberOfFloors || null)
            .input('Purpose', sql.NVarChar, licenseData.Purpose || null)
            .input('Status', sql.NVarChar, licenseData.Status || 'Active')
            .input('Notes', sql.NVarChar, licenseData.Notes || null)
            .query(`
                INSERT INTO [dbo].[License_Entries] 
                ([Governorate], [Community], [Classification], [LicenseType], [LicenseNumber], 
                 [LicenseDate], [ApplicantName], [ApplicantID], [PlotArea], [BuildingArea], 
                 [NumberOfFloors], [Purpose], [Status], [Notes])
                VALUES 
                (@Governorate, @Community, @Classification, @LicenseType, @LicenseNumber,
                 @LicenseDate, @ApplicantName, @ApplicantID, @PlotArea, @BuildingArea,
                 @NumberOfFloors, @Purpose, @Status, @Notes);
            `);

        const idRes1 = await pool.request().query('SELECT CAST(MAX([LicenseID]) AS NVARCHAR(50)) AS newId FROM [dbo].[License_Entries]');
        const newLicenseID = idRes1.recordset[0]?.newId || null;

        console.log('✅ License entry saved successfully with ID:', newLicenseID);

        res.json({
            success: true,
            message: `تم حفظ الترخيص بنجاح! رقم الترخيص: ${newLicenseID}`,
            licenseID: newLicenseID
        });
    } catch (error) {
        console.error('❌ Error saving license entry:', error);
        res.status(500).json({
            success: false,
            message: 'فشل في حفظ الترخيص. يرجى المحاولة لاحقًا.'
        });
    }
});

// 13. Get All License Entries
app.get('/api/license-entries', async (req, res) => {
    try {
        const result = await pool.request().query(`
            SELECT * FROM [dbo].[License_Entries] 
            ORDER BY [LicenseDate] DESC, [LicenseID] DESC
        `);
        res.json(result.recordset);
    } catch (error) {
        console.error('❌ Error fetching license entries:', error);
        res.status(500).json({ error: 'Failed to fetch license entries' });
    }
});

// 14. Get License Entry by ID
app.get('/api/license-entries/:id', async (req, res) => {
    try {
        const { id } = req.params;

        const result = await pool.request()
            .input('id', sql.Int, parseInt(id))
            .query('SELECT * FROM [dbo].[License_Entries] WHERE [LicenseID] = @id');

        if (result.recordset.length > 0) {
            res.json(result.recordset[0]);
        } else {
            res.status(404).json({ error: 'License entry not found' });
        }
    } catch (error) {
        console.error('❌ Error fetching license entry:', error);
        res.status(500).json({ error: 'Failed to fetch license entry' });
    }
});

// 15. Save Building License
app.post('/api/building-licenses', async (req, res) => {
    try {
        const licenseData = req.body;
        console.log('📝 Saving building license:', licenseData);

        const requiredFields = [
            'localAuthorityClassification', 'licenseIssueDate', 'sessionNumber',
            'sessionDate', 'fileNumber', 'cityVillage', 'ownerName', 'ownerID',
            'ownerPhone', 'designOfficeName', 'designOfficeID', 'designOfficePhone',
            'supervisorName', 'supervisorID', 'supervisorPhone', 'committeeApprovalNumber',
            'committeeApprovalDate', 'licenseDescription', 'specialConditions',
            'nonRefundableFeeDate', 'nonRefundableFeeReceipt', 'remainingFeeDate', 'remainingFeeReceipt'
        ];

        for (const field of requiredFields) {
            if (!licenseData[field] || String(licenseData[field]).trim() === '') {
                return res.status(400).json({
                    success: false,
                    message: `الحقل ${field} مطلوب`
                });
            }
        }

        const idFields = ['ownerID', 'designOfficeID', 'supervisorID'];
        for (const field of idFields) {
            if (licenseData[field] && licenseData[field].length !== 9) {
                return res.status(400).json({
                    success: false,
                    message: `رقم الهوية ${field} يجب أن يكون 9 أرقام`
                });
            }
        }

        const phoneFields = ['ownerPhone', 'designOfficePhone', 'supervisorPhone'];
        for (const field of phoneFields) {
            if (licenseData[field] && licenseData[field].length !== 10) {
                return res.status(400).json({
                    success: false,
                    message: `رقم الهاتف ${field} يجب أن يكون 10 أرقام`
                });
            }
        }

        await pool.request()
            .input('LocalAuthorityClassification', sql.NVarChar, licenseData.localAuthorityClassification)
            .input('InterfaceParameters', sql.NVarChar, licenseData.interfaceParameters || null)
            .input('BuildingElements', sql.NVarChar, licenseData.buildingElements || null)
            .input('LicenseIssueDate', sql.NVarChar, new Date(licenseData.licenseIssueDate).toISOString().slice(0,19).replace('T',' '))
            .input('SessionNumber', sql.Int, parseInt(licenseData.sessionNumber))
            .input('SessionDate', sql.NVarChar, new Date(licenseData.sessionDate).toISOString().slice(0,19).replace('T',' '))
            .input('FileNumber', sql.NVarChar, licenseData.fileNumber)
            .input('Governorate', sql.NVarChar, licenseData.governorate || null)
            .input('CityVillage', sql.NVarChar, licenseData.cityVillage)
            .input('Neighborhood', sql.NVarChar, licenseData.neighborhood || null)
            .input('Street', sql.NVarChar, licenseData.street || null)
            .input('Basin', sql.NVarChar, licenseData.basin || null)
            .input('Parcel', sql.NVarChar, licenseData.parcel || null)
            .input('OwnerName', sql.NVarChar, licenseData.ownerName)
            .input('OwnerID', sql.NVarChar, licenseData.ownerID)
            .input('OwnerAddress', sql.NVarChar, licenseData.ownerAddress || null)
            .input('OwnerPhone', sql.NVarChar, licenseData.ownerPhone)
            .input('DesignOfficeName', sql.NVarChar, licenseData.designOfficeName)
            .input('DesignOfficeID', sql.NVarChar, licenseData.designOfficeID)
            .input('DesignOfficeAddress', sql.NVarChar, licenseData.designOfficeAddress || null)
            .input('DesignOfficePhone', sql.NVarChar, licenseData.designOfficePhone)
            .input('SupervisorName', sql.NVarChar, licenseData.supervisorName)
            .input('SupervisorID', sql.NVarChar, licenseData.supervisorID)
            .input('SupervisorAddress', sql.NVarChar, licenseData.supervisorAddress || null)
            .input('SupervisorPhone', sql.NVarChar, licenseData.supervisorPhone)
            .input('CommitteeApprovalNumber', sql.Int, parseInt(licenseData.committeeApprovalNumber))
            .input('CommitteeApprovalDate', sql.NVarChar, new Date(licenseData.committeeApprovalDate).toISOString().slice(0,19).replace('T',' '))
            .input('LicenseDescription', sql.NVarChar, licenseData.licenseDescription)
            .input('SpecialConditions', sql.NVarChar, licenseData.specialConditions)
            .input('NonRefundableFeeDate', sql.NVarChar, new Date(licenseData.nonRefundableFeeDate).toISOString().slice(0,19).replace('T',' '))
            .input('NonRefundableFeeReceipt', sql.NVarChar, licenseData.nonRefundableFeeReceipt)
            .input('RemainingFeeDate', sql.NVarChar, new Date(licenseData.remainingFeeDate).toISOString().slice(0,19).replace('T',' '))
            .input('RemainingFeeReceipt', sql.NVarChar, licenseData.remainingFeeReceipt)
            .query(`
                INSERT INTO [dbo].[Building_Licenses] 
                (
                    [LocalAuthorityClassification], [InterfaceParameters], [BuildingElements],
                    [LicenseIssueDate], [SessionNumber], [SessionDate], [FileNumber],
                    [Governorate], [CityVillage], [Neighborhood], [Street], [Basin], [Parcel],
                    [OwnerName], [OwnerID], [OwnerAddress], [OwnerPhone],
                    [DesignOfficeName], [DesignOfficeID], [DesignOfficeAddress], [DesignOfficePhone],
                    [SupervisorName], [SupervisorID], [SupervisorAddress], [SupervisorPhone],
                    [CommitteeApprovalNumber], [CommitteeApprovalDate], [LicenseDescription], [SpecialConditions],
                    [NonRefundableFeeDate], [NonRefundableFeeReceipt], [RemainingFeeDate], [RemainingFeeReceipt]
                )
                VALUES 
                (
                    @LocalAuthorityClassification, @InterfaceParameters, @BuildingElements,
                    @LicenseIssueDate, @SessionNumber, @SessionDate, @FileNumber,
                    @Governorate, @CityVillage, @Neighborhood, @Street, @Basin, @Parcel,
                    @OwnerName, @OwnerID, @OwnerAddress, @OwnerPhone,
                    @DesignOfficeName, @DesignOfficeID, @DesignOfficeAddress, @DesignOfficePhone,
                    @SupervisorName, @SupervisorID, @SupervisorAddress, @SupervisorPhone,
                    @CommitteeApprovalNumber, @CommitteeApprovalDate, @LicenseDescription, @SpecialConditions,
                    @NonRefundableFeeDate, @NonRefundableFeeReceipt, @RemainingFeeDate, @RemainingFeeReceipt
                );
            `);

        const idRes2 = await pool.request().query('SELECT CAST(MAX([LicenseID]) AS NVARCHAR(50)) AS newId FROM [dbo].[Building_Licenses]');
        const newLicenseID = idRes2.recordset[0]?.newId || null;

        console.log('✅ Building license saved successfully with ID:', newLicenseID);

        res.json({
            success: true,
            message: `تم حفظ رخصة البناء بنجاح! رقم الرخصة: ${newLicenseID}`,
            licenseID: newLicenseID
        });
    } catch (error) {
        console.error('❌ Error saving building license:', error);
        res.status(500).json({
            success: false,
            message: 'فشل في حفظ رخصة البناء. يرجى المحاولة لاحقًا.',
            error: error.message
        });
    }
});

// ══════════════════════════════════════════════════════════════
// Edit System - نظام التعديل مع سجل التغييرات
// ══════════════════════════════════════════════════════════════

// GET: جلب بيانات رخصة كاملة للتعديل
app.get('/api/edit/license/:id', async (req, res) => {
    try {
        const licId = parseInt(req.params.id, 10);
        if (!Number.isFinite(licId)) return res.status(400).json({ error: 'رقم غير صالح' });

        const result = await pool.request()
            .input('lid', sql.Int, licId)
            .query('SELECT TOP 1 * FROM [dbo].[applications] WHERE [LicenseID] = @lid');

        if (!result.recordset.length)
            return res.status(404).json({ error: 'لم يتم العثور على الرخصة' });

        const record = result.recordset[0];
        record.elements   = await getApplicationElements(licId);
        record.violations = await getApplicationViolations(licId);
        const bd = await getBuildingDetails(licId);
        if (bd.length > 0) {
            record.buildingDetails    = bd;
            record.licenseAllowedText = JSON.stringify(bd);
        }

        res.json({ success: true, data: record });
    } catch (err) {
        console.error('Error:', err);
        res.status(500).json({ error: err.message });
    }
});

// GET: كل سجلات التعديل (لصفحة audit-log)
app.get('/api/edit/history', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();

        const { licenseId, editedBy, dateFrom, dateTo } = req.query;
        const conditions = [];
        const request = pool.request();

        if (licenseId) {
            request.input('lid', sql.Int, parseInt(licenseId));
            conditions.push('[LicenseID] = @lid');
        }
        if (editedBy) {
            request.input('eb', sql.NVarChar, `%${editedBy}%`);
            conditions.push('[EditedBy] LIKE @eb');
        }
        if (dateFrom) {
            request.input('df', sql.NVarChar, dateFrom);
            conditions.push('CAST([EditDate] AS DATE) >= CAST(@df AS DATE)');
        }
        if (dateTo) {
            request.input('dt', sql.NVarChar, dateTo);
            conditions.push('CAST([EditDate] AS DATE) <= CAST(@dt AS DATE)');
        }

        const where = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';
        const result = await request.query(`
            SELECT TOP 3000
                [HistoryID],[LicenseID],[EditedBy],[EditDate],
                [FieldLabel],[OldValue],[NewValue]
            FROM [dbo].[Application_Edit_History]
            ${where}
            ORDER BY [EditDate] DESC
        `);

        res.json({ success: true, history: result.recordset });
    } catch (err) {
        console.error('❌ audit history error:', err);
        res.status(500).json({ success: false, error: err.message });
    }
});

// GET: سجل تعديلات رخصة معينة
app.get('/api/edit/history/:id', async (req, res) => {
    try {
        const licId = parseInt(req.params.id, 10);
        if (!Number.isFinite(licId)) return res.status(400).json({ error: 'رقم غير صالح' });

        const result = await pool.request()
            .input('lid', sql.Int, licId)
            .query(`SELECT [HistoryID],[LicenseID],[EditedBy],[EditDate],[FieldName],[FieldLabel],[OldValue],[NewValue]
                    FROM [dbo].[Application_Edit_History]
                    WHERE [LicenseID] = @lid ORDER BY [EditDate] DESC`);

        res.json({ success: true, history: result.recordset });
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// POST: حفظ التعديلات + INSERT في Application_Edit_History
app.post('/api/edit/save/:id', async (req, res) => {
    try {
        const licId = parseInt(req.params.id, 10);
        if (!Number.isFinite(licId)) return res.status(400).json({ success: false, message: 'رقم غير صالح' });

        const { updatedFields, editedBy } = req.body;
        if (!Array.isArray(updatedFields) || !updatedFields.length)
            return res.status(400).json({ success: false, message: 'لا توجد حقول معدّلة' });

        const tableCols = await getTableColumns('applications', 'dbo');
        const colLookup = buildColumnLookup(tableCols);
        const hasCol    = (n) => colLookup.has(normalizeColumnName(n));
        const getColN   = (n) => colLookup.get(normalizeColumnName(n));

        const updateReq  = pool.request().input('licId', sql.Int, licId);
        const setClauses = [];
        updatedFields.forEach((f, i) => {
            if (hasCol(f.fieldName)) {
                const p = 'p' + i;
                setClauses.push('[' + getColN(f.fieldName) + '] = @' + p);
                updateReq.input(p, sql.NVarChar, f.newValue != null ? String(f.newValue) : null);
            }
        });
        if (hasCol('عُدِّل_بواسطة')) { updateReq.input('auU', sql.NVarChar, editedBy||null); setClauses.push('[' + getColN('عُدِّل_بواسطة') + '] = @auU'); }
        if (hasCol('تاريخ_التعديل')) { updateReq.input('auD', sql.NVarChar, new Date().toISOString().slice(0,19).replace('T',' ')); setClauses.push('[' + getColN('تاريخ_التعديل') + '] = @auD'); }

        if (setClauses.length > 0)
            await updateReq.query('UPDATE [dbo].[applications] SET ' + setClauses.join(', ') + ' WHERE [LicenseID] = @licId');

        for (const f of updatedFields) {
            await pool.request()
                .input('LID', sql.Int,      licId)
                .input('OCB', sql.NVarChar,  null)
                .input('EB',  sql.NVarChar,  editedBy   || null)
                .input('ED',  sql.NVarChar, new Date().toISOString().slice(0,19).replace('T',' '))
                .input('FL',  sql.NVarChar,  f.fieldLabel || f.fieldName || null)
                .input('OV',  sql.NVarChar,  f.oldValue  != null ? String(f.oldValue)  : null)
                .input('NV',  sql.NVarChar,  f.newValue  != null ? String(f.newValue)  : null)
                .query('INSERT INTO [dbo].[Application_Edit_History] ([LicenseID],[OriginalCreatedBy],[EditedBy],[EditDate],[FieldLabel],[OldValue],[NewValue]) VALUES (@LID,@OCB,@EB,@ED,@FL,@OV,@NV)');
        }

        res.json({ success: true, message: 'تم حفظ ' + updatedFields.length + ' تعديل بنجاح', count: updatedFields.length });
    } catch (err) {
        console.error('Error saving edit:', err);
        res.status(500).json({ success: false, message: err.message || 'خطأ في الخادم' });
    }
});

// Debug: Columns
app.get('/api/debug/columns', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();
        const result = await pool.request().query(`
            SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE
            FROM INFORMATION_SCHEMA.COLUMNS
            WHERE TABLE_NAME IN ('applications', 'Fixed_Procedure_Fees', 'Violation_Fees', 'Area_based_Fees')
            ORDER BY TABLE_NAME, ORDINAL_POSITION
        `);
        const tables = {};
        result.recordset.forEach(row => {
            if (!tables[row.TABLE_NAME]) tables[row.TABLE_NAME] = [];
            tables[row.TABLE_NAME].push(row.COLUMN_NAME + ' (' + row.DATA_TYPE + ')');
        });
        res.json(tables);
    } catch (err) {
        res.status(500).json({ error: err.message });
    }
});

// ══════════════════════════════════════════════════════════════
// HOME PAGE ENDPOINTS (home.html)
// ══════════════════════════════════════════════════════════════

// A. البحث الشامل في الرخص
app.get('/api/licenses/search', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();

        const { q, field, governorate, city, parcel, basin, dateFrom, dateTo } = req.query;

        const conditions = [];
        const request = pool.request();

        const fieldMap = {
            licenseId:  ['LicenseID', 'licenseNumber'],
            ownerName:  ['ownerName',  'اسم_صاحب_الرخصة', 'اسم صاحب الرخصة', 'ApplicantName'],
            ownerId:    ['ownerId',    'هوية_صاحب_الرخصة', 'هوية صاحب الرخصة', 'ApplicantID'],
            nationalId: ['ownerId',    'هوية_صاحب_الرخصة', 'هوية صاحب الرخصة', 'ApplicantID'],
            ownerPhone: ['ownerPhone', 'هاتف_صاحب_الرخصة', 'هاتف صاحب الرخصة', 'Phone'],
            parcel:     ['parcelNumber','رقم_القسيمة',      'رقم القسيمة'],
            basin:      ['basinNumber', 'رقم_الحوض',        'رقم الحوض'],
        };

        const tableColumns = await getTableColumns('applications', 'dbo');
        const colSet = new Set(tableColumns.map(c => c.toLowerCase()));

        function findCol(candidates) {
            for (const c of candidates) {
                if (colSet.has(c.toLowerCase())) return c;
            }
            return null;
        }

        if (q) {
            request.input('qParam', sql.NVarChar, `%${q}%`);

            const isOwnerField = !field || field === 'all' || field === 'ownerName' || field === 'nationalId';
            const isIdField    = !field || field === 'all' || field === 'nationalId';

            if (field && field !== 'all') {
                // بحث في حقل محدد فقط
                const qCols = fieldMap[field] || [];
                const validCols = [...new Set(qCols)].filter(c => colSet.has(c.toLowerCase()));

                const parts = [];
                if (validCols.length > 0) {
                    const likeArr = validCols.map(c => `CAST(a.[${c}] AS NVARCHAR(MAX)) LIKE @qParam`);
                    parts.push(`(${likeArr.join(' OR ')})`);
                }

                // لو بيبحث باسم صاحب الرخصة أو رقم الهوية — اشمل applications_owners
                if (field === 'ownerName') {
                    parts.push(`EXISTS (SELECT 1 FROM [dbo].[applications_owners] o WHERE o.[LicenseID] = a.[LicenseID] AND CAST(o.[OwnerName] AS NVARCHAR(MAX)) LIKE @qParam)`);
                }
                if (field === 'nationalId' || field === 'ownerId') {
                    parts.push(`EXISTS (SELECT 1 FROM [dbo].[applications_owners] o WHERE o.[LicenseID] = a.[LicenseID] AND CAST(o.[OwnerNatID] AS NVARCHAR(MAX)) LIKE @qParam)`);
                }

                if (parts.length > 0) conditions.push(`(${parts.join(' OR ')})`);

            } else {
                // بحث عام في كل الحقول
                const generalCols = ['LicenseID','licenseNumber','ownerName','اسم_صاحب_الرخصة','اسم صاحب الرخصة',
                    'ownerId','هوية_صاحب_الرخصة','هوية صاحب الرخصة',
                    'ownerPhone','هاتف_صاحب_الرخصة','هاتف صاحب الرخصة',
                    'parcelNumber','رقم_القسيمة','رقم القسيمة',
                    'basinNumber','رقم_الحوض','رقم الحوض',
                    'community','البلدة','governorate','المحافظة','ApplicantName','ApplicantID'];

                const validCols = [...new Set(generalCols)].filter(c => colSet.has(c.toLowerCase()));
                const parts = [];

                if (validCols.length > 0) {
                    const likeArr = validCols.map(c => `CAST(a.[${c}] AS NVARCHAR(MAX)) LIKE @qParam`);
                    parts.push(`(${likeArr.join(' OR ')})`);
                }

                // دائماً اشمل applications_owners للاسم والهوية
                parts.push(`EXISTS (SELECT 1 FROM [dbo].[applications_owners] o WHERE o.[LicenseID] = a.[LicenseID] AND (CAST(o.[OwnerName] AS NVARCHAR(MAX)) LIKE @qParam OR CAST(o.[OwnerNatID] AS NVARCHAR(MAX)) LIKE @qParam))`);

                conditions.push(`(${parts.join(' OR ')})`);
            }
        }

        if (governorate) {
            const c = findCol(['governorate','المحافظة','Governorate']);
            if (c) { request.input('pGov', sql.NVarChar, `%${governorate}%`); conditions.push(`a.[${c}] LIKE @pGov`); }
        }
        if (city) {
            const c = findCol(['community','البلدة','city','Community']);
            if (c) { request.input('pCity', sql.NVarChar, `%${city}%`); conditions.push(`a.[${c}] LIKE @pCity`); }
        }
        if (parcel) {
            const c = findCol(['parcelNumber','رقم_القسيمة','رقم القسيمة','Parcel']);
            if (c) { request.input('pParcel', sql.NVarChar, `%${parcel}%`); conditions.push(`CAST(a.[${c}] AS NVARCHAR(100)) LIKE @pParcel`); }
        }
        if (basin) {
            const c = findCol(['basinNumber','رقم_الحوض','رقم الحوض','Basin']);
            if (c) { request.input('pBasin', sql.NVarChar, `%${basin}%`); conditions.push(`CAST(a.[${c}] AS NVARCHAR(100)) LIKE @pBasin`); }
        }
        if (dateFrom) {
            const c = findCol(['licenseIssueDate','LicenseDate','issueDate','license_date']);
            if (c) { request.input('pFrom', sql.Date, new Date(dateFrom)); conditions.push(`CAST(a.[${c}] AS DATE) >= @pFrom`); }
        }
        if (dateTo) {
            const c = findCol(['licenseIssueDate','LicenseDate','issueDate','license_date']);
            if (c) { request.input('pTo', sql.Date, new Date(dateTo)); conditions.push(`CAST(a.[${c}] AS DATE) <= @pTo`); }
        }

        const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
        const topN = (whereClause === '') ? 'TOP 500' : 'TOP 50';
        const queryStr = `SELECT ${topN} a.* FROM [dbo].[applications] a ${whereClause} ORDER BY a.[LicenseID] ASC`;

        const result = await request.query(queryStr);
        const mapped = result.recordset.map(r => mapRecordToEnglish(r));

        // جلب كل الأصحاب لكل رخصة من applications_owners
        if (mapped.length > 0) {
            try {
                const ids = mapped.map(r => r.LicenseID || r.licenseId).filter(Boolean);
                const idList = ids.map(id => `'${String(id).replace(/'/g,"''")}'`).join(',');
                const ownersResult = await pool.request().query(
                    `SELECT [LicenseID],[OwnerOrder],[OwnerName],[OwnerNatID],[OwnerPhone],[OwnerAddress]
                     FROM [dbo].[applications_owners]
                     WHERE [LicenseID] IN (${idList})
                     ORDER BY [LicenseID],[OwnerOrder]`
                );
                // بناء map من LicenseID -> list of owners
                const ownersMap = {};
                ownersResult.recordset.forEach(o => {
                    const lid = String(o.LicenseID);
                    if (!ownersMap[lid]) ownersMap[lid] = [];
                    ownersMap[lid].push(o);
                });
                // دمج الأصحاب مع كل رخصة
                mapped.forEach(r => {
                    const lid = String(r.LicenseID || r.licenseId || '');
                    const owners = ownersMap[lid];
                    if (owners && owners.length > 0) {
                        // أول صاحب — يبقى في ownerName الأصلي
                        // كل الأصحاب — نضيفهم كـ allOwners
                        r.allOwners = owners;
                        // عرض كل الأسماء مجمّعة في ownerName
                        r.ownerName = owners.map(o => o.OwnerName).filter(Boolean).join(' / ');
                        r.ownerId   = owners.map(o => o.OwnerNatID).filter(Boolean).join(' / ');
                    }
                });
            } catch(e) {
                console.warn('⚠️ Could not fetch owners:', e.message);
            }
        }

        res.json(mapped);

    } catch (error) {
        console.error('❌ Search error:', error);
        res.status(500).json({ error: 'Search failed', detail: error.message });
    }
});

// LOOKUP: جلب خيارات غرض البناء ونوع الملكية وتصنيف الصلاحيات
app.get('/api/lookup-options', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();

        const getOptions = async (tableName, columnName) => {
            try {
                const result = await pool.request().query(
                    `SELECT DISTINCT [${columnName}] FROM [dbo].[${tableName}] WHERE [${columnName}] IS NOT NULL AND [${columnName}] != '' ORDER BY [${columnName}]`
                );
                return result.recordset.map(r => r[columnName]).filter(Boolean);
            } catch (e) {
                console.warn(`⚠️ Table ${tableName} not ready:`, e.message);
                return [];
            }
        };

        const [buildingPurposes, ownershipTypes, areaClassifications] = await Promise.all([
            getOptions('Lookup_BuildingPurpose', 'BuildingPurpose'),
            getOptions('Lookup_OwnershipType',   'OwnershipType'),
            getOptions('Lookup_AreaClassification', 'AreaClassification'),
        ]);

        res.json({ buildingPurposes, ownershipTypes, areaClassifications });
    } catch (error) {
        console.error('❌ lookup-options error:', error);
        res.status(500).json({ buildingPurposes: [], ownershipTypes: [], areaClassifications: [] });
    }
});

// B. رقم الرخصة التالي
app.get('/api/next-license-id', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();
        const result = await pool.request().query(`
            SELECT CAST(ISNULL(MAX(LicenseID), 0) + 1 AS NVARCHAR(50)) AS nextId
            FROM [dbo].[applications]
        `);
        res.json({ nextId: parseInt(result.recordset[0].nextId) || 1 });
    } catch (error) {
        console.error('❌ next-license-id error:', error);
        res.status(500).json({ error: 'Failed to get next license ID' });
    }
});

// C. إحصائيات سريعة للصفحة الرئيسية
app.get('/api/license-stats', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();
        const currentYear = new Date().getFullYear();
        const result = await pool.request()
            .input('yr', sql.NVarChar, String(currentYear))
            .query(`
                SELECT
                    CAST(COUNT(*) AS NVARCHAR(50)) AS total,
                    CAST(SUM(CASE WHEN YEAR(TRY_CAST(licenseIssueDate AS DATE)) = CAST(@yr AS INT) THEN 1 ELSE 0 END) AS NVARCHAR(50)) AS yearCount
                FROM [dbo].[applications]
            `);
        const row = result.recordset[0] || {};
        res.json({
            total:  parseInt(row.total)     || 0,
            year:   parseInt(row.yearCount) || 0,
            active: parseInt(row.total)     || 0
        });
    } catch (error) {
        res.status(500).json({ total: 0, year: 0, active: 0 });
    }
});

// ══════════════════════════════════════════════════════════════
// User Management & Permissions Routes
// ══════════════════════════════════════════════════════════════

// GET: جلب كل المستخدمين
app.get('/api/users-management', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();

        const usersResult = await pool.request().query(`
            SELECT
                ug.[User Name]    AS Username,
                ug.[CreatedAt]    AS UgCreatedAt,
                ug.[CreatedBy]    AS UgCreatedBy,
                ur.[RoleID],
                ur.[Governorate],
                ur.[FullName],
                ur.[Status],
                ur.[CreatedAt]    AS UrCreatedAt,
                r.[RoleName],
                r.[RoleColor],
                r.[Scope]
            FROM [dbo].[Users_Geomolg] ug
            LEFT JOIN [dbo].[App_UserRoles] ur ON ur.[Username] = ug.[User Name]
            LEFT JOIN [dbo].[App_Roles]     r  ON r.[RoleID]   = ur.[RoleID]
            ORDER BY ug.[User Name]
        `).catch(() => ({ recordset: [] }));

        const rolesResult = await pool.request().query(`
            SELECT r.[RoleID] as id, r.[RoleName] as name, r.[RoleColor] as color, r.[Scope] as scope,
                   MAX(CASE WHEN rp.[Module]='licenses' THEN rp.[CanView]   ELSE 0 END) as lic_v,
                   MAX(CASE WHEN rp.[Module]='licenses' THEN rp.[CanAdd]    ELSE 0 END) as lic_a,
                   MAX(CASE WHEN rp.[Module]='licenses' THEN rp.[CanUpdate] ELSE 0 END) as lic_u,
                   MAX(CASE WHEN rp.[Module]='licenses' THEN rp.[CanDelete] ELSE 0 END) as lic_d,
                   MAX(CASE WHEN rp.[Module]='reports'  THEN rp.[CanView]   ELSE 0 END) as rep_v,
                   MAX(CASE WHEN rp.[Module]='users'    THEN rp.[CanView]   ELSE 0 END) as usr_v,
                   MAX(CASE WHEN rp.[Module]='users'    THEN rp.[CanAdd]    ELSE 0 END) as usr_a,
                   MAX(CASE WHEN rp.[Module]='audit'    THEN rp.[CanView]   ELSE 0 END) as aud_v
            FROM [dbo].[App_Roles] r
            LEFT JOIN [dbo].[App_RolePermissions] rp ON rp.[RoleID] = r.[RoleID]
            GROUP BY r.[RoleID], r.[RoleName], r.[RoleColor], r.[Scope]
            ORDER BY r.[RoleID]
        `).catch(() => ({ recordset: [] }));

        const roles = rolesResult.recordset.map(r => ({
            id: r.id, name: r.name, color: r.color, scope: r.scope,
            perms: {
                lic: { v: !!r.lic_v, a: !!r.lic_a, u: !!r.lic_u, d: !!r.lic_d },
                rep: { v: !!r.rep_v },
                usr: { v: !!r.usr_v, a: !!r.usr_a },
                aud: { v: !!r.aud_v }
            }
        }));

        const users = usersResult.recordset.map((u, i) => {
            const uname   = u.Username || '';
            let roleId    = u.RoleID || null;
            let roleColor = u.RoleColor || '#888';
            if (!roleId) {
                if (uname.startsWith('Molg_') || uname.endsWith('_admin')) {
                    roleId = 'molg'; roleColor = '#C9A84C';
                } else {
                    roleId = null; roleColor = '#aaa';
                }
            }
            const rawDate = u.UrCreatedAt || u.UgCreatedAt || '';
            const createdAt = rawDate ? String(rawDate).slice(0, 10) : '';

            return {
                id:        i + 1,
                name:      u.FullName || uname,
                username:  uname,
                role:      roleId,
                gov:       u.Governorate || 'جميع المحافظات',
                status:    u.Status || 'active',
                createdAt,
                color:     roleColor,
                hasRole:   !!u.RoleID
            };
        });

        res.json({ users, roles });
    } catch (error) {
        console.error('❌ users-management GET error:', error);
        res.status(500).json({ error: error.message });
    }
});

// POST: حفظ batch من المستخدمين والأدوار
app.post('/api/users-management', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();
        const { users } = req.body;
        if (Array.isArray(users)) {
            for (const u of users) {
                if (!u.username || !u.role) continue;
                const gov = (!u.gov || u.gov === 'جميع المحافظات' || u.gov === 'all') ? null : u.gov;
                const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
                const exists = await pool.request()
                    .input('uname', sql.NVarChar, u.username)
                    .query('SELECT TOP 1 1 FROM [dbo].[App_UserRoles] WHERE [Username]=@uname')
                    .catch(() => ({ recordset: [] }));
                if (exists.recordset.length > 0) {
                    await pool.request()
                        .input('uname',  sql.NVarChar, u.username)
                        .input('roleId', sql.NVarChar, u.role)
                        .input('gov',    sql.NVarChar, gov)
                        .input('name',   sql.NVarChar, u.name || null)
                        .input('status', sql.NVarChar, u.status || 'active')
                        .query('UPDATE [dbo].[App_UserRoles] SET [RoleID]=@roleId,[Governorate]=@gov,[FullName]=@name,[Status]=@status WHERE [Username]=@uname')
                        .catch(() => {});
                } else {
                    await pool.request()
                        .input('uname',  sql.NVarChar, u.username)
                        .input('roleId', sql.NVarChar, u.role)
                        .input('gov',    sql.NVarChar, gov)
                        .input('name',   sql.NVarChar, u.name || null)
                        .input('status', sql.NVarChar, u.status || 'active')
                        .input('at',     sql.NVarChar, now)
                        .query('INSERT INTO [dbo].[App_UserRoles] ([Username],[RoleID],[Governorate],[FullName],[Status],[CreatedAt]) VALUES (@uname,@roleId,@gov,@name,@status,@at)')
                        .catch(() => {});
                }
            }
        }
        res.json({ success: true });
    } catch (err) {
        console.error('❌ POST users-management:', err.message);
        res.status(500).json({ success: false, message: err.message });
    }
});

// POST: حفظ / تحديث مستخدم واحد مع كلمة مروره
app.post('/api/users-management/user', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();
        const { username, roleId, governorate, fullName, status, password, createdBy } = req.body;
        if (!username || !roleId) return res.status(400).json({ success: false, message: 'username و roleId مطلوبان' });

        const gov = (!governorate || governorate === 'all' || governorate === 'جميع المحافظات') ? null : governorate;
        const now = new Date().toISOString().slice(0, 19).replace('T', ' ');

        const existing = await pool.request()
            .input('uname', sql.NVarChar, username)
            .query('SELECT TOP 1 1 FROM [dbo].[App_UserRoles] WHERE [Username]=@uname');

        if (existing.recordset.length > 0) {
            await pool.request()
                .input('uname',  sql.NVarChar, username)
                .input('roleId', sql.NVarChar, roleId)
                .input('gov',    sql.NVarChar, gov)
                .input('name',   sql.NVarChar, fullName || null)
                .input('status', sql.NVarChar, status || 'active')
                .query('UPDATE [dbo].[App_UserRoles] SET [RoleID]=@roleId,[Governorate]=@gov,[FullName]=@name,[Status]=@status WHERE [Username]=@uname');
        } else {
            await pool.request()
                .input('uname',  sql.NVarChar, username)
                .input('roleId', sql.NVarChar, roleId)
                .input('gov',    sql.NVarChar, gov)
                .input('name',   sql.NVarChar, fullName || null)
                .input('status', sql.NVarChar, status || 'active')
                .input('by',     sql.NVarChar, createdBy || null)
                .input('at',     sql.NVarChar, now)
                .query('INSERT INTO [dbo].[App_UserRoles] ([Username],[RoleID],[Governorate],[FullName],[Status],[CreatedBy],[CreatedAt]) VALUES (@uname,@roleId,@gov,@name,@status,@by,@at)');
        }

        if (password) {
            const uExists = await pool.request()
                .input('uname', sql.NVarChar, username)
                .query('SELECT TOP 1 1 FROM [dbo].[Users_Geomolg] WHERE [User Name]=@uname');
            if (uExists.recordset.length > 0) {
                await pool.request()
                    .input('pass',  sql.NVarChar, password)
                    .input('uname', sql.NVarChar, username)
                    .query('UPDATE [dbo].[Users_Geomolg] SET [Password]=@pass WHERE [User Name]=@uname');
            } else {
                await pool.request()
                    .input('uname', sql.NVarChar, username)
                    .input('pass',  sql.NVarChar, password)
                    .input('by',    sql.NVarChar, createdBy || null)
                    .input('at',    sql.NVarChar, now)
                    .query('INSERT INTO [dbo].[Users_Geomolg] ([User Name],[Password],[CreatedBy],[CreatedAt]) VALUES (@uname,@pass,@by,@at)');
            }
        }

        res.json({ success: true, message: 'تم حفظ المستخدم بنجاح' });
    } catch (error) {
        console.error('❌ save user error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// DELETE: حذف مستخدم
app.delete('/api/users-management/user/:username', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();
        const { username } = req.params;
        await pool.request()
            .input('uname', sql.NVarChar, username)
            .query('DELETE FROM [dbo].[App_UserRoles] WHERE [Username]=@uname');
        res.json({ success: true, message: 'تم حذف المستخدم' });
    } catch (error) {
        res.status(500).json({ success: false, message: error.message });
    }
});

// GET: صلاحيات مستخدم بعينه (يُستدعى بعد Login)
app.get('/api/user-permissions/:username', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();
        const { username } = req.params;
        const result = await pool.request()
            .input('uname', sql.NVarChar, username)
            .query(`
                SELECT ur.[RoleID], ur.[Governorate],
                       r.[Scope], r.[RoleName], r.[RoleColor],
                       rp.[Module], rp.[CanView], rp.[CanAdd], rp.[CanUpdate], rp.[CanDelete]
                FROM [dbo].[App_UserRoles] ur
                JOIN [dbo].[App_Roles] r ON r.[RoleID] = ur.[RoleID]
                LEFT JOIN [dbo].[App_RolePermissions] rp ON rp.[RoleID] = ur.[RoleID]
                WHERE ur.[Username] = @uname AND ur.[Status] = 'active'
            `).catch(() => ({ recordset: [] }));

        if (result.recordset.length === 0) {
            const isMolg = username.startsWith('Molg_') || username.endsWith('_admin');
            return res.json({
                success: true,
                role: isMolg ? 'admin' : 'viewer',
                scope: isMolg ? 'all' : 'gov',
                governorate: null,
                permissions: {
                    licenses: { view: true, add: isMolg, update: isMolg, delete: false }
                }
            });
        }

        const first = result.recordset[0];
        const permissions = {};
        result.recordset.forEach(row => {
            if (row.Module) {
                permissions[row.Module] = {
                    view:   !!row.CanView,
                    add:    !!row.CanAdd,
                    update: !!row.CanUpdate,
                    delete: !!row.CanDelete
                };
            }
        });

        res.json({
            success: true,
            role:        first.RoleID,
            roleName:    first.RoleName,
            roleColor:   first.RoleColor,
            scope:       first.Scope,
            governorate: first.Governorate || null,
            permissions
        });
    } catch (error) {
        console.error('❌ user-permissions error:', error);
        res.status(500).json({ success: false, error: error.message });
    }
});

// Auth - Create User
app.post('/api/auth/create-user', async (req, res) => {
    try {
        const { createdBy, newUsername, newPassword } = req.body;

        if (!newUsername || !newPassword) {
            return res.status(400).json({
                success: false,
                message: 'اسم المستخدم وكلمة السر مطلوبان'
            });
        }

        const checkResult = await pool.request()
            .input('username', sql.NVarChar(255), newUsername.trim())
            .query(`SELECT TOP 1 [User Name] FROM [dbo].[Users_Geomolg] 
                    WHERE [User Name] = @username`);

        if (checkResult.recordset.length > 0) {
            return res.status(409).json({
                success: false,
                message: 'اسم المستخدم موجود مسبقاً'
            });
        }

        const now = new Date().toLocaleString('en-GB', {
            year: 'numeric', month: '2-digit', day: '2-digit',
            hour: '2-digit', minute: '2-digit', hour12: false
        });

        await pool.request()
            .input('username',  sql.NVarChar(255), newUsername.trim())
            .input('password',  sql.NVarChar(255), newPassword)
            .input('createdBy', sql.NVarChar(255), createdBy || null)
            .input('createdAt', sql.NVarChar(100), now)
            .query(`INSERT INTO [dbo].[Users_Geomolg] 
                    ([User Name], [Password], [CreatedBy], [CreatedAt]) 
                    VALUES (@username, @password, @createdBy, @createdAt)`);

        res.json({ success: true, message: 'تم إنشاء الحساب بنجاح' });

    } catch (error) {
        console.error('Create user error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// ══════════════════════════════════════════════════════════════
// GET /api/map-licenses — كل الرخص التي لها إحداثيات X و Y
// ══════════════════════════════════════════════════════════════
app.get('/api/map-licenses', async (req, res) => {
    try {
        if (!pool) await connectToDatabase();

        const columns = await getTableColumns('applications');
        const colSet  = new Set(columns.map(c => c.toLowerCase()));

        // اكتشاف اسم عمود رقم الرخصة
        const licNumCol  = columns.find(c => c.toLowerCase() === 'licensenumber' || c.toLowerCase() === 'licencenumber') || null;
        const licIdCol   = columns.find(c => c.toLowerCase() === 'licenseid') || null;
        const paperNumCol= columns.find(c => c.toLowerCase() === 'paperlicensenumber') || null;
        const communityCol  = columns.find(c => c.toLowerCase() === 'community' || c === 'البلدة') || null;
        const governorateCol= columns.find(c => c.toLowerCase() === 'governorate' || c === 'المحافظة') || null;
        const ownerNameCol  = columns.find(c => c.toLowerCase() === 'ownername') || null;
        const usageTypeCol  = columns.find(c => c.toLowerCase() === 'usagetype') || null;
        const procedureTypeCol = columns.find(c => c.toLowerCase() === 'proceduretype') || null;
        const issueDateCol  = columns.find(c => c.toLowerCase() === 'licenseissuedate') || null;

        const selectParts = [
            '[X_Coordinate]',
            '[Y_Coordinate]',
        ];
        if (licNumCol)       selectParts.push(`[${licNumCol}] AS licenseNumber`);
        if (licIdCol)        selectParts.push(`[${licIdCol}] AS LicenseID`);
        if (paperNumCol)     selectParts.push(`[${paperNumCol}] AS paperLicenseNumber`);
        if (communityCol)    selectParts.push(`[${communityCol}] AS community`);
        if (governorateCol)  selectParts.push(`[${governorateCol}] AS governorate`);
        if (ownerNameCol)    selectParts.push(`[${ownerNameCol}] AS ownerName`);
        if (usageTypeCol)    selectParts.push(`[${usageTypeCol}] AS usageType`);
        if (procedureTypeCol)selectParts.push(`[${procedureTypeCol}] AS procedureType`);
        if (issueDateCol)    selectParts.push(`[${issueDateCol}] AS licenseIssueDate`);

        const query = `
            SELECT ${selectParts.join(', ')}
            FROM [dbo].[applications]
            WHERE [X_Coordinate] IS NOT NULL
              AND [Y_Coordinate] IS NOT NULL
              AND [X_Coordinate] <> 0
              AND [Y_Coordinate] <> 0
        `;

        const result = await pool.request().query(query);
        res.json({ success: true, data: result.recordset });
    } catch (error) {
        console.error('❌ /api/map-licenses error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// ══════════════════════════════════════════════════════════════


// ══════════════════════════════════════════════════════════════
// MANAGEMENT PANEL ENDPOINTS (management.html)
// ══════════════════════════════════════════════════════════════

// ── دالة مساعدة: جلب أعمدة جدول وبياناته ──
async function getMgmtTable(tableName) {
    const colRes = await pool.request()
        .input('tbl', sql.NVarChar, tableName)
        .query(`SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_NAME = @tbl AND TABLE_SCHEMA = 'dbo'
                ORDER BY ORDINAL_POSITION`);
    const columns = colRes.recordset.map(r => r.COLUMN_NAME);
    const dataRes = await pool.request().query(`SELECT * FROM [dbo].[${tableName}]`);
    return { columns, rows: dataRes.recordset };
}

// ── دالة مساعدة: حذف بالـ ID من جدول أي ──
async function mgmtDelete(tableName, idCol, idVal) {
    const numericId = parseInt(String(idVal), 10);
    if (isNaN(numericId)) throw new Error(`قيمة ID غير صالحة: ${idVal}`);
    await pool.request()
        .input('idVal', sql.Int, numericId)
        .query(`DELETE FROM [dbo].[${tableName}] WHERE [${idCol}] = @idVal`);
}

// ── دالة مساعدة: تحديث سجل ──
async function mgmtUpdate(tableName, idCol, idVal, rowData) {
    const colRes = await pool.request()
        .input('tbl', sql.NVarChar, tableName)
        .query(`SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_NAME = @tbl AND TABLE_SCHEMA = 'dbo'`);
    const colTypes = {};
    colRes.recordset.forEach(r => { colTypes[r.COLUMN_NAME] = r.DATA_TYPE; });

    // بناء query بـ parameters منفصل في كل مرة لتجنب تعارض الأسماء
    const dbReq = pool.request();
    const setClauses = [];
    let i = 0;
    for (const [col, val] of Object.entries(rowData)) {
        if (col === idCol || !colTypes[col]) continue;
        const pname = 'upd' + i;
        i++;
        const dtype = (colTypes[col] || '').toLowerCase();
        if (['int','smallint','tinyint','bigint'].includes(dtype)) {
            dbReq.input(pname, sql.Int, val === '' || val === null ? null : parseInt(val));
        } else if (['float','real','decimal','numeric','money'].includes(dtype)) {
            const pf = parseFloat(String(val).replace(',','.'));
            dbReq.input(pname, sql.Float, isNaN(pf) ? null : pf);
        } else {
            dbReq.input(pname, sql.NVarChar, val === '' ? null : String(val));
        }
        setClauses.push(`[${col}] = @${pname}`);
    }
    if (!setClauses.length) return;
    dbReq.input('updId', sql.Int, parseInt(String(idVal), 10));
    await dbReq.query(`UPDATE [dbo].[${tableName}] SET ${setClauses.join(', ')}
                      WHERE [${idCol}] = @updId`);
}

// ── دالة مساعدة: إدراج سجل جديد ──
async function mgmtInsert(tableName, rowData) {
    const colRes = await pool.request()
        .input('tbl', sql.NVarChar, tableName)
        .query(`SELECT COLUMN_NAME, DATA_TYPE,
                       COLUMNPROPERTY(OBJECT_ID('dbo.' + @tbl), COLUMN_NAME, 'IsIdentity') AS IsIdentity
                FROM INFORMATION_SCHEMA.COLUMNS
                WHERE TABLE_NAME = @tbl AND TABLE_SCHEMA = 'dbo'`);

    const colTypes = {};
    const identityCols = new Set();
    colRes.recordset.forEach(r => {
        colTypes[r.COLUMN_NAME] = r.DATA_TYPE;
        if (r.IsIdentity === 1) identityCols.add(r.COLUMN_NAME);
    });

    const req = pool.request();
    const cols = [], vals = [];
    let i = 0;
    for (const [col, val] of Object.entries(rowData)) {
        if (identityCols.has(col) || !colTypes[col]) continue;
        const pname = 'p' + (i++);
        const dtype = (colTypes[col] || '').toLowerCase();
        if (['int','smallint','tinyint','bigint'].includes(dtype)) {
            req.input(pname, sql.Int, val === '' || val === null ? null : parseInt(val));
        } else if (['float','real','decimal','numeric','money'].includes(dtype)) {
            const pf = parseFloat(String(val).replace(',','.'));
            req.input(pname, sql.Float, isNaN(pf) ? null : pf);
        } else {
            req.input(pname, sql.NVarChar, val === '' ? null : String(val));
        }
        cols.push(`[${col}]`); vals.push(`@${pname}`);
    }
    if (!cols.length) throw new Error('لا توجد أعمدة للإدراج');
    await req.query(`INSERT INTO [dbo].[${tableName}] (${cols.join(',')}) VALUES (${vals.join(',')})`);
}

// ════ Area_based_Fees ════
app.get('/api/mgmt/area-fees', async (req, res) => {
    try {
        const result = await getMgmtTable('Area_based_Fees');
        res.json(result);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/mgmt/area-fees/:id', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('Area_based_Fees', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/mgmt/area-fees', async (req, res) => {
    try {
        await mgmtInsert('Area_based_Fees', req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/mgmt/area-fees/:id', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtDelete('Area_based_Fees', idCol, req.params.id);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/mgmt/area-fees/:id/delete', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtDelete('Area_based_Fees', idCol, req.params.id);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/mgmt/area-fees/:id/update', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('Area_based_Fees', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ════ Fixed_Procedure_Fees ════
app.get('/api/mgmt/fixed-fees', async (req, res) => {
    try {
        const result = await getMgmtTable('Fixed_Procedure_Fees');
        res.json(result);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/mgmt/fixed-fees/:id', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('Fixed_Procedure_Fees', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/mgmt/fixed-fees', async (req, res) => {
    try {
        await mgmtInsert('Fixed_Procedure_Fees', req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/mgmt/fixed-fees/:id', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtDelete('Fixed_Procedure_Fees', idCol, req.params.id);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/mgmt/fixed-fees/:id/delete', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtDelete('Fixed_Procedure_Fees', idCol, req.params.id);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/mgmt/fixed-fees/:id/update', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('Fixed_Procedure_Fees', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ════ Violation_Fees ════
app.get('/api/mgmt/violation-fees', async (req, res) => {
    try {
        const result = await getMgmtTable('Violation_Fees');
        res.json(result);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/mgmt/violation-fees/:id', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('Violation_Fees', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/mgmt/violation-fees', async (req, res) => {
    try {
        await mgmtInsert('Violation_Fees', req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/mgmt/violation-fees/:id', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtDelete('Violation_Fees', idCol, req.params.id);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/mgmt/violation-fees/:id/delete', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtDelete('Violation_Fees', idCol, req.params.id);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/mgmt/violation-fees/:id/update', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('Violation_Fees', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ════ Regulation_Limits ════
app.get('/api/mgmt/regulation-limits', async (req, res) => {
    try {
        const result = await getMgmtTable('Regulation_Limits');
        res.json(result);
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/mgmt/regulation-limits/:id', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('Regulation_Limits', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/mgmt/regulation-limits', async (req, res) => {
    try {
        await mgmtInsert('Regulation_Limits', req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/mgmt/regulation-limits/:id', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtDelete('Regulation_Limits', idCol, req.params.id);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/mgmt/regulation-limits/:id/delete', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtDelete('Regulation_Limits', idCol, req.params.id);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});
app.post('/api/mgmt/regulation-limits/:id/update', async (req, res) => {
    try {
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('Regulation_Limits', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ════ LGUs — نسخة محسّنة تصلح الجدول تلقائياً ════

const LGU_COLS = ['CommunityName_Arabic','GovernorateName_Arabic','CommunityCategory_Arabic','CommunityClassification_Arabic'];

async function ensureLGUsReady() {
    if (!pool) throw new Error('قاعدة البيانات غير متصلة');

    const tblCheck = await pool.request().query(
        `SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME='LGUs' AND TABLE_SCHEMA='dbo'`
    );
    if (!tblCheck.recordset.length) {
        await pool.request().query(`
            CREATE TABLE [dbo].[LGUs] (
                [id] INT IDENTITY(1,1) PRIMARY KEY,
                [CommunityName_Arabic] NVARCHAR(255) NULL,
                [GovernorateName_Arabic] NVARCHAR(255) NULL,
                [CommunityCategory_Arabic] NVARCHAR(255) NULL,
                [CommunityClassification_Arabic] NVARCHAR(255) NULL
            )`);
        console.log('✅ LGUs table created from scratch');
        return;
    }

    const colRes = await pool.request().query(
        `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='LGUs' AND TABLE_SCHEMA='dbo'`
    );
    const existing = colRes.recordset.map(r => r.COLUMN_NAME);

    if (existing.includes('F1')) {
        console.log('🔧 LGUs has F1/F2 columns — rebuilding...');
        await pool.request().query(`DELETE FROM [dbo].[LGUs] WHERE F1='CommunityName_Arabic'`);
        await pool.request().query(`IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME='LGUs_New' AND TABLE_SCHEMA='dbo') DROP TABLE [dbo].[LGUs_New]`);
        await pool.request().query(`CREATE TABLE [dbo].[LGUs_New] ([id] INT IDENTITY(1,1) PRIMARY KEY, [CommunityName_Arabic] NVARCHAR(255) NULL, [GovernorateName_Arabic] NVARCHAR(255) NULL, [CommunityCategory_Arabic] NVARCHAR(255) NULL, [CommunityClassification_Arabic] NVARCHAR(255) NULL)`);
        await pool.request().query(`INSERT INTO [dbo].[LGUs_New] ([CommunityName_Arabic],[GovernorateName_Arabic],[CommunityCategory_Arabic],[CommunityClassification_Arabic]) SELECT F1,F2,F3,F4 FROM [dbo].[LGUs]`);
        await pool.request().query(`DROP TABLE [dbo].[LGUs]`);
        await pool.request().query(`EXEC sp_rename 'LGUs_New','LGUs'`);
        console.log('✅ LGUs rebuilt with correct column names + id');
        return;
    }

    if (!existing.includes('id')) {
        console.log('🔧 LGUs missing id column — adding...');
        await pool.request().query(`IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME='LGUs_New' AND TABLE_SCHEMA='dbo') DROP TABLE [dbo].[LGUs_New]`);
        await pool.request().query(`CREATE TABLE [dbo].[LGUs_New] ([id] INT IDENTITY(1,1) PRIMARY KEY, [CommunityName_Arabic] NVARCHAR(255) NULL, [GovernorateName_Arabic] NVARCHAR(255) NULL, [CommunityCategory_Arabic] NVARCHAR(255) NULL, [CommunityClassification_Arabic] NVARCHAR(255) NULL)`);
        await pool.request().query(`INSERT INTO [dbo].[LGUs_New] ([CommunityName_Arabic],[GovernorateName_Arabic],[CommunityCategory_Arabic],[CommunityClassification_Arabic]) SELECT [CommunityName_Arabic],[GovernorateName_Arabic],[CommunityCategory_Arabic],[CommunityClassification_Arabic] FROM [dbo].[LGUs]`);
        await pool.request().query(`DROP TABLE [dbo].[LGUs]`);
        await pool.request().query(`EXEC sp_rename 'LGUs_New','LGUs'`);
        console.log('✅ id column added to LGUs');
    }
}

// === DIAGNOSTIC: LGUs debug ===
app.get('/api/mgmt/lgus-debug', async (req, res) => {
    try {
        const tblCheck = await pool.request().query(`SELECT 1 AS ex FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME='LGUs' AND TABLE_SCHEMA='dbo'`);
        const tableExists = tblCheck.recordset.length > 0;
        let columns = [], sampleRows = [], deleteTest = null;
        if (tableExists) {
            const colRes = await pool.request().query(`SELECT COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS WHERE TABLE_NAME='LGUs' AND TABLE_SCHEMA='dbo' ORDER BY ORDINAL_POSITION`);
            columns = colRes.recordset;
            const rowRes = await pool.request().query(`SELECT TOP 3 * FROM [dbo].[LGUs]`);
            sampleRows = rowRes.recordset;
            // Test delete with id=405
            try {
                const testRes = await pool.request().input('idVal', require('mssql/msnodesqlv8').Int, 405).query(`SELECT * FROM [dbo].[LGUs] WHERE [id] = @idVal`);
                deleteTest = { found: testRes.recordset.length, row: testRes.recordset[0] || null };
            } catch(te) { deleteTest = { error: te.message }; }
        }
        res.json({ tableExists, columns, sampleRows, deleteTest });
    } catch(e) { res.status(500).json({ error: e.message, stack: e.stack }); }
});

app.get('/api/mgmt/lgus', async (req, res) => {
    try {
        await ensureLGUsReady();
        const result = await getMgmtTable('LGUs');
        res.json(result);
    } catch(e) { console.error('GET lgus error:', e.message); res.status(500).json({ error: e.message }); }
});

app.put('/api/mgmt/lgus/:id', async (req, res) => {
    try {
        await ensureLGUsReady();
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('LGUs', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { console.error('PUT lgus error:', e.message); res.status(500).json({ error: e.message }); }
});

app.post('/api/mgmt/lgus', async (req, res) => {
    try {
        await ensureLGUsReady();
        const rowData = req.body.row || {};
        const LGU_COLS2 = ['CommunityName_Arabic','GovernorateName_Arabic','CommunityCategory_Arabic','CommunityClassification_Arabic'];
        const request = pool.request();
        const cols = [], vals = [];
        for (const col of LGU_COLS2) {
            if (rowData[col] === undefined) continue;
            const pname = 'p_' + col;
            cols.push('[' + col + ']');
            vals.push('@' + pname);
            request.input(pname, sql.NVarChar, rowData[col] ?? null);
        }
        if (!cols.length) return res.status(400).json({ error: '\u0644\u0627 \u062a\u0648\u062c\u062f \u0628\u064a\u0627\u0646\u0627\u062a' });
        const insertSql = `INSERT INTO [dbo].[LGUs] (${cols.join(',')}) VALUES (${vals.join(',')});
                           SELECT CAST(SCOPE_IDENTITY() AS INT) AS newId;`;
        console.log('LGUs INSERT SQL:', insertSql);
        const result = await request.query(insertSql);
        const newId = result.recordset?.[0]?.newId ?? null;
        res.json({ success: true, newId });
    } catch(e) { console.error('POST lgus error:', e.message); res.status(500).json({ error: e.message }); }
});

app.delete('/api/mgmt/lgus/:id', async (req, res) => {
    try {
        await ensureLGUsReady();
        const idCol = req.query.idCol || 'id';
        const numericId = parseInt(String(req.params.id), 10);
        if (isNaN(numericId)) return res.status(400).json({ error: 'ID غير صالح: ' + req.params.id });
        console.log('LGUs DELETE: idCol=' + idCol + ', id=' + numericId);
        await pool.request()
            .input('idVal', sql.Int, numericId)
            .query('DELETE FROM [dbo].[LGUs] WHERE [' + idCol + '] = @idVal');
        res.json({ success: true });
    } catch(e) { console.error('DELETE lgus error:', e.message); res.status(500).json({ error: e.message }); }
});

// ← POST بديل عن DELETE لتجاوز IIS/WebDAV
app.post('/api/mgmt/lgus/:id/delete', async (req, res) => {
    try {
        await ensureLGUsReady();
        const idCol = req.query.idCol || 'id';
        const numericId = parseInt(String(req.params.id), 10);
        if (isNaN(numericId)) return res.status(400).json({ error: 'ID غير صالح: ' + req.params.id });
        console.log('LGUs POST-DELETE: idCol=' + idCol + ', id=' + numericId);
        await pool.request()
            .input('idVal', sql.Int, numericId)
            .query('DELETE FROM [dbo].[LGUs] WHERE [' + idCol + '] = @idVal');
        res.json({ success: true });
    } catch(e) { console.error('POST-DELETE lgus error:', e.message); res.status(500).json({ error: e.message }); }
});

// ← POST بمسار مختلف يتجاوز IIS (بدون /delete كـ segment أخير)
app.post('/api/mgmt/lgus-delete/:id', async (req, res) => {
    try {
        await ensureLGUsReady();
        const idCol = req.query.idCol || 'id';
        const numericId = parseInt(String(req.params.id), 10);
        if (isNaN(numericId)) return res.status(400).json({ error: 'ID غير صالح: ' + req.params.id });
        console.log('LGUs LGUS-DELETE: idCol=' + idCol + ', id=' + numericId);
        await pool.request()
            .input('idVal', sql.Int, numericId)
            .query('DELETE FROM [dbo].[LGUs] WHERE [' + idCol + '] = @idVal');
        res.json({ success: true });
    } catch(e) { console.error('LGUS-DELETE error:', e.message); res.status(500).json({ error: e.message }); }
});

// ← POST بديل عن PUT لتجاوز IIS/WebDAV
app.post('/api/mgmt/lgus/:id/update', async (req, res) => {
    try {
        await ensureLGUsReady();
        const idCol = req.query.idCol || 'id';
        await mgmtUpdate('LGUs', idCol, req.params.id, req.body.row || {});
        res.json({ success: true });
    } catch(e) { console.error('POST-UPDATE lgus error:', e.message); res.status(500).json({ error: e.message }); }
});
// ← POST بمسار مختلف يتجاوز IIS (بدون /update كـ segment أخير)
app.post('/api/mgmt/lgus-update/:id', async (req, res) => {
    try {
        await ensureLGUsReady();
        const idCol = req.query.idCol || 'id';
        const rowData = req.body.row || {};
        console.log('LGUS-UPDATE id:', req.params.id, 'idCol:', idCol, 'rowData:', JSON.stringify(rowData));
        await mgmtUpdate('LGUs', idCol, req.params.id, rowData);
        res.json({ success: true });
    } catch(e) {
        console.error('LGUS-UPDATE error:', e.message, e.stack);
        res.status(500).json({ error: e.message, detail: e.stack });
    }
});

// ════ Lookup Tables (GET / POST / PUT / DELETE) ════
// Supported: BuildingPurpose, OwnershipType, AreaClassification
const LOOKUP_TABLE_MAP = {
    BuildingPurpose:    { table: 'Lookup_BuildingPurpose',    idCol: 'ID', dataCol: 'BuildingPurpose' },
    OwnershipType:      { table: 'Lookup_OwnershipType',      idCol: 'ID', dataCol: 'OwnershipType' },
    AreaClassification: { table: 'Lookup_AreaClassification', idCol: 'ID', dataCol: 'AreaClassification' },
};

app.get('/api/mgmt/lookup/:name', async (req, res) => {
    try {
        const meta = LOOKUP_TABLE_MAP[req.params.name];
        if (!meta) return res.status(404).json({ error: 'جدول غير موجود' });
        const r = await pool.request().query(`SELECT [ID],[${meta.dataCol}] FROM [dbo].[${meta.table}] ORDER BY [${meta.dataCol}]`);
        res.json({ rows: r.recordset });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.post('/api/mgmt/lookup/:name', async (req, res) => {
    try {
        const meta = LOOKUP_TABLE_MAP[req.params.name];
        if (!meta) return res.status(404).json({ error: 'جدول غير موجود' });
        const val = req.body.value;
        if (!val) return res.status(400).json({ error: 'القيمة مطلوبة' });
        await pool.request()
            .input('val', sql.NVarChar, val)
            .query(`INSERT INTO [dbo].[${meta.table}] ([${meta.dataCol}]) VALUES (@val)`);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.put('/api/mgmt/lookup/:name/:id', async (req, res) => {
    try {
        const meta = LOOKUP_TABLE_MAP[req.params.name];
        if (!meta) return res.status(404).json({ error: 'جدول غير موجود' });
        const val = req.body.value;
        if (!val) return res.status(400).json({ error: 'القيمة مطلوبة' });
        await pool.request()
            .input('id',  sql.Int,      parseInt(req.params.id))
            .input('val', sql.NVarChar, val)
            .query(`UPDATE [dbo].[${meta.table}] SET [${meta.dataCol}] = @val WHERE [ID] = @id`);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

app.delete('/api/mgmt/lookup/:name/:id', async (req, res) => {
    try {
        const meta = LOOKUP_TABLE_MAP[req.params.name];
        if (!meta) return res.status(404).json({ error: 'جدول غير موجود' });
        await pool.request()
            .input('id', sql.Int, parseInt(req.params.id))
            .query(`DELETE FROM [dbo].[${meta.table}] WHERE [ID] = @id`);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ← POST بديل عن DELETE لتجاوز IIS/WebDAV
app.post('/api/mgmt/lookup/:name/:id/delete', async (req, res) => {
    try {
        const meta = LOOKUP_TABLE_MAP[req.params.name];
        if (!meta) return res.status(404).json({ error: 'جدول غير موجود' });
        await pool.request()
            .input('id', sql.Int, parseInt(req.params.id))
            .query(`DELETE FROM [dbo].[${meta.table}] WHERE [ID] = @id`);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ← POST بديل عن PUT لتجاوز IIS/WebDAV
app.post('/api/mgmt/lookup/:name/:id/update', async (req, res) => {
    try {
        const meta = LOOKUP_TABLE_MAP[req.params.name];
        if (!meta) return res.status(404).json({ error: 'جدول غير موجود' });
        const val = req.body.value;
        if (!val) return res.status(400).json({ error: 'القيمة مطلوبة' });
        await pool.request()
            .input('id',  sql.Int,      parseInt(req.params.id))
            .input('val', sql.NVarChar, val)
            .query(`UPDATE [dbo].[${meta.table}] SET [${meta.dataCol}] = @val WHERE [ID] = @id`);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});


// ════════════════════════════════════════════════════════
// Building_Elements — إدارة عناصر البناء
// ════════════════════════════════════════════════════════

// GET — جلب كل العناصر
app.get('/api/mgmt/building-elements', async (req, res) => {
    try {
        const result = await pool.request()
            .query('SELECT * FROM [dbo].[Building_Elements] ORDER BY [SortOrder],[ElementID]');
        res.json({ rows: result.recordset });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// POST — إضافة عنصر جديد
app.post('/api/mgmt/building-elements', async (req, res) => {
    try {
        const { optionValue, displayName, dbColumn, calcField, unit, note, sortOrder } = req.body;
        if (!displayName || !dbColumn) return res.status(400).json({ error: 'displayName و dbColumn مطلوبان' });
        // احسب SortOrder تلقائياً إذا لم يُعطَ
        let order = sortOrder;
        if (!order) {
            const maxRes = await pool.request().query('SELECT ISNULL(MAX([SortOrder]),0)+10 AS nxt FROM [dbo].[Building_Elements]');
            order = maxRes.recordset[0].nxt;
        }
        await pool.request()
            .input('ov',   sql.NVarChar, optionValue || ('CUSTOM_' + Date.now()))
            .input('dn',   sql.NVarChar, displayName)
            .input('dc',   sql.NVarChar, dbColumn)
            .input('cf',   sql.NVarChar, calcField || null)
            .input('un',   sql.NVarChar, unit || 'م²')
            .input('nt',   sql.NVarChar, note || null)
            .input('so',   sql.Int,      order)
            .query(`INSERT INTO [dbo].[Building_Elements]
                    ([OptionValue],[DisplayName],[DbColumn],[CalcField],[Unit],[Note],[SortOrder])
                    VALUES (@ov,@dn,@dc,@cf,@un,@nt,@so)`);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// POST /update — تعديل عنصر (بديل PUT لتجاوز IIS/WebDAV)
app.post('/api/mgmt/building-elements/:id/update', async (req, res) => {
    try {
        const { displayName, dbColumn, calcField, unit, note, sortOrder } = req.body;
        if (!displayName || !dbColumn) return res.status(400).json({ error: 'displayName و dbColumn مطلوبان' });
        await pool.request()
            .input('id',   sql.Int,      parseInt(req.params.id))
            .input('dn',   sql.NVarChar, displayName)
            .input('dc',   sql.NVarChar, dbColumn)
            .input('cf',   sql.NVarChar, calcField || null)
            .input('un',   sql.NVarChar, unit || 'م²')
            .input('nt',   sql.NVarChar, note || null)
            .input('so',   sql.Int,      sortOrder || 0)
            .query(`UPDATE [dbo].[Building_Elements]
                    SET [DisplayName]=@dn,[DbColumn]=@dc,[CalcField]=@cf,
                        [Unit]=@un,[Note]=@nt,[SortOrder]=@so
                    WHERE [ElementID]=@id`);
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// POST /delete — حذف عنصر (بديل DELETE لتجاوز IIS/WebDAV)
app.post('/api/mgmt/building-elements/:id/delete', async (req, res) => {
    try {
        await pool.request()
            .input('id', sql.Int, parseInt(req.params.id))
            .query('DELETE FROM [dbo].[Building_Elements] WHERE [ElementID]=@id');
        res.json({ success: true });
    } catch(e) { res.status(500).json({ error: e.message }); }
});

// ══════════════════════════════════════════════════════════════
// تخصيص حقول النموذج (UI_FieldConfig + UI_CustomFields)
// يُستخدم من index.html (لتطبيق التخصيص) ومن management.html (لتحريره)
// ══════════════════════════════════════════════════════════════

// تحويل صف UI_FieldConfig إلى الشكل المُستخدم في الواجهة
function _mapFieldConfigRow(row) {
    let options = null;
    if (row.OptionsJson) {
        try { options = JSON.parse(row.OptionsJson); } catch (e) { options = null; }
    }
    return {
        label: row.LabelText === null || row.LabelText === undefined ? null : row.LabelText,
        visible: row.Visible === null || row.Visible === undefined ? true : !!row.Visible,
        sortOrder: row.SortOrder === null || row.SortOrder === undefined ? null : row.SortOrder,
        options: options
    };
}

function _mapCustomFieldRow(row) {
    let options = null;
    if (row.OptionsJson) {
        try { options = JSON.parse(row.OptionsJson); } catch (e) { options = null; }
    }
    return {
        fieldKey: row.FieldKey,
        label: row.Label,
        fieldType: row.FieldType,
        options: options,
        placeholder: row.Placeholder || '',
        required: !!row.Required,
        zone: row.Zone,
        anchorKey: row.AnchorKey || null,
        anchorPos: row.AnchorPos || null,
        sortOrder: row.SortOrder || 0,
        visible: row.Visible === null || row.Visible === undefined ? true : !!row.Visible
    };
}

// GET — جلب كل التخصيصات (تستخدمه index.html عند كل تحميل + management.html)
app.get('/api/field-config', async (req, res) => {
    try {
        if (!pool) return res.json({ success: true, overrides: {}, customFields: [] });
        const overrides = {};
        try {
            const ovRes = await pool.request().query('SELECT * FROM [dbo].[UI_FieldConfig]');
            ovRes.recordset.forEach(row => { overrides[row.FieldKey] = _mapFieldConfigRow(row); });
        } catch (e) { console.warn('⚠️ UI_FieldConfig غير جاهز بعد:', e.message); }

        let customFields = [];
        try {
            const cfRes = await pool.request().query('SELECT * FROM [dbo].[UI_CustomFields] ORDER BY [Zone],[SortOrder],[CustomFieldID]');
            customFields = cfRes.recordset.map(_mapCustomFieldRow);
        } catch (e) { console.warn('⚠️ UI_CustomFields غير جاهز بعد:', e.message); }

        res.json({ success: true, overrides, customFields });
    } catch (error) {
        console.error('❌ /api/field-config error:', error);
        res.status(500).json({ success: false, message: error.message });
    }
});

// POST — حفظ/تحديث تخصيص حقل واحد (تسمية / إظهار / ترتيب / خيارات)
app.post('/api/mgmt/field-config', async (req, res) => {
    try {
        const { fieldKey, label, visible, sortOrder, options } = req.body || {};
        if (!fieldKey) return res.status(400).json({ success: false, message: 'fieldKey مطلوب' });

        const existing = await pool.request()
            .input('fk', sql.NVarChar, fieldKey)
            .query('SELECT [FieldKey] FROM [dbo].[UI_FieldConfig] WHERE [FieldKey] = @fk');

        const optionsJson = options !== undefined ? (options === null ? null : JSON.stringify(options)) : undefined;
        const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
        const updatedBy = (req.body && req.body.updatedBy) || 'admin';

        if (existing.recordset.length) {
            const sets = [];
            const r = pool.request().input('fk', sql.NVarChar, fieldKey);
            if (label !== undefined) { sets.push('[LabelText] = @lbl'); r.input('lbl', sql.NVarChar, label === '' ? null : label); }
            if (visible !== undefined) { sets.push('[Visible] = @vis'); r.input('vis', sql.Bit, visible === null ? null : (visible ? 1 : 0)); }
            if (sortOrder !== undefined) { sets.push('[SortOrder] = @so'); r.input('so', sql.Int, sortOrder === null ? null : parseInt(sortOrder)); }
            if (optionsJson !== undefined) { sets.push('[OptionsJson] = @opt'); r.input('opt', sql.NVarChar, optionsJson); }
            sets.push('[UpdatedAt] = @ua'); r.input('ua', sql.NVarChar, now);
            sets.push('[UpdatedBy] = @ub'); r.input('ub', sql.NVarChar, updatedBy);
            if (sets.length) {
                await r.query(`UPDATE [dbo].[UI_FieldConfig] SET ${sets.join(', ')} WHERE [FieldKey] = @fk`);
            }
        } else {
            await pool.request()
                .input('fk',  sql.NVarChar, fieldKey)
                .input('lbl', sql.NVarChar, label === undefined || label === '' ? null : label)
                .input('vis', sql.Bit,      visible === undefined || visible === null ? null : (visible ? 1 : 0))
                .input('so',  sql.Int,      sortOrder === undefined || sortOrder === null ? null : parseInt(sortOrder))
                .input('opt', sql.NVarChar, optionsJson === undefined ? null : optionsJson)
                .input('ua',  sql.NVarChar, now)
                .input('ub',  sql.NVarChar, updatedBy)
                .query(`INSERT INTO [dbo].[UI_FieldConfig] ([FieldKey],[LabelText],[Visible],[SortOrder],[OptionsJson],[UpdatedAt],[UpdatedBy])
                        VALUES (@fk,@lbl,@vis,@so,@opt,@ua,@ub)`);
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST — حفظ ترتيب عدة حقول دفعة واحدة (بعد السحب والإفراج)
app.post('/api/mgmt/field-config/reorder', async (req, res) => {
    try {
        const items = (req.body && req.body.items) || [];
        const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
        for (const it of items) {
            if (!it || !it.fieldKey) continue;
            const existing = await pool.request()
                .input('fk', sql.NVarChar, it.fieldKey)
                .query('SELECT [FieldKey] FROM [dbo].[UI_FieldConfig] WHERE [FieldKey] = @fk');
            if (existing.recordset.length) {
                await pool.request()
                    .input('fk', sql.NVarChar, it.fieldKey)
                    .input('so', sql.Int, parseInt(it.sortOrder))
                    .input('ua', sql.NVarChar, now)
                    .query('UPDATE [dbo].[UI_FieldConfig] SET [SortOrder] = @so, [UpdatedAt] = @ua WHERE [FieldKey] = @fk');
            } else {
                await pool.request()
                    .input('fk', sql.NVarChar, it.fieldKey)
                    .input('so', sql.Int, parseInt(it.sortOrder))
                    .input('ua', sql.NVarChar, now)
                    .query(`INSERT INTO [dbo].[UI_FieldConfig] ([FieldKey],[SortOrder],[UpdatedAt]) VALUES (@fk,@so,@ua)`);
            }
        }
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST — إعادة حقل إلى الوضع الافتراضي (حذف التخصيص)
app.post('/api/mgmt/field-config/reset', async (req, res) => {
    try {
        const { fieldKey } = req.body || {};
        if (!fieldKey) return res.status(400).json({ success: false, message: 'fieldKey مطلوب' });
        await pool.request()
            .input('fk', sql.NVarChar, fieldKey)
            .query('DELETE FROM [dbo].[UI_FieldConfig] WHERE [FieldKey] = @fk');
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ── الحقول الإضافية (Custom Fields) ──

app.post('/api/mgmt/custom-fields', async (req, res) => {
    try {
        const { label, fieldType, options, placeholder, required, zone, anchorKey, anchorPos, sortOrder } = req.body || {};
        if (!label) return res.status(400).json({ success: false, message: 'الاسم (label) مطلوب' });
        const fieldKey = 'custom_' + Date.now() + '_' + Math.floor(Math.random() * 1000);
        const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
        await pool.request()
            .input('fk',  sql.NVarChar, fieldKey)
            .input('lbl', sql.NVarChar, label)
            .input('ft',  sql.NVarChar, fieldType || 'text')
            .input('opt', sql.NVarChar, Array.isArray(options) ? JSON.stringify(options) : null)
            .input('ph',  sql.NVarChar, placeholder || null)
            .input('req', sql.Bit,      required ? 1 : 0)
            .input('zn',  sql.NVarChar, zone || 'extra')
            .input('ak',  sql.NVarChar, anchorKey || null)
            .input('ap',  sql.NVarChar, anchorPos || null)
            .input('so',  sql.Int,      Number.isFinite(parseInt(sortOrder)) ? parseInt(sortOrder) : 0)
            .input('ca',  sql.NVarChar, now)
            .input('cb',  sql.NVarChar, (req.body && req.body.createdBy) || 'admin')
            .query(`INSERT INTO [dbo].[UI_CustomFields]
                    ([FieldKey],[Label],[FieldType],[OptionsJson],[Placeholder],[Required],[Zone],[AnchorKey],[AnchorPos],[SortOrder],[Visible],[CreatedAt],[CreatedBy])
                    VALUES (@fk,@lbl,@ft,@opt,@ph,@req,@zn,@ak,@ap,@so,1,@ca,@cb)`);
        res.json({ success: true, fieldKey });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/mgmt/custom-fields/:fieldKey/update', async (req, res) => {
    try {
        const { label, fieldType, options, placeholder, required, zone, anchorKey, anchorPos, sortOrder, visible } = req.body || {};
        const sets = [];
        const r = pool.request().input('fk', sql.NVarChar, req.params.fieldKey);
        if (label !== undefined)       { sets.push('[Label] = @lbl');        r.input('lbl', sql.NVarChar, label); }
        if (fieldType !== undefined)   { sets.push('[FieldType] = @ft');     r.input('ft', sql.NVarChar, fieldType); }
        if (options !== undefined)     { sets.push('[OptionsJson] = @opt');  r.input('opt', sql.NVarChar, Array.isArray(options) ? JSON.stringify(options) : null); }
        if (placeholder !== undefined) { sets.push('[Placeholder] = @ph');   r.input('ph', sql.NVarChar, placeholder || null); }
        if (required !== undefined)    { sets.push('[Required] = @req');    r.input('req', sql.Bit, required ? 1 : 0); }
        if (zone !== undefined)        { sets.push('[Zone] = @zn');         r.input('zn', sql.NVarChar, zone); }
        if (anchorKey !== undefined)   { sets.push('[AnchorKey] = @ak');    r.input('ak', sql.NVarChar, anchorKey || null); }
        if (anchorPos !== undefined)   { sets.push('[AnchorPos] = @ap');    r.input('ap', sql.NVarChar, anchorPos || null); }
        if (sortOrder !== undefined)   { sets.push('[SortOrder] = @so');    r.input('so', sql.Int, parseInt(sortOrder) || 0); }
        if (visible !== undefined)     { sets.push('[Visible] = @vis');     r.input('vis', sql.Bit, visible ? 1 : 0); }
        if (!sets.length) return res.json({ success: true });
        await r.query(`UPDATE [dbo].[UI_CustomFields] SET ${sets.join(', ')} WHERE [FieldKey] = @fk`);
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

app.post('/api/mgmt/custom-fields/:fieldKey/delete', async (req, res) => {
    try {
        await pool.request()
            .input('fk', sql.NVarChar, req.params.fieldKey)
            .query('DELETE FROM [dbo].[UI_CustomFields] WHERE [FieldKey] = @fk');
        res.json({ success: true });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ════════════════════════════════════════════════════════════════
// POST /api/applications/:id/signature
// حفظ توقيع رئيس اللجنة والسكرتير والختم وتاريخ الطباعة في قاعدة البيانات
// Body: { signatureImageChair, signerNameChair, signatureImageSecretary, signerNameSecretary, stampApplied, stampDate, printDate }
// ════════════════════════════════════════════════════════════════
app.post('/api/applications/:id/signature', async (req, res) => {
    try {
        if (!pool) return res.status(503).json({ error: 'DB not connected' });
        const id = parseInt(req.params.id);
        if (!id || isNaN(id)) return res.status(400).json({ error: 'معرف الطلب غير صالح' });

        const {
            signatureImageChair, signerNameChair,
            signatureImageSecretary, signerNameSecretary,
            stampApplied, stampDate, printDate
        } = req.body;

        const cols = await getTableColumns('applications');
        const has = (c) => cols.some(x => x.toLowerCase() === c.toLowerCase());

        const setParts = [];
        const request = pool.request().input('id', sql.Int, id);

        // توقيع رئيس اللجنة — الأعمدة الجديدة مع fallback للقديمة إذا لم تكتمل migration
        if (has('signatureImageChair')) {
            request.input('sigChair', sql.NVarChar(sql.MAX), signatureImageChair || null);
            setParts.push('[signatureImageChair] = @sigChair');
        } else if (has('signatureImage')) {
            request.input('sigChair', sql.NVarChar(sql.MAX), signatureImageChair || null);
            setParts.push('[signatureImage] = @sigChair');
        }
        if (has('signerNameChair')) {
            request.input('snameChair', sql.NVarChar, signerNameChair || null);
            setParts.push('[signerNameChair] = @snameChair');
        } else if (has('signerName')) {
            request.input('snameChair', sql.NVarChar, signerNameChair || null);
            setParts.push('[signerName] = @snameChair');
        }

        // توقيع السكرتير
        if (has('signatureImageSecretary')) {
            request.input('sigSec', sql.NVarChar(sql.MAX), signatureImageSecretary || null);
            setParts.push('[signatureImageSecretary] = @sigSec');
        }
        if (has('signerNameSecretary')) {
            request.input('snameSec', sql.NVarChar, signerNameSecretary || null);
            setParts.push('[signerNameSecretary] = @snameSec');
        }

        if (has('stampApplied')) {
            request.input('stmpA', sql.Bit, stampApplied ? 1 : 0);
            setParts.push('[stampApplied] = @stmpA');
        }
        if (has('stampDate')) {
            request.input('stmpD', sql.NVarChar, stampDate || null);
            setParts.push('[stampDate] = @stmpD');
        }
        if (has('printDate')) {
            request.input('pdate', sql.NVarChar, printDate || new Date().toLocaleDateString('ar-PS'));
            setParts.push('[printDate] = @pdate');
        }

        if (setParts.length === 0) return res.status(400).json({ error: 'لا توجد أعمدة للتحديث — تحقق من تشغيل الـ migrations' });

        await request.query(
            `UPDATE [dbo].[applications] SET ${setParts.join(', ')} WHERE [LicenseID] = @id`
        );

        console.log(`✅ Signatures saved LicenseID=${id} chair="${signerNameChair}" sec="${signerNameSecretary}" stamp=${stampApplied}`);
        res.json({ success: true, message: 'تم حفظ التوقيعين والختم بنجاح' });
    } catch (e) {
        console.error('❌ signature endpoint error:', e.message);
        res.status(500).json({ error: e.message });
    }
});

// ════════════════════════════════════════════════════════════════
// GET /api/applications/by-id/:id
// جلب رخصة بـ LicenseID مباشرةً — يُستدعى من QR Code في صفحة الطباعة
// ════════════════════════════════════════════════════════════════
app.get('/api/applications/by-id/:id', async (req, res) => {
    try {
        const lid = parseInt(req.params.id, 10);
        if (!Number.isFinite(lid)) {
            return res.status(400).json({ success: false, message: 'رقم غير صالح' });
        }
        await connectToDatabase();
        const result = await pool.request()
            .input('lid', sql.Int, lid)
            .query('SELECT TOP 1 * FROM [dbo].[applications] WHERE [LicenseID] = @lid');
        if (!result.recordset.length) {
            return res.status(404).json({ success: false, message: 'لم يتم العثور على الرخصة' });
        }
        const record = result.recordset[0];
        // ضمان إن licenseNumber = LicenseID في الـ response (لتوليد QR صحيح)
        if (record['LicenseID'] && !record['licenseNumber']) {
            record['licenseNumber'] = record['LicenseID'];
        }
        try {
            const owners = await getOwners(lid);
            if (owners.length > 0) {
                record.owners       = owners;
                record.ownerName    = owners[0].ownerName;
                record.ownerId      = owners[0].ownerId;
                record.ownerAddress = owners[0].ownerAddress;
                record.ownerPhone   = owners[0].ownerPhone;
            }
            // عناصر البناء
            const elements = await getApplicationElements(lid);
            if (elements.length > 0) record.elements = elements;

            // تفاصيل البناء
            const buildingDetails = await getBuildingDetails(lid);
            if (buildingDetails.length > 0) {
                record.buildingDetails    = buildingDetails;
                record.licenseAllowedText = JSON.stringify(buildingDetails);
            }

            // التجاوزات
            const violations = await getApplicationViolations(lid);
            if (violations.length > 0) record.violations = violations;

        } catch (_e) {
            console.warn('⚠️ by-id sub-fetch warning:', _e.message);
        }
        res.json(mapRecordToEnglish(record));
    } catch (err) {
        console.error('❌ by-id error:', err);
        res.status(500).json({ success: false, error: 'Failed' });
    }
});

// Global Error Handler — يمنع IIS من اعتراض 500 errors ويضمن JSON
// ══════════════════════════════════════════════════════════════
app.use((err, req, res, next) => {
    console.error('❌ Unhandled Express error:', err?.message || err);
    if (!res.headersSent) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.status(500).json({
            success: false,
            message: err?.message || 'Internal Server Error'
        });
    }
});

// ══════════════════════════════════════════════════════════════
// Start Server
// ══════════════════════════════════════════════════════════════
// ══════════════════════════════════════════════════════════════
// إصلاح جدول LGUs — ينفذ مرة واحدة تلقائياً عند الـ start
// يحوّل الأعمدة من F1/F2/F3/F4 إلى أسماء حقيقية
// ══════════════════════════════════════════════════════════════
async function fixLGUsTable() {
    if (!pool) return;
    try {
        // 1. تحقق هل الجدول موجود
        const tblCheck = await pool.request().query(
            `SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME='LGUs' AND TABLE_SCHEMA='dbo'`
        );
        if (!tblCheck.recordset.length) {
            console.log('⚠️ LGUs table does not exist — skipping fix');
            return;
        }

        // 2. تحقق هل الأعمدة لا تزال F1/F2/F3/F4
        const colCheck = await pool.request().query(
            `SELECT COLUMN_NAME FROM INFORMATION_SCHEMA.COLUMNS
             WHERE TABLE_NAME='LGUs' AND TABLE_SCHEMA='dbo' AND COLUMN_NAME IN ('F1','F2','F3','F4')`
        );
        const fCols = colCheck.recordset.map(r => r.COLUMN_NAME);
        if (!fCols.includes('F1')) {
            console.log('✅ LGUs table already has correct column names — skipping fix');
            return;
        }

        // 3. تحقق من الصف الأول — هل هو هيدر؟
        const firstRow = await pool.request().query(`SELECT TOP 1 F1,F2,F3,F4 FROM [dbo].[LGUs]`);
        const fr = firstRow.recordset[0];
        if (!fr || fr.F1 !== 'CommunityName_Arabic') {
            console.log('⚠️ LGUs first row is not a header row — skipping fix');
            return;
        }

        console.log('🔧 Fixing LGUs table: converting F1/F2/F3/F4 to real column names...');

        // 4. إنشاء جدول مؤقت بالأعمدة الصحيحة
        await pool.request().query(`
            IF EXISTS (SELECT 1 FROM INFORMATION_SCHEMA.TABLES WHERE TABLE_NAME='LGUs_Fixed' AND TABLE_SCHEMA='dbo')
                DROP TABLE [dbo].[LGUs_Fixed];

            CREATE TABLE [dbo].[LGUs_Fixed] (
                [CommunityName_Arabic]          NVARCHAR(255) NULL,
                [GovernorateName_Arabic]         NVARCHAR(255) NULL,
                [CommunityCategory_Arabic]       NVARCHAR(255) NULL,
                [CommunityClassification_Arabic] NVARCHAR(255) NULL
            );
        `);

        // 5. نسخ البيانات فقط (تخطي الصف الأول لأنه هيدر)
        await pool.request().query(`
            INSERT INTO [dbo].[LGUs_Fixed]
                ([CommunityName_Arabic],[GovernorateName_Arabic],[CommunityCategory_Arabic],[CommunityClassification_Arabic])
            SELECT F1, F2, F3, F4
            FROM [dbo].[LGUs]
            WHERE F1 <> 'CommunityName_Arabic';
        `);

        const countRes = await pool.request().query(`SELECT COUNT(*) AS cnt FROM [dbo].[LGUs_Fixed]`);
        const cnt = countRes.recordset[0].cnt;
        console.log(`✅ Copied ${cnt} rows to LGUs_Fixed`);

        // 6. حذف الجدول القديم وإعادة تسمية الجديد
        await pool.request().query(`DROP TABLE [dbo].[LGUs];`);
        await pool.request().query(`EXEC sp_rename 'LGUs_Fixed', 'LGUs';`);

        console.log('✅ LGUs table fixed successfully — columns are now CommunityName_Arabic etc.');
    } catch (err) {
        console.error('❌ fixLGUsTable error:', err.message);
    }
}

async function startServer() {
    console.log('⏳ Connecting to SQL Server...');
    await connectToDatabase();
    await fixLGUsTable();   // ← يصلح LGUs قبل أي شيء
    await runMigrations();

    app.listen(PORT, () => {
        console.log(`🚀 Server running: https://localhost:${PORT}`);
    });
}

startServer().catch(err => {
    console.error('❌ Failed to start server:', err);
    process.exit(1);
});

module.exports = app;