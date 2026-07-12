/**
 * ملف تشغيل صفحة الرخصة (license-app.js)
 * يقرأ نوع البناء والحوض والقسيمة من مدخلات صفحة Index
 * يعرض رسوم المساحات، الرسوم الثابتة، ورسوم التجاوزات
 */

let areaBasedFees = [];
let applicationData = null;

function enforceReadOnlyLicensePage() {
    // تحويل كل العناصر القابلة للتحرير إلى عرض فقط
    document.querySelectorAll('[contenteditable]').forEach(el => {
        el.setAttribute('contenteditable', 'false');
        el.setAttribute('tabindex', '-1');
        el.classList.add('read-only-field');
    });

    // منع أي محاولة إدخال/لصق على عناصر العرض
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

    // يدعم الصيغ: YYYY-MM-DD أو أي قيمة نصية جاهزة
    const isoMatch = String(value).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!isoMatch) {
        return String(value);
    }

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

function loadApplicationData() {
    try {
        const dataString = sessionStorage.getItem('currentApplication');
        const data = dataString ? JSON.parse(dataString) : {};

        // القيم المحفوظة مباشرة من صفحة الإدخال (Index)
        const decisionNoDraft = getLocalDraftValue(LOCAL_DRAFT_KEYS.decisionNo);
        const decisionDateDraft = getLocalDraftValue(LOCAL_DRAFT_KEYS.decisionDate);
        const nonRefundableFeeDateDraft = getLocalDraftValue(LOCAL_DRAFT_KEYS.nonRefundableFeeDate);
        const nonRefundableFeeReceiptDraft = getLocalDraftValue(LOCAL_DRAFT_KEYS.nonRefundableFeeReceipt);
        const remainingFeeDateDraft = getLocalDraftValue(LOCAL_DRAFT_KEYS.remainingFeeDate);
        const remainingFeeReceiptDraft = getLocalDraftValue(LOCAL_DRAFT_KEYS.remainingFeeReceipt);

        if (!dataString) {
            console.warn('لا توجد بيانات طلب محفوظة في sessionStorage - سيتم عرض بيانات المسودة إن وجدت');

            // تعبئة جملة المصادقة + بيانات الوصولات من sessionStorage فور تحميل الصفحة
            setTextById('approvalNumber', decisionNoDraft);
            setTextById('approvalDate', formatDateForDisplay(decisionDateDraft));
            setTextById('feeDate', formatDateForDisplay(nonRefundableFeeDateDraft));
            setTextById('receipt1', nonRefundableFeeReceiptDraft);
            setTextById('paymentDate', formatDateForDisplay(remainingFeeDateDraft));
            setTextById('receipt2', remainingFeeReceiptDraft);
            return;
        }

        applicationData = data;
        console.log("البيانات المستلمة للرخصة:", data);

        // 1. تعبئة رقم الرخصة / رقم الترخيص الداخلي
        const licenseNum = document.getElementById('licenseNum');
        if (licenseNum) {
            licenseNum.textContent = data.licenseNumber || '00000';
        }
        const licenseIdEl = document.getElementById('licenseId');
        if (licenseIdEl) {
            licenseIdEl.textContent = data.licenseNumber || data.LicenseID || '00000';
        }

        // رقم الرخصة الورقية (يظهر بين قوسين أسفل رقم النظام)
        const paperNum = data.paperLicenseNumber || data.PaperLicenseNumber || data.paper_license_number || '';
        const paperWrap = document.getElementById('paperLicenseNumWrap');
        const paperSpan = document.getElementById('paperLicenseNum');
        if (paperWrap && paperSpan && paperNum) {
            paperSpan.textContent = paperNum;
            paperWrap.style.display = '';
        }

        // 2. تعبئة معلومات الطباعة + الحوض والقسيمة والاستعمال
        // ملاحظة: القالب يستخدم id="issueDate" بينما شاشة الإدخال تستخدم المفتاح licenseIssueDate
        setTextById('fileNumber', data.fileNumber);
        setTextById('issueDate', formatDateForDisplay(data.licenseIssueDate));
        setTextById('sessionNumber', data.sessionNumber);
        setTextById('sessionDate', formatDateForDisplay(data.sessionDate));
        setTextById('feeDate', formatDateForDisplay(data.nonRefundableFeeDate));
        setTextById('receipt1', data.nonRefundableFeeReceipt);
        setTextById('paymentDate', formatDateForDisplay(data.remainingFeeDate));
        setTextById('receipt2', data.remainingFeeReceipt);
        setTextById('basin', data.basinNumber);
        setTextById('parcel', data.parcelNumber);
        setTextById('usage', data.usageType);
        setTextById('approvalNumber', decisionNoDraft || data.approvalNumber);
        setTextById('approvalDate', formatDateForDisplay(decisionDateDraft || data.approvalDate));
        if (document.getElementById('licenseAllowedText')) {
            document.getElementById('licenseAllowedText').textContent = data.licenseAllowedText || '_______';
        }
        if (document.getElementById('specialConditionsText')) {
            document.getElementById('specialConditionsText').textContent = data.specialConditionsText || '_______';
        }
        setTextById('governorate', data.governorate);
        setTextById('city', data.city || data.community);
        setTextById('district', data.district);
        setTextById('street', data.street);

        // 3. منطق نوع البناء
        const infoTableBody = document.querySelector('.info-table tbody tr');
        if (infoTableBody) {
            const typeCell = infoTableBody.cells[6]; 
            
            const isNewBuilding = data.procedureType === 'ترخيص بناء جديد';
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

        // عرض أصحاب الرخصة (يدعم أكثر من مالك)
        if (data.owners && Array.isArray(data.owners) && data.owners.length > 0) {
            renderOwnersInLicense(data.owners);
        } else {
            // fallback للبيانات القديمة (مالك واحد)
            renderOwnersInLicense([{
                ownerName:    data.ownerName,
                ownerId:      data.ownerId,
                ownerAddress: data.ownerAddress,
                ownerPhone:   data.ownerPhone,
            }]);
        }
        if (document.getElementById('designerName')) {
            document.getElementById('designerName').textContent = data.designerName || '_______';
        }
        if (document.getElementById('designerId')) {
            document.getElementById('designerId').textContent = data.designerId || '_______';
        }
        if (document.getElementById('designerAddress')) {
            document.getElementById('designerAddress').textContent = data.designerAddress || '_______';
        }
        if (document.getElementById('designerPhone')) {
            document.getElementById('designerPhone').textContent = data.designerPhone || '_______';
        }
        if (document.getElementById('supervisorName')) {
            document.getElementById('supervisorName').textContent = data.supervisorName || '_______';
        }
        if (document.getElementById('supervisorId')) {
            document.getElementById('supervisorId').textContent = data.supervisorId || '_______';
        }
        if (document.getElementById('supervisorAddress')) {
            document.getElementById('supervisorAddress').textContent = data.supervisorAddress || '_______';
        }
        if (document.getElementById('supervisorPhone')) {
            document.getElementById('supervisorPhone').textContent = data.supervisorPhone || '_______';
        }

        // 4. تعبئة جدول الرسوم والمجاميع
        // أولوية عرض بيانات الوصولات للمسودة المحفوظة فورياً من صفحة Index
        setTextById('feeDate', formatDateForDisplay(nonRefundableFeeDateDraft || data.nonRefundableFeeDate));
        setTextById('receipt1', nonRefundableFeeReceiptDraft || data.nonRefundableFeeReceipt);
        setTextById('paymentDate', formatDateForDisplay(remainingFeeDateDraft || data.remainingFeeDate));
        setTextById('receipt2', remainingFeeReceiptDraft || data.remainingFeeReceipt);

        if (areaBasedFees.length > 0) {
            populateFeesTable(data);
        }
        
    } catch (error) {
        console.error('❌ خطأ في معالجة بيانات الرخصة:', error);
    }
}

function populateFeesTable(data) {
    const tbody = document.getElementById('feesTableBody');
    if (!tbody) return;
    
    tbody.innerHTML = ''; 
    
    let totalDinar = 0;
    let totalFils = 0;

    const formatSmartViolationNumber = (value) => {
        const numericValue = Number(value);
        if (!Number.isFinite(numericValue)) return '0';

        return Number.isInteger(numericValue)
            ? numericValue.toString()
            : numericValue.toFixed(3);
    };
    
    // أولاً: إضافة المساحات (Elements)
    if (data.elements && Array.isArray(data.elements)) {
        data.elements.forEach(element => {
            const price = element.unitPrice || getUnitPrice(data.usageType, element.calcField, element.columnName || element.name, data);
            const unitPriceDisplay = formatUnitPriceDisplay(price);
            const lineTotal = element.value * price;
            
            const d = Math.floor(lineTotal);
            const f = Math.round((lineTotal - d) * 1000);
            
            totalDinar += d;
            totalFils += f;
            
            const unitPriceDinar = Math.floor(price);
            const unitPriceFils = Math.round((price - unitPriceDinar) * 1000);
            
            // تحويل قيم الحالة والترخيص إلى نص عربي
            const statusText = element.buildingStatus === 'existing' ? 'قائم' :
                               element.buildingStatus === 'proposed' ? 'مقترح' : '';
            const licenseText = element.licenseStatus === 'licensed' ? 'مرخص' :
                                element.licenseStatus === 'to_license' ? 'للترخيص' : '';

            // بناء وصف البناء: الاسم + الحالة + الترخيص
            const statusPart = statusText ? ` - ${statusText}` : '';
            const licensePart = licenseText ? ` - ${licenseText}` : '';
            const fullDescription = `${element.name}${statusPart}${licensePart}`;

            const row = document.createElement('tr');
            row.innerHTML = `
                <td>${fullDescription}</td>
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

    // ثانياً: إضافة الرسوم الثابتة
    if (data.fixedFeeServices && Array.isArray(data.fixedFeeServices)) {
        data.fixedFeeServices.forEach(fee => {
            const val = parseFloat(fee.value) || 0;
            const d = Math.floor(val);
            const f = Math.round((val - d) * 1000);
            
            totalDinar += d;
            totalFils += f;
            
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

    // ثالثاً: إضافة رسوم التجاوزات (Violations)
    // ملاحظة: تم إضافة فحص لهيكل "الورقة1" لضمان قراءة البيانات القادمة من Firebase
    let violationsList = [];
    if (data.calculations && data.calculations.violations) {
        if (Array.isArray(data.calculations.violations)) {
            violationsList = data.calculations.violations;
        } else if (data.calculations.violations["الورقة1"]) {
            // تحويل Map التجاوزات إلى مصفوفة إذا كان قادماً من Firebase بهذا الشكل
            violationsList = Object.values(data.calculations.violations["الورقة1"]);
        }
    }

    if (violationsList.length > 0) {
        violationsList.forEach(violation => {
            // نأخذ القيمة إما من الحقل value أو من اسم الحقل مباشرة إذا كان السعر هو القيمة
            const val = parseFloat(violation.value) || 0;
            if (val === 0) return; // تخطي إذا لم تكن هناك قيمة

            const violationPrice = parseFloat(violation.price);
            const violationPriceDisplay = Number.isFinite(violationPrice)
                ? formatSmartViolationNumber(violationPrice)
                : formatSmartViolationNumber(val);

            const d = Math.floor(val);
            const f = Math.round((val - d) * 1000);
            
            totalDinar += d;
            totalFils += f;
            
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

    // رابعاً: إضافة رسوم بدل قائم (Replacement Fees)
    // يتم سحب القيمة من حقل "بدل قائم" في الحسابات
    const replacementFees = parseFloat(data.calculations?.fees?.replacementFees) || 0;
    if (replacementFees > 0) {
        const d = Math.floor(replacementFees);
        const f = Math.round((replacementFees - d) * 1000);
        
        totalDinar += d;
        totalFils += f;
        
        const replacementFeesDinar = Math.floor(replacementFees);
        const replacementFeesFils = Math.round((replacementFees - replacementFeesDinar) * 1000);
        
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

    // معالجة الفائض من الفلسات
    if (totalFils >= 1000) {
        totalDinar += Math.floor(totalFils / 1000);
        totalFils = totalFils % 1000;
    }
    
    // استخدام المجموع النهائي من الحسابات مع ضمان تضمين رسوم التجاوزات
    const feesObj = data?.calculations?.fees;
    const hasFeesObject = !!feesObj;

    if (hasFeesObject) {
        const fixedFees = parseFloat(feesObj.fixedFees) || 0;
        const areaFees = parseFloat(feesObj.areaFees) || 0;
        const violationFeesFromFees = parseFloat(feesObj.violationFees) || 0;
        const violationFeesFromRows = violationsList.reduce((sum, v) => sum + (parseFloat(v?.value) || 0), 0);
        const violationFees = Math.max(violationFeesFromFees, violationFeesFromRows);

        const recomputedTotal = fixedFees + areaFees + violationFees;
        let finalTotal = parseFloat(feesObj.total);

        // في حال المجموع المحفوظ لا يتضمن رسوم التجاوزات، نعتمد المجموع المعاد حسابه
        if (!Number.isFinite(finalTotal) || Math.abs(finalTotal - recomputedTotal) > 0.001) {
            finalTotal = recomputedTotal;
        }

        const finalDinar = Math.floor(finalTotal);
        const finalFils = Math.round((finalTotal - finalDinar) * 1000);

        if (document.getElementById('totalFils')) {
            document.getElementById('totalFils').textContent = finalFils.toString().padStart(3, '0');
        }
        if (document.getElementById('totalDinar')) {
            document.getElementById('totalDinar').textContent = finalDinar.toLocaleString();
        }
    } else {
        // إذا لم تكن هناك حسابات مسبقة، استخدام الحساب التقليدي
        if (document.getElementById('totalFils')) {
            document.getElementById('totalFils').textContent = totalFils.toString().padStart(3, '0');
        }
        if (document.getElementById('totalDinar')) {
            document.getElementById('totalDinar').textContent = totalDinar.toLocaleString();
        }
    }
}

function getAreaBasedRow(usageType) {
    if (!usageType || !areaBasedFees.length) {
        return null;
    }

    // مطابقة حرفية أولاً لضمان قراءة رسوم نوع الاستعمال المحدد نفسه
    const rawUsage = String(usageType).trim();
    const exactRawMatch = areaBasedFees.find(item => {
        const itemUsage = String(item['نوع الاستعمال'] ?? item['usageType'] ?? '').trim();
        return itemUsage && itemUsage === rawUsage;
    });

    if (exactRawMatch) {
        return exactRawMatch;
    }

    const normalizedUsage = normalizeUsageAlias(usageType);
    const exactMatch = areaBasedFees.find(item => {
        const itemUsage = normalizeUsageAlias(item['نوع الاستعمال'] ?? item['usageType']);
        return itemUsage === normalizedUsage;
    });

    if (exactMatch) {
        return exactMatch;
    }

    return areaBasedFees.find(item => {
        const itemUsage = normalizeUsageAlias(item['نوع الاستعمال'] ?? item['usageType']);
        return itemUsage && (itemUsage.includes(normalizedUsage) || normalizedUsage.includes(itemUsage));
    }) || null;
}

function normalizeUsageAlias(value) {
    const normalized = normalizeUsageType(value);
    if (!normalized) return '';

    const aliasMap = {
        'سكنأ': 'سكني',
        'سكنب': 'سكني',
        'سكنج': 'سكني',
        'سكني': 'سكني'
    };

    return aliasMap[normalized] || normalized;
}

function getCommunityRateFromData(data) {
    const classification = data?.classification;

    if (classification === "بلدية أ") {
        return 1.0;
    } else if (classification === "بلدية ب") {
        return 0.8;
    } else if (classification === "بلدية ج" || classification === "مجلس قروي") {
        return 0.65;
    }

    return 1.0;
}

function getUnitPrice(usageType, field, columnNameOverride, data) {
    const row = getAreaBasedRow(usageType);
    if (!row) {
        return 0;
    }

    const columnName = columnNameOverride || facilityTypeMap[field];
    if (!columnName) {
        return 0;
    }

    const baseRate = parseFloat(row[columnName]) || 0;
    const communityRate = getCommunityRateFromData(data);
    return baseRate * communityRate;
}

function formatUnitPriceDisplay(value) {
    if (!Number.isFinite(value)) {
        return '0';
    }

    return value.toFixed(3).replace(/\.?0+$/, '');
}

function isParkingViolation(violationName) {
    if (!violationName) return false;
    
    const normalized = String(violationName).toLowerCase();
    return normalized.includes('موقف') || 
           normalized.includes('مواقف') || 
           normalized.includes('parking') ||
           normalized.includes('car');
}

// ── عرض أصحاب الرخصة في جدول أصحاب العلاقة ──
function renderOwnersInLicense(owners) {
    const tbody = document.querySelector('.stakeholders-table tbody');
    if (!tbody) return;

    // حذف صفوف الملاك الحاليين فقط (الصف الذي يحتوي "صاحب الرخصة")
    Array.from(tbody.querySelectorAll('tr')).forEach(row => {
        const firstCell = row.cells[0]?.textContent?.trim() || '';
        if (firstCell.startsWith('صاحب الرخصة')) {
            row.remove();
        }
    });

    if (!owners || owners.length === 0) {
        const emptyRow = document.createElement('tr');
        emptyRow.innerHTML = `
            <td>صاحب الرخصة</td>
            <td><span class="red-text" id="ownerName">_______</span></td>
            <td><span class="red-text" id="ownerId">_______</span></td>
            <td><span class="red-text" id="ownerAddress">_______</span></td>
            <td><span class="red-text" id="ownerPhone">_______</span></td>
        `;
        tbody.insertAdjacentElement('afterbegin', emptyRow);
        return;
    }

    // إضافة صف لكل مالك — بترتيب عكسي حتى يظهر الأول في الأعلى
    [...owners].reverse().forEach((owner, revIdx) => {
        const realIdx = owners.length - 1 - revIdx;
        const label = owners.length > 1
            ? `صاحب الرخصة (${realIdx + 1})`
            : 'صاحب الرخصة';

        const row = document.createElement('tr');
        row.innerHTML = `
            <td>${label}</td>
            <td><span class="red-text">${owner.ownerName    || '_______'}</span></td>
            <td><span class="red-text">${owner.ownerId      || '_______'}</span></td>
            <td><span class="red-text">${owner.ownerAddress || '_______'}</span></td>
            <td><span class="red-text">${owner.ownerPhone   || '_______'}</span></td>
        `;
        tbody.insertAdjacentElement('afterbegin', row);
    });
}

document.addEventListener('DOMContentLoaded', () => {
    enforceReadOnlyLicensePage();
    loadApplicationData();
    loadAreaBasedFees();
});

function goBackToEdit() {
    try {
        const raw = sessionStorage.getItem('currentApplication');
        const app = raw ? JSON.parse(raw) : null;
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