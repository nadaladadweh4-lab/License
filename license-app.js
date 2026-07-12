// تحويل بيانات تفصيلات البناء من JSON إلى نص وصفي
function buildingDetailsToText(raw) {
    if (!raw) return '_______';
    let rows = [];
    try { rows = JSON.parse(raw); } catch(e) { return raw; }
    if (!Array.isArray(rows) || rows.length === 0) return raw || '_______';

    // دالة مساعدة: تحول الرقم إلى صيغة مناسبة
    function n(val, singular, dual, plural) {
        const v = parseInt(val);
        if (!v) return '';
        if (v === 1) return singular;
        if (v === 2) return dual || ('2 ' + singular + 'ين');
        if (v <= 10) return v + ' ' + plural;
        return v + ' ' + singular;
    }

    const parts = rows.map(row => {
        const floor = row.floor || '';

        const details = [
            row.apt        ? n(row.apt,     'شقة واحدة',          'شقتين',               'شقق')          : '',
            row.area       ? 'بمساحة ' + row.area + ' م²'                                                 : '',
            row.bedroom    ? n(row.bedroom, 'غرفة نوم واحدة',     'غرفتا نوم',           'غرف نوم')       : '',
            row.salon      ? n(row.salon,   'صالون',              'صالونان',             'صالونات')       : '',
            row.living     ? n(row.living,  'غرفة معيشة',         'غرفتا معيشة',         'غرف معيشة')     : '',
            row.guest      ? n(row.guest,   'غرفة ضيوف',          'غرفتا ضيوف',          'غرف ضيوف')      : '',
            row.kitchen    ? n(row.kitchen, 'مطبخ',               'مطبخان',              'مطابخ')         : '',
            row.bathroom   ? n(row.bathroom,'حمام',               'حمامان',              'حمامات')        : '',
            row.toilet     ? n(row.toilet,  'مرحاض',              'مرحاضان',             'مراحيض')        : '',
            row.laundry    ? n(row.laundry, 'غرفة غسيل',          'غرفتا غسيل',          'غرف غسيل')      : '',
            row.balcony    ? n(row.balcony, 'شرفة',               'شرفتان',              'شرفات')         : '',
            row.stair      ? n(row.stair,   'مكرر درج',           'مكررا درج',           'مكررات درج')    : '',
            row.elevator   ? n(row.elevator,'مصعد',               'مصعدان',              'مصاعد')         : '',
            row.shaft      ? n(row.shaft,   'منور',               'منوران',              'مناور')         : '',
            row.storage    ? n(row.storage, 'مخزن',               'مخزنان',              'مخازن')         : '',
            row.storageArea? 'بمساحة مخازن ' + row.storageArea + ' م²'                                    : '',
            row.office     ? n(row.office,  'مكتب',               'مكتبان',              'مكاتب')         : '',
            row.material   ? 'من ' + row.material                                                          : '',
            row.other      ? '(' + row.other + ')'                                                         : '',
        ].filter(Boolean);

        if (!details.length) return floor || '';

        const detailsText = details.length === 1
            ? details[0]
            : details.slice(0, -1).join(' و') + ' و' + details[details.length - 1];

        return floor
            ? floor + ' مكون من ' + detailsText
            : detailsText;
    }).filter(Boolean);

    if (!parts.length) return '_______';

    // ربط الأجزاء: الأخير يبدأ بـ "و"
    if (parts.length === 1) return parts[0];
    return parts.slice(0, -1).join('، ') + '، و' + parts[parts.length - 1];
}

/**
 * ملف تشغيل صفحة الرخصة (license-app.js)
 * يقرأ نوع البناء والحوض والقسيمة من مدخلات صفحة Index
 * يعرض رسوم المساحات، الرسوم الثابتة، ورسوم التجاوزات
 */

let areaBasedFees = [];
let applicationData = null;

function enforceReadOnlyLicensePage() {
    document.querySelectorAll('[contenteditable]').forEach(el => {
        el.setAttribute('contenteditable', 'false');
        el.setAttribute('tabindex', '-1');
        el.classList.add('read-only-field');
    });

    const blockEdit = (event) => {
        const target = event.target;
        if (target && target.classList && target.classList.contains('read-only-field')) {
            event.preventDefault();
        }
    };

    document.addEventListener('beforeinput', blockEdit, true);
    document.addEventListener('paste', blockEdit, true);
    document.addEventListener('drop', blockEdit, true);
}

const LOCAL_DRAFT_KEYS = {
    decisionNo: 'decision_no',
    decisionDate: 'decision_date',
    nonRefundableFeeDate: 'non_refundable_fee_date',
    nonRefundableFeeReceipt: 'non_refundable_fee_receipt',
    remainingFeeDate: 'remaining_fee_date',
    remainingFeeReceipt: 'remaining_fee_receipt'
};

function formatDateForDisplay(value) {
    if (!value) return '';
    const isoMatch = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!isoMatch) return String(value);
    const [, year, month, day] = isoMatch;
    return `${parseInt(day, 10)}/${parseInt(month, 10)}/${year}`;
}

function setTextById(id, value, fallback = '_______') {
    const el = document.getElementById(id);
    if (!el) return;
    const finalValue = value !== undefined && value !== null && String(value).trim() !== ''
        ? value
        : fallback;
    el.textContent = finalValue;
}

function getLocalDraftValue(key) {
    const value = sessionStorage.getItem(key);
    if (value === null || value === undefined) return '';
    return String(value).trim();
}

const facilityTypeMap = {
    groundFloor: 'رسوم ترخيص الطابق الارضي والسدد بالدينار لكل متر مربع',
    basement: 'رسوم ترخيص القبو بالدينار لكل متر مربع',
    otherFloors: 'رسوم ترخيص الطوابق الاخرى(بما فيها التسويه) بالدينار لكل متر مربع'
};

function normalizeUsageType(value) {
    if (!value) return '';
    return String(value).trim().toLowerCase().replace(/\s+/g, '');
}

function normalizeAreaBasedFees(raw) {
    if (!raw) return [];
    if (Array.isArray(raw)) return raw;
    if (raw["الورقة1"] && Array.isArray(raw["الورقة1"])) return raw["الورقة1"];
    return Object.values(raw).flatMap(item => {
        if (item && item["الورقة1"] && Array.isArray(item["الورقة1"])) {
            return item["الورقة1"];
        }
        return item ? [item] : [];
    });
}

async function loadAreaBasedFees() {
    try {
        const response = await fetch('/api/system-data');
        const data = await response.json();
        areaBasedFees = normalizeAreaBasedFees(data.areaBased || []);

        if (applicationData) {
            populateFeesTable(applicationData);
        }
    } catch (error) {
        console.error('❌ خطأ في تحميل رسوم المساحة:', error);
    }
}

async function fetchApplicationFromApi(licenseId) {
    try {
        console.log(`📡 جلب بيانات الرخصة ${licenseId} من الداتابيس...`);
        const response = await fetch(`/api/applications/${encodeURIComponent(licenseId)}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        const result = await response.json();
        // الـ API قد يرجع البيانات مباشرة أو ضمن result.data أو result.application
        const appData = result.data || result.application || result;
        if (appData && (appData.LicenseID || appData.licenseNumber)) {
            console.log('✅ تم جلب البيانات من الداتابيس بنجاح');
            // نحدّث الـ storage بالبيانات الجديدة
            const dataStr = JSON.stringify(appData);
            sessionStorage.setItem('currentApplication', dataStr);
            localStorage.setItem('currentApplication', dataStr);
            return appData;
        }
        console.warn('⚠️ الـ API رجع بيانات فارغة أو غير صالحة');
        return null;
    } catch (err) {
        console.error('❌ فشل جلب البيانات من الـ API:', err);
        return null;
    }
}

function loadApplicationData() {
    try {
        // ── تحقق من الـ ID المطلوب بالرابط ──────────────────────────────
        const urlParams = new URLSearchParams(window.location.search);
        const urlEditId = urlParams.get('edit') || urlParams.get('id');

        // ── إذا في ID بالرابط، نجيب البيانات من الداتابيس مباشرة (دايماً محدّثة) ──
        if (urlEditId) {
            fetchApplicationFromApi(urlEditId).then(freshData => {
                if (freshData) {
                    _renderApplicationData(freshData);
                } else {
                    // fallback: الـ storage إذا فشل الـ API
                    const dataString = sessionStorage.getItem('currentApplication') || localStorage.getItem('currentApplication');
                    if (dataString) {
                        _renderApplicationData(JSON.parse(dataString));
                    }
                }
            });
            return;
        }

        // ── بدون ID بالرابط: نقرأ من sessionStorage/localStorage ──
        const dataString = sessionStorage.getItem('currentApplication') || localStorage.getItem('currentApplication');

        if (!dataString) {
            console.warn('لا توجد بيانات طلب محفوظة في sessionStorage');
            setTextById('approvalNumber', getLocalDraftValue(LOCAL_DRAFT_KEYS.decisionNo));
            setTextById('approvalDate',   formatDateForDisplay(getLocalDraftValue(LOCAL_DRAFT_KEYS.decisionDate)));
            setTextById('feeDate',        formatDateForDisplay(getLocalDraftValue(LOCAL_DRAFT_KEYS.nonRefundableFeeDate)));
            setTextById('receipt1',       getLocalDraftValue(LOCAL_DRAFT_KEYS.nonRefundableFeeReceipt));
            setTextById('paymentDate',    formatDateForDisplay(getLocalDraftValue(LOCAL_DRAFT_KEYS.remainingFeeDate)));
            setTextById('receipt2',       getLocalDraftValue(LOCAL_DRAFT_KEYS.remainingFeeReceipt));
            return;
        }

        _renderApplicationData(JSON.parse(dataString));
    } catch (e) {
        console.error('خطأ في loadApplicationData:', e);
    }
}

function _renderApplicationData(data) {
    try {
        applicationData = data;

        const decisionNoDraft             = getLocalDraftValue(LOCAL_DRAFT_KEYS.decisionNo);
        const decisionDateDraft           = getLocalDraftValue(LOCAL_DRAFT_KEYS.decisionDate);
        const nonRefundableFeeDateDraft   = getLocalDraftValue(LOCAL_DRAFT_KEYS.nonRefundableFeeDate);
        const nonRefundableFeeReceiptDraft= getLocalDraftValue(LOCAL_DRAFT_KEYS.nonRefundableFeeReceipt);
        const remainingFeeDateDraft       = getLocalDraftValue(LOCAL_DRAFT_KEYS.remainingFeeDate);
        const remainingFeeReceiptDraft    = getLocalDraftValue(LOCAL_DRAFT_KEYS.remainingFeeReceipt);
        console.log("البيانات المستلمة للرخصة:", data);
        // 1. رقم الرخصة
        const licenseNum = document.getElementById('licenseNum');
        if (licenseNum) licenseNum.textContent = data.licenseNumber || '00000';
        const licenseIdEl = document.getElementById('licenseId');
        if (licenseIdEl) licenseIdEl.textContent = data.licenseNumber || data.LicenseID || '00000';

        // رقم الرخصة الورقية (يظهر بين قوسين أسفل رقم النظام)
        const paperNum = data.paperLicenseNumber || data.PaperLicenseNumber || data.paper_license_number || '';
        const paperWrap = document.getElementById('paperLicenseNumWrap');
        const paperSpan = document.getElementById('paperLicenseNum');
        if (paperWrap && paperSpan && paperNum) {
            paperSpan.textContent = paperNum;
            paperWrap.style.display = '';
        }

        // 2. بيانات الطباعة
        setTextById('fileNumber',   data.fileNumber);
        setTextById('issueDate',    formatDateForDisplay(data.licenseIssueDate));
        setTextById('sessionNumber',data.sessionNumber);
        setTextById('sessionDate',  formatDateForDisplay(data.sessionDate));
        setTextById('feeDate',      formatDateForDisplay(data.nonRefundableFeeDate));
        setTextById('receipt1',     data.nonRefundableFeeReceipt);
        setTextById('paymentDate',  formatDateForDisplay(data.remainingFeeDate));
        setTextById('receipt2',     data.remainingFeeReceipt);
        setTextById('basin',        data.basinNumber);
        setTextById('parcel',       data.parcelNumber);
        // استعمال البناء:
        // - داخل المخطط الهيكلي → تصنيف الأرض (landClassification) إن وُجد، وإلا نوع الاستعمال
        // - خارج المخطط الهيكلي → نوع البناء (outsidePlanBuildingType) بـ display label المناسب
        const _isOutsidePlan = data.constructionSiteLocation === 'outside'
            || (data.classification && data.classification.includes('خارج'));
        let _usageDisplay;
        if (_isOutsidePlan) {
            const _bType    = (data.outsidePlanBuildingType || '').trim();
            const _uType    = (data.usageType || '').trim();

            // نفس منطق app.js getOutsidePlanUsageDisplayLabel():
            // مزارع الثروة الحيوانية وأبنية لغايات المزارع الحيوانية → زراعي
            if (
                _bType === 'مزارع الثروة الحيوانية' ||
                _bType === 'أبنية لغايات المزارع الحيوانية' ||
                _bType === 'زراعي' ||
                _bType === 'أبنية زراعية' ||
                _bType === 'بناء زراعي' ||
                _uType === 'زراعي'
            ) {
                _usageDisplay = 'زراعي';
            } else if (_bType === 'سكني') {
                _usageDisplay = 'سكني';
            } else {
                _usageDisplay = _bType || _uType;
            }
        } else {
            _usageDisplay = data.landClassification || data.usageType;
        }
        setTextById('usage', _usageDisplay);
        setTextById('approvalNumber', decisionNoDraft || data.approvalNumber);
        setTextById('approvalDate', formatDateForDisplay(decisionDateDraft || data.approvalDate));

        // ── جملة المصادقة قبل تفصيلات البناء ──
        if (document.getElementById('approvalSentence')) {
            const _approvalNo   = decisionNoDraft || data.approvalNumber || '_______';
            const _approvalDate = formatDateForDisplay(decisionDateDraft || data.approvalDate) || '_______';
            document.getElementById('approvalSentence').innerHTML =
                'إستناداً إلى مصادقة اللجنة الإقليمية المذكورة رقم: <strong>' + _approvalNo +
                '</strong> بتاريخ: <strong>' + _approvalDate +
                '</strong> نسمح بترخيص الآتي:';
        }

        if (document.getElementById('licenseAllowedText')) {
            // bldDetailsText = النص الحر المدخول من المستخدم (الجديد)
            // licenseAllowedText = JSON قديم كـ fallback
            const _newText = (data.bldDetailsText || '').trim();
            let _displayText = '_______';
            if (_newText) {
                _displayText = _newText;
            } else {
                // fallback للبيانات القديمة
                const _oldRaw = (data.licenseAllowedText || '').trim();
                if (_oldRaw) {
                    try {
                        const _parsed = JSON.parse(_oldRaw);
                        if (Array.isArray(_parsed)) {
                            const _converted = buildingDetailsToText(_oldRaw);
                            _displayText = (_converted && _converted !== '_______')
                                ? 'بناء مكون من ' + _converted
                                : (_converted || '_______');
                        } else {
                            _displayText = _oldRaw;
                        }
                    } catch (e) {
                        _displayText = _oldRaw;
                    }
                }
            }
            document.getElementById('licenseAllowedText').textContent = _displayText;
        }
        if (document.getElementById('specialConditionsText')) {
            document.getElementById('specialConditionsText').textContent = data.specialConditionsText || '_______';
        }

        setTextById('governorate', data.governorate);
        setTextById('city',        data.city || data.community);
        setTextById('district',    data.district);
        setTextById('street',      data.street);

        // 3. نوع البناء
        const infoTableBody = document.querySelector('.info-table tbody tr');
        if (infoTableBody) {
            const typeCell = infoTableBody.cells[6];
            const isNewBuilding        = data.procedureType === 'ترخيص بناء جديد';
            const isAdditionalBuilding = data.procedureType === 'إضافة بناء';
            typeCell.innerHTML = `
                <div style="text-align: right; margin-bottom: 5px;">
                    ${isNewBuilding ? '<strong style="color: black;">[X] بناء جديد</strong>' : '[ ] بناء جديد'}
                </div>
                <div style="text-align: right;">
                    ${isAdditionalBuilding ? '<strong style="color: black;">[X] بناء إضافي</strong>' : '[ ] بناء إضافي'}
                </div>
            `;
        }

        // 4. ── أصحاب الرخصة (يدعم أكثر من مالك) ──
        const _stakeholdersTbody = document.querySelector('.stakeholders-table tbody');
        if (_stakeholdersTbody) {
            // جمع قائمة الملاك — من owners[] أولاً، وإلا من الحقول المفردة
            const _ownerRows = (Array.isArray(data.owners) && data.owners.length > 0)
                ? data.owners
                : [{
                    ownerName:    data.ownerName    || '',
                    ownerId:      data.ownerId      || '',
                    ownerAddress: data.ownerAddress || '',
                    ownerPhone:   data.ownerPhone   || ''
                  }];

            // الصفة: "صاحب الرخصة" أو "أصحاب الرخصة"
            const _ownerLabel = _ownerRows.length > 1 ? 'أصحاب الرخصة' : 'صاحب الرخصة';

            // بناء صفوف الملاك — خلية الصفة تمتد على كل الصفوف بـ rowspan
            const _ownerRowsHTML = _ownerRows.map((o, i) => {
                const _labelCell = i === 0
                    ? `<td rowspan="${_ownerRows.length}" style="vertical-align:middle; text-align:center; font-weight:700; background:#D4C4AB; padding-right:0.6em;">${_ownerLabel}</td>`
                    : '';
                return `
                <tr>
                    ${_labelCell}
                    <td class="owner-data-cell" style="background:#ECDFC8;"><span class="red-text" contenteditable="true">${o.ownerName    || '_______'}</span></td>
                    <td class="owner-data-cell" style="background:#ECDFC8;"><span class="red-text" contenteditable="true">${o.ownerId      || '_______'}</span></td>
                    <td class="owner-data-cell" style="background:#ECDFC8;"><span class="red-text" contenteditable="true">${o.ownerAddress || '_______'}</span></td>
                    <td class="owner-data-cell" style="background:#ECDFC8;"><span class="red-text" contenteditable="true">${o.ownerPhone   || '_______'}</span></td>
                </tr>`;
            }).join('');

            // الحفاظ على صفوف المصمم والمشرف
            const _allRows   = _stakeholdersTbody.rows;
            const _designerRow   = _allRows[1]?.outerHTML || `
                <tr>
                    <td>المكتب المصمم</td>
                    <td><span class="red-text" contenteditable="true" id="designerName">_______</span></td>
                    <td><span class="red-text" contenteditable="true" id="designerId">_______</span></td>
                    <td><span class="red-text" contenteditable="true" id="designerAddress">_______</span></td>
                    <td><span class="red-text" contenteditable="true" id="designerPhone">_______</span></td>
                </tr>`;
            const _supervisorRow = _allRows[2]?.outerHTML || `
                <tr>
                    <td>المهندس المشرف</td>
                    <td><span class="red-text" contenteditable="true" id="supervisorName">_______</span></td>
                    <td><span class="red-text" contenteditable="true" id="supervisorId">_______</span></td>
                    <td><span class="red-text" contenteditable="true" id="supervisorAddress">_______</span></td>
                    <td><span class="red-text" contenteditable="true" id="supervisorPhone">_______</span></td>
                </tr>`;

            // إعادة بناء الـ tbody كاملاً
            _stakeholdersTbody.innerHTML = _ownerRowsHTML + _designerRow + _supervisorRow;

            // تعبئة بيانات المصمم والمشرف بعد إعادة البناء
            setTextById('designerName',      data.designerName);
            setTextById('designerId',        data.designerId);
            setTextById('designerAddress',   data.designerAddress);
            setTextById('designerPhone',     data.designerPhone);
            setTextById('supervisorName',    data.supervisorName);
            setTextById('supervisorId',      data.supervisorId);
            setTextById('supervisorAddress', data.supervisorAddress);
            setTextById('supervisorPhone',   data.supervisorPhone);
        }

        // 5. بيانات وصولات الدفع (أولوية للمسودة)
        setTextById('feeDate',     formatDateForDisplay(nonRefundableFeeDateDraft    || data.nonRefundableFeeDate));
        setTextById('receipt1',    nonRefundableFeeReceiptDraft                      || data.nonRefundableFeeReceipt);
        setTextById('paymentDate', formatDateForDisplay(remainingFeeDateDraft        || data.remainingFeeDate));
        setTextById('receipt2',    remainingFeeReceiptDraft                          || data.remainingFeeReceipt);

        // 6. جدول الرسوم
        if (areaBasedFees.length > 0) {
            populateFeesTable(data);
        }

        applyExemptionUI(data);

    } catch (error) {
        console.error('❌ خطأ في معالجة بيانات الرخصة:', error);
    }
}

/**
 * تطبيق واجهة الإعفاء من الرسوم
 */
function applyExemptionUI(data) {
    const isExempt = data && (data.feeExempt === true || data.feeExempt === "true" || data.feeExempt === 1 || data.feeExempt === "1");
    const exemptReason = data ? (data.feeExemptReason || "").trim() : "";

    const exemptionNotice     = document.getElementById("exemptionNotice");
    const remainingFeeRow     = document.getElementById("remainingFeeRow");
    const exemptReasonRow     = document.getElementById("exemptReasonRow");
    const exemptReasonDisplay = document.getElementById("exemptReasonDisplay");

    console.log("🔍 applyExemptionUI — feeExempt:", data && data.feeExempt, "isExempt:", isExempt);

    if (isExempt) {
        if (remainingFeeRow)     remainingFeeRow.style.display  = "none";
        if (exemptReasonRow)     exemptReasonRow.style.display  = "";
        if (exemptReasonDisplay) exemptReasonDisplay.textContent = exemptReason || "غير محدد";
    } else {
        if (remainingFeeRow) remainingFeeRow.style.display = "";
        if (exemptReasonRow) exemptReasonRow.style.display = "none";
    }
    if (exemptionNotice) exemptionNotice.style.display = "none";
}

function populateFeesTable(data) {
    const tbody = document.getElementById('feesTableBody');
    if (!tbody) return;

    tbody.innerHTML = '';

    let totalDinar = 0;
    let totalFils  = 0;

    const formatSmartViolationNumber = (value) => {
        const numericValue = Number(value);
        if (!Number.isFinite(numericValue)) return '0';
        return Number.isInteger(numericValue)
            ? numericValue.toString()
            : numericValue.toFixed(3);
    };

    // أولاً: المساحات (Elements)
    if (data.elements && Array.isArray(data.elements)) {
        data.elements.forEach(element => {
            const lStatus = String(element.licenseStatus || '').trim().toLowerCase();
            const isLicensed = lStatus === 'licensed' || lStatus === 'مرخص';

            // المرخص مسبقاً: يظهر بالجدول بسعر 0 ولا يُضاف للمجموع
            const price = isLicensed
                ? 0
                : (element.unitPrice || getUnitPrice(data.usageType, element.calcField, element.columnName || element.name, data));
            const unitPriceDisplay = formatUnitPriceDisplay(price);
            const lineTotal = element.value * price;

            const d = Math.floor(lineTotal);
            const f = Math.round((lineTotal - d) * 1000);

            totalDinar += d;
            totalFils  += f;

            const unitPriceDinar = Math.floor(price);
            const unitPriceFils  = Math.round((price - unitPriceDinar) * 1000);

            // بناء وصف البناء: اسم العنصر + الحالة + الترخيص
            const statusText  = element.buildingStatus === 'existing' ? 'قائم'
                              : element.buildingStatus === 'proposed'  ? 'مقترح'
                              : (element.buildingStatus || '');
            const licenseText = element.licenseStatus === 'licensed'    ? 'مرخص'
                              : element.licenseStatus === 'to_license'   ? 'للترخيص'
                              : (element.licenseStatus || '');
            const statusSuffix = [statusText, licenseText].filter(Boolean).join(' ');
            const elementDisplayName = statusSuffix
                ? `${element.name} ${statusSuffix}`
                : element.name;

            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${elementDisplayName}</td>
                <td>${element.value}</td>
                <td>${element.unit}</td>
                <td>${unitPriceFils.toString().padStart(3, '0')}</td>
                <td>${unitPriceDinar}</td>
                <td>${f.toString().padStart(3, '0')}</td>
                <td>${d}</td>
            `;
            tbody.appendChild(row);
        });
    }

    // ثانياً: الرسوم الثابتة
    if (data.fixedFeeServices && Array.isArray(data.fixedFeeServices)) {
        data.fixedFeeServices.forEach(fee => {
            const val = parseFloat(fee.value) || 0;
            const d   = Math.floor(val);
            const f   = Math.round((val - d) * 1000);

            totalDinar += d;
            totalFils  += f;

            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${fee.name}</td>
                <td>1</td>
                <td>مقطوع</td>
                <td>000</td>
                <td>${val}</td>
                <td>${f.toString().padStart(3, '0')}</td>
                <td>${d}</td>
            `;
            tbody.appendChild(row);
        });
    }

    // ثالثاً: رسوم التجاوزات
    let violationsList = [];
    if (data.calculations && data.calculations.violations) {
        if (Array.isArray(data.calculations.violations)) {
            violationsList = data.calculations.violations;
        } else if (data.calculations.violations["الورقة1"]) {
            violationsList = Object.values(data.calculations.violations["الورقة1"]);
        }
    }

    if (violationsList.length > 0) {
        violationsList.forEach(violation => {
            const val = parseFloat(violation.value) || 0;
            if (val === 0) return;

            const violationPrice = parseFloat(violation.price);
            const violationPriceDisplay = Number.isFinite(violationPrice)
                ? formatSmartViolationNumber(violationPrice)
                : formatSmartViolationNumber(val);

            const d = Math.floor(val);
            const f = Math.round((val - d) * 1000);

            totalDinar += d;
            totalFils  += f;

            const violationUnit = isParkingViolation(violation.name) ? 'عدد' : 'م²';

            const row = document.createElement('tr');
            row.style.backgroundColor = "#fff4f4";
            row.innerHTML = `
                <td>${violation.name || 'رسوم تجاوز'}</td>
                <td>${formatSmartViolationNumber(violation.qty)}</td>
                <td>${violationUnit}</td>
                <td>000</td>
                <td>${formatSmartViolationNumber(violationPriceDisplay)}</td>
                <td>${f.toString().padStart(3, '0')}</td>
                <td>${d}</td>
            `;
            tbody.appendChild(row);
        });
    }

    // رابعاً: رسوم بدل قائم
    const replacementFees = parseFloat(data.calculations?.fees?.replacementFees) || 0;
    if (replacementFees > 0) {
        const d = Math.floor(replacementFees);
        const f = Math.round((replacementFees - d) * 1000);

        totalDinar += d;
        totalFils  += f;

        const replacementFeesDinar = Math.floor(replacementFees);
        const replacementFeesFils  = Math.round((replacementFees - replacementFeesDinar) * 1000);

        const row = document.createElement('tr');
        row.style.backgroundColor = "#f0f9ff";
        row.innerHTML = `
            <td>رسوم بدل قائم</td>
            <td>-</td>
            <td>-</td>
            <td>${replacementFeesFils.toString().padStart(3, '0')}</td>
            <td>${replacementFeesDinar}</td>
            <td>${f.toString().padStart(3, '0')}</td>
            <td>${d}</td>
        `;
        tbody.appendChild(row);
    }

    // خامساً: رسوم أخرى (otherFees) — موقف سيارات، تسهيلات، تجديد رخصة، يدوية...
    // نتجنب تكرار رسوم بدل قائم لأنها تُعرض أعلاه
    const AUTO_SKIP_IDS = new Set(['replacement_auto']);
    // نبني قائمة بأسماء الرسوم المضافة في fixedFeeServices لتجنب التكرار
    const alreadyInFixed = new Set(
        (data.fixedFeeServices || []).map(f => String(f.name || '').trim()).filter(Boolean)
    );
    if (data.otherFees && Array.isArray(data.otherFees)) {
        data.otherFees.forEach(fee => {
            if (AUTO_SKIP_IDS.has(fee.id)) return;
            // تجنب التكرار مع fixedFeeServices
            const feeName = String(fee.description || fee.feeName || fee.name || '').trim();
            if (feeName && alreadyInFixed.has(feeName)) return;
            const val = parseFloat(fee.total ?? fee.price ?? 0) || 0;
            if (val === 0) return;

            const d = Math.floor(val);
            const f = Math.round((val - d) * 1000);
            totalDinar += d;
            totalFils  += f;

            const unitPriceDinar = Math.floor(parseFloat(fee.price) || val);
            const unitPriceFils  = Math.round(((parseFloat(fee.price) || val) - unitPriceDinar) * 1000);

            const row = document.createElement('tr');
            row.style.backgroundColor = '#f5f8f0';
            row.innerHTML = `
                <td>${fee.description || fee.feeName || fee.name || 'رسوم أخرى'}</td>
                <td>${fee.qty ?? 1}</td>
                <td>${fee.unit || 'مقطوع'}</td>
                <td>${unitPriceFils.toString().padStart(3, '0')}</td>
                <td>${unitPriceDinar}</td>
                <td>${f.toString().padStart(3, '0')}</td>
                <td>${d}</td>
            `;
            tbody.appendChild(row);
        });
    }

    // رسوم التسهيلات وتغيير الاسم والتجديد — إن لم تكن في otherFees نقرأها من calculations.fees
    const feesCalc = data.calculations?.fees || {};
    [
        { id: 'facilities_auto',   key: 'facilitiesFees',   label: 'رسوم بدل التسهيلات (10%)' },
        { id: 'namechange_auto',   key: 'nameChangeFees',   label: 'رسوم تغيير الاسم' },
        { id: 'renewal1year_auto', key: 'renewal1YearFees', label: 'رسوم تجديد رخصة (عدم الشروع)' },
        { id: 'renewal3year_auto', key: 'renewal3YearFees', label: 'رسوم تجديد رخصة (عدم الإتمام)' },
    ].forEach(({ id, key, label }) => {
        // إذا كانت موجودة في otherFees فقد أُضيفت أعلاه — تخطَّ
        if (data.otherFees && Array.isArray(data.otherFees) && data.otherFees.some(f => f.id === id)) return;
        const val = parseFloat(feesCalc[key]) || 0;
        if (val <= 0) return;

        const d = Math.floor(val);
        const f = Math.round((val - d) * 1000);
        totalDinar += d;
        totalFils  += f;

        const row = document.createElement('tr');
        row.style.backgroundColor = '#f5f8f0';
        row.innerHTML = `
            <td>${label}</td>
            <td>1</td>
            <td>مقطوع</td>
            <td>${f.toString().padStart(3, '0')}</td>
            <td>${d}</td>
            <td>${f.toString().padStart(3, '0')}</td>
            <td>${d}</td>
        `;
        tbody.appendChild(row);
    });

    if (totalFils >= 1000) {
        totalDinar += Math.floor(totalFils / 1000);
        totalFils   = totalFils % 1000;
    }

    const totalRow = document.getElementById('totalRow');
    if (totalRow) totalRow.style.display = '';
    applyExemptionUI(data);

    const feesObj      = data?.calculations?.fees;
    const hasFeesObject = !!feesObj;

    if (hasFeesObject) {
        // نأخذ المجموع الإجمالي مباشرة من الـ index (محسوب بشكل صحيح هناك)
        const grandTotal = parseFloat(feesObj.grandTotal ?? feesObj.total) || 0;
        const finalDinar = Math.floor(grandTotal);
        const finalFils  = Math.round((grandTotal - finalDinar) * 1000);

        if (document.getElementById('totalFils'))  document.getElementById('totalFils').textContent  = finalFils.toString().padStart(3, '0');
        if (document.getElementById('totalDinar')) document.getElementById('totalDinar').textContent = finalDinar.toLocaleString();
    } else {
        if (document.getElementById('totalFils'))  document.getElementById('totalFils').textContent  = totalFils.toString().padStart(3, '0');
        if (document.getElementById('totalDinar')) document.getElementById('totalDinar').textContent = totalDinar.toLocaleString();
    }
}

function getAreaBasedRow(usageType) {
    if (!usageType || !areaBasedFees.length) return null;

    const rawUsage = String(usageType).trim();
    const exactRawMatch = areaBasedFees.find(item => {
        const itemUsage = String(item['نوع الاستعمال'] ?? item['usageType'] ?? '').trim();
        return itemUsage && itemUsage === rawUsage;
    });
    if (exactRawMatch) return exactRawMatch;

    const normalizedUsage = normalizeUsageAlias(usageType);
    const exactMatch = areaBasedFees.find(item => {
        const itemUsage = normalizeUsageAlias(item['نوع الاستعمال'] ?? item['usageType']);
        return itemUsage === normalizedUsage;
    });
    if (exactMatch) return exactMatch;

    return areaBasedFees.find(item => {
        const itemUsage = normalizeUsageAlias(item['نوع الاستعمال'] ?? item['usageType']);
        return itemUsage && (itemUsage.includes(normalizedUsage) || normalizedUsage.includes(itemUsage));
    }) || null;
}

function normalizeUsageAlias(value) {
    const normalized = normalizeUsageType(value);
    if (!normalized) return '';
    const aliasMap = {
        'سكنأ': 'سكني', 'سكنب': 'سكني', 'سكنج': 'سكني', 'سكني': 'سكني',
        'زراعي': 'زراعي', 'أبنيةزراعية': 'زراعي', 'بناءزراعي': 'زراعي',
        'مزارعالثروةالحيوانية': 'زراعي', 'أبنيةلغاياتالمزارعالحيوانية': 'زراعي'
    };
    return aliasMap[normalized] || normalized;
}

function getCommunityRateFromData(data) {
    const classification = data?.classification;
    if (classification === "بلدية أ")                                return 1.0;
    if (classification === "بلدية ب")                                return 0.8;
    if (classification === "بلدية ج" || classification === "مجلس قروي") return 0.65;
    return 1.0;
}

function getUnitPrice(usageType, field, columnNameOverride, data) {
    const row = getAreaBasedRow(usageType);
    if (!row) return 0;
    const columnName = columnNameOverride || facilityTypeMap[field];
    if (!columnName) return 0;
    const baseRate      = parseFloat(row[columnName]) || 0;
    const communityRate = getCommunityRateFromData(data);
    return baseRate * communityRate;
}

function formatUnitPriceDisplay(value) {
    if (!Number.isFinite(value)) return '0';
    return value.toFixed(3).replace(/\.?0+$/, '');
}

function isParkingViolation(violationName) {
    if (!violationName) return false;
    const normalized = String(violationName).toLowerCase();
    return normalized.includes('موقف') || normalized.includes('مواقف') ||
           normalized.includes('parking') || normalized.includes('car');
}

document.addEventListener('DOMContentLoaded', () => {
    enforceReadOnlyLicensePage();
    loadApplicationData();
    loadAreaBasedFees();

    // ── تحديث فوري عند الحفظ من تبويب الإدخال ──
    window.addEventListener('storage', (event) => {
        if (event.key === 'currentApplication' && event.newValue) {
            try {
                // نحدّث sessionStorage المحلية ثم نعيد رسم الصفحة
                sessionStorage.setItem('currentApplication', event.newValue);
                loadApplicationData();
                loadAreaBasedFees();
            } catch (e) {
                console.error('خطأ في التحديث الفوري:', e);
            }
        }
    });
});

function goBackToEdit() {
    try {
        const raw   = sessionStorage.getItem('currentApplication');
        const app   = raw ? JSON.parse(raw) : null;
        const editId = app?.LicenseID || app?.licenseNumber || '';
        if (editId) {
            window.location.href = `index.html?edit=${encodeURIComponent(editId)}`;
            return;
        }
    } catch (error) {
        console.error('تعذر تحديد رقم الرخصة للعودة بوضع التعديل:', error);
    }
    window.location.href = 'index.html';
}

window.goBackToEdit = goBackToEdit;

// ==========================================
// نظام الطباعة — مع تسمية ملف PDF تلقائياً
// ==========================================

function buildLicenseFileName() {
    try {
        const raw        = sessionStorage.getItem("currentApplication");
        const data       = raw ? JSON.parse(raw) : {};
        const licenseNum = (data.licenseNumber || data.LicenseID || "").toString().trim();
        const city       = (data.city || data.community || "").trim();
        const ownerName  = (data.ownerName || "").trim();
        const parts = ["رخصةبناء"];
        if (licenseNum) parts.push(licenseNum);
        if (city)       parts.push(city);
        if (ownerName)  parts.push(ownerName);
        return parts.join("_");
    } catch (e) {
        return "رخصةبناء";
    }
}

function printLicense() {
    const fileName      = buildLicenseFileName();
    const originalTitle = document.title;
    document.title      = fileName;
    window.print();
    setTimeout(() => { document.title = originalTitle; }, 2000);
}