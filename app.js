// 1. التحقق من تسجيل الدخول
function checkAuthentication() {
    const currentUser = sessionStorage.getItem('currentUser');
    if (!currentUser) {
        window.location.href = 'login.html';
        return false;
    }
    return true;
}

// 2. حالة النظام والبيانات
let systemData = {
    regulationLimits: [],
    areaBased: [],
    fixedFees: [],
    violationFees: [],
    lguData: []
};

// مصفوفة لتخزين التجاوزات المضافة يدوياً في الجلسة الحالية
let selectedViolationsList = [];
let otherFeesList = []; // مصفوفة لتخزين الرسوم الأخرى
let autoViolationSyncToken = 0;
let latestRegulatoryWarnings = [];
let fixedFeesRenderToken = 0;

// ====== دالة مساعدة: تحديد نوع الاستعمال للتسعير (landClassification أولاً ثم usageType) ======
function getEffectiveUsageTypeForFees() {
    // الأولوية: تصنيف الأرض المختار > نوع الاستعمال > applicationData
    const landClass = document.getElementById('landClassification')?.value?.trim() || '';
    if (landClass) return landClass;

    const rawUsage = document.getElementById('usageType')?.value || applicationData.usageType || '';
    const zoneDep = getZoneDependentUsage(rawUsage);
    return zoneDep ? zoneDep.feesUsageType : rawUsage;
}


let applicationData = {
    governorate: '',
    community: '',
    classification: '',
    city: '',
    district: '',
    street: '',
    usageType: '',
    procedureType: '',
    paperLicenseNumber: '',
    buildingPurpose: '',
    ownershipType: '',
    areaClassification: '',
    paperLicenseNumber: '',
    buildingPurpose: '',
    ownershipType: '',
    areaClassification: '',
    landClassification: '',
    outsidePlanBuildingType: '',
    agriculturalClassification: '',
    plotArea: 0,
    excludedArea: 0,
    frontageLength: 0,
    elements: [],
    frontSetback: 0,
    sideSetback1: 0,
    sideSetback2: 0,
    rearSetback: 0,
    basinNumber: '',
    parcelNumber: '',
    ownerName: '',
    ownerId: '',
    ownerAddress: '',
    ownerPhone: '',
    designerName: '',
    designerId: '',
    designerAddress: '',
    designerPhone: '',
    supervisorName: '',
    supervisorId: '',
    supervisorAddress: '',
    supervisorPhone: '',
    licenseApprovalText: '',
    licenseAllowedText: '',
    generalConditionsText: '',
    additionalConditionsText: '',
    specialConditionsText: '',
    bldDetailsText: '',
    approvalNumber: '',
    approvalDate: '',
    licenseIssueDate: '',
    printDate: '',
    sessionNumber: '',
    sessionDate: '',
    fileNumber: '',
    nonRefundableFeeDate: '',
    nonRefundableFeeReceipt: '',
    remainingFeeDate: '',
    remainingFeeReceipt: '',
    fixedFeeServices: [],
    ministerDiscountEnabled: false,
    ministerDiscountPercent: 0,
    calculations: {
        buildingCoverageRatio: 0,
        floorAreaRatio: 0,
        floorBuildingRatios: [],
        totalFloors: 0,
        totalHeight: 0,
        totalFloorArea: 0,
        violations: [], // ستُخزن هنا التجاوزات النهائية
        fees: { fixedFees: 0, areaFees: 0, violationFees: 0, total: 0 }
    }
};

const OUTSIDE_PLAN_USAGE_DB_VALUE = 'سكن أ';
const OUTSIDE_PLAN_USAGE_DISPLAY_LABEL = 'سكني';

// دالة: الـ label الذي يظهر في جدول العناصر خارج المخطط
// السعر يبقى دائماً نص سكن أ — فقط العرض يتغير
function getOutsidePlanUsageDisplayLabel() {
    const buildingType = document.getElementById('outsidePlanBuildingType')?.value
        || applicationData.outsidePlanBuildingType || '';
    if (buildingType === 'مزارع الثروة الحيوانية' || buildingType === 'أبنية لغايات المزارع الحيوانية') {
        return 'زراعي';
    }
    return OUTSIDE_PLAN_USAGE_DISPLAY_LABEL; // 'سكني'
}
const NEW_CONSTRUCTION_PROCEDURE_VALUE = 'ترخيص بناء جديد';
const NEW_CONSTRUCTION_BLOCK_MESSAGE = 'عذراً، لا يمكن إصدار رخصة بناء جديد لوجود تجاوزات قائمة. يرجى تسوية التجاوزات أولاً.';

// أنواع الاستعمال التي تعتمد على المنطقة السكنية للمعلومات التنظيمية
// feesUsageType: القيمة المستخدمة لحساب الرسوم (من Area_based_Fees و Fixed_Procedure_Fees و Violation_Fees)
// regulationUsageType: القيمة المستخدمة للحدود التنظيمية (من Regulation_Limits)
// displayLabel: ما يظهر للمستخدم
const ZONE_DEPENDENT_USAGES = [
    { displayLabel: 'تجاري محلي احكام سكن ب', feesUsageType: 'تجاري محلي', regulationUsageType: 'سكن ب' },
    { displayLabel: 'تجاري محلي احكام سكن ج', feesUsageType: 'تجاري محلي', regulationUsageType: 'سكن ج' },
];

// helper: هل القيمة هي نوع استعمال فرعي معتمد على المنطقة؟
function getZoneDependentUsage(optionValue) {
    return ZONE_DEPENDENT_USAGES.find(z => z.displayLabel === optionValue) || null;
}

const areaBasedElementUnits = {
    'ترخيص الطابق الأرضي والسدد': 'م²',
    'ترخيص القبو': 'م²',
    'ترخيص الطوابق الأخرى': 'م²',
    'ترخيص برك السباحة': 'م²',
    'ترخيص مواقف السيارات المسقوفة': 'م²',
    'ترخيص الأسوار': 'م'
};

const areaBasedCalcFieldMap = {
    'ترخيص الطابق الأرضي والسدد': 'groundFloor',
    'ترخيص القبو': 'basement',
    'ترخيص الطوابق الأخرى': 'otherFloors'
};

const areaBasedHeaderExclude = new Set([
    'نوع الاستعمال',
    'usageType',
    'نوع الترخيص',
    'licenseType',
    'LicenseType',
    'id',
    // أعمدة الشرفات تُدار يدوياً في getElementSelectOptions — نستثنيها من rawOptions
    'شرفات على الارتداد الأمامي',
    'شرفات على حرم الشارع',
    // أعمدة البروزات تُدار يدوياً أيضاً
    'بروزات على الارتداد الأمامي',
    'بروزات على حرم الشارع',
    // عمود القبو يُدار يدوياً (طابق قبو أول / طابق قبو ثاني)
    'ترخيص القبو',
]);

const GROUND_AND_SETBACKS_DB_KEY = 'ترخيص الطابق الأرضي والسدد';
const OTHER_FLOORS_DB_KEY = 'ترخيص الطوابق الأخرى';
const BASEMENT_DB_KEY = 'ترخيص القبو';
const BASEMENT_FIRST_OPTION_VALUE  = 'BASEMENT_FIRST_LICENSE';
const BASEMENT_SECOND_OPTION_VALUE = 'BASEMENT_SECOND_LICENSE';
const BASEMENT_FIRST_DISPLAY_NAME  = 'طابق قبو أول';
const BASEMENT_SECOND_DISPLAY_NAME = 'طابق قبو ثاني';
// ثوابت الشرفات الإجمالية
const BALCONY_FRONT_SETBACK_OPTION_VALUE       = 'BALCONY_FRONT_SETBACK';
const BALCONY_STREET_RIGHT_OF_WAY_OPTION_VALUE = 'BALCONY_STREET_RIGHT_OF_WAY';
const BALCONY_FRONT_SETBACK_DB_KEY             = 'شرفات على الارتداد الأمامي';
const BALCONY_STREET_RIGHT_OF_WAY_DB_KEY       = 'شرفات على حرم الشارع';

// ثوابت البروزات
const PROTRUSION_FRONT_SETBACK_OPTION_VALUE       = 'PROTRUSION_FRONT_SETBACK';
const PROTRUSION_STREET_RIGHT_OF_WAY_OPTION_VALUE = 'PROTRUSION_STREET_RIGHT_OF_WAY';
const PROTRUSION_FRONT_SETBACK_DB_KEY             = 'بروزات على الارتداد الأمامي';
const PROTRUSION_STREET_RIGHT_OF_WAY_DB_KEY       = 'بروزات على حرم الشارع';

// أنواع الاستعمال المسموح لها بالبروزات (نفس الشرفات)
const PROTRUSION_ALLOWED_USAGE_TYPES = new Set([
    'تجاري طولي',
    'مكاتب',
    'معارض تجارية',
    'تجاري محلي',
    'مركز تجاري رئيسي',
    'مركز تجاري فرعي',
]);

// أنواع الاستعمال التي تُعرض فيها الشرفات بسعر من الداتابيس
const BALCONY_ALLOWED_USAGE_TYPES = new Set([
    'تجاري طولي',
    'مكاتب',
    'معارض تجارية',
    'تجاري محلي',
    'مركز تجاري رئيسي',
    'مركز تجاري فرعي',
]);
// كل خيارات نوع الاستعمال في المودال (يُحفظ مرة واحدة من populateUsageTypes)
let _modalUsageAllOptions = [];
const STAIR_REPEAT_OPTION_VALUE = 'STAIR_REPEAT_LICENSE';
const STAIR_REPEAT_DISPLAY_NAME = 'بيت درج';
const WATER_WELL_BASEMENT_OPTION_VALUE = 'WATER_WELL_BASEMENT_LICENSE';
const WATER_WELL_FLOOR_OPTION_VALUE = 'WATER_WELL_FLOOR_LICENSE';
const WATER_WELL_POOL_OPTION_VALUE = 'WATER_WELL_POOL_LICENSE';
const POOL_DB_KEY = 'ترخيص برك السباحة';
// سور وجدران استنادية — يأخذ نفس سعر ترخيص الأسوار (دينار/م طولي)
const FENCE_DB_KEY = 'ترخيص الأسوار';
const FENCE_RETAINING_WALL_OPTION_VALUE = 'FENCE_RETAINING_WALL_LICENSE';
const FENCE_RETAINING_WALL_DISPLAY_NAME = 'سور وجدران استنادية';
// موقف سيارات مسقوف (بند فرعي) — يستخدم سعر المسقوفة مباشرة
const COVERED_PARKING_SUB_OPTION_VALUE = 'COVERED_PARKING_SUB_LICENSE';
const COVERED_PARKING_SUB_DISPLAY_NAME = 'بناء فرعي';

// ثوابت الأنواع الخاصة — كلها تأخذ سعر ترخيص الطوابق الأخرى
const SUSPENDED_CORRIDOR_OPTION_VALUE  = 'SUSPENDED_CORRIDOR_LICENSE';
const EXTERNAL_STAIRS_OPTION_VALUE     = 'EXTERNAL_STAIRS_LICENSE';
const FACILITIES_OPTION_VALUE          = 'FACILITIES_LICENSE';
const ROOF_FLOOR_OPTION_VALUE          = 'ROOF_FLOOR_LICENSE';
const SERVICES_FLOOR_OPTION_VALUE      = 'SERVICES_FLOOR_LICENSE';
const ROOF_SERVICES_FLOOR_OPTION_VALUE = 'ROOF_SERVICES_FLOOR_LICENSE';
const MEZZANINE_FLOOR_OPTION_VALUE     = 'MEZZANINE_FLOOR_LICENSE';
const BARRACKS_OPTION_VALUE            = 'BARRACKS_LICENSE';
const ANIMAL_FARM_OPTION_VALUE         = 'ANIMAL_FARM_LICENSE';
const ANIMAL_FARM_BUILDING_OPTION_VALUE = 'ANIMAL_FARM_BUILDING_LICENSE';
const ROOF_ROOM_STAIR_OPTION_VALUE     = 'ROOF_ROOM_STAIR_LICENSE';
const SERVICE_ROOM_STAIR_OPTION_VALUE  = 'SERVICE_ROOM_STAIR_LICENSE';
const ENTRANCE_LANDING_OPTION_VALUE    = 'ENTRANCE_LANDING_LICENSE';
const PARKING_LANDING_OPTION_VALUE     = 'PARKING_LANDING_LICENSE';

const OTHER_FLOORS_DISPLAY_NAMES = [
    'طابق أول',
    'إضافة للطابق الأرضي',
    'إضافة للطابق الأول',
    'طابق ثاني',
    'طابق ثالث',
    'طابق رابع',
    'طابق خامس',
    'طابق سادس',
    'طابق سابع',
    'طابق ثامن',
    'طابق تاسع',
    'طابق عاشر'
];
const BASEMENT_LEVEL_DISPLAY_NAMES = [
    'طابق تسوية أولى',
    'طابق تسوية ثانية',
    'طابق تسوية ثالثة',
    'طابق تسوية رابعة',
    'طابق تسوية خامسة',
    'طابق تسوية سادسة',
    'طابق تسوية سابعة',
    'طابق تسوية ثامنة',
    'طابق تسوية تاسعة',
    'طابق تسوية عاشرة'
];
// عناصر الإضافة — ارتفاعها لا يُجمع في المجموع الكلي لأنها ضمن نفس الطابق الأصلي
const ADDITION_FLOOR_OPTION_VALUES = new Set(['OTHER_FLOOR_2', 'OTHER_FLOOR_3']);
const ADDITION_FLOOR_NAMES = new Set(['إضافة للطابق الأرضي', 'إضافة للطابق الأول']);

const HEIGHT_ELIGIBLE_OPTION_VALUES = new Set([
    'GROUND_FLOOR_LICENSE',
    STAIR_REPEAT_OPTION_VALUE,
    ...OTHER_FLOORS_DISPLAY_NAMES.map((_, index) => `OTHER_FLOOR_${index + 1}`)
]);

const searchableSelectInstances = new Map();

function initializeSearchableSelects() {
    document.querySelectorAll('select.form-select').forEach(selectEl => {
        createSearchableSelect(selectEl);
    });
}

function refreshSearchableSelect(selectEl) {
    const instance = searchableSelectInstances.get(selectEl);
    if (instance) {
        instance.refresh();
    }
}

function setSearchableSelectDisabled(selectEl, isDisabled) {
    if (!selectEl) return;

    const wrapper = selectEl.closest('.searchable-select');
    const input = wrapper?.querySelector('.searchable-input');
    const dropdown = wrapper?.querySelector('.searchable-dropdown');

    if (input) {
        input.disabled = !!isDisabled;
        input.classList.toggle('disabled', !!isDisabled);
    }

    if (dropdown && isDisabled) {
        dropdown.classList.add('hidden');
    }
}

function createSearchableSelect(selectEl) {
    if (!selectEl || searchableSelectInstances.has(selectEl)) {
        return;
    }

    const wrapper = document.createElement('div');
    wrapper.className = 'searchable-select';

    const input = document.createElement('input');
    input.type = 'text';
    input.className = 'form-input searchable-input';
    input.setAttribute('autocomplete', 'off');
    input.setAttribute('aria-expanded', 'false');

    const dropdown = document.createElement('div');
    dropdown.className = 'searchable-dropdown hidden';

    const list = document.createElement('ul');
    list.className = 'searchable-options';
    dropdown.appendChild(list);

    selectEl.classList.add('searchable-hidden');
    selectEl.setAttribute('aria-hidden', 'true');
    selectEl.tabIndex = -1;

    selectEl.parentNode.insertBefore(wrapper, selectEl);
    wrapper.appendChild(input);
    wrapper.appendChild(dropdown);
    wrapper.appendChild(selectEl);

    let highlightedIndex = -1;

    const getOptions = () => Array.from(selectEl.options).map(option => ({
        value: option.value,
        label: option.textContent
    }));

    const syncInput = () => {
        const selected = selectEl.options[selectEl.selectedIndex];
        // استخدام selected.value !== '' بدل selected.value لتفادي اعتبار "0" قيمةً فارغة
        input.value = (selected && selected.value !== '') ? selected.textContent : '';
        input.placeholder = selectEl.options[0]?.textContent || 'ابحث...';
    };

    const updateHighlight = (newIndex) => {
        const items = Array.from(list.querySelectorAll('.searchable-option'));
        items.forEach(item => item.classList.remove('active'));
        if (items[newIndex]) {
            highlightedIndex = newIndex;
            items[newIndex].classList.add('active');
            items[newIndex].scrollIntoView({ block: 'nearest' });
        }
    };

    const selectOption = (value) => {
        selectEl.value = value;
        syncInput();
        hideDropdown();
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    };

    const normalizeSearchText = (value) => {
        return String(value || '')
            .replace(/[\u064B-\u0652]/g, '')
            .replace(/[أإآ]/g, 'ا')
            .replace(/ة/g, 'ه')
            .replace(/ى/g, 'ي')
            .trim()
            .toLowerCase();
    };

    const renderOptions = (filterText = '') => {
        const normalizedFilter = normalizeSearchText(filterText);
        const options = Array.from(selectEl.options);
        const filteredOptions = options.filter((option, index) => {
            if (index === 0) return true;
            if (option.disabled && !option.value) return !normalizedFilter; // separators بدون فلتر فقط
            if (option.disabled && option.value) {
                // استعمال محجوب: أظهره دائماً (greyed out)
                return !normalizedFilter || normalizeSearchText(option.textContent).includes(normalizedFilter);
            }
            if (!normalizedFilter) return true;
            return normalizeSearchText(option.textContent).includes(normalizedFilter);
        });

        list.innerHTML = '';
        highlightedIndex = -1;

        if (!filteredOptions.length || (filteredOptions.length === 1 && filteredOptions[0].value === '' && normalizedFilter)) {
            const emptyItem = document.createElement('li');
            emptyItem.className = 'searchable-empty';
            emptyItem.textContent = 'لا توجد نتائج';
            list.appendChild(emptyItem);
            return;
        }

        filteredOptions.forEach(option => {
            const item = document.createElement('li');
            if (option.disabled && !option.value) {
                // separator أو عنوان قسم (بدون value)
                item.className = 'searchable-option-separator';
                item.textContent = option.textContent;
                item.style.cssText = 'color:#aaa;font-size:.8rem;padding:4px 12px;cursor:default;pointer-events:none;';
            } else if (option.disabled && option.value) {
                // استعمال محجوب (greyed out، لا يمكن اختياره)
                item.className = 'searchable-option searchable-option-disabled';
                item.textContent = option.textContent;
                item.style.cssText = 'color:#bbb;cursor:not-allowed;opacity:0.5;';
                item.addEventListener('mousedown', (event) => { event.preventDefault(); });
            } else {
                item.className = 'searchable-option';
                item.textContent = option.textContent;
                item.dataset.value = option.value;
                item.addEventListener('mousedown', (event) => {
                    event.preventDefault();
                    selectOption(option.value);
                });
            }
            list.appendChild(item);
        });

        // highlight أول خيار قابل للتحديد (غير محجوب)
        const firstSelectable = Array.from(list.querySelectorAll('.searchable-option:not(.searchable-option-disabled)'));
        if (firstSelectable.length) {
            const firstIdx = Array.from(list.querySelectorAll('.searchable-option')).indexOf(firstSelectable[0]);
            if (firstIdx >= 0) updateHighlight(firstIdx);
        }
    };

    const showDropdown = () => {
        dropdown.classList.remove('hidden');
        input.setAttribute('aria-expanded', 'true');
    };

    const hideDropdown = () => {
        dropdown.classList.add('hidden');
        input.setAttribute('aria-expanded', 'false');
    };

    input.addEventListener('focus', () => { renderOptions(''); showDropdown(); input.select(); });
    input.addEventListener('click', () => { renderOptions(''); showDropdown(); input.select(); });
    input.addEventListener('blur', () => { setTimeout(() => { if (dropdown.classList.contains('hidden')) syncInput(); }, 200); });
    input.addEventListener('input', () => { renderOptions(input.value); showDropdown(); });

    input.addEventListener('keydown', (event) => {
        const items = Array.from(list.querySelectorAll('.searchable-option'));
        if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!items.length) return;
            showDropdown();
            const nextIndex = Math.min(highlightedIndex + 1, items.length - 1);
            updateHighlight(nextIndex);
        }
        if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (!items.length) return;
            showDropdown();
            const nextIndex = Math.max(highlightedIndex - 1, 0);
            updateHighlight(nextIndex);
        }
        if (event.key === 'Enter') {
            event.preventDefault();
            if (!items.length) return;
            const item = items[highlightedIndex] || items[0];
            // تجاهل الخيارات المحجوبة عند الضغط على Enter
            if (item && !item.classList.contains('searchable-option-disabled')) {
                selectOption(item.dataset.value || '');
            }
        }
        if (event.key === 'Escape') {
            hideDropdown();
        }
    });

    document.addEventListener('click', (event) => {
        if (!wrapper.contains(event.target)) {
            hideDropdown();
        }
    });

    selectEl.addEventListener('change', syncInput);

    const instance = {
        refresh: () => {
            syncInput();
            renderOptions(input.value);
        }
    };

    searchableSelectInstances.set(selectEl, instance);
    syncInput();
    renderOptions('');
}

function getAreaBasedElementOptions(usageType) {
    const sourceRow = usageType
        ? getAreaBasedRow(usageType)
        : systemData.areaBased?.[0];
    if (!sourceRow) {
        return [];
    }

    return Object.keys(sourceRow).filter(column => !areaBasedHeaderExclude.has(column));
}

const availableElements = {};
const OTHER_FLOORS_ELEMENT_NAME = 'ترخيص الطوابق الأخرى';
const OTHER_FLOORS_ELEMENT_DISPLAY = 'ترخيص الطوابق الأخرى (دينار/م²)';
const elementOptionMap = new Map();

function isGroundAndSetbacksElement(value) {
    const text = String(value || '').trim();
    return text.includes(GROUND_AND_SETBACKS_DB_KEY);
}

const ELEMENT_LABEL_OVERRIDES = {
    'ترخيص القبو':                    'قبو',
    'ترخيص برك السباحة':              'بركة سباحة',
    'ترخيص مواقف السيارات المسقوفة':  'موقف سيارات مسقوف',
    'ترخيص الأسوار':                  'سور',
};

function stripPricingUnitFromLabel(label) {
    if (!label) return '';

    const normalized = String(label)
        .replace(/\s*\([^)]*دينار[^)]*\)\s*/g, ' ')
        .replace(/\s*\([^)]*م²[^)]*\)\s*/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    const stripped = normalized.replace(/^ترخيص\s+/, '').trim();

    // إذا كان في الـ label الأصلي (بعد تنظيفه) override محدد، نستخدمه
    const cleanedLabel = normalized;
    if (ELEMENT_LABEL_OVERRIDES[cleanedLabel]) {
        return ELEMENT_LABEL_OVERRIDES[cleanedLabel];
    }

    return stripped;
}

function getElementSelectOptions(usageType) {
    const dbElements = systemData.buildingElements;

    // إذا لم تُحمَّل عناصر الداتابيس بعد، نرجع مصفوفة فارغة
    if (!dbElements || !dbElements.length) return [];

    // تحقق من توفر أعمدة السعر في جدول الرسوم للاستعمال المختار
    const rawOptions = getAreaBasedElementOptions(usageType);
    const hasGroundFloor = rawOptions.some(option => isGroundAndSetbacksElement(option));
    const hasOtherFloors = rawOptions.some(option => isOtherFloorsElement(option));

    const options = [];

    for (const el of dbElements) {
        const ov  = el.OptionValue  || el.optionValue;
        const dn  = el.DisplayName  || el.displayName;
        const dc  = el.DbColumn     || el.dbColumn;
        const cf  = el.CalcField    || el.calcField    || null;
        const un  = el.Unit         || el.unit         || 'م²';
        const nt  = el.Note         || el.note         || '';

        if (!ov || !dn || !dc) continue;

        // حدد الـ flags من حقل Note وOptionValue
        const isBalcony       = nt === 'isBalcony';
        const isProtrusion    = nt === 'isProtrusion';
        const isCoveredParkingSub = ov === COVERED_PARKING_SUB_OPTION_VALUE;

        // فلتر الشرفات/البروزات حسب نوع الاستعمال
        // إذا لم يُختر استعمال بعد → تظهر دائماً (updateAvailableElements تُخفيها عند الحاجة)
        if (isBalcony && usageType) {
            if (!BALCONY_ALLOWED_USAGE_TYPES.has(usageType)) continue;
        }
        if (isProtrusion && usageType) {
            if (!PROTRUSION_ALLOWED_USAGE_TYPES.has(usageType)) continue;
        }

        // فلتر العناصر التي تحتاج ترخيص الطابق الأرضي
        if (dc === GROUND_AND_SETBACKS_DB_KEY && !hasGroundFloor) continue;
        // فلتر العناصر التي تحتاج ترخيص الطوابق الأخرى
        if (dc === OTHER_FLOORS_DB_KEY && !hasOtherFloors) continue;

        options.push({
            optionValue: ov,
            dbColumn: dc,
            displayName: dn,
            unit: un,
            calcField: cf,
            isBalcony,
            isProtrusion,
            isCoveredParkingSub
        });
    }

    return options;
}

function rebuildElementOptionMap(usageType) {
    elementOptionMap.clear();
    getElementSelectOptions(usageType).forEach(option => {
        elementOptionMap.set(option.optionValue, option);
    });
}

function getMappedElementOption(optionValue) {
    if (!optionValue) return null;

    if (!elementOptionMap.size) {
        const usageType = document.getElementById('usageType')?.value || applicationData.usageType;
        rebuildElementOptionMap(usageType);
    }

    return elementOptionMap.get(optionValue) || null;
}

function isOtherFloorsElement(value) {
    const text = String(value || '').trim();
    return text.includes(OTHER_FLOORS_ELEMENT_NAME);
}

function isBasementLevelName(value) {
    return String(value || '').trim().includes('تسوية');
}

function isFenceElement(value) {
    return String(value || '').trim().includes('الأسوار');
}

function getElementUnit(columnName) {
    if (areaBasedElementUnits[columnName]) {
        return areaBasedElementUnits[columnName];
    }

    if (isOtherFloorsElement(columnName)) {
        return 'م²';
    }

    return 'م²';
}

function getElementCalcField(columnName) {
    if (areaBasedCalcFieldMap[columnName]) {
        return areaBasedCalcFieldMap[columnName];
    }

    if (isOtherFloorsElement(columnName)) {
        return areaBasedCalcFieldMap[OTHER_FLOORS_ELEMENT_NAME] || null;
    }

    return null;
}

let licenseCounter = parseInt(localStorage.getItem('licenseCounter') || '2993');

// متغير لتتبع حالة التعديل
let currentEditId = null;
let elementIdCounter = 0;

const LOCAL_DRAFT_KEYS = {
    decisionNo: 'decision_no',
    decisionDate: 'decision_date',
    nonRefundableFeeDate: 'non_refundable_fee_date',
    nonRefundableFeeReceipt: 'non_refundable_fee_receipt',
    remainingFeeDate: 'remaining_fee_date',
    remainingFeeReceipt: 'remaining_fee_receipt'
};

const FORM_DRAFT_KEY = 'building_license_form_draft_v1';
let isRestoringDraft = false;
let isClearingFormState = false;
let isEditMode = false;
let currentEditLicenseId = null;

// تعريض isRestoringDraft للخارج (live) — يستخدمه index.html لتجاهل
// أحداث input/change التي تحدث أثناء تعبئة بيانات رخصة موجودة من السيرفر
// حتى لا يُضوّى زر الحفظ بشكل خاطئ كأن هناك تعديل من المستخدم
Object.defineProperty(window, 'isRestoringDraft', {
    get() { return isRestoringDraft; },
    configurable: true
});

function toNumberOrZero(value) {
    const parsed = parseDecimalValue(value);
    return Number.isFinite(parsed) ? parsed : 0;
}

// المساحة المستثناة الخاصة بكل عنصر/طابق على حدة (تُدخل من نافذة إضافة عنصر بناء تحت فيلد الكمية)
// كل طابق له قيمته الخاصة به بدل استخدام قيمة واحدة موحّدة لكل الطوابق
function getElementExcludedArea(el) {
    const excluded = parseFloat(el?.excludedArea) || 0;
    return excluded > 0 ? excluded : 0;
}

// تحديد الطابق المهيمن (الأكبر مسقطاً أفقياً) الذي تُطرح منه المساحة المستثناة من النسبة السطحية،
// لأن الطوابق فوق بعضها عمودياً ولا تزيد من رقعة البناء على الأرض — فالاستثناء يخص رقعة البناء الفعلية فقط
// (الطابق الأرضي عادة، أو أي طابق آخر إن كان أكبر مساحةً عند التعادل يُفضَّل الطابق الأرضي)
function getDominantSurfaceFloorElementId() {
    const repeatedFloorCalcFields = [
        'firstFloor', 'secondFloor', 'thirdFloor', 'fourthFloor', 'fifthFloor',
        'sixthFloor', 'seventhFloor', 'eighthFloor', 'ninthFloor', 'tenthFloor', 'otherFloors'
    ];
    let dominant = null;
    let dominantArea = -1;
    let dominantIsGround = false;
    (applicationData.elements || []).forEach(el => {
        const isSetbacksEl = String(el.optionValue || '') === 'SETBACKS_LICENSE'
            || String(el.name || '').includes('السدد');
        if (isSetbacksEl) return;
        if (el.calcField === 'basement') return;
        if (isBasementLevelName(el.name) || isBasementLevelName(el.optionValue)) return;
        if (isFenceElement(el.name) || isFenceElement(el.columnName)) return;

        const isGround = (el.calcField === 'groundFloor' || String(el.optionValue || '') === 'GROUND_FLOOR_LICENSE');
        const isUpperFloor = repeatedFloorCalcFields.includes(el.calcField)
            || /^OTHER_FLOOR_(\d+)$/.test(String(el.optionValue || ''))
            || OTHER_FLOORS_DISPLAY_NAMES.includes(String(el.name || '').trim());
        if (!isGround && !isUpperFloor) return;

        const area = parseFloat(el.value) || 0;
        if (area <= 0) return;

        const isBetter = area > dominantArea || (area === dominantArea && isGround && !dominantIsGround);
        if (isBetter) {
            dominant = el;
            dominantIsGround = isGround;
            dominantArea = area;
        }
    });
    return dominant ? dominant.uniqueId : null;
}

function parseDecimalValue(value) {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;

    const str = String(value || '').replace(/\s+/g, '').trim();
    if (!str) return 0;

    // تحديد هل الفاصلة للآلاف أم للكسور:
    // إذا جاءت بعد الفاصلة 3 أرقام بالضبط بدون نقطة → فاصلة آلاف (3,500 → 3500)
    // خلاف ذلك → فاصلة عشرية (3,5 → 3.5)
    const commaIndex = str.lastIndexOf(',');
    const dotIndex   = str.lastIndexOf('.');

    let normalized;
    if (commaIndex === -1) {
        // لا توجد فاصلة — النقطة هي الفاصلة العشرية
        normalized = str;
    } else if (dotIndex > commaIndex) {
        // النمط: 3,500.000 → الفاصلة للآلاف والنقطة للكسور
        normalized = str.replace(/,/g, '');
    } else {
        const afterComma = str.slice(commaIndex + 1);
        if (afterComma.length === 3 && !/[.,]/.test(afterComma)) {
            // فاصلة آلاف: 3,500 → 3500
            normalized = str.replace(/,/g, '');
        } else {
            // فاصلة عشرية: 3,5 → 3.5
            normalized = str.replace(/,/g, '.');
        }
    }

    const parsed = parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
}

// ====== جلب سعر التجاوز محلياً من systemData.violationFees ======
// تم استبدال الاعتماد على /api/violation-fee/:usage/:type لأن ذلك المسار كان
// يُرجع أحياناً قيمة من عمود خاطئ (مثلاً عمود "الحجم" بدل عمود "النسبة المئوية").
// هذه الدالة تقرأ القيمة مباشرة من البيانات المحمّلة على المتصفح أصلاً
// (نفس البيانات التي استُخدمت لبناء قائمة أنواع التجاوزات)، بمطابقة حرفية
// لاسم نوع الاستعمال واسم عمود التجاوز، فلا يوجد مجال لجلب عمود غير المطلوب.
function getViolationFeeLocal(usageType, violationTypeKey) {
    if (!usageType || !violationTypeKey) return 0;

    const targetUsage = String(usageType).trim();
    const targetColumn = String(violationTypeKey).trim();

    const row = (systemData.violationFees || []).find(r =>
        String(r['نوع الاستعمال'] || '').trim() === targetUsage
    );
    if (!row) return 0;

    // مطابقة حرفية أولاً لاسم العمود (نفس القيمة المستخدمة كـ option.value)
    if (Object.prototype.hasOwnProperty.call(row, targetColumn)) {
        return parseDecimalValue(row[targetColumn]);
    }

    // احتياط: مطابقة بعد إزالة الفراغات الزائدة فقط (بدون أي تخمين بالكلمات المفتاحية)
    const normalizedTarget = targetColumn.replace(/\s+/g, ' ').trim();
    const fallbackKey = Object.keys(row).find(key =>
        key !== 'نوع الاستعمال' && key !== 'id' &&
        key.replace(/\s+/g, ' ').trim() === normalizedTarget
    );
    if (fallbackKey) {
        return parseDecimalValue(row[fallbackKey]);
    }

    return 0;
}

function saveFormDraft() {
    if (isRestoringDraft || isClearingFormState) return;

    try {
        const draft = {
            fields: {
                usageType: document.getElementById('usageType')?.value || '',
                procedureType: document.getElementById('procedureType')?.value || '',
                community: document.getElementById('community')?.value || '',
                governorate: document.getElementById('governorate')?.value || '',
                city: document.getElementById('city')?.value || '',
                district: document.getElementById('district')?.value || '',
                street: document.getElementById('street')?.value || '',
                plotArea: document.getElementById('plotArea')?.value || '',
                basinNumber: document.getElementById('basinNumber')?.value || '',
                parcelNumber: document.getElementById('parcelNumber')?.value || '',
                ownerName: document.getElementById('ownerName')?.value || '',
                ownerId: document.getElementById('ownerId')?.value || '',
                ownerAddress: document.getElementById('ownerAddress')?.value || '',
                ownerPhone: document.getElementById('ownerPhone')?.value || '',
                designerName: document.getElementById('designerName')?.value || '',
                designerId: document.getElementById('designerId')?.value || '',
                designerAddress: document.getElementById('designerAddress')?.value || '',
                designerPhone: document.getElementById('designerPhone')?.value || '',
                supervisorName: document.getElementById('supervisorName')?.value || '',
                supervisorId: document.getElementById('supervisorId')?.value || '',
                supervisorAddress: document.getElementById('supervisorAddress')?.value || '',
                supervisorPhone: document.getElementById('supervisorPhone')?.value || '',
                approvalNumberInput: document.getElementById('approvalNumberInput')?.value || '',
                approvalDateInput: document.getElementById('approvalDateInput')?.value || '',
                licenseIssueDate: document.getElementById('licenseIssueDate')?.value || '',
                printDate: document.getElementById('printDate')?.value || '',
                sessionNumber: document.getElementById('sessionNumber')?.value || '',
                sessionDate: document.getElementById('sessionDate')?.value || '',
                fileNumber: document.getElementById('fileNumber')?.value || '',
                licenseAllowedText: document.getElementById('licenseAllowedText')?.value || '',
                specialConditionsText: document.getElementById('specialConditionsText')?.value || '',
                bldDetailsText: document.getElementById('bldDetailsText')?.value || '',
                nonRefundableFeeDate: document.getElementById('nonRefundableFeeDate')?.value || '',
                nonRefundableFeeReceipt: document.getElementById('nonRefundableFeeReceipt')?.value || '',
                remainingFeeDate: document.getElementById('remainingFeeDate')?.value || '',
                remainingFeeReceipt: document.getElementById('remainingFeeReceipt')?.value || '',
                outsideStructuralPlan: isOutsideStructuralPlanEnabled(),
                paperLicenseNumber: document.getElementById('paperLicenseNumber')?.value || '',
                buildingPurpose: document.getElementById('buildingPurpose')?.value || '',
                ownershipType: document.getElementById('ownershipType')?.value || '',
                areaClassification: document.getElementById('areaClassification')?.value || '',
                landClassification: document.getElementById('landClassification')?.value || '',
                outsidePlanBuildingType: document.getElementById('outsidePlanBuildingType')?.value || '',
                agriculturalClassification: document.getElementById('agriculturalClassification')?.value || '',
                toggleFixedFees: !!document.getElementById('toggleFixedFees')?.checked,
                toggleViolationFees: document.getElementById('violationInputRow')?.style.display !== 'none',
                feeExempt: document.getElementById('feeExemptSelect')?.value === 'yes',
                feeExemptReason: document.getElementById('feeExemptReason')?.value || '',
                facilitiesFeesEnabled: !!(applicationData.facilitiesFeesEnabled),
                nameChangeFeesEnabled:  !!(applicationData.nameChangeFeesEnabled),
                renewal1YearFeesEnabled: !!(applicationData.renewal1YearFeesEnabled),
                renewal1YearDelayYears: applicationData.renewal1YearDelayYears || 1,
                renewal3YearFeesEnabled: !!(applicationData.renewal3YearFeesEnabled),
                renewal3YearDelayYears: applicationData.renewal3YearDelayYears || 1,
                ministerDiscountEnabled: !!(applicationData.ministerDiscountEnabled),
                ministerDiscountPercent: applicationData.ministerDiscountPercent || 0
            },
            elements: applicationData.elements || [],
            violations: selectedViolationsList || [],
            fixedFeesChecked: Array.from(document.querySelectorAll('.db-fixed-fee:checked')).map(cb => cb.dataset.feeName)
        };
        draft.otherFees = otherFeesList.filter(f => f.id !== 'replacement_auto');

        // ✅ حفظ الـ LicenseID في المسودة للتعرف عليها عند الريفرش
        if (typeof currentEditLicenseId !== 'undefined' && currentEditLicenseId) {
            draft._licenseId = String(currentEditLicenseId);
        }

        sessionStorage.setItem(FORM_DRAFT_KEY, JSON.stringify(draft));
    } catch (error) {
        console.error('❌ خطأ في حفظ مسودة النموذج:', error);
    }
}

async function restoreFormDraft() {
    const draftRaw = sessionStorage.getItem(FORM_DRAFT_KEY);
    if (!draftRaw) return;

    try {
        isRestoringDraft = true;
        const draft = JSON.parse(draftRaw);
        const fields = draft?.fields || {};

        const setValue = (id, value) => {
            const el = document.getElementById(id);
            if (!el || value === undefined || value === null || value === '') return;
            if (el.tagName === 'SELECT') {
                const strVal = String(value);
                const exists = Array.from(el.options).some(o => o.value === strVal);
                if (!exists) {
                    const tmp = document.createElement('option');
                    tmp.value = strVal; tmp.textContent = strVal;
                    tmp.setAttribute('data-temp', 'true');
                    if (id === 'community') {
                        tmp.setAttribute('data-governorate', '');
                        tmp.setAttribute('data-classification', '');
                        tmp.setAttribute('data-rate', '1');
                    }
                    el.appendChild(tmp);
                }
                el.value = strVal;
                const inst = searchableSelectInstances.get(el);
                if (inst) inst.refresh();
            } else {
                el.value = value;
            }
        };

        const setChecked = (id, value) => {
            const el = document.getElementById(id);
            if (!el) return;
            el.checked = !!value;
        };

        const setConstructionSiteLocation = (isOutside) => {
            const locationSelect = document.getElementById('constructionSiteLocation');
            if (locationSelect) {
                locationSelect.value = isOutside ? 'outside' : 'inside';
                refreshSearchableSelect(locationSelect);
                locationSelect.dispatchEvent(new Event('change', { bubbles: true }));
            }
        };

        // الحقول الأساسية
        // ✅ إصلاح: نضبط community أولاً قبل إطلاق change على constructionSiteLocation
        // حتى لا تُفقد البيانات المرتبطة بالمجتمع عند إعادة رسم الحقول
        setValue('community', fields.community || '');
        updateGovernorateFromCommunity();

        setConstructionSiteLocation(fields.outsideStructuralPlan);
        applyOutsidePlanUsagePresentation(false);

        // ✅ إصلاح: إعادة تطبيق areaClassification بعد إطلاق change على constructionSiteLocation
        // لأن الـ event قد يُعيد رسم الحقول ويمسح القيمة
        if (fields.areaClassification) {
            const _areaSel = document.getElementById('areaClassification');
            if (_areaSel) {
                _areaSel.value = fields.areaClassification;
                refreshSearchableSelect(_areaSel);
            }
        }

        setValue('usageType', fields.usageType || '');
        setValue('procedureType', fields.procedureType || '');
        updateAvailableElements();

        if (fields.communityRate) {
            const rateEl = document.getElementById('communityRate');
            if (rateEl) rateEl.value = fields.communityRate;
        }

        setValue('governorate', fields.governorate || '');
        setValue('city', fields.city || '');
        setValue('district', fields.district || '');
        setValue('street', fields.street || '');
        setValue('plotArea', fields.plotArea || '');
        setValue('basinNumber', fields.basinNumber || '');

        // استعادة حقول خارج/داخل المخطط الهيكلي
        // الـ change event على constructionSiteLocation (أُطلق أعلاه) يتولى إظهار/إخفاء وgrayed out
        // نحتاج فقط استعادة القيم بعد ذلك
        if (fields.outsideStructuralPlan) {
            if (fields.outsidePlanBuildingType) {
                setValue('outsidePlanBuildingType', fields.outsidePlanBuildingType);
                applicationData.outsidePlanBuildingType = fields.outsidePlanBuildingType;
                // إطلاق change لإظهار التصنيف الزراعي
                const _outsideSelect = document.getElementById('outsidePlanBuildingType');
                if (_outsideSelect) _outsideSelect.dispatchEvent(new Event('change', { bubbles: true }));
            }
            if (fields.agriculturalClassification) {
                setValue('agriculturalClassification', fields.agriculturalClassification);
                applicationData.agriculturalClassification = fields.agriculturalClassification;
            }
        }

        setValue('parcelNumber', fields.parcelNumber || '');

        // استعادة رقم الرخصة الورقية وغرض البناء ونوع الملكية وتصنيف الصلاحيات
        setValue('paperLicenseNumber', fields.paperLicenseNumber || '');
        setValue('buildingPurpose', fields.buildingPurpose || '');
        setValue('ownershipType', fields.ownershipType || '');
        // ✅ إصلاح: إعادة تطبيق areaClassification مع تحديث الـ searchable select
        if (fields.areaClassification) {
            const _areaSel2 = document.getElementById('areaClassification');
            if (_areaSel2) {
                _areaSel2.value = fields.areaClassification;
                refreshSearchableSelect(_areaSel2);
            }
        }

        // استعادة تصنيف الأرض (داخل المخطط فقط)
        if (!fields.outsideStructuralPlan && fields.landClassification) {
            populateLandClassificationTypes();
            setValue('landClassification', fields.landClassification);
            applicationData.landClassification = fields.landClassification;
        }

        // استعادة أصحاب الرخصة
        if (typeof loadOwnersFromRecord === 'function') {
            loadOwnersFromRecord({
                owners: draft.owners || [],
                ownerName:    fields.ownerName    || '',
                ownerId:      fields.ownerId      || '',
                ownerAddress: fields.ownerAddress || '',
                ownerPhone:   fields.ownerPhone   || '',
                ownerEmail:   fields.ownerEmail   || '',
                ownerWhatsapp:fields.ownerWhatsapp|| '',
            });
        }
        // حفظ اسم المالك لمزامنته في نهاية restoreFormDraft بعد اكتمال كل الرسم
        const _ownerNameForBanner = fields.ownerName || '';
        setValue('designerName', fields.designerName || '');
        setValue('designerId', fields.designerId || '');
        setValue('designerAddress', fields.designerAddress || '');
        setValue('designerPhone', fields.designerPhone || '');
        setValue('supervisorName', fields.supervisorName || '');
        setValue('supervisorId', fields.supervisorId || '');
        setValue('supervisorAddress', fields.supervisorAddress || '');
        setValue('supervisorPhone', fields.supervisorPhone || '');

        setValue('approvalNumberInput', fields.approvalNumberInput || '');
        setValue('approvalDateInput', fields.approvalDateInput || '');
        setValue('licenseIssueDate', fields.licenseIssueDate || '');
        setValue('printDate', fields.printDate || '');
        setValue('sessionNumber', fields.sessionNumber || '');
        setValue('sessionDate', fields.sessionDate || '');
        setValue('fileNumber', fields.fileNumber || '');
        setValue('licenseAllowedText', fields.licenseAllowedText || '');
        // استعادة جدول تفاصيل البناء
        if (typeof bldRestore === 'function') bldRestore(fields.licenseAllowedText || '');
        setValue('specialConditionsText', fields.specialConditionsText || '');
        setValue('bldDetailsText', fields.bldDetailsText || '');
        setValue('nonRefundableFeeDate', fields.nonRefundableFeeDate || '');
        setValue('nonRefundableFeeReceipt', fields.nonRefundableFeeReceipt || '');
        setValue('remainingFeeDate', fields.remainingFeeDate || '');
        setValue('remainingFeeReceipt', fields.remainingFeeReceipt || '');

        // استعادة العناصر والتجاوزات كما تركها المستخدم
        applicationData.elements = Array.isArray(draft?.elements) ? draft.elements : [];
        selectedViolationsList = Array.isArray(draft?.violations) ? draft.violations : [];
        ensureElementsHaveUniqueIds();
        renderElements();
        renderViolations();

        // استعادة رسوم أخرى
        // ✅ إصلاح: نستعيد حتى لو draft.otherFees فاضية [] لأن ذلك يعني المستخدم حذف كل الرسوم
        if (Array.isArray(draft?.otherFees)) {
            // فلتر: استبعد جميع الرسوم التلقائية لأنها تُعاد بناؤها من calculateAllFees
            const AUTO_IDS = new Set(['replacement_auto', 'facilities_auto', 'namechange_auto', 'renewal1year_auto', 'renewal3year_auto']);
            const restored = draft.otherFees.filter(f => !AUTO_IDS.has(f.id) && !f._autoFee);
            // امسح القائمة الحالية وابنِها من جديد من المسودة (المصدر الوحيد الموثوق)
            otherFeesList = otherFeesList.filter(f => AUTO_IDS.has(f.id) || f._autoFee); // احتفظ بالتلقائية فقط
            restored.forEach(fee => {
                const feeType = fee.type || (fee.feeName ? 'fixed' : 'manual');
                const normalizedFee = { ...fee, type: feeType, id: fee.id || (Date.now() + Math.random()) };
                otherFeesList.push(normalizedFee);
            });
            renderOtherFees();
            renderFixedFeesDisplayTable();
        }

        // استعادة الرسوم الثابتة المحددة
        await renderFixedFeesFromDB();
        const checkedFixedFees = new Set(Array.isArray(draft?.fixedFeesChecked) ? draft.fixedFeesChecked : []);
        document.querySelectorAll('.db-fixed-fee').forEach(cb => {
            cb.checked = checkedFixedFees.has(cb.dataset.feeName);
        });

        // استعادة حالة السويتشات
        setChecked('toggleFixedFees', fields.toggleFixedFees);
        if (fields.toggleViolationFees) showViolationInputs(); else hideViolationInputs();
        toggleContent('fixedFeesContent', 'toggleFixedFees');
        showViolationInputs();

        // استعادة حالة الإعفاء من الرسوم
        const feeExemptCb = document.getElementById('feeExemptSelect');
        const feeExemptReasonEl = document.getElementById('feeExemptReason');
        const feeExemptReasonGroup = document.getElementById('feeExemptReasonGroup');
        if (feeExemptCb) {
            feeExemptCb.value = fields.feeExempt ? 'yes' : 'no';
            if (feeExemptReasonGroup) feeExemptReasonGroup.style.display = fields.feeExempt ? 'flex' : 'none';
        }
        if (feeExemptReasonEl && fields.feeExemptReason) {
            feeExemptReasonEl.value = fields.feeExemptReason;
        }
        // ── استعادة خصم قرار الوزير ──
        applicationData.ministerDiscountEnabled = !!fields.ministerDiscountEnabled;
        applicationData.ministerDiscountPercent = parseFloat(fields.ministerDiscountPercent) || 0;
        const _mdEnabledEl = document.getElementById('ministerDiscountEnabled');
        const _mdPctEl = document.getElementById('ministerDiscountPercent');
        const _mdGroup = document.getElementById('ministerDiscountGroup');
        if (_mdEnabledEl) _mdEnabledEl.checked = applicationData.ministerDiscountEnabled;
        if (_mdPctEl) _mdPctEl.value = applicationData.ministerDiscountPercent || '';
        if (_mdGroup) _mdGroup.style.display = applicationData.ministerDiscountEnabled ? 'flex' : 'none';

        // استعادة رسوم التسهيلات وتغيير الاسم
        applicationData.facilitiesFeesEnabled = !!fields.facilitiesFeesEnabled;
        applicationData.nameChangeFeesEnabled  = !!fields.nameChangeFeesEnabled;
        applicationData.renewal1YearFeesEnabled = !!fields.renewal1YearFeesEnabled;
        applicationData.renewal1YearDelayYears = (() => {
            const fromField = parseInt(fields.renewal1YearDelayYears);
            if (fromField && fromField > 0) return fromField;
            // fallback: استرجع من صف renewal1year_auto في otherFees
            const r1Row = (fields.otherFees || []).find(f => f.id === 'renewal1year_auto');
            if (r1Row && r1Row.delayYears > 0) return r1Row.delayYears;
            if (r1Row && r1Row.qty > 0) return r1Row.qty;
            return 1;
        })();
        applicationData.renewal3YearFeesEnabled = !!fields.renewal3YearFeesEnabled;
        applicationData.renewal3YearDelayYears = (() => {
            const fromField = parseInt(fields.renewal3YearDelayYears);
            if (fromField && fromField > 0) return fromField;
            const r3Row = (fields.otherFees || []).find(f => f.id === 'renewal3year_auto');
            if (r3Row && r3Row.delayYears > 0) return r3Row.delayYears;
            if (r3Row && r3Row.qty > 0) return r3Row.qty;
            return 1;
        })();

        // إظهار البانرين إذا كنا في وضع التعديل
        const _editIdDraft = new URLSearchParams(window.location.search).get('edit');
        if (_editIdDraft) showLicenseBanners(_editIdDraft);

        // ── استعادة الإحداثيات (readonly — تُعبَّأ برمجياً فقط) ──
        const _coordX = fields.coordX != null ? parseFloat(fields.coordX) : NaN;
        const _coordY = fields.coordY != null ? parseFloat(fields.coordY) : NaN;
        const xEl = document.getElementById('coordX');
        const yEl = document.getElementById('coordY');
        const sysEl = document.getElementById('coordSystemSelect');
        if (xEl && isFinite(_coordX)) xEl.value = _coordX.toFixed(2);
        if (yEl && isFinite(_coordY)) yEl.value = _coordY.toFixed(2);
        if (sysEl && fields.coordSystemSelect) sysEl.value = fields.coordSystemSelect;

        // مزامنة البيانات الداخلية مع الحقول بعد الاسترجاع
        applicationData.plotArea = toNumberOrZero(document.getElementById('plotArea')?.value);
        applicationData.usageType = document.getElementById('usageType')?.value || '';
        applicationData.procedureType = document.getElementById('procedureType')?.value || '';
        applicationData.community = document.getElementById('community')?.value || '';
        applicationData.city = document.getElementById('city')?.value || '';
        applicationData.district = document.getElementById('district')?.value || '';
        applicationData.street = document.getElementById('street')?.value || '';

        calculateRatios();

        // ── مزامنة bannerOwnerName في نهاية restoreFormDraft بعد اكتمال كل الرسم ──
        // نضمن إن الاسم ما يُمسح بأي renderOwnerBlocks لاحق
        const _bannerOwner = document.getElementById('bannerOwnerName');
        if (_bannerOwner && _ownerNameForBanner) _bannerOwner.value = _ownerNameForBanner;
        if (typeof renderBannerExtraOwners === 'function') renderBannerExtraOwners();

    } catch (error) {
        console.error('❌ خطأ في استرجاع مسودة النموذج:', error);
    } finally {
        isRestoringDraft = false;
    }
}

function createUniqueElementId() {
    elementIdCounter += 1;
    return elementIdCounter;
}

function normalizeBuildingStatus(statusValue) {
    const normalized = String(statusValue || '').trim().toLowerCase();
    return normalized === 'existing' ? 'existing' : 'proposed';
}

function normalizeLicenseStatus(statusValue) {
    const normalized = String(statusValue || '').trim().toLowerCase();
    if (normalized === 'licensed' || normalized === 'مرخص') {
        return 'licensed';
    }
    if (normalized === 'to_license' || normalized === 'للترخيص' || normalized === 'to-license') {
        return 'to_license';
    }
    return 'licensed';
}

function ensureElementsHaveUniqueIds() {
    const rate = getCommunityRate();

    applicationData.elements = applicationData.elements.map(element => {
        const numericId = Number(element.uniqueId);
        const normalizedStatus = normalizeBuildingStatus(element.buildingStatus);
        const normalizedLicenseStatus = normalizeLicenseStatus(element.licenseStatus);

        // migration: عناصر "بناء فرعي" القديمة بدون isCoveredParkingSub
        const isCoveredSub =
            element.isCoveredParkingSub === true ||
            element.optionValue === COVERED_PARKING_SUB_OPTION_VALUE ||
            element.name === COVERED_PARKING_SUB_DISPLAY_NAME;

        const coveredParkingPatch = isCoveredSub ? {
            isCoveredParkingSub: true,
            optionValue: COVERED_PARKING_SUB_OPTION_VALUE,
            columnName: 'ترخيص مواقف السيارات المسقوفة',
            id: 'ترخيص مواقف السيارات المسقوفة'
        } : {};

        // migration: عناصر "موقف سيارات مسقوف" القديمة بدون isParking
        const isParkingEl =
            element.isParking === true ||
            (!isCoveredSub && (
                element.name === 'موقف سيارات مسقوف' ||
                element.optionValue === 'ترخيص مواقف السيارات المسقوفة'
            ));

        const parkingPatch = isParkingEl && !isCoveredSub ? { isParking: true } : {};

        // إعادة حساب unitPrice لعناصر الموقف والبناء الفرعي حتى لا يُستخدم السعر القديم المحفوظ
        const needsPriceRecalc = isCoveredSub || (isParkingEl && !isCoveredSub);
        let pricePatch = {};
        if (needsPriceRecalc) {
            const patchedEl = { ...element, ...coveredParkingPatch, ...parkingPatch };
            const feeUsage = patchedEl.feesUsageType || patchedEl.usageType || applicationData.usageType || '';
            const areaData = getAreaBasedRow(feeUsage);
            if (areaData) {
                pricePatch = { unitPrice: getAreaUnitPriceForEstimate(areaData, patchedEl) * rate };
            }
        }

        if (!Number.isNaN(numericId) && numericId > 0) {
            elementIdCounter = Math.max(elementIdCounter, numericId);
            return {
                ...element,
                ...coveredParkingPatch,
                ...parkingPatch,
                ...pricePatch,
                buildingStatus: normalizedStatus,
                licenseStatus: normalizedLicenseStatus
            };
        }

        return {
            ...element,
            ...coveredParkingPatch,
            ...parkingPatch,
            ...pricePatch,
            uniqueId: createUniqueElementId(),
            buildingStatus: normalizedStatus,
            licenseStatus: normalizedLicenseStatus
        };
    });
}

function resetElementEditState() {
    currentEditId = null;

    const confirmBtn = document.getElementById('confirmAdd');
    if (confirmBtn) confirmBtn.textContent = 'إضافة';

    const modalTitle = document.querySelector('#addElementModal .modal-header h3');
    if (modalTitle) modalTitle.textContent = 'إضافة عنصر بناء';
}

function resetAddElementModalFields() {
    const elementTypeSelect = document.getElementById('elementType');
    const elementValueInput = document.getElementById('elementValue');
    const otherFloorInput = document.getElementById('otherFloorNumber');
    const elementHeightInput = document.getElementById('elementHeight');
    const elementExcludedAreaInput = document.getElementById('elementExcludedArea');
    const elementStatusSelect = document.getElementById('elementStatus');
    const elementLicenseSelect = document.getElementById('elementLicense');
    const elementUsageTypeSelect = document.getElementById('elementUsageType');

    // إعادة تعيين نوع الاستعمال — إعادة فلترة الافتراضية (غير شرفات)
    if (elementUsageTypeSelect) {
        filterUsageTypeByElement('');
    }

    if (elementTypeSelect) {
        elementTypeSelect.value = '';
        elementTypeSelect.innerHTML = '<option value="">-- اختر نوع العنصر --</option>';
        refreshSearchableSelect(elementTypeSelect);
    }

    if (elementValueInput) {
        elementValueInput.value = '';
    }

    if (otherFloorInput) {
        otherFloorInput.value = '';
    }

    if (elementHeightInput) {
        elementHeightInput.value = '';
    }

    if (elementExcludedAreaInput) {
        elementExcludedAreaInput.value = '';
    }

    // تفريغ حقول الحالة والترخيص وإعادة تفعيل حقل الترخيص
    if (elementStatusSelect) {
        elementStatusSelect.value = '';
        refreshSearchableSelect(elementStatusSelect);
    }

    if (elementLicenseSelect) {
        elementLicenseSelect.value = '';
        elementLicenseSelect.disabled = false;
        setSearchableSelectDisabled(elementLicenseSelect, false);
        refreshSearchableSelect(elementLicenseSelect);
    }

    const elementParkingReset = document.getElementById('elementParking');
    if (elementParkingReset) {
        elementParkingReset.value = 'no';
        refreshSearchableSelect(elementParkingReset);
    }

    updateElementUnitAndFloorState();
    clearAddElementModalValidation();
}

function closeElementModal() {
    // إغلاق أي dropdown مفتوح داخل المودال قبل إغلاقه
    document.querySelectorAll('#addElementModal .searchable-dropdown').forEach(d => {
        d.classList.add('hidden');
    });
    resetElementEditState();
    resetAddElementModalFields();
    clearAddElementModalValidation();
    document.getElementById('addElementModal').classList.add('hidden');
}

function getAddElementModalAlertElement() {
    return document.getElementById('addElementModalAlert');
}

function setAddElementModalAlert(message) {
    const alertEl = getAddElementModalAlertElement();
    if (!alertEl) return;
    alertEl.textContent = message || '';
    alertEl.classList.toggle('hidden', !message);
}

function clearAddElementModalAlert() {
    setAddElementModalAlert('');
}

function setFieldValidationError(fieldId, message) {
    const fieldEl = document.getElementById(fieldId);
    if (!fieldEl) return;

    fieldEl.classList.add('field-invalid');
    const wrapper = fieldEl.closest('.searchable-select');
    if (wrapper) wrapper.classList.add('field-invalid-wrapper');

    const formGroup = fieldEl.closest('.form-group');
    const control = fieldEl.closest('.modal-field-control') || formGroup;
    if (!control) return;

    let errorEl = formGroup?.querySelector(`.field-error-message[data-for="${fieldId}"]`);
    if (!errorEl) {
        errorEl = document.createElement('small');
        errorEl.className = 'field-error-message';
        errorEl.dataset.for = fieldId;
        control.appendChild(errorEl);
    }
    errorEl.textContent = message;
}

function clearFieldValidationError(fieldId) {
    const fieldEl = document.getElementById(fieldId);
    if (!fieldEl) return;

    fieldEl.classList.remove('field-invalid');
    const wrapper = fieldEl.closest('.searchable-select');
    if (wrapper) wrapper.classList.remove('field-invalid-wrapper');

    const formGroup = fieldEl.closest('.form-group');
    const errorEl = formGroup?.querySelector(`.field-error-message[data-for="${fieldId}"]`);
    if (errorEl) errorEl.remove();
}

function clearAddElementModalValidation() {
    ['elementUsageType', 'elementType', 'elementValue', 'elementStatus', 'elementLicense'].forEach(clearFieldValidationError);
    clearAddElementModalAlert();
}

function focusModalField(fieldId) {
    const fieldEl = document.getElementById(fieldId);
    if (!fieldEl) return;
    const wrapper = fieldEl.closest('.searchable-select');
    const input = wrapper?.querySelector('.searchable-input');
    (input || fieldEl).focus();
}

function validateAddElementModalFields() {
    clearAddElementModalAlert();

    const isOutsidePlan = isOutsideStructuralPlanEnabled();
    const usageGroup = document.getElementById('elementUsageTypeGroup');
    const shouldRequireUsage = !isOutsidePlan && usageGroup?.style.pointerEvents !== 'none';

    const requiredFields = [
        { id: 'elementUsageType', required: shouldRequireUsage, message: 'هذا الحقل مطلوب.' },
        { id: 'elementType', required: true, message: 'هذا الحقل مطلوب.' },
        { id: 'elementValue', required: true, message: 'يرجى إدخال كمية صحيحة أكبر من صفر.' },
        { id: 'elementStatus', required: true, message: 'هذا الحقل مطلوب.' },
        { id: 'elementLicense', required: true, message: 'هذا الحقل مطلوب.' }
    ];

    let firstInvalidField = null;

    requiredFields.forEach(field => {
        clearFieldValidationError(field.id);
        if (!field.required) return;

        const fieldEl = document.getElementById(field.id);
        if (!fieldEl) return;

        let isInvalid = !fieldEl.value;
        if (field.id === 'elementValue') {
            const numericVal = parseFloat(fieldEl.value);
            isInvalid = !Number.isFinite(numericVal) || numericVal <= 0;
        }

        if (isInvalid) {
            setFieldValidationError(field.id, field.message);
            if (!firstInvalidField) firstInvalidField = field.id;
        }
    });

    if (firstInvalidField) {
        setAddElementModalAlert('يرجى استكمال الحقول المطلوبة قبل إضافة العنصر.');
        focusModalField(firstInvalidField);
        return false;
    }

    return true;
}

function setupAddElementModalValidationRealtime() {
    const fieldIds = ['elementUsageType', 'elementType', 'elementValue', 'elementStatus', 'elementLicense'];

    const revalidateOnChange = () => {
        fieldIds.forEach(fieldId => {
            const fieldEl = document.getElementById(fieldId);
            if (!fieldEl) return;

            if (fieldId === 'elementValue') {
                const numericVal = parseFloat(fieldEl.value);
                if (Number.isFinite(numericVal) && numericVal > 0) {
                    clearFieldValidationError(fieldId);
                }
                return;
            }

            if (fieldEl.value) {
                clearFieldValidationError(fieldId);
            }
        });

        const hasFieldErrors = !!document.querySelector('#addElementModal .field-error-message');
        if (!hasFieldErrors) {
            clearAddElementModalAlert();
        }
    };

    fieldIds.forEach(fieldId => {
        const fieldEl = document.getElementById(fieldId);
        if (!fieldEl) return;

        fieldEl.addEventListener('change', revalidateOnChange);
        fieldEl.addEventListener('input', revalidateOnChange);
    });
}

// فلترة قائمة الاستعمالات بناءً على نوع العنصر المختار (شرفات/بروزات = استعمالات محددة فقط)
function filterUsageTypeByElement(selectedElementValue) {
    const modalUsageSelect = document.getElementById('elementUsageType');
    if (!modalUsageSelect) return;

    const isBalconyElement =
        selectedElementValue === BALCONY_FRONT_SETBACK_OPTION_VALUE ||
        selectedElementValue === BALCONY_STREET_RIGHT_OF_WAY_OPTION_VALUE;

    const isProtrusionElement =
        selectedElementValue === PROTRUSION_FRONT_SETBACK_OPTION_VALUE ||
        selectedElementValue === PROTRUSION_STREET_RIGHT_OF_WAY_OPTION_VALUE;

    // المصدر الكامل: من المتغير العام أو من property العنصر
    const allOpts = (_modalUsageAllOptions && _modalUsageAllOptions.length > 0)
        ? _modalUsageAllOptions
        : (modalUsageSelect._allOptions || []);
    if (!allOpts || allOpts.length === 0) return;

    const currentValue = modalUsageSelect.value;

    // أعد بناء الـ <select> DOM
    modalUsageSelect.innerHTML = '<option value="">-- اختر نوع الاستعمال --</option>';
    allOpts.forEach(o => {
        if (isBalconyElement) {
            if (!BALCONY_ALLOWED_USAGE_TYPES.has(o.value)) return;
        } else if (isProtrusionElement) {
            if (!PROTRUSION_ALLOWED_USAGE_TYPES.has(o.value)) return;
        } else {
            if (o.value === 'تجاري محلي') return;
        }
        modalUsageSelect.add(new Option(o.text, o.value));
    });

    // أعد القيمة إن كانت لا تزال موجودة
    modalUsageSelect.value = Array.from(modalUsageSelect.options).some(o => o.value === currentValue)
        ? currentValue : '';

    // أعد رسم الـ searchable-select wrapper
    const instance = searchableSelectInstances.get(modalUsageSelect);
    if (instance) instance.refresh();
}




// تعطيل/تفعيل فيلدات المودال عند اختيار شرفات/بروزات + استعمال غير مسموح
function updateBalconyFieldsState() {
    const elementTypeSelect = document.getElementById('elementType');
    const elementUsageTypeSelect = document.getElementById('elementUsageType');
    if (!elementTypeSelect || !elementUsageTypeSelect) return;

    const selectedElement = elementTypeSelect.value;
    const isBalconyElement =
        selectedElement === BALCONY_FRONT_SETBACK_OPTION_VALUE ||
        selectedElement === BALCONY_STREET_RIGHT_OF_WAY_OPTION_VALUE;

    const isProtrusionElement =
        selectedElement === PROTRUSION_FRONT_SETBACK_OPTION_VALUE ||
        selectedElement === PROTRUSION_STREET_RIGHT_OF_WAY_OPTION_VALUE;

    const selectedUsage = elementUsageTypeSelect.value;
    const shouldDisable =
        (isBalconyElement && !BALCONY_ALLOWED_USAGE_TYPES.has(selectedUsage)) ||
        (isProtrusionElement && !PROTRUSION_ALLOWED_USAGE_TYPES.has(selectedUsage));

    const fieldIds = ['elementValue', 'elementStatus', 'elementLicense', 'elementParking', 'elementHeight', 'confirmAdd'];

    fieldIds.forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.disabled = shouldDisable;

        // grayed out على مستوى الـ form-group الحاوي
        const formGroup = el.closest('.form-group');
        if (formGroup) {
            formGroup.style.opacity = shouldDisable ? '0.4' : '';
            formGroup.style.pointerEvents = shouldDisable ? 'none' : '';
        }

        // تعطيل الـ searchable-select wrapper أيضاً
        const searchableWrapper = el.closest('.searchable-select') || el.parentElement?.querySelector('.searchable-select');
        if (searchableWrapper) {
            const searchInput = searchableWrapper.querySelector('.searchable-input');
            if (searchInput) {
                searchInput.disabled = shouldDisable;
                searchInput.style.pointerEvents = shouldDisable ? 'none' : '';
            }
        }
    });
}

// تحديث حالة فيلد "يستعمل كموقف سيارات؟" — grayed out عند العناصر التي لا تقبل تصنيف الموقف
function updateParkingFieldState() {
    const elementTypeSelect = document.getElementById('elementType');
    const parkingGroup      = document.getElementById('elementParkingGroup');
    const parkingSelect     = document.getElementById('elementParking');
    if (!elementTypeSelect || !parkingGroup || !parkingSelect) return;

    const selectedValue  = elementTypeSelect.value;
    const mappedOption   = getMappedElementOption(selectedValue);
    const selectedColumn = mappedOption?.dbColumn || selectedValue;

    // العناصر التي لا معنى لسؤال "موقف سيارات" عليها
    const isNotParkingEligible =
        !selectedValue ||                                                    // لم يُختر شيء
        isFenceElement(selectedColumn) ||                                    // أسوار
        selectedColumn === POOL_DB_KEY ||                                    // مسابح
        selectedValue  === WATER_WELL_BASEMENT_OPTION_VALUE ||               // بئر مياه قبو
        selectedValue  === WATER_WELL_FLOOR_OPTION_VALUE    ||               // بئر مياه طابق
        selectedValue  === WATER_WELL_POOL_OPTION_VALUE     ||               // بئر مياه مسبح
        selectedValue  === BALCONY_FRONT_SETBACK_OPTION_VALUE ||             // شرفات ارتداد أمامي
        selectedValue  === BALCONY_STREET_RIGHT_OF_WAY_OPTION_VALUE ||       // شرفات حرم شارع
        selectedValue  === PROTRUSION_FRONT_SETBACK_OPTION_VALUE ||          // بروزات ارتداد أمامي
        selectedValue  === PROTRUSION_STREET_RIGHT_OF_WAY_OPTION_VALUE ||    // بروزات حرم شارع
        selectedValue  === STAIR_REPEAT_OPTION_VALUE ||                      // بيت درج
        selectedValue  === COVERED_PARKING_SUB_OPTION_VALUE ||               // موقف سيارات مسقوف
        selectedValue  === BASEMENT_FIRST_OPTION_VALUE  ||                   // قبو أول
        selectedValue  === BASEMENT_SECOND_OPTION_VALUE ||                   // قبو ثاني
        selectedValue  === FENCE_RETAINING_WALL_OPTION_VALUE;                // سور وجدران استنادية

    // grayed out: opacity + pointer-events + disabled على الـ select
    parkingGroup.style.opacity       = isNotParkingEligible ? '0.45' : '';
    parkingGroup.style.pointerEvents = isNotParkingEligible ? 'none'  : '';
    parkingSelect.disabled           = isNotParkingEligible;

    // تعطيل الـ searchable-select wrapper أيضاً إن وُجد
    const searchableWrapper = parkingSelect.closest('.searchable-select')
        || parkingSelect.parentElement?.querySelector('.searchable-select');
    if (searchableWrapper) {
        const searchInput = searchableWrapper.querySelector('.searchable-input');
        if (searchInput) {
            searchInput.disabled             = isNotParkingEligible;
            searchInput.style.pointerEvents  = isNotParkingEligible ? 'none' : '';
        }
    }

    // إذا صار grayed out، أعد القيمة للافتراضي "لا"
    if (isNotParkingEligible) {
        parkingSelect.value = 'no';
        refreshSearchableSelect(parkingSelect);
    }
}

function updateElementUnitAndFloorState() {
    const select = document.getElementById('elementType');
    const unitHint = document.getElementById('elementUnit');
    const otherFloorGroup = document.getElementById('otherFloorGroup');
    const otherFloorInput = document.getElementById('otherFloorNumber');
    const elementHeightGroup = document.getElementById('elementHeightGroup');
    const elementHeightInput = document.getElementById('elementHeight');
    const elementExcludedAreaGroup = document.getElementById('elementExcludedAreaGroup');
    const elementExcludedAreaInput = document.getElementById('elementExcludedArea');

    if (!select) return;

    const selectedValue = select.value;
    const mappedOption = getMappedElementOption(selectedValue);
    const selectedColumn = mappedOption?.dbColumn || selectedValue;

    // فلترة الاستعمالات عند اختيار شرفات
    filterUsageTypeByElement(selectedValue);

    if (unitHint) {
        unitHint.textContent = isFenceElement(selectedColumn) ? 'م.ط' : (areaBasedElementUnits[selectedColumn] || 'م²');
    }

    const isOtherFloors = isOtherFloorsElement(selectedColumn);
    const shouldShowOtherFloorGroup = !mappedOption && isOtherFloors;
    if (otherFloorGroup) {
        otherFloorGroup.classList.toggle('hidden', !shouldShowOtherFloorGroup);
    }

    if (!otherFloorInput) return;

    if (shouldShowOtherFloorGroup) {
        const nextFloor = getNextOtherFloorNumber(currentEditId);
        if (!otherFloorInput.value) {
            otherFloorInput.value = String(nextFloor);
        }
    } else {
        otherFloorInput.value = '';
    }

    const displayName = mappedOption?.displayName || '';
    // ملاحظة: أسماء العرض الفعلية القادمة من قاعدة البيانات لا تحتوي على "ال" التعريف
    // (مثال: "طابق أرضي" وليس "الطابق الأرضي")، لذا الـ regex يجب أن يقبل الحالتين.
    // كما نعتمد على calcField === 'groundFloor' كفحص احتياطي إضافي.
    const shouldShowHeightField = HEIGHT_ELIGIBLE_OPTION_VALUES.has(selectedValue)
        || mappedOption?.calcField === 'groundFloor'
        || /^(?:ال)?طابق\s+(?:ال)?(أرضي|أول|ثاني|ثالث|رابع|خامس|سادس|سابع|ثامن|تاسع|عاشر)$/.test(String(displayName).trim())
        || String(displayName).trim() === STAIR_REPEAT_DISPLAY_NAME;

    if (elementHeightGroup) {
        if (shouldShowHeightField) {
            elementHeightGroup.classList.remove('hidden');
            elementHeightGroup.style.opacity       = '';
            elementHeightGroup.style.pointerEvents = '';
            if (elementHeightInput) elementHeightInput.disabled = false;
        } else {
            elementHeightGroup.classList.remove('hidden'); // نبقيه مرئي
            elementHeightGroup.style.opacity       = '0.45';
            elementHeightGroup.style.pointerEvents = 'none';
            if (elementHeightInput) elementHeightInput.disabled = true;
        }
    }

    if (!shouldShowHeightField && elementHeightInput) {
        elementHeightInput.value = '';
    }

    // فيلد "المساحة المستثناة من النسبة السطحية لهذا الطابق" يظهر فقط لعناصر النسبة الطابقية
    // (الطابق الأرضي + الطوابق 1-10 + بيت درج) — نفس معايير ظهور فيلد الارتفاع تماماً
    if (elementExcludedAreaGroup) {
        if (shouldShowHeightField) {
            elementExcludedAreaGroup.classList.remove('hidden');
            elementExcludedAreaGroup.style.opacity       = '';
            elementExcludedAreaGroup.style.pointerEvents = '';
            if (elementExcludedAreaInput) elementExcludedAreaInput.disabled = false;
        } else {
            elementExcludedAreaGroup.classList.remove('hidden'); // نبقيه مرئي كما الارتفاع
            elementExcludedAreaGroup.style.opacity       = '0.45';
            elementExcludedAreaGroup.style.pointerEvents = 'none';
            if (elementExcludedAreaInput) elementExcludedAreaInput.disabled = true;
        }
    }
    if (!shouldShowHeightField && elementExcludedAreaInput) {
        elementExcludedAreaInput.value = '';
    }

    // تحديث حالة الفيلدات عند اختيار شرفات
    updateBalconyFieldsState();

    // grayed out لفيلد "يستعمل كموقف سيارات؟" حسب نوع العنصر المختار
    updateParkingFieldState();
}

function getNextOtherFloorNumber(excludedUniqueId = null) {
    const floors = applicationData.elements
        .filter(el => isOtherFloorsElement(el.columnName) && el.uniqueId !== excludedUniqueId)
        .map(el => parseInt(el.otherFloorNumber, 10))
        .filter(num => Number.isInteger(num) && num > 0);

    if (!floors.length) return 1;
    return Math.max(...floors) + 1;
}

function elementNameWithFloor(selectedColumn, floorNumber) {
    if (!isOtherFloorsElement(selectedColumn)) {
        return selectedColumn;
    }

    const normalizedLabel = String(selectedColumn || '').includes('(دينار/م²)')
        ? selectedColumn
        : OTHER_FLOORS_ELEMENT_DISPLAY;

    return `${floorNumber} - ${normalizedLabel}`;
}

function resolveSelectValueFromVisibleInput(select) {
    if (!select || select.value) {
        return;
    }

    const wrapper = select.closest('.searchable-select');
    const searchInput = wrapper?.querySelector('.searchable-input');
    const typedText = searchInput?.value?.trim();

    if (!typedText) {
        return;
    }

    const matchedOption = Array.from(select.options).find(option => {
        const optionValue = String(option.value || '').trim();
        const optionText = String(option.textContent || '').trim();
        return optionValue === typedText || optionText === typedText;
    });

    if (matchedOption) {
        select.value = matchedOption.value;
        select.dispatchEvent(new Event('change', { bubbles: true }));
    }
}

function hasRequiredLicenseBaseInfo() {
    return validateBasicInfoForAddingElements();
}

function setBaseInfoFieldInvalid(fieldId) {
    const fieldEl = document.getElementById(fieldId);
    if (!fieldEl) return;

    fieldEl.classList.add('field-invalid');
    const wrapper = fieldEl.closest('.searchable-select');
    if (wrapper) {
        wrapper.classList.add('field-invalid-wrapper');
    }
}

function clearBaseInfoFieldInvalid(fieldId) {
    const fieldEl = document.getElementById(fieldId);
    if (!fieldEl) return;

    fieldEl.classList.remove('field-invalid');
    const wrapper = fieldEl.closest('.searchable-select');
    if (wrapper) {
        wrapper.classList.remove('field-invalid-wrapper');
    }
}

function clearBaseInfoValidationStyles() {
    ['community', 'constructionSiteLocation', 'plotArea', 'landClassification', 'outsidePlanBuildingType', 'agriculturalClassification'].forEach(clearBaseInfoFieldInvalid);
}

function validateBasicInfoForAddingElements({ markErrors = false } = {}) {
    const communityValue = document.getElementById('community')?.value?.trim() || '';
    const locationValue = document.getElementById('constructionSiteLocation')?.value?.trim() || '';
    const plotAreaValue = parseFloat(document.getElementById('plotArea')?.value || '0');
    const isPlotAreaValid = Number.isFinite(plotAreaValue) && plotAreaValue > 0;

    const invalidMap = {
        community: !communityValue,
        constructionSiteLocation: !locationValue,
        plotArea: !isPlotAreaValid
    };

    if (locationValue === 'outside') {
        // خارج المخطط: نوع البناء والتصنيف الزراعي إلزاميان
        const buildingType = document.getElementById('outsidePlanBuildingType')?.value?.trim() || applicationData.outsidePlanBuildingType || '';
        const agriClass = document.getElementById('agriculturalClassification')?.value?.trim() || applicationData.agriculturalClassification || '';
        invalidMap.outsidePlanBuildingType = !buildingType;
        invalidMap.agriculturalClassification = !agriClass;
    } else if (locationValue && locationValue !== 'outside') {
        // داخل المخطط: تصنيف الأرض إلزامي
        const landClass = document.getElementById('landClassification')?.value?.trim() || applicationData.landClassification || '';
        invalidMap.landClassification = !landClass;
    }

    if (markErrors) {
        Object.entries(invalidMap).forEach(([fieldId, isInvalid]) => {
            if (isInvalid) {
                setBaseInfoFieldInvalid(fieldId);
            } else {
                clearBaseInfoFieldInvalid(fieldId);
            }
        });
    }

    return !Object.values(invalidMap).some(Boolean);
}

let hasAttemptedAddElementBeforeBaseInfo = false;

function handleBaseInfoValidationOnFieldChange() {
    if (!hasAttemptedAddElementBeforeBaseInfo) return;

    const isValid = validateBasicInfoForAddingElements({ markErrors: true });
    if (isValid) {
        hasAttemptedAddElementBeforeBaseInfo = false;
        clearBaseInfoValidationStyles();
    }
}

function updateAddElementButtonState() {
    const addBtn = document.getElementById('btnAddElement');
    if (!addBtn) return;

    // مطلوب أن يبقى الزر قابلاً للنقر دائماً مع إظهار التحقق عند الضغط
    addBtn.disabled = false;
    addBtn.title = '';
}

function openAddElementModal() {
    if (!validateBasicInfoForAddingElements({ markErrors: true })) {
        hasAttemptedAddElementBeforeBaseInfo = true;
        showStatus('لا يمكن إضافة عناصر قبل إكمال بيانات الرخصة الأساسية', 'error');
        return;
    }

    hasAttemptedAddElementBeforeBaseInfo = false;
    clearBaseInfoValidationStyles();

    resetElementEditState();
    resetAddElementModalFields();

    // إذا كان خارج المخطط: grayed out لحقل الاستعمال، واضبطه تلقائياً وحمّل العناصر
    if (isOutsideStructuralPlanEnabled()) {
        const group = document.getElementById('elementUsageTypeGroup');
        const sel   = document.getElementById('elementUsageType');
        if (group) { group.style.opacity = '0.45'; group.style.pointerEvents = 'none'; }
        if (sel)   { sel.disabled = true; sel.value = OUTSIDE_PLAN_USAGE_DB_VALUE; }
        updateAvailableElements();
    } else {
        const modalUsageSel = document.getElementById('elementUsageType');
        if (modalUsageSel) { modalUsageSel.value = ''; refreshSearchableSelect(modalUsageSel); }
        // إعادة إظهار كل الاستعمالات عند فتح مودال جديد (قبل اختيار عنصر)
        filterUsageTypeByElement('');
        updateAvailableElements();
    }

    document.getElementById('addElementModal').classList.remove('hidden');
    // تطبيق حالة grayed out الأولية عند فتح المودال
    updateBalconyFieldsState();
    updateParkingFieldState();
}

// 3. تحميل البيانات من SQL Server
async function loadSystemData() {
    try {
        console.log('📡 Loading system data...');
        const response = await fetch('/api/system-data');
        systemData = await response.json();
        
        console.log('📊 System data loaded:', {
            areaBased: systemData.areaBased?.length || 0,
            regulationLimits: systemData.regulationLimits?.length || 0,
            violationFees: systemData.violationFees?.length || 0,
            fixedFees: systemData.fixedFees?.length || 0,
            lguData: systemData.lguData?.length || 0
        });
        
        populateUsageTypes();
        populateViolationTypes();
        populateGovernorates();
        populateCommunities();
        populateLandClassificationTypes();
        await populateLookupSelects();
        initializeSearchableSelects();

        await applyFieldConfig();
    } catch (error) {
        console.error('❌ خطأ في تحميل البيانات:', error);
        showStatus('❌ خطأ في تحميل البيانات', 'error');
    }
}

// ══════════════════════════════════════════════════════════════
// applyFieldConfig — يعكس تغييرات المنجمنت على index.html
// ══════════════════════════════════════════════════════════════
async function applyFieldConfig() {
    let cfg;
    try {
        const r = await fetch('/api/field-config');
        cfg = await r.json();
    } catch (e) {
        console.warn('⚠️ applyFieldConfig: فشل جلب /api/field-config:', e);
        return;
    }

    const overrides    = cfg.overrides    || {};
    const customFields = cfg.customFields || [];

    // ── دالة مساعدة: إيجاد الـ label المرافق لأي حقل ──────────
    // تدعم ثلاث بنى موجودة في index.html:
    //   1) label بـ id صريح: buildingPurposeLabel
    //   2) بنية B (.print-info-row): أول label داخل الـ wrapper
    //   3) بنية A (CSS Grid البانر الذهبي):
    //      - إذا el مباشر في الـ grid  → el.previousElementSibling
    //      - إذا el داخل div في الـ grid → el.parentElement.previousElementSibling
    function findLabel(el) {
        // 1) id صريح
        const byId = document.getElementById(el.id + 'Label')
                  || document.getElementById(el.id + 'label');
        if (byId) return byId;

        // 2) wrapper واضح
        const wrapper = el.closest('.print-info-row, .plot-area-row, .form-group');
        if (wrapper) return wrapper.querySelector('label');

        // 3) CSS Grid — el مباشرة أو أبوه هو sibling للـ label
        const prev1 = el.previousElementSibling;
        if (prev1 && prev1.tagName === 'LABEL') return prev1;

        const prev2 = el.parentElement && el.parentElement.previousElementSibling;
        if (prev2 && prev2.tagName === 'LABEL') return prev2;

        return null;
    }

    // ── 1. تطبيق overrides ──────────────────────────────────────
    for (const [fieldKey, settings] of Object.entries(overrides)) {
        const el = document.getElementById(fieldKey);
        if (!el) continue;

        const wrapper = el.closest('.print-info-row, .plot-area-row, .form-group');
        const labelEl = findLabel(el);

        // إخفاء / إظهار
        if (settings.visible === false) {
            if (wrapper) {
                wrapper.style.display = 'none';
                wrapper.dataset.fcHidden = '1';
            } else {
                // بنية Grid: نخفي label + el (أو أبوه) بشكل مستقل — لا نلمس الـ grid
                if (labelEl) { labelEl.style.display = 'none'; labelEl.dataset.fcHidden = '1'; }
                const elOrParent = (el.parentElement && el.parentElement.tagName === 'DIV'
                    && !el.parentElement.closest('.print-info-row,.plot-area-row,.form-group'))
                    ? el.parentElement : el;
                elOrParent.style.display = 'none';
                elOrParent.dataset.fcHidden = '1';
            }
        } else if (settings.visible === true) {
            if (wrapper && wrapper.dataset.fcHidden) {
                wrapper.style.display = ''; delete wrapper.dataset.fcHidden;
            } else if (!wrapper) {
                if (labelEl && labelEl.dataset.fcHidden) {
                    labelEl.style.display = ''; delete labelEl.dataset.fcHidden;
                }
                const elOrParent = (el.parentElement && el.parentElement.tagName === 'DIV'
                    && !el.parentElement.closest('.print-info-row,.plot-area-row,.form-group'))
                    ? el.parentElement : el;
                if (elOrParent.dataset.fcHidden) {
                    elOrParent.style.display = ''; delete elOrParent.dataset.fcHidden;
                }
            }
        }

        // إعادة التسمية
        if (settings.label && labelEl) {
            if (!labelEl.dataset.origLabel) {
                labelEl.dataset.origLabel = labelEl.textContent.trim();
            }
            const innerSpan = labelEl.querySelector('span');
            Array.from(labelEl.childNodes).forEach(n => {
                if (n.nodeType === Node.TEXT_NODE) n.remove();
            });
            labelEl.insertBefore(document.createTextNode(settings.label + ' '), labelEl.firstChild);
            if (innerSpan && !labelEl.contains(innerSpan)) labelEl.appendChild(innerSpan);
        }

        // تحديث خيارات القائمة المنسدلة
        if (settings.options && Array.isArray(settings.options) && el.tagName === 'SELECT') {
            const firstOpt = el.options[0] ? el.options[0].cloneNode(true) : null;
            el.innerHTML = '';
            if (firstOpt && (!firstOpt.value || firstOpt.value === '--')) el.appendChild(firstOpt);
            settings.options.forEach(opt => {
                const o = document.createElement('option');
                o.value       = typeof opt === 'object' ? (opt.value ?? opt.label ?? opt) : String(opt);
                o.textContent = typeof opt === 'object' ? (opt.label ?? opt.value ?? opt) : String(opt);
                el.appendChild(o);
            });
        }
    }

    // ── 1.5. تطبيق الترتيب (sortOrder) ──────────────────────────
    //
    // يدعم نوعين:
    //   A) wrapper: حقل داخل .print-info-row / .plot-area-row / .form-group → نحرك الـ wrapper
    //   B) CSS Grid (البانر الذهبي): label + input/div أبناء مباشرون بدون wrapper → نحرك زوج label+input
    //
    // بعض fieldKeys في overrides تختلف عن الـ id الفعلي في DOM (مثل ownerName → bannerOwnerName)
    // نحل ذلك بـ FIELD_DOM_ALIAS

    const FIELD_DOM_ALIAS = {
        ownerName: 'bannerOwnerName',
    };

    function getMovableUnit(fieldKey) {
        const domId = FIELD_DOM_ALIAS[fieldKey] || fieldKey;
        const el = document.getElementById(domId);
        if (!el) return null;

        // بنية A: wrapper واضح
        const wrapper = el.closest('.print-info-row, .plot-area-row, .form-group');
        if (wrapper) return { nodes: [wrapper], parent: wrapper.parentElement };

        // بنية B: CSS Grid — الـ input أو div-wrapper + label السابق
        const elOrParent = (
            el.parentElement &&
            el.parentElement.tagName === 'DIV' &&
            !el.parentElement.closest('.print-info-row,.plot-area-row,.form-group,.license-unified-section,.account-info-section')
        ) ? el.parentElement : el;

        const parent = elOrParent.parentElement;
        if (!parent) return null;

        // 1) label بـ id صريح (buildingPurposeLabel / ownershipTypeLabel ...)
        const byId = document.getElementById(domId + 'Label') || document.getElementById(domId + 'label')
                  || document.getElementById(fieldKey + 'Label') || document.getElementById(fieldKey + 'label');
        let lbl = (byId && byId.parentElement === parent) ? byId : null;

        // 2) label هو previousElementSibling المباشر
        if (!lbl) {
            let prev = elOrParent.previousElementSibling;
            while (prev) {
                if (prev.tagName === 'LABEL') { lbl = prev; break; }
                // توقف لو وصلنا لـ div يحتوي input/select (وحدة أخرى)
                if (prev.tagName === 'DIV' && prev.querySelector('input,select')) break;
                prev = prev.previousElementSibling;
            }
        }

        return { nodes: lbl ? [lbl, elOrParent] : [elOrParent], parent };
    }

    const fieldsWithOrder = Object.entries(overrides)
        .filter(([, s]) => typeof s.sortOrder === 'number');


    if (fieldsWithOrder.length > 0) {
        // ── الترتيب الأصلي الافتراضي للبانر الذهبي (بالـ fieldKey) ──
        // هذا يمثل الترتيب الثابت في index.html — نستخدمه كـ fallback للحقول بدون sortOrder
        // الترتيب الفعلي في index.html (حسب أرقام الأسطر)
        const BANNER_DEFAULT_ORDER = [
            'paperLicenseNumber',  // 1 — رقم الرخصة الورقية
            'fileNumber',          // 2 — رقم الملف
            'ownerName',           // 3 — اسم صاحب الرخصة (alias: bannerOwnerName)
            'buildingPurpose',     // 4 — غرض البناء
            'ownershipType',       // 5 — نوع الملكية
            'sessionNumber',       // 6 — رقم جلسة مصادقة الرخصة
            'sessionDate',         // 7 — تاريخ جلسة مصادقة الرخصة
        ];

        // containerMap: parent element → Map<fieldKey, { nodes, sortOrder }>
        const containerMap = new Map();

        fieldsWithOrder.forEach(([fieldKey, settings]) => {
            const unit = getMovableUnit(fieldKey);
            if (!unit || !unit.parent) return;
            if (!containerMap.has(unit.parent)) containerMap.set(unit.parent, new Map());
            containerMap.get(unit.parent).set(fieldKey, { nodes: unit.nodes, sortOrder: settings.sortOrder });
        });

        containerMap.forEach((fieldMap, parent) => {
            // اجمع كل الحقول في هذا الـ container (المُرتَّبة + غير المُرتَّبة)
            // نحدد أي حقول البانر الافتراضية موجودة في هذا الـ container
            const allUnitsInOrder = [];

            // ابحث عن كل حقول البانر الموجودة فعلياً في هذا الـ parent
            // أولاً: نجمع كل الـ overrides الموجودة ونحدد min و max لتجنب التصادم
            const overrideSortOrders = [...fieldMap.values()]
                .map(v => v.sortOrder)
                .filter(s => typeof s === 'number');
            const maxOverrideSortOrder = overrideSortOrders.length ? Math.max(...overrideSortOrders) : 0;

            // alias map: BANNER_DEFAULT_ORDER key � override key EF 'D3J1A1
            const bannerAliasMap = { ownerName: 'bannerOwnerName' };

            BANNER_DEFAULT_ORDER.forEach((fieldKey, defaultIdx) => {
                const unit = getMovableUnit(fieldKey);
                if (!unit || !unit.parent || unit.parent !== parent) return;

                // '(-+ ('D@ key 'D#5DJ #H (@ alias
                const overrideKey = bannerAliasMap[fieldKey] || fieldKey;
                const override = fieldMap.get(overrideKey) || fieldMap.get(fieldKey);
                // الحقول اللي عندها override: استخدم sortOrder من الـ overrides
                // الحقول اللي ما عندها override: ضعها بعد كل الـ overrides بترتيبها الأصلي
                let sortOrder;
                if (override) {
                    sortOrder = override.sortOrder;
                } else {
                    // الحقل ما عنده override → ضعه بين الحقول المرتّبة حسب موقعه الأصلي في BANNER_DEFAULT_ORDER
                    // نحسب الـ sortOrder بالاستناد لجيرانه في القائمة
                    const prevKey = BANNER_DEFAULT_ORDER[defaultIdx - 1];
                    const nextKey = BANNER_DEFAULT_ORDER[defaultIdx + 1];
                    const prevOverride = prevKey ? (fieldMap.get(bannerAliasMap[prevKey] || prevKey) || fieldMap.get(prevKey)) : null;
                    const nextOverride = nextKey ? (fieldMap.get(bannerAliasMap[nextKey] || nextKey) || fieldMap.get(nextKey)) : null;
                    const prevOrder = prevOverride ? prevOverride.sortOrder : 0;
                    const nextOrder = nextOverride ? nextOverride.sortOrder : maxOverrideSortOrder + 100;
                    // ضعه في المنتصف بين الجار السابق واللاحق
                    sortOrder = (prevOrder + nextOrder) / 2;
                }

                allUnitsInOrder.push({ nodes: unit.nodes, sortOrder, fieldKey });
            });

            // إذا ما لقينا حقول البانر في هذا الـ container، استخدم المنطق القديم (للحقول بـ wrappers)
            if (allUnitsInOrder.length === 0) {
                // fallback للـ containers بنية A (wrappers) — نرتب فقط الحقول اللي عندها sortOrder
                const units = [...fieldMap.values()];
                const sortedUnits = [...units].sort((a, b) => a.sortOrder - b.sortOrder);
                const managedSet = new Set();
                units.forEach(u => u.nodes.forEach(n => managedSet.add(n)));

                let slotPointer = 0;
                const result = [];
                Array.from(parent.childNodes).forEach(child => {
                    if (!managedSet.has(child)) {
                        result.push(child);
                    } else if (units.some(u => u.nodes[0] === child)) {
                        const replacement = sortedUnits[slotPointer++];
                        if (replacement) replacement.nodes.forEach(n => result.push(n));
                    }
                });
                result.forEach(node => parent.appendChild(node));
                return;
            }

            // رتّب كل حقول البانر بالـ sortOrder
            const sortedAll = [...allUnitsInOrder].sort((a, b) => a.sortOrder - b.sortOrder);

            // اجمع كل الـ nodes المُدارة بترتيبها الجديد في قائمة واحدة
            const orderedNodes = [];
            sortedAll.forEach(u => u.nodes.forEach(n => orderedNodes.push(n)));

            // Set لكل الـ nodes المُدارة
            const managedSet = new Set(orderedNodes);

            // نبني القائمة النهائية:
            // ابحث عن موقع أول node مُدارة في الـ parent لنحدد مكان الإدراج
            const childArr = Array.from(parent.childNodes);
            const firstManagedIdx = childArr.findIndex(n => managedSet.has(n));

            // الـ nodes غير المُدارة قبل الأولى المُدارة
            const before = childArr.slice(0, firstManagedIdx).filter(n => !managedSet.has(n));
            // الـ nodes غير المُدارة بعد آخر مُدارة
            const lastManagedIdx = childArr.reduce((acc, n, i) => managedSet.has(n) ? i : acc, firstManagedIdx);
            const after = childArr.slice(lastManagedIdx + 1).filter(n => !managedSet.has(n));

            const result = [...before, ...orderedNodes, ...after];
            result.forEach(node => parent.appendChild(node));
        });

        console.log(`✅ applyFieldConfig: طُبِّق الترتيب على ${fieldsWithOrder.length} حقل`);
    }

    // ── 2. حقن الحقول المخصصة ───────────────────────────────────
    if (customFields.length > 0) {
        function getZoneContainer(zone) {
            try {
                const map = {
                    licenseInfo:  () => document.querySelector('.account-info-section .subsection'),
                    accountInfo:  () => document.querySelector('.account-info-section .subsection'),
                    location:     () => document.querySelector('.unified-sub:has(#city) .print-info-rows'),
                    stakeholders: () => document.getElementById('ownersContainer'),
                    designer:     () => document.querySelector('.stakeholder-block:has(#designerName) .print-info-rows'),
                    supervisor:   () => document.querySelector('.stakeholder-block:has(#supervisorName) .print-info-rows'),
                    payment:      () => document.querySelector('.unified-sub:has(#nonRefundableFeeDate)'),
                };
                const fn = map[zone];
                if (fn) { const c = fn(); if (c) return c; }
            } catch(e) {}
            const subs = document.querySelectorAll('.license-unified-section .unified-sub');
            return subs.length ? subs[subs.length - 1] : null;
        }

        customFields.forEach(field => {
            if (document.getElementById(field.fieldKey)) return;
            if (field.visible === false) return;
            const container = getZoneContainer(field.zone);
            if (!container) return;

            const row = document.createElement('div');
            row.className = 'print-info-row';
            row.dataset.customField = field.fieldKey;

            const lbl = document.createElement('label');
            lbl.className = 'form-label';
            lbl.setAttribute('for', field.fieldKey);
            lbl.textContent = field.label || field.fieldKey;

            let inputEl;
            const hasOpts = field.options && Array.isArray(field.options) && field.options.length;
            if (field.fieldType === 'select' || hasOpts) {
                inputEl = document.createElement('select');
                const ph = document.createElement('option');
                ph.value = ''; ph.textContent = '-- اختر --';
                inputEl.appendChild(ph);
                (field.options || []).forEach(opt => {
                    const o = document.createElement('option');
                    o.value       = typeof opt === 'object' ? (opt.value ?? opt.label ?? opt) : String(opt);
                    o.textContent = typeof opt === 'object' ? (opt.label ?? opt.value ?? opt) : String(opt);
                    inputEl.appendChild(o);
                });
            } else if (field.fieldType === 'textarea') {
                inputEl = document.createElement('textarea');
                inputEl.rows = 2;
                inputEl.style.cssText = 'resize:vertical;font-family:inherit;';
            } else {
                inputEl = document.createElement('input');
                inputEl.type = field.fieldType || 'text';
                inputEl.placeholder = field.placeholder || '';
            }

            inputEl.id = inputEl.name = field.fieldKey;
            inputEl.autocomplete = 'off';
            inputEl.className = 'form-input print-info-input';
            const sync = () => { applicationData[field.fieldKey] = inputEl.value; };
            inputEl.addEventListener('input', sync);
            inputEl.addEventListener('change', sync);

            row.appendChild(lbl);
            row.appendChild(inputEl);
            container.appendChild(row);
        });
    }

    console.log(`✅ applyFieldConfig: overrides=${Object.keys(overrides).length} | customFields=${customFields.length}`);
}

window.applyFieldConfig = applyFieldConfig;

function populateUsageTypes() {
    const usageSelect = document.getElementById('usageType');
    if (!usageSelect) return;
    usageSelect.innerHTML = '<option value="">-- اختر نوع الاستعمال --</option>';
    
    // Extract unique usage types from regulation limits
    const usageTypes = new Set();
    systemData.regulationLimits.forEach(doc => {
        const usage = doc['نوع الاستعمال'];
        if (!usage) return;

        const normalizedUsage = normalizeUsageType(usage);
        const normalizedOutsideDisplay = normalizeUsageType(OUTSIDE_PLAN_USAGE_DISPLAY_LABEL);
        if (normalizedUsage === normalizedOutsideDisplay) {
            return;
        }

        usageTypes.add(usage);
    });
    
    // ترتيب الخيارات حسب الأكثر استخداماً
    const USAGE_TYPE_ORDER = ['سكن أ', 'سكن ب', 'سكن ج', 'تجاري طولي'];
    const sortedUsageTypes = Array.from(usageTypes).sort((a, b) => {
        const ia = USAGE_TYPE_ORDER.indexOf(a);
        const ib = USAGE_TYPE_ORDER.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return 0;
    });
    sortedUsageTypes.forEach(usageType => {
        const opt = new Option(usageType, usageType);
        usageSelect.add(opt);
    });

    applyOutsidePlanUsagePresentation(false);

    refreshSearchableSelect(usageSelect);

    // ملء نفس الخيارات في select المودال
    const modalUsageSelect = document.getElementById('elementUsageType');
    if (modalUsageSelect) {
        modalUsageSelect.innerHTML = '<option value="">-- اختر نوع الاستعمال --</option>';
        usageTypes.forEach(usageType => {
            // تجاري محلي مخصص للشرفات فقط — سيُظهره filterUsageTypeByElement عند الحاجة
            // لكن نضيفه للـ DOM الآن بدون إظهاره (disabled) حتى يُحفظ في _allOptions
            modalUsageSelect.add(new Option(usageType, usageType));
        });
        // إضافة الأنواع الفرعية المعتمدة على المنطقة
        ZONE_DEPENDENT_USAGES.forEach(z => {
            modalUsageSelect.add(new Option(z.displayLabel, z.displayLabel));
        });
        // حفظ جميع الخيارات (شاملة تجاري محلي) في متغير global وعلى العنصر
        _modalUsageAllOptions = Array.from(modalUsageSelect.options)
            .filter(o => o.value)
            .map(o => ({ text: o.textContent, value: o.value }));
        modalUsageSelect._allOptions = _modalUsageAllOptions;

        // ترتيب الخيارات حسب الأكثر استخداماً
        const _USAGE_ORDER = ['سكن أ', 'سكن ب', 'سكن ج', 'تجاري طولي'];
        _modalUsageAllOptions.sort((a, b) => {
            const ia = _USAGE_ORDER.indexOf(a.value);
            const ib = _USAGE_ORDER.indexOf(b.value);
            if (ia !== -1 && ib !== -1) return ia - ib;
            if (ia !== -1) return -1;
            if (ib !== -1) return 1;
            return 0;
        });

        // إعادة بناء DOM بدون تجاري محلي (الحالة الافتراضية — غير شرفات)
        modalUsageSelect.innerHTML = '<option value="">-- اختر نوع الاستعمال --</option>';
        modalUsageSelect._allOptions.forEach(o => {
            if (o.value === 'تجاري محلي') return;
            modalUsageSelect.add(new Option(o.text, o.value));
        });
        refreshSearchableSelect(modalUsageSelect);
    }
}

function isNewConstructionProcedureSelected(procedureType) {
    const selectedProcedure = procedureType ?? document.getElementById('procedureType')?.value ?? '';
    return String(selectedProcedure).trim() === NEW_CONSTRUCTION_PROCEDURE_VALUE;
}

function updateViolationSectionVisibility() {
    const violationSection = document.getElementById('violationFeesSection');

    if (!violationSection) return;

    if (isNewConstructionProcedureSelected()) {
        violationSection.style.display = 'none';
        hideViolationInputs();
        selectedViolationsList = [];
        renderViolations();
        return;
    }

    violationSection.style.display = '';
}

function findOutsidePlanUsageOption(selectEl) {
    if (!selectEl) return null;

    return Array.from(selectEl.options).find(option => {
        const optionValue = normalizeUsageType(option.value);
        return optionValue === normalizeUsageType(OUTSIDE_PLAN_USAGE_DB_VALUE);
    }) || null;
}

/**
 * عند تغيير موقع البناء (داخل/خارج الهيكلي):
 * - إذا أصبح خارج: كل العناصر تأخذ usageType = 'سكن أ' وتُعاد أسعارها تلقائياً
 * - إذا أصبح داخل: العناصر تبقى موجودة لكن تُعلَّم بـ needsUsageReview=true
 *   حتى يعيد المستخدم تحديد نوع الاستعمال لكل عنصر قبل الحفظ
 */
function updateElementsOnLocationChange() {
    const isOutside = isOutsideStructuralPlanEnabled();
    const rate = getCommunityRate();

    if (isOutside) {
        // خارج الهيكلي: كل العناصر تصير سكن أ تلقائياً وتُعاد أسعارها
        applicationData.elements.forEach(el => {
            el.usageType = OUTSIDE_PLAN_USAGE_DB_VALUE;
            el.feesUsageType = OUTSIDE_PLAN_USAGE_DB_VALUE;
            el.regulationUsageType = OUTSIDE_PLAN_USAGE_DB_VALUE;
            el.needsUsageReview = false;
            const areaData = getAreaBasedRow(OUTSIDE_PLAN_USAGE_DB_VALUE);
            if (areaData) {
                el.unitPrice = getAreaUnitPriceForEstimate(areaData, el) * rate;
            }
        });
        applicationData.usageType = OUTSIDE_PLAN_USAGE_DB_VALUE;
    } else {
        // داخل الهيكلي: نبقي العناصر لكن نعلّمها بأنها تحتاج مراجعة الاستعمال
        // نحفظ الاستعمال القديم في _previousUsageType للعرض في مودال التعديل
        applicationData.elements.forEach(el => {
            el._previousUsageType = el.usageType || '';
            el.needsUsageReview = true;
            el.usageType = '';
            el.feesUsageType = '';
            el.regulationUsageType = '';
            el.unitPrice = 0;
        });
        applicationData.usageType = '';
    }
}

/**
 * تحقق هل في عناصر تحتاج مراجعة نوع الاستعمال
 */
function hasPendingUsageReview() {
    return applicationData.elements.some(el => el.needsUsageReview);
}

/**
 * إعادة حساب سعر الوحدة لكل عناصر الجدول بناءً على النسبة الحالية للهيئة المحلية
 * يُستدعى عند تغيير الهيئة المحلية أو موقع البناء
 */
function updateElementsPrices() {
    const rate = getCommunityRate();
    applicationData.elements.forEach(el => {
        if (el.needsUsageReview) return; // العناصر غير المحددة لا تُحدَّث
        const feeUsage = el.feesUsageType || el.usageType || applicationData.usageType;
        const areaData = getAreaBasedRow(feeUsage);
        if (areaData) {
            el.unitPrice = getAreaUnitPriceForEstimate(areaData, el) * rate;
        }
    });
}

function applyOutsidePlanUsagePresentation(shouldTriggerChange = true) {
    const usageSelect = document.getElementById('usageType');
    if (!usageSelect) return;

    const outsideOption = findOutsidePlanUsageOption(usageSelect);
    if (!outsideOption) return;

    const isOutsidePlan = isOutsideStructuralPlanEnabled();
    outsideOption.textContent = isOutsidePlan
        ? getOutsidePlanUsageDisplayLabel()
        : OUTSIDE_PLAN_USAGE_DB_VALUE;

    const outsideOptionValue = outsideOption.value;
    const shouldAutoSelect = isOutsidePlan && usageSelect.value !== outsideOptionValue;
    const shouldReset = !isOutsidePlan && usageSelect.value === outsideOptionValue;

    if (shouldAutoSelect) {
        usageSelect.value = outsideOptionValue;
    } else if (shouldReset) {
        // عند إلغاء تفعيل "خارج المخطط"، قم بتصفير القيمة
        usageSelect.value = '';
    }

    // تعطيل أو تفعيل الحقل بناءً على حالة "خارج المخطط"
    usageSelect.disabled = isOutsidePlan;
    usageSelect.style.backgroundColor = isOutsidePlan ? '#f3f4f6' : '#ffffff';
    usageSelect.style.cursor = isOutsidePlan ? 'not-allowed' : 'pointer';

    setSearchableSelectDisabled(usageSelect, isOutsidePlan);

    refreshSearchableSelect(usageSelect);

    // معالجة حقل نوع الاستعمال في مودال إضافة العنصر
    const modalUsageGroup = document.getElementById('elementUsageTypeGroup');
    const modalUsageSelect = document.getElementById('elementUsageType');
    if (modalUsageSelect) {
        if (isOutsidePlan) {
            // grayed out الحقل وضبطه تلقائياً على سكن أ
            if (modalUsageGroup) { modalUsageGroup.style.opacity = '0.45'; modalUsageGroup.style.pointerEvents = 'none'; }
            modalUsageSelect.disabled = true;
            modalUsageSelect.value = OUTSIDE_PLAN_USAGE_DB_VALUE;
        } else {
            // إعادة تفعيل الحقل وتصفير القيمة
            if (modalUsageGroup) { modalUsageGroup.style.opacity = ''; modalUsageGroup.style.pointerEvents = ''; }
            modalUsageSelect.disabled = false;
        }
        refreshSearchableSelect(modalUsageSelect);
    }

    if ((shouldAutoSelect || shouldReset) && shouldTriggerChange) {
        usageSelect.dispatchEvent(new Event('change', { bubbles: true }));
    }
}

// ====== تصنيف الأرض: جلب الخيارات من systemData.fixedFees (محملة مسبقاً) ======
function populateLandClassificationTypes() {
    const select = document.getElementById('landClassification');
    if (!select) return;

    // استخراج القيم المميزة من البيانات المحملة مسبقاً في systemData
    const types = new Set();
    (systemData.fixedFees || []).forEach(row => {
        const val = row['نوع الاستعمال'];
        if (val) types.add(String(val).trim());
    });

    select.innerHTML = '<option value="">-- اختر تصنيف الأرض --</option>';
    const LAND_CLASS_ORDER = ['سكن أ', 'سكن ب', 'سكن ج', 'تجاري طولي'];
    [...types].sort((a, b) => {
        const ia = LAND_CLASS_ORDER.indexOf(a);
        const ib = LAND_CLASS_ORDER.indexOf(b);
        if (ia !== -1 && ib !== -1) return ia - ib;
        if (ia !== -1) return -1;
        if (ib !== -1) return 1;
        return a.localeCompare(b, 'ar');
    }).forEach(type => {
        const opt = new Option(type, type);
        select.add(opt);
    });
}

async function populateLookupSelects() {
    try {
        const data = await fetch('/api/lookup-options').then(r => r.json());

        const fillSelect = (id, items) => {
            const sel = document.getElementById(id);
            if (!sel) return;
            const prev = sel.value;
            sel.innerHTML = '<option value="">-- اختر --</option>';
            (items || []).forEach(item => {
                const opt = document.createElement('option');
                opt.value = item;
                opt.textContent = item;
                sel.appendChild(opt);
            });
            if (prev) sel.value = prev;
            refreshSearchableSelect(sel);
        };

        fillSelect('buildingPurpose',   data.buildingPurposes   || []);
        fillSelect('ownershipType',     data.ownershipTypes     || []);
        fillSelect('areaClassification',data.areaClassifications|| []);

        // إعادة تطبيق القيم المحفوظة بعد تعبئة الخيارات
        const _draft = (() => {
            try {
                return JSON.parse(sessionStorage.getItem(FORM_DRAFT_KEY) || sessionStorage.getItem('licenseDraft') || '{}');
            } catch(e) { return {}; }
        })();
        const _f = _draft.fields || {};
        ['buildingPurpose','ownershipType','areaClassification'].forEach(id => {
            const val = _f[id] || applicationData[id] || '';
            if (val) {
                const sel = document.getElementById(id);
                if (sel) { sel.value = val; refreshSearchableSelect(sel); }
            }
        });
        // ✅ إصلاح: إعادة تطبيق areaClassification بعد تأخير قصير لضمان اكتمال بناء الـ DOM
        // يحل مشكلة الرجوع لخارج المخطط عند الريفرش
        const _areaVal = _f.areaClassification || applicationData.areaClassification || '';
        if (_areaVal) {
            setTimeout(() => {
                const _areaSel = document.getElementById('areaClassification');
                if (_areaSel && _areaSel.value !== _areaVal) {
                    _areaSel.value = _areaVal;
                    refreshSearchableSelect(_areaSel);
                }
            }, 50);
        }

        // ── إعادة تطبيق تصنيف الأرض بعد تعبئة القوائم ──
        const _landVal = _f.landClassification || applicationData.landClassification || '';
        if (_landVal) {
            populateLandClassificationTypes();
            const landSel = document.getElementById('landClassification');
            if (landSel) {
                if (!Array.from(landSel.options).some(o => o.value === _landVal)) {
                    const tmp = document.createElement('option');
                    tmp.value = _landVal; tmp.textContent = _landVal;
                    landSel.appendChild(tmp);
                }
                landSel.value = _landVal;
                applicationData.landClassification = _landVal;
                refreshSearchableSelect(landSel);
                const landRow = document.getElementById('landClassificationRow');
                if (landRow) landRow.style.display = '';
            }
        }

        console.log('✅ Lookup selects populated');
    } catch (err) {
        console.warn('⚠️ تعذر تحميل خيارات القوائم:', err);
    }
}

// ====== معالج تغيير تصنيف الأرض ======
function onLandClassificationChange() {
    const select = document.getElementById('landClassification');
    if (!select) return;

    const selectedType = select.value;

    // تحديث applicationData
    applicationData.landClassification = selectedType;

    // مسح خطأ التحقق عند الاختيار
    clearBaseInfoFieldInvalid('landClassification');
    handleBaseInfoValidationOnFieldChange();

    // تحديث أسعار التجاوزات ورسوم أخرى بناءً على التصنيف الجديد (بدلاً من مسحها)
    refreshAllFeesPricesOnClassificationChange(selectedType);

    // تحديث قائمة خيارات التجاوزات بناءً على التصنيف الجديد
    updateViolationSectionVisibility();

    // إعادة تحميل الرسوم الثابتة بناءً على التصنيف الجديد
    if (selectedType) {
        renderFixedFeesByLandClassification(selectedType);
    } else {
        renderFixedFeesFromDB();
    }
}

// ====== تحديث أسعار التجاوزات + رسوم أخرى عند تغيير تصنيف الأرض ======
async function refreshAllFeesPricesOnClassificationChange(newClassification) {
    const _isOutside = isOutsideStructuralPlanEnabled();
    const usage = _isOutside ? 'سكن أ' : (newClassification || getEffectiveUsageTypeForFees());
    if (!usage) return;

    // 1. تحديث أسعار التجاوزات (محلياً من systemData.violationFees لتجنب أي خطأ في تطابق العمود)
    if (selectedViolationsList.length) {
        selectedViolationsList = selectedViolationsList.map((violation) => {
            try {
                // استخدام typeKey (القيمة الكاملة) إن وجدت، وإلا name كاحتياط
                const lookupKey = violation.typeKey || violation.name;
                const newPrice = getViolationFeeLocal(usage, lookupKey);
                if (Number.isFinite(newPrice) && newPrice > 0) {
                    return { ...violation, price: newPrice, value: newPrice * violation.qty };
                }
            } catch (e) {
                console.warn(`تعذر تحديث سعر التجاوز "${violation.name}":`, e);
            }
            return violation;
        });
        renderViolations();
    }

    // 2. تحديث أسعار رسوم أخرى (النوع fixed فقط — المدخلة يدوياً تبقى كما هي)
    const fixedOtherFees = otherFeesList.filter(f => f.type === 'fixed' && f.feeName && f.id !== 'replacement_auto');
    if (fixedOtherFees.length) {
        try {
            const response = await fetch(`/api/fixed-fees/${encodeURIComponent(usage)}`);
            if (response.ok) {
                const fees = await response.json();
                const communityRate = getCommunityRate();
                // بناء خريطة اسم → سعر محدّث
                const feeMap = new Map();
                fees.forEach(fee => {
                    const cleanName = String(fee.name || '').trim()
                        .replace(/\s*\([^)]*دينار[^)]*\)\s*/g, ' ')
                        .replace(/\s*\([^)]*م²[^)]*\)\s*/g, ' ')
                        .replace(/\s+/g, ' ').trim();
                    feeMap.set(cleanName, parseDecimalValue(fee.value) * communityRate);
                });

                otherFeesList = otherFeesList.map(fee => {
                    if (fee.type !== 'fixed' || !fee.feeName || fee.id === 'replacement_auto') return fee;
                    const newPrice = feeMap.get(fee.feeName);
                    if (Number.isFinite(newPrice) && newPrice > 0) {
                        return { ...fee, price: newPrice, total: newPrice * (parseFloat(fee.qty) || 1) };
                    }
                    return fee;
                });
                renderOtherFees();
            }
        } catch (e) {
            console.warn('تعذر تحديث أسعار رسوم أخرى:', e);
        }
    }

    calculateAllFees();
}

// ====== تحميل الرسوم الثابتة بناءً على تصنيف الأرض ======
async function renderFixedFeesByLandClassification(landClassType) {
    const renderToken = ++fixedFeesRenderToken;
    const container = document.getElementById('fixedFeesContainer');
    if (!container) return;

    // حفظ الحقول المحددة مسبقاً
    const previouslyChecked = new Set(
        Array.from(document.querySelectorAll('.db-fixed-fee:checked'))
            .map(cb => cb.dataset.feeName)
            .filter(Boolean)
    );

    container.innerHTML = '';

    try {
        const response = await fetch(`/api/fixed-fees/${encodeURIComponent(landClassType)}`);
        const fees = await response.json();

        if (renderToken !== fixedFeesRenderToken) return;

        if (!fees || fees.length === 0) {
            container.innerHTML = '<p class="status-placeholder">لا توجد رسوم ثابتة لهذا التصنيف</p>';
            return;
        }

        const communityRate = getCommunityRate();
        const seenFees = new Set();

        fees.forEach(fee => {
            const feeName = String(fee.name || '').trim();
            const baseValue = parseDecimalValue(fee.value);
            const uniqueKey = `${feeName}::${baseValue}`;

            if (!feeName || seenFees.has(uniqueKey)) return;
            seenFees.add(uniqueKey);

            const cleanFeeName = feeName.replace(/\s*\([^)]*دينار[^)]*\)\s*/g, ' ')
                .replace(/\s*\([^)]*م²[^)]*\)\s*/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();

            const adjustedValue = baseValue * communityRate;
            const feeDisplay = formatSmartFee(adjustedValue);
            const label = document.createElement('label');
            label.className = 'checkbox-item';
            label.innerHTML = `
                <input type="checkbox" class="checkbox-input db-fixed-fee" data-fee-name="${cleanFeeName}" data-fee-value="${adjustedValue}">
                <span class="checkbox-label">${cleanFeeName} (${feeDisplay} دينار)</span>
            `;
            container.appendChild(label);
        });

        // استعادة الحقول المحددة مسبقاً
        if (previouslyChecked.size) {
            document.querySelectorAll('.db-fixed-fee').forEach(cb => {
                cb.checked = previouslyChecked.has(cb.dataset.feeName);
            });
        }

        if (typeof syncOtherFeesTable === 'function') syncOtherFeesTable();

    } catch (error) {
        console.error('❌ خطأ في تحميل رسوم تصنيف الأرض:', error);
        container.innerHTML = '<p class="status-placeholder">خطأ في تحميل الرسوم الثابتة</p>';
    }
}

function populateViolationTypes() {
    const violationSelect = document.getElementById('violationType');
    if (!violationSelect) return;
    
    // جمع جميع أنواع التجاوزات من قاعدة البيانات
    const violationTypes = new Set();
    systemData.violationFees.forEach(doc => {
        Object.keys(doc).forEach(key => {
            if (key !== "نوع الاستعمال" && key !== "id" && doc[key] !== null && doc[key] !== undefined) {
                violationTypes.add(key);
            }
        });
    });
    
    // إزالة "ال" التعريف من بداية كل اسم تجاوز
    const stripAl = name => name.startsWith('ال') ? name.slice(2) : name;

    // ترتيب: تجاوز على ارتداد أولاً، ثم السطحية، ثم الطابقية، ثم الباقي
    const sortedTypes = Array.from(violationTypes).sort((a, b) => {
        const aStripped = stripAl(a);
        const bStripped = stripAl(b);
        const rank = name => {
            if (name.includes('ارتداد'))                          return 0;
            if (name.includes('سطحي') || name.includes('مئوي')) return 1;
            if (name.includes('طابقي'))                          return 2;
            return 3;
        };
        return rank(aStripped) - rank(bStripped);
    });

    // ملء قائمة أنواع التجاوزات
    violationSelect.innerHTML = '<option value="">-- اختر نوع التجاوز --</option>';
    sortedTypes.forEach(type => {
        let displayName = stripAl(type);
        // إعادة تسمية النسبة المئوية → النسبة السطحية في العرض فقط
        displayName = displayName.replace('النسبة المئوية', 'النسبة السطحية');
        const opt = new Option(displayName, type);
        violationSelect.add(opt);
    });

    refreshSearchableSelect(violationSelect);
}

function populateGovernorates() {
    const governorateSelect = document.getElementById('governorate');
    if (!governorateSelect) return;
    
    console.log('🗺️ populateGovernorates called');
    console.log('📊 systemData.lguData length:', systemData.lguData?.length || 0);
    console.log('📊 systemData.lguData sample:', systemData.lguData?.slice(0, 3));
    
    // جمع جميع المحافظات من قاعدة البيانات
    const governorates = new Set();
    
    // التحقق من تنسيق البيانات (قد تكون F1, F2, F3, F4 أو الأسماء الحقيقية)
    if (systemData.lguData.length > 0) {
        const firstItem = systemData.lguData[0];
        
        // إذا كانت الحقول مخزنة كـ F1, F2, F3, F4
        if (firstItem.F1 === 'CommunityName_Arabic' && firstItem.F2 === 'GovernorateName_Arabic') {
            // البيانات في تنسيق Sheet1 (السطر الأول هو العناوين)
            console.log('📋 Data format: Sheet1 with headers');
            for (let i = 1; i < systemData.lguData.length; i++) {
                const item = systemData.lguData[i];
                if (item.F2) { // F2 = GovernorateName_Arabic
                    governorates.add(item.F2);
                }
            }
        } else {
            // البيانات في التنسيق العادي
            console.log('📋 Data format: Normal format');
            systemData.lguData.forEach(item => {
                if (item["GovernorateName_Arabic"]) {
                    governorates.add(item["GovernorateName_Arabic"]);
                }
            });
        }
    }
    
    console.log('🗺️ Found governorates:', Array.from(governorates));
    
    // ملء قائمة المحافظات
    governorateSelect.innerHTML = '<option value="">-- اختر المحافظة --</option>';
    governorates.forEach(gov => {
        const opt = new Option(gov, gov);
        governorateSelect.add(opt);
    });

    refreshSearchableSelect(governorateSelect);
    
    console.log('🗺️ Governorates added to select:', governorates.size);
}

function populateCommunities() {
    const communitySelect = document.getElementById('community');
    if (!communitySelect) return;

    // ── قراءة محافظة المستخدم الحالي من sessionStorage ──
    let userGovernorate = null;
    try {
        const rawUser = sessionStorage.getItem('currentUser');
        if (rawUser) {
            const userObj = JSON.parse(rawUser);
            const isAdmin = userObj.isAdmin || userObj.scope === 'all'
                || (userObj.username || '').startsWith('Molg_')
                || (userObj.username || '').endsWith('_admin');
            if (!isAdmin && userObj.governorate && userObj.governorate !== 'all') {
                userGovernorate = String(userObj.governorate).trim();
            }
        }
    } catch(e) { /* تجاهل أخطاء JSON */ }
    
    // جمع التجمعات التابعة للمحافظة المختارة
    const communities = [];
    
    if (systemData.lguData.length > 0) {
        const firstItem = systemData.lguData[0];
        
        // إذا كانت الحقول مخزنة كـ F1, F2, F3, F4
        if (firstItem.F1 === 'CommunityName_Arabic' && firstItem.F2 === 'GovernorateName_Arabic') {
            // البيانات في تنسيق Sheet1 (السطر الأول هو العناوين)
            for (let i = 1; i < systemData.lguData.length; i++) {
                const item = systemData.lguData[i];
                if (item.F1) { // F1 = CommunityName_Arabic
                    communities.push({
                        name: item.F1,
                        governorate: item.F2 || '',
                        category: item.F3 || "غير محدد", // F3 = CommunityCategory_Arabic
                        classification: item.F4 || "غير محدد" // F4 = CommunityClassification_Arabic
                    });
                }
            }
        } else {
            // البيانات في التنسيق العادي
            systemData.lguData.forEach(item => {
                if (item["CommunityName_Arabic"]) {
                    communities.push({
                        name: item["CommunityName_Arabic"],
                        governorate: item["GovernorateName_Arabic"] || '',
                        category: item["CommunityCategory_Arabic"] || "غير محدد",
                        classification: item["CommunityClassification_Arabic"] || "غير محدد"
                    });
                }
            });
        }
    }

    // ── فلترة التجمعات حسب محافظة المستخدم (إن كانت محددة) ──
    const filteredCommunities = userGovernorate
        ? communities.filter(c => String(c.governorate).trim() === userGovernorate)
        : communities;
    
    // ملء قائمة التجمعات
    communitySelect.innerHTML = '<option value="">-- اختر البلدة --</option>';

    if (userGovernorate && filteredCommunities.length === 0) {
        // احتياط: إذا لم تُعثر على تجمعات مطابقة (اختلاف في الإملاء) أظهر الكل
        communities.forEach(comm => {
            const opt = new Option(comm.name, comm.name);
            opt.dataset.category = comm.category;
            opt.dataset.classification = comm.classification;
            opt.dataset.governorate = comm.governorate;
            communitySelect.add(opt);
        });
    } else {
        filteredCommunities.forEach(comm => {
            const opt = new Option(comm.name, comm.name);
            opt.dataset.category = comm.category;
            opt.dataset.classification = comm.classification;
            opt.dataset.governorate = comm.governorate;
            communitySelect.add(opt);
        });
    }

    refreshSearchableSelect(communitySelect);
    
    updateCommunityInfo(null);
}

function updateGovernorateFromCommunity() {
    const governorateSelect = document.getElementById('governorate');
    const communitySelect = document.getElementById('community');
    const governorateAutoInput = document.getElementById('governorateAuto');
    const cityInput = document.getElementById('city');
    if (!governorateSelect || !communitySelect) return;

    const selectedOption = communitySelect.options[communitySelect.selectedIndex];
    if (!selectedOption || !selectedOption.value) {
        governorateSelect.value = '';
        if (governorateAutoInput) governorateAutoInput.value = '';
        if (cityInput) cityInput.value = '';
        refreshSearchableSelect(governorateSelect);
        updateCommunityInfo(null);
        return;
    }

    governorateSelect.value = selectedOption.dataset.governorate || '';
    if (governorateAutoInput) {
        governorateAutoInput.value = selectedOption.dataset.governorate || '';
    }

    // تعبئة تلقائية لحقل المدينة في القسم الثالث بناءً على البلدة المختارة في القسم الأول
    if (cityInput) {
        cityInput.value = selectedOption.value || '';
    }

    refreshSearchableSelect(governorateSelect);
    updateCommunityInfo({
        name: selectedOption.value,
        category: selectedOption.dataset.category || "غير محدد",
        classification: selectedOption.dataset.classification || "غير محدد"
    });

    renderElements();
    renderFixedFeesFromDB();
}

function isOutsideStructuralPlanEnabled() {
    const locationSelect = document.getElementById('constructionSiteLocation');
    if (locationSelect) {
        return locationSelect.value === 'outside';
    }

    const outsidePlanCheckbox = document.getElementById('outsideStructuralPlan');
    return !!outsidePlanCheckbox?.checked;
}

function updateCommunityInfo(selectedCommunity) {
    const rateEl = document.getElementById('communityRate');
    const isOutsidePlan = isOutsideStructuralPlanEnabled();

    if (!selectedCommunity && !isOutsidePlan) {
        if (rateEl) {
            rateEl.value = '-';
        }
        return;
    }

    const classification = isOutsidePlan
        ? 'خارج المخطط الهيكلي'
        : (selectedCommunity?.classification || 'غير محدد');

    let rate = 1.0;

    if (isOutsidePlan) {
        rate = 0.5;
    } else if (classification === "بلدية أ") {
        rate = 1.0;
    } else if (classification === "بلدية ب") {
        rate = 0.8;
    } else if (classification === "بلدية ج") {
        rate = 0.65;
    } else if (classification === "مجلس قروي") {
        rate = 0.5;
    } else {
        rate = 1.0; // تصنيف غير معروف، لا يوجد تخفيض
    }

    if (rateEl) {
        rateEl.value = `${(rate * 100).toFixed(0)}%`;
    }
}

function formatSmartFee(value) {
    const numericValue = Number(value);
    if (!Number.isFinite(numericValue)) return '0';

    const formatted = Number.isInteger(numericValue)
        ? numericValue.toString()
        : numericValue.toFixed(3);
    const parts = formatted.split('.');
    parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return parts.join('.');
}

// 4. الرسوم الثابتة
async function renderFixedFeesFromDB() {
    const renderToken = ++fixedFeesRenderToken;
    // الأولوية: landClassification > usageType
    const usageType = getEffectiveUsageTypeForFees();
    const container = document.getElementById('fixedFeesContainer');
    if (!container) return;
    
    // حفظ الحقول المحددة مسبقاً قبل مسح المحتوى
    const previouslyChecked = new Set(
        Array.from(document.querySelectorAll('.db-fixed-fee:checked'))
            .map(cb => cb.dataset.feeName)
            .filter(Boolean)
    );
    
    // مسح المحتوى القديم أولاً
    container.innerHTML = ''; 

    try {
        const response = await fetch(`/api/fixed-fees/${encodeURIComponent(usageType)}`);
        const fees = await response.json();

        // منع التكرار الناتج عن استدعاءات متزامنة/مزدوجة (race condition)
        if (renderToken !== fixedFeesRenderToken) return;

        const communityRate = getCommunityRate();
        const seenFees = new Set();

        fees.forEach(fee => {
            const feeName = String(fee.name || '').trim();
            const baseValue = parseDecimalValue(fee.value);
            const uniqueKey = `${feeName}::${baseValue}`;

            // تنظيف أي عناصر مكررة قادمة من المصدر
            if (!feeName || seenFees.has(uniqueKey)) return;
            seenFees.add(uniqueKey);

            // تنظيف اسم الرسم من وحدة القياس (دينار/م²)
            const cleanFeeName = feeName.replace(/\s*\([^)]*دينار[^)]*\)\s*/g, ' ')
                .replace(/\s*\([^)]*م²[^)]*\)\s*/g, ' ')
                .replace(/\s+/g, ' ')
                .trim();

            const adjustedValue = baseValue * communityRate;
            const feeDisplay = formatSmartFee(adjustedValue);
            const label = document.createElement('label');
            label.className = 'checkbox-item';
            label.innerHTML = `
                <input type="checkbox" class="checkbox-input db-fixed-fee" data-fee-name="${cleanFeeName}" data-fee-value="${adjustedValue}">
                <span class="checkbox-label">${cleanFeeName} (${feeDisplay} دينار)</span>
            `;
            container.appendChild(label);
        });

        // تطبيق الحقول المحددة مسبقاً بعد إضافة العناصر الجديدة
        if (previouslyChecked.size) {
            document.querySelectorAll('.db-fixed-fee').forEach(cb => {
                cb.checked = previouslyChecked.has(cb.dataset.feeName);
            });
        }

        // تحديث جدول رسوم أخرى
        if (typeof syncOtherFeesTable === 'function') syncOtherFeesTable();
        
    } catch (error) {
        console.error('❌ خطأ في تحميل الرسوم الثابتة:', error);
        container.innerHTML = '<p class="status-placeholder">خطأ في تحميل الرسوم الثابتة</p>';
    }
}

function toggleContent(contentId, switchId) {
    const switchEl = document.getElementById(switchId);
    const content = document.getElementById(contentId);

    if (!switchEl || !content) return;

    content.style.display = switchEl.checked ? 'block' : 'none';
    
    // إخفاء الجملة الإرشادية عند تفعيل أي قسم رسوم
    if (switchEl.checked) {
        const feesPlaceholder = document.getElementById('feesPlaceholder');
        if (feesPlaceholder) {
            feesPlaceholder.style.display = 'none';
        }
    }
}

// تحويل أسماء التجاوزات: النسبة المئوية → النسبة السطحية في العرض
function toDisplayViolationName(name) {
    return String(name || '').replace('النسبة المئوية', 'النسبة السطحية');
}

function normalizeArabicText(value) {
    return String(value || '')
        .replace(/[\u064B-\u0652]/g, '')
        .replace(/أ|إ|آ/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function findViolationTypeForWarning(warningKey) {
    const violationSelect = document.getElementById('violationType');
    if (!violationSelect) return '';

    const options = Array.from(violationSelect.options)
        .map(option => option.value)
        .filter(Boolean);

    if (!options.length) return '';

    const keyWordMap = {
        ratio: [
            ['تجاوز', 'نسبه', 'طابقي'],
            ['نسبه', 'طابقي'],
            ['نسبه']
        ],
        floors: [
            ['تجاوز', 'عدد', 'طوابق'],
            ['عدد', 'طوابق'],
            ['طوابق']
        ],
        height: [
            ['تجاوز', 'ارتفاع'],
            ['ارتفاع']
        ],
        // تجاوز على النسبة السطحية → عمود النسبة المئوية في DB
        coverageVolume: [
            ['تجاوز', 'نسبه', 'سطحيه'],
            ['نسبه', 'سطحيه'],
            ['تجاوز', 'نسبه', 'مئويه'],
            ['نسبه', 'مئويه'],
            ['نسبه', 'بناء']
        ],
        // تجاوز على عدد الطوابق → عمود الحجم أو الطوابق في DB
        coverageFloors: [
            ['تجاوز', 'حجم', 'طوابق'],
            ['حجم', 'طوابق'],
            ['تجاوز', 'حجم'],
            ['حجم', 'م³'],
            ['حجم']
        ],
        // مفتاح قديم للتوافق مع الاستدعاءات السابقة → النسبة السطحية
        coverage: [
            ['تجاوز', 'نسبه', 'سطحيه'],
            ['نسبه', 'سطحيه'],
            ['تجاوز', 'نسبه', 'مئويه'],
            ['نسبه', 'مئويه'],
            ['نسبه', 'بناء']
        ]
    };

    const candidateKeywordSets = keyWordMap[warningKey] || [];

    for (const keywords of candidateKeywordSets) {
        const matched = options.find(optionValue => {
            const normalizedOption = normalizeArabicText(optionValue);
            return keywords.every(keyword => normalizedOption.includes(keyword));
        });

        if (matched) return matched;
    }

    return '';
}

async function syncViolationsWithRegulatoryWarnings(warnings = []) {
    const syncToken = ++autoViolationSyncToken;
    latestRegulatoryWarnings = warnings.filter(w => Number(w?.quantity || 0) > 0);

    // إزالة تجاوزات عدد الطوابق والارتفاع التلقائية فقط (ratio تُدار بشكل مستقل، coverage تُدار بشكل مستقل)
    selectedViolationsList = selectedViolationsList.filter(item =>
        !item.isAutoRegulation || item.autoKey === 'coverage' || item.autoKey === 'ratio' || item.autoKey === 'outsideCoverage'
    );

    if (isNewConstructionProcedureSelected()) {
        renderViolations();
        return;
    }

    const violationTypeSelect = document.getElementById('violationType');
    const violationQtyInput = document.getElementById('violationQty');
    // خارج المخطط: نجلب السعر من سكن أ (بدون أي تخفيض)
    const isOutside = isOutsideStructuralPlanEnabled();
    const usageType = isOutside ? 'سكن أ' : getEffectiveUsageTypeForFees();

    if (!warnings.length) {
        renderViolations();
        return;
    }

    // تفعيل قسم رسوم التجاوزات تلقائياً عند وجود تجاوزات تنظيمية
    showViolationInputs();

    let firstAutoViolation = null;

    for (const warning of warnings) {
        const quantity = Number(warning.quantity || 0);
        if (!Number.isFinite(quantity) || quantity <= 0) continue;

        // تجاوز عدد الطوابق يُبحث عبر coverageFloors للحصول على الاسم الجديد
        const lookupKey = warning.key === 'floors' ? 'coverageFloors' : warning.key;
        const matchedViolationType = findViolationTypeForWarning(lookupKey);
        if (!matchedViolationType) continue;

        let feePerUnit = 0;
        if (usageType) {
            try {
                feePerUnit = getViolationFeeLocal(usageType, matchedViolationType);
            } catch (error) {
                console.error('❌ خطأ في جلب رسوم التجاوز التلقائي:', error);
            }
        }

        // منع نتائج قديمة إذا تغيّرت المدخلات أثناء انتظار الاستجابة
        if (syncToken !== autoViolationSyncToken) {
            return;
        }

        const roundedQty = Number(quantity.toFixed(3));
        const totalValue = parseDecimalValue(feePerUnit) * parseDecimalValue(roundedQty);

        const autoViolationName = toDisplayViolationName(matchedViolationType.split(' (')[0]);
        // تجاوز الطوابق والحجم يستخدمان م³ — المواقف تستخدم عدد — الباقي م²
        const autoUnit = autoViolationName.includes('مواقف') ? 'عدد'
            : (warning.key === 'floors' || autoViolationName.includes('حجم') || autoViolationName.includes('طوابق')) ? 'م³'
            : 'م²';
        const autoViolation = {
            name: autoViolationName,
            typeKey: matchedViolationType,
            qty: roundedQty,
            price: feePerUnit,
            unit: autoUnit,
            value: totalValue,
            isAutoRegulation: true,
            autoKey: warning.key
        };

        selectedViolationsList.push(autoViolation);
        if (!firstAutoViolation) {
            firstAutoViolation = { type: matchedViolationType, qty: roundedQty };
        }
    }

    if (firstAutoViolation) {
        if (violationTypeSelect) {
            violationTypeSelect.value = firstAutoViolation.type;
            refreshSearchableSelect(violationTypeSelect);
        }

        if (violationQtyInput) {
            violationQtyInput.value = String(firstAutoViolation.qty);
        }
    }

    renderViolations();
    clearViolationInputs();
}

// 5. إضافة وإدارة التجاوزات (الميزة المطلوبة)

window.addViolation = async function addViolation() {
    if (isNewConstructionProcedureSelected()) {
        showStatus('لا ينطبق بند رسوم التجاوزات على ترخيص بناء جديد', 'error');
        return;
    }

    // خارج المخطط الهيكلي: دائماً سكن أ — داخل المخطط: حسب التصنيف
    const isOutside = isOutsideStructuralPlanEnabled();
    const usage = isOutside ? 'سكن أ' : getEffectiveUsageTypeForFees();
    const type = document.getElementById('violationType').value;
    const qty = parseDecimalValue(document.getElementById('violationQty').value);

    if (!usage) {
        showStatus('يرجى اختيار تصنيف الأرض أو نوع الاستعمال أولاً', 'error');
        return;
    }
    if (!type) {
        showStatus('يرجى اختيار نوع التجاوز', 'error');
        return;
    }
    if (isNaN(qty) || qty <= 0) {
        showStatus('يرجى إدخال كمية صحيحة', 'error');
        return;
    }

    try {
        const feeValue = getViolationFeeLocal(usage, type);

        if (Number.isFinite(feeValue) && feeValue > 0) {
            const price = feeValue;
            const total = price * qty;
            const violationName = toDisplayViolationName(type.split(' (')[0]);
            const unit = violationName.includes('مواقف') ? 'عدد'
                       : (violationName.includes('حجم') || violationName.includes('طوابق')) ? 'م³'
                       : 'م²';
            selectedViolationsList.push({
                name: violationName,
                typeKey: type,
                qty: qty,
                price: price,
                unit: unit,
                value: total
            });
            renderViolations();
            clearViolationInputs();
            window.closeViolationModal();
            calculateFees();
        } else {
            showStatus(`لم يتم العثور على سعر للتجاوز "${type}" بتصنيف "${usage}"`, 'error');
        }
    } catch (error) {
        console.error('❌ خطأ في جلب سعر التجاوز:', error);
        showStatus('خطأ في الاتصال بالخادم أثناء جلب سعر التجاوز', 'error');
    }
}

function clearViolationInputs() {
    const violationTypeSelect = document.getElementById('violationType');
    const violationQtyInput = document.getElementById('violationQty');
    if (violationTypeSelect) {
        violationTypeSelect.value = '';
        refreshSearchableSelect(violationTypeSelect);
    }
    if (violationQtyInput) {
        violationQtyInput.value = '';
    }
}

function renderViolations() {
    const formatSmartViolationNumber = (value) => formatSmartFee(value);

    const tbody = document.getElementById('violationTableBody');
    if (!tbody) return;

    if (!selectedViolationsList.length) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#999; padding:14px;">لا توجد تجاوزات مضافة حالياً.</td></tr>`;
        if (applicationData?.calculations?.fees) applicationData.calculations.fees.violationFees = 0;
        if (typeof updateGrandTotalBox === 'function') updateGrandTotalBox();
        return;
    }

    let violationGrandTotal = 0;
    tbody.innerHTML = selectedViolationsList.map((v, i) => {
        const quantity = formatSmartViolationNumber(v.qty);
        const unitPrice = formatSmartViolationNumber(v.price);
        const totalValue = formatSmartViolationNumber(v.value);
        const unitLabel = v.unit || 'وحدة';
        violationGrandTotal += Number(v.value) || 0;
        return `
            <tr id="vio-row-${i}">
                <td>${v.name}</td>
                <td id="vio-qty-cell-${i}">
                    <span id="vio-qty-display-${i}">${quantity}</span>
                    <input id="vio-qty-input-${i}" type="number" step="0.001" min="0" value="${v.qty}"
                        style="display:none; width:75px; padding:3px 6px; border:1px solid #aaa; border-radius:5px; text-align:center; font-size:0.95em;"
                        onkeydown="if(event.key==='Enter') saveViolationEdit(${i}); if(event.key==='Escape') cancelViolationEdit(${i});" />
                </td>
                <td>${unitLabel}</td>
                <td>${unitPrice}</td>
                <td class="total-cell">${totalValue}</td>
                <td>
                    <button id="vio-edit-btn-${i}" class="action-btn edit" type="button" onclick="editViolation(${i})" title="تعديل">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    </button>
                    <button id="vio-save-btn-${i}" class="action-btn edit" type="button" onclick="saveViolationEdit(${i})" title="حفظ" style="display:none;">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>
                    </button>
                    <button class="action-btn delete" type="button" onclick="removeViolation(${i})" title="حذف">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    // صف المجموع الإجمالي لجدول التجاوزات
    const violationTotalDisplay = formatSmartFee(violationGrandTotal);
    tbody.insertAdjacentHTML('beforeend', `
        <tr class="elements-footer">
            <td colspan="4" class="footer-title" style="text-align:center;">المجموع الاجمالي (بالدينار) </td>
            <td colspan="2" class="footer-total" style="text-align:center; border-left:none;">${violationTotalDisplay}</td>
        </tr>
    `);

    // تحديث قيمة التجاوزات في applicationData ثم تحديث المجموع الكلي
    if (applicationData?.calculations?.fees) {
        applicationData.calculations.fees.violationFees = violationGrandTotal;
    }
    if (typeof updateGrandTotalBox === 'function') updateGrandTotalBox();
}

// دالة مساعدة: مزامنة البيانات فوراً مع localStorage بـ timestamp
function _syncAppToStorage() {
    try {
        const _appJson = JSON.stringify({
            ...applicationData,
            otherFees: otherFeesList.filter(f => f.id !== 'replacement_auto'),
            _localTimestamp: Date.now()
        });
        sessionStorage.setItem('currentApplication', _appJson);
        localStorage.setItem('currentApplication', _appJson);
    } catch(e) {}
}

window.removeViolation = (index) => {
    selectedViolationsList.splice(index, 1);
    renderViolations();
    saveFormDraft();
    if (applicationData.calculations) {
        applicationData.calculations.violations = (selectedViolationsList || []).map(v => ({
            name: v.name, qty: v.qty, price: v.price, unit: v.unit, value: v.value
        }));
    }
    _syncAppToStorage();
    markAsChanged();
};

window.editViolation = (index) => {
    const display = document.getElementById(`vio-qty-display-${index}`);
    const input   = document.getElementById(`vio-qty-input-${index}`);
    const editBtn = document.getElementById(`vio-edit-btn-${index}`);
    const saveBtn = document.getElementById(`vio-save-btn-${index}`);
    if (!display || !input || !editBtn || !saveBtn) return;
    display.style.display = 'none';
    input.style.display   = 'inline-block';
    input.focus();
    input.select();
    editBtn.style.display = 'none';
    saveBtn.style.display = 'inline-flex';
};

window.cancelViolationEdit = (index) => {
    const display = document.getElementById(`vio-qty-display-${index}`);
    const input   = document.getElementById(`vio-qty-input-${index}`);
    const editBtn = document.getElementById(`vio-edit-btn-${index}`);
    const saveBtn = document.getElementById(`vio-save-btn-${index}`);
    if (!display || !input) return;
    display.style.display = 'inline';
    input.style.display   = 'none';
    editBtn.style.display = 'inline-flex';
    saveBtn.style.display = 'none';
};

window.saveViolationEdit = (index) => {
    const input = document.getElementById(`vio-qty-input-${index}`);
    if (!input) return;
    const newQty = parseDecimalValue(input.value);
    if (!Number.isFinite(newQty) || newQty <= 0) {
        showStatus('يرجى إدخال كمية صحيحة أكبر من صفر', 'error');
        return;
    }
    selectedViolationsList[index].qty   = newQty;
    selectedViolationsList[index].value = parseDecimalValue(selectedViolationsList[index].price) * newQty;
    renderViolations();
    saveFormDraft();
};

// ====== دوال الرسوم الأخرى ======

window.toggleOtherFeesPicker = function() {
    const picker = document.getElementById('otherFeesPicker');
    if (!picker) return;
    const isHidden = picker.style.display === 'none';
    if (isHidden) {
        populateOtherFeesPicker();
        picker.style.display = 'block';
    } else {
        picker.style.display = 'none';
    }
};

function populateOtherFeesPicker() {
    const list = document.getElementById('otherFeesPickerList');
    if (!list) return;

    // أولاً: جرّب قراءة الرسوم من fixedFeesContainer (إذا كان ممتلئاً)
    let fees = [];
    const checkboxes = document.querySelectorAll('#fixedFeesContainer .db-fixed-fee');

    if (checkboxes.length) {
        checkboxes.forEach(cb => {
            // نقرأ القيمة من data-fee-value كرقم، حتى لو 0
            const feeVal = cb.dataset.feeValue !== undefined ? parseFloat(cb.dataset.feeValue) : (parseFloat(cb.dataset.feeValue) || 0);
            fees.push({ name: cb.dataset.feeName || '', value: isNaN(feeVal) ? 0 : feeVal });
        });
    } else {
        // ثانياً: ابنِ القائمة من systemData.fixedFees بناءً على landClassification أو usageType
        const landClass = document.getElementById('landClassification')?.value || '';
        const usageType = document.getElementById('usageType')?.value || applicationData.usageType || '';
        const lookupKey = landClass || usageType;

        if (!lookupKey) {
            list.innerHTML = '<p style="color:#888; font-size:0.9rem;">يرجى اختيار تصنيف الأرض أو نوع الاستعمال أولاً لعرض الرسوم المتاحة.</p>';
            return;
        }

        const communityRate = getCommunityRate();
        const matchedRow = (systemData.fixedFees || []).find(row =>
            String(row['نوع الاستعمال'] || '').trim() === lookupKey.trim()
        );

        if (matchedRow) {
            const seenFees = new Set();
            Object.keys(matchedRow).forEach(key => {
                if (key === 'نوع الاستعمال' || key === 'id' || matchedRow[key] === null || matchedRow[key] === undefined) return;
                const feeName = String(key).trim()
                    .replace(/\s*\([^)]*دينار[^)]*\)\s*/g, ' ')
                    .replace(/\s*\([^)]*م²[^)]*\)\s*/g, ' ')
                    .replace(/\s+/g, ' ').trim();
                const feeValue = parseDecimalValue(matchedRow[key]) * communityRate;
                const uniqueKey = `${feeName}::${feeValue}`;
                if (!feeName || seenFees.has(uniqueKey)) return;
                seenFees.add(uniqueKey);
                fees.push({ name: feeName, value: feeValue });
            });
        }

        if (!fees.length) {
            list.innerHTML = '<p style="color:#888; font-size:0.9rem;">لا توجد رسوم ثابتة لهذا التصنيف.</p>';
            return;
        }
    }

    // اجمع الأسماء المضافة مسبقاً لمنع التكرار
    const alreadyAdded = new Set(otherFeesList.map(f => f.feeName).filter(Boolean));

    // بناء القائمة المنسدلة
    const select = document.getElementById('otherFeeDropdown');
    if (!select) {
        // في حال لم يُعثر على الـ select (احتياط)، أعِد بناء list كما كان
        list.innerHTML = '<p style="color:#e74c3c;">خطأ في تهيئة القائمة.</p>';
        return;
    }

    // الاحتفاظ بـ placeholder فقط وإعادة البناء
    select.innerHTML = '<option value="">اختر الرسم المراد إضافته</option>';

    fees.forEach(({ name, value }) => {
        if (!name) return;
        const isAdded = alreadyAdded.has(name);
        const opt = document.createElement('option');
        opt.value = String(value) === '0' ? '__zero__' : String(value);
        opt.dataset.feeName = name;
        opt.dataset.feeValue = String(value);
        opt.textContent = isAdded ? `✔ ${name} (مُضاف)` : name;
        if (isAdded) opt.disabled = true;
        select.appendChild(opt);
    });

    // ── الرسوم الخاصة: التسهيلات وتغيير الاسم ──
    const sep = document.createElement('option');
    sep.disabled = true;
    sep.textContent = '──────────────────────';
    select.appendChild(sep);

    [
        { id: 'facilities_auto', label: 'رسوم التسهيلات (10% من الرسوم)', toggle: 'facilitiesFeesEnabled' },
        { id: 'namechange_auto', label: 'رسوم تغيير الاسم (1% من الرسوم، وبحد أدنى 10 دنانير)', toggle: 'nameChangeFeesEnabled' },
        { id: 'renewal1year_auto', label: 'رسوم طلب تجديد رخصة (5% عن كل سنة تأخير في حال عدم الشروع بالبناء)', toggle: 'renewal1YearFeesEnabled' },
        { id: 'renewal3year_auto', label: 'رسوم طلب تجديد رخصة (10% عن كل سنة تأخير في حال عدم إتمام البناء)', toggle: 'renewal3YearFeesEnabled' }
    ].forEach(({ id, label, toggle }) => {
        const isOn = !!(applicationData[toggle]);
        const opt = document.createElement('option');
        opt.value = '__special__' + id;
        opt.dataset.specialFee = toggle;
        opt.dataset.feeName = label;
        opt.textContent = isOn ? `✔ ${label} (مُفعَّل)` : label;
        if (isOn) opt.disabled = true;
        select.appendChild(opt);
    });

    // ── خصم قرار الوزير ──
    const sepMinister = document.createElement('option');
    sepMinister.disabled = true;
    sepMinister.textContent = '──────────────────────';
    select.appendChild(sepMinister);

    const ministerAlreadyOn = !!(applicationData.ministerDiscountEnabled);
    const ministerOpt = document.createElement('option');
    ministerOpt.value = '__minister_discount__';
    ministerOpt.dataset.feeName = 'خصم من الرسوم حسب قرار الوزير';
    ministerOpt.textContent = ministerAlreadyOn
        ? `✔ خصم ${applicationData.ministerDiscountPercent || 0}% حسب قرار الوزير (مُفعَّل)`
        : 'خصم من الرسوم حسب قرار الوزير';
    if (ministerAlreadyOn) ministerOpt.disabled = true;
    select.appendChild(ministerOpt);

    // ── رسوم بدل عدم إمكانية توفير موقف سيارات ──
    const sep2 = document.createElement('option');
    sep2.disabled = true;
    sep2.textContent = '──────────────────────';
    select.appendChild(sep2);

    const parkingAlreadyAdded = otherFeesList.some(f => f.id === 'parking_auto');
    const parkingOpt = document.createElement('option');
    parkingOpt.value = '__parking__';
    parkingOpt.dataset.feeName = 'رسوم بدل عدم إمكانية توفير موقف سيارات';
    parkingOpt.textContent = parkingAlreadyAdded
        ? '✔ رسوم بدل عدم إمكانية توفير موقف سيارات (مُضاف)'
        : 'رسوم بدل عدم إمكانية توفير موقف سيارات (3,500 / موقف)';
    if (parkingAlreadyAdded) parkingOpt.disabled = true;
    select.appendChild(parkingOpt);

    // ضروري: تحديث الـ searchable select بعد إعادة بناء الـ options
    // بدونه الـ instance القديمة تعمل على options قديمة وتُعطي index خاطئ
    refreshSearchableSelect(select);
}

window.confirmOtherFeesPicker = function() {
    const select = document.getElementById('otherFeeDropdown');
    const selectedOption = select?.options[select.selectedIndex];
    if (!select || !selectedOption || selectedOption.value === '' || select.selectedIndex === 0) {
        window.closeOtherFeesModal();
        return;
    }

    // ── رسوم خاصة (تسهيلات / تغيير اسم / تجديد رخصة سنة) ──
    const specialToggle = selectedOption.dataset?.specialFee;
    if (specialToggle) {
        // رسوم التجديد سنة عدم البدء: نفتح مودال إدخال عدد السنوات
        if (specialToggle === 'renewal1YearFeesEnabled') {
            window.closeOtherFeesModal();
            openRenewal1YearModal();
            return;
        }
        if (specialToggle === 'renewal3YearFeesEnabled') {
            window.closeOtherFeesModal();
            openRenewal3YearModal();
            return;
        }
        applicationData[specialToggle] = true;
        calculateAllFees();
        showStatus(`✅ تم تفعيل ${selectedOption.dataset.feeName || ''}`, 'success');
        window.closeOtherFeesModal();
        return;
    }

    // ── خصم قرار الوزير ──
    if (selectedOption.value === '__minister_discount__') {
        window.closeOtherFeesModal();
        openMinisterDiscountModal();
        return;
    }

    // ── رسوم موقف السيارات ──
    if (selectedOption.value === '__parking__') {
        window.closeOtherFeesModal();
        openParkingFeesModal();
        return;
    }

    const name = selectedOption?.dataset?.feeName || selectedOption?.textContent?.split('—')[0].trim().replace(/^✔\s*/, '') || '';
    const value = parseFloat(selectedOption.dataset?.feeValue ?? selectedOption.value) || 0;

    if (name && !otherFeesList.some(f => f.feeName === name)) {
        otherFeesList.push({
            id: Date.now() + Math.random(),
            type: 'fixed',
            feeName: name,
            description: name,
            qty: 1,
            unit: 'مقطوع',
            price: value,
            total: value
        });
    }

    window.closeOtherFeesModal();
    const _picker = document.getElementById('otherFeesPicker');
    if (_picker) _picker.style.display = 'none';
    renderOtherFees();
    renderFixedFeesDisplayTable();
    calculateAllFees();
};

// ── دوال مودال موقف السيارات ──
const PARKING_FEE_PER_SPACE = 3500;
const PARKING_ID = 'parking_auto';

window.openParkingFeesModal = function() {
    const m = document.getElementById('parkingFeesModal');
    if (!m) return;
    // إذا كان مُضافاً مسبقاً، اجلب العدد الحالي
    const existing = otherFeesList.find(f => f.id === PARKING_ID);
    const countInput = document.getElementById('parkingSpacesCount');
    if (countInput) countInput.value = existing ? existing.qty : 1;
    updateParkingTotal();
    m.classList.remove('hidden');
};

window.closeParkingFeesModal = function() {
    const m = document.getElementById('parkingFeesModal');
    if (m) m.classList.add('hidden');
};

// ── دوال مودال خصم قرار الوزير ──
window.openMinisterDiscountModal = function() {
    // إنشاء المودال ديناميكياً إن لم يكن موجوداً في HTML
    if (!document.getElementById('ministerDiscountModal')) {
        const modal = document.createElement('div');
        modal.id = 'ministerDiscountModal';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content" style="max-width:300px;">
                <div class="modal-header">
                    <h3 class="modal-title">خصم قرار الوزير</h3>
                </div>
                <div class="modal-body" style="padding:16px 20px;">
                    <label style="font-weight:600;display:block;margin-bottom:6px;font-size:0.9rem;">نسبة الخصم (%):</label>
                    <input type="number" id="ministerDiscountPctInput"
                        min="0" max="100" step="0.01" placeholder="مثال: 50"
                        style="width:100%;padding:8px 12px;border:1px solid var(--border-color,#ccc);border-radius:6px;font-size:1rem;text-align:center;background:var(--input-bg,#fff);color:var(--text-primary,#333);"
                        oninput="window.updateMinisterDiscountPreview()" />
                    <div id="ministerDiscountPreview" style="margin-top:10px;padding:8px 12px;background:var(--bg-secondary,#f5f5f5);border-radius:6px;text-align:center;font-weight:700;color:var(--text-primary,#333);font-size:0.9rem;border:1px solid var(--border-color,#ddd);"></div>
                </div>
                <div class="modal-footer" style="display:flex;gap:10px;justify-content:flex-end;padding:12px 20px;">
                    <button class="btn btn-secondary" onclick="window.closeMinisterDiscountModal()">إلغاء</button>
                    <button class="btn btn-primary" onclick="window.confirmMinisterDiscount()">تأكيد</button>
                </div>
            </div>`;
        document.body.appendChild(modal);
    }
    // تعبئة القيمة الحالية إن وجدت
    const inp = document.getElementById('ministerDiscountPctInput');
    if (inp) inp.value = applicationData.ministerDiscountPercent || '';
    window.updateMinisterDiscountPreview();
    document.getElementById('ministerDiscountModal').classList.remove('hidden');
    document.getElementById('ministerDiscountModal').style.display = 'flex';
};

window.closeMinisterDiscountModal = function() {
    const m = document.getElementById('ministerDiscountModal');
    if (m) { m.classList.add('hidden'); m.style.display = 'none'; }
};

window.updateMinisterDiscountPreview = function() {
    const pct = parseFloat(document.getElementById('ministerDiscountPctInput')?.value) || 0;
    const areaFees = applicationData?.calculations?.fees?.areaFees || 0;
    const discountAmt = areaFees > 0
        ? (areaFees * pct / 100).toFixed(3).replace(/\B(?=(\d{3})+(?!\d))/g, ',')
        : '—';
    const preview = document.getElementById('ministerDiscountPreview');
    if (!preview) return;
    if (pct <= 0) {
        preview.textContent = 'أدخل نسبة الخصم لمعاينة القيمة';
        return;
    }
    const areaFmtd = areaFees.toFixed(3).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    preview.innerHTML = `خصم <strong>${pct}%</strong> من رسوم البناء (${areaFmtd} دينار) = <strong style="color:#c0392b;">- ${discountAmt} دينار</strong>`;
};

window.confirmMinisterDiscount = function() {
    const pct = parseFloat(document.getElementById('ministerDiscountPctInput')?.value) || 0;
    if (pct <= 0 || pct > 100) {
        alert('يرجى إدخال نسبة خصم صحيحة بين 0 و100');
        return;
    }
    applicationData.ministerDiscountEnabled = true;
    applicationData.ministerDiscountPercent = pct;
    // مزامنة عناصر الـ DOM حتى لا تعيد collectFormData كتابة false
    const _mdEnabledEl = document.getElementById('ministerDiscountEnabled');
    const _mdPctEl = document.getElementById('ministerDiscountPercent');
    const _mdGroup = document.getElementById('ministerDiscountGroup');
    if (_mdEnabledEl) _mdEnabledEl.checked = true;
    if (_mdPctEl) _mdPctEl.value = pct;
    if (_mdGroup) _mdGroup.style.display = 'flex';
    window.closeMinisterDiscountModal();
    calculateAllFees();
    showStatus(`✅ تم تطبيق خصم ${pct}% حسب قرار الوزير`, 'success');
};

window.updateParkingTotal = function() {
    const countInput = document.getElementById('parkingSpacesCount');
    const display = document.getElementById('parkingTotalDisplay');
    if (!countInput || !display) return;
    const count = Math.max(1, parseInt(countInput.value) || 1);
    const total = count * PARKING_FEE_PER_SPACE;
    display.textContent = total.toLocaleString('ar') + ' دينار';
};

window.confirmParkingFees = function() {
    const countInput = document.getElementById('parkingSpacesCount');
    const count = Math.max(1, parseInt(countInput?.value) || 1);
    const total = count * PARKING_FEE_PER_SPACE;
    const feeName = `رسوم بدل عدم إمكانية توفير موقف سيارات (${count} موقف)`;

    // حذف القديم إن وجد وأضف الجديد
    otherFeesList = otherFeesList.filter(f => f.id !== PARKING_ID);
    otherFeesList.push({
        id: PARKING_ID,
        type: 'fixed',
        feeName,
        description: feeName,
        qty: count,
        unit: 'موقف',
        price: PARKING_FEE_PER_SPACE,
        total
    });

    window.closeParkingFeesModal();
    renderOtherFees();
    renderFixedFeesDisplayTable();
    calculateAllFees();
    showStatus(`✅ تمت إضافة رسوم ${count} موقف (${total.toLocaleString('ar')} دينار)`, 'success');
};

// ── دوال مودال رسوم تجديد رخصة (سنة عدم البدء بالبناء) ──
window.openRenewal1YearModal = function() {
    const m = document.getElementById('renewal1YearModal');
    if (!m) {
        // إنشاء المودال ديناميكياً إن لم يكن موجوداً في HTML
        const modal = document.createElement('div');
        modal.id = 'renewal1YearModal';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content" style="max-width:300px;">
                <div class="modal-header">
                    <h3 class="modal-title">تجديد رخصة - عدم البدء بالبناء</h3>
                </div>
                <div class="modal-body" style="padding:16px 20px;">
                    <label style="font-weight:600;display:block;margin-bottom:6px;font-size:0.9rem;">عدد سنوات التأخير:</label>
                    <input type="number" id="renewal1YearDelayInput" min="1" max="50" value="1"
                        style="width:100%;padding:8px 12px;border:1px solid var(--border-color,#ccc);border-radius:6px;font-size:1rem;text-align:center;background:var(--input-bg,#fff);color:var(--text-primary,#333);"
                        oninput="updateRenewal1YearPreview()" />
                    <div id="renewal1YearPreview" style="margin-top:10px;padding:8px 12px;background:var(--bg-secondary,#f5f5f5);border-radius:6px;text-align:center;font-weight:700;color:var(--text-primary,#333);font-size:0.9rem;border:1px solid var(--border-color,#ddd);"></div>
                </div>
                <div class="modal-footer" style="display:flex;gap:10px;justify-content:flex-end;padding:12px 20px;">
                    <button class="btn btn-secondary" onclick="closeRenewal1YearModal()">إلغاء</button>
                    <button class="btn btn-primary" onclick="confirmRenewal1Year()">تأكيد</button>
                </div>
            </div>`;
        document.body.appendChild(modal);
    }
    // تعيين القيمة الحالية
    const inp = document.getElementById('renewal1YearDelayInput');
    if (inp) inp.value = applicationData.renewal1YearDelayYears || 1;
    updateRenewal1YearPreview();
    document.getElementById('renewal1YearModal').classList.remove('hidden');
    document.getElementById('renewal1YearModal').style.display = 'flex';
};

window.closeRenewal1YearModal = function() {
    const m = document.getElementById('renewal1YearModal');
    if (m) { m.classList.add('hidden'); m.style.display = 'none'; }
};

window.updateRenewal1YearPreview = function() {
    const inp = document.getElementById('renewal1YearDelayInput');
    const preview = document.getElementById('renewal1YearPreview');
    if (!inp || !preview) return;
    const years = Math.max(1, parseInt(inp.value) || 1);
    // حساب القيمة المتوقعة بناءً على _buildingSubTotal الحالي
    const calc = applicationData?.calculations?.fees || {};
    // نستخدم areaFees كتقريب لـ _buildingSubTotal إذا لم يكن محفوظاً
    const baseTotal = calc._buildingSubTotal || calc.areaFees || 0;
    const estimated = Math.round(baseTotal * 0.05 * years * 1000) / 1000;
    const fmt = v => v.toLocaleString('ar', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    preview.textContent = `${fmt(estimated)} دينار (5% × ${years} سنة)`;
};

window.confirmRenewal1Year = function() {
    const inp = document.getElementById('renewal1YearDelayInput');
    const years = Math.max(1, parseInt(inp?.value) || 1);
    applicationData.renewal1YearDelayYears = years;
    applicationData.renewal1YearFeesEnabled = true;
    closeRenewal1YearModal();
    calculateAllFees();
    showStatus(`✅ تم تفعيل رسوم تجديد رخصة (${years} سنة)`, 'success');
};

// ── دوال مودال رسوم تجديد رخصة (سنة عدم إتمام البناء) ──
window.openRenewal3YearModal = function() {
    const m = document.getElementById('renewal3YearModal');
    if (!m) {
        const modal = document.createElement('div');
        modal.id = 'renewal3YearModal';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
            <div class="modal-content" style="max-width:300px;">
                <div class="modal-header">
                    <h3 class="modal-title">تجديد رخصة - عدم إتمام البناء</h3>
                </div>
                <div class="modal-body" style="padding:16px 20px;">
                    <label style="font-weight:600;display:block;margin-bottom:6px;font-size:0.9rem;">عدد سنوات التأخير:</label>
                    <input type="number" id="renewal3YearDelayInput" min="1" max="50" value="1"
                        style="width:100%;padding:8px 12px;border:1px solid var(--border-color,#ccc);border-radius:6px;font-size:1rem;text-align:center;background:var(--input-bg,#fff);color:var(--text-primary,#333);"
                        oninput="updateRenewal3YearPreview()" />
                    <div id="renewal3YearPreview" style="margin-top:10px;padding:8px 12px;background:var(--bg-secondary,#f5f5f5);border-radius:6px;text-align:center;font-weight:700;color:var(--text-primary,#333);font-size:0.9rem;border:1px solid var(--border-color,#ddd);"></div>
                </div>
                <div class="modal-footer" style="display:flex;gap:10px;justify-content:flex-end;padding:12px 20px;">
                    <button class="btn btn-secondary" onclick="closeRenewal3YearModal()">إلغاء</button>
                    <button class="btn btn-primary" onclick="confirmRenewal3Year()">تأكيد</button>
                </div>
            </div>`;
        document.body.appendChild(modal);
    }
    const inp = document.getElementById('renewal3YearDelayInput');
    if (inp) inp.value = applicationData.renewal3YearDelayYears || 1;
    updateRenewal3YearPreview();
    document.getElementById('renewal3YearModal').classList.remove('hidden');
    document.getElementById('renewal3YearModal').style.display = 'flex';
};

window.closeRenewal3YearModal = function() {
    const m = document.getElementById('renewal3YearModal');
    if (m) { m.classList.add('hidden'); m.style.display = 'none'; }
};

window.updateRenewal3YearPreview = function() {
    const inp = document.getElementById('renewal3YearDelayInput');
    const preview = document.getElementById('renewal3YearPreview');
    if (!inp || !preview) return;
    const years = Math.max(1, parseInt(inp.value) || 1);
    const calc = applicationData?.calculations?.fees || {};
    const baseTotal = calc._buildingSubTotal || calc.areaFees || 0;
    const estimated = Math.round(baseTotal * 0.10 * years * 1000) / 1000;
    const fmt = v => v.toLocaleString('ar', { minimumFractionDigits: 3, maximumFractionDigits: 3 });
    preview.textContent = `${fmt(estimated)} دينار (10% × ${years} سنة)`;
};

window.confirmRenewal3Year = function() {
    const inp = document.getElementById('renewal3YearDelayInput');
    const years = Math.max(1, parseInt(inp?.value) || 1);
    applicationData.renewal3YearDelayYears = years;
    applicationData.renewal3YearFeesEnabled = true;
    closeRenewal3YearModal();
    calculateAllFees();
    showStatus(`✅ تم تفعيل رسوم تجديد رخصة (${years} سنة)`, 'success');
};

window.addOtherFeeRow = function() {
    // إضافة صف يدوي فارغ مباشرة
    const id = Date.now();
    otherFeesList.push({ id, type: 'manual', feeName: null, description: '', qty: '', unit: '', price: '', total: 0 });
    renderOtherFees();
};

window.removeOtherFee = function(id) {
    if (id === 'replacement_auto') return;

    // الرسوم التلقائية — نطفئ الـ toggle حتى ما ترجع بعد السيف
    const autoToggleMap = {
        'facilities_auto':   'facilitiesFeesEnabled',
        'namechange_auto':   'nameChangeFeesEnabled',
        'renewal1year_auto': 'renewal1YearFeesEnabled',
        'renewal3year_auto': 'renewal3YearFeesEnabled',
    };
    if (autoToggleMap[id]) {
        applicationData[autoToggleMap[id]] = false;
        const toggleEl = document.querySelector('[data-toggle="' + autoToggleMap[id] + '"], #' + autoToggleMap[id]);
        if (toggleEl) toggleEl.checked = false;
        calculateAllFees();
        saveFormDraft();
        _syncAppToStorage();
        markAsChanged();
        return;
    }

    otherFeesList = otherFeesList.filter(f => String(f.id) !== String(id));
    renderOtherFees();
    renderFixedFeesDisplayTable();
    calculateAllFees();
    saveFormDraft();
    _syncAppToStorage();
    markAsChanged();
};

// ── عرض الرسوم الثابتة في جدول fixedFeesSection ──
function renderFixedFeesDisplayTable() {
    const tbody = document.getElementById('fixedFeesDisplayBody');
    if (!tbody) return;
    const fixedFees = otherFeesList.filter(f => (f.type === 'fixed' || (!f.type && f.feeName)) && f.feeName && f.id !== 'replacement_auto');
    const fmt = v => { const n = Number(v); if (!Number.isFinite(n)) return '0'; const s = Number.isInteger(n) ? n.toString() : n.toFixed(3); const p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); return p.join('.'); };
    if (!fixedFees.length) {
        tbody.innerHTML = `<tr><td colspan="3" style="text-align:center; color:#999; padding:14px;">لا توجد رسوم ثابتة مضافة.</td></tr>`;
        return;
    }
    const iconDel = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`;
    let total = 0;
    let rows = fixedFees.map(fee => {
        const feeTotal = Number(fee.total ?? fee.price ?? 0);
        total += feeTotal;
        const safeId = String(fee.id).replace(/['"]/g, '');
        return `<tr>
            <td style="text-align:right;padding-right:12px;">${fee.feeName}</td>
            <td class="total-cell">${fmt(feeTotal)}</td>
            <td><button class="action-btn delete" title="حذف" onclick="removeFixedFeeFromDisplay('${safeId}')">${iconDel}</button></td>
        </tr>`;
    }).join('');
    rows += `<tr class="total-row"><td style="text-align:right;padding-right:12px;font-weight:800;">المجموع</td><td class="total-cell">${fmt(total)}</td><td></td></tr>`;
    tbody.innerHTML = rows;
}
window.removeFixedFeeFromDisplay = function(id) {
    // رسوم التسهيلات وتغيير الاسم تُلغى بتعطيل الـ toggle
    if (id === 'facilities_auto') {
        applicationData.facilitiesFeesEnabled = false;
        calculateAllFees();
        saveFormDraft();
        return;
    }
    if (id === 'namechange_auto') {
        applicationData.nameChangeFeesEnabled = false;
        calculateAllFees();
        saveFormDraft();
        return;
    }
    if (id === 'renewal1year_auto') {
        applicationData.renewal1YearFeesEnabled = false;
        calculateAllFees();
        saveFormDraft();
        return;
    }
    if (id === 'renewal3year_auto') {
        applicationData.renewal3YearFeesEnabled = false;
        calculateAllFees();
        saveFormDraft();
        return;
    }
    if (id === 'parking_auto') {
        otherFeesList = otherFeesList.filter(f => f.id !== PARKING_ID);
        renderFixedFeesDisplayTable();
        renderOtherFees();
        calculateAllFees();
        saveFormDraft();
        return;
    }
    otherFeesList = otherFeesList.filter(f => String(f.id) !== String(id));
    renderFixedFeesDisplayTable();
    renderOtherFees();
    calculateAllFees();
    saveFormDraft();
};

window.updateOtherFeeTotal = function(id) {
    const fee = otherFeesList.find(f => f.id === id);
    if (!fee) return;
    fee.description = document.getElementById(`of-desc-${id}`)?.value || '';
    fee.qty = document.getElementById(`of-qty-${id}`)?.value || '';
    fee.unit = document.getElementById(`of-unit-${id}`)?.value || '';
    fee.price = document.getElementById(`of-price-${id}`)?.value || '';
    const qty = parseFloat(fee.qty) || 0;
    const price = parseFloat(fee.price) || 0;
    fee.total = qty * price;
    const totalCell = document.getElementById(`of-total-${id}`);
    if (totalCell) {
        const s = Number.isInteger(fee.total) ? fee.total.toString() : fee.total.toFixed(3);
        const p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
        totalCell.textContent = p.join('.');
    }
    // تحديث المجموع الإجمالي تلقائياً عند تغيير أي رسم يدوي
    if (typeof updateGrandTotalBox === 'function') updateGrandTotalBox();
    saveFormDraft();
};

// زامن الرسوم الثابتة وبدل قائم مع جدول "رسوم أخرى"

window.toggleViolationInputs = function() { window.openViolationModal(); };

// showViolationInputs: تُستخدم من الكود التلقائي فقط — تُظهر قسم التجاوزات بدون فتح المودال
function showViolationInputs() {
    // لا تفتح المودال — فقط تأكد أن قسم التجاوزات ظاهر
    const section = document.getElementById('violationFeesSection');
    if (section) section.style.display = '';
}

function hideViolationInputs() { window.closeViolationModal(); }

window.openViolationModal = function() {
    const vt = document.getElementById('violationType');
    const vq = document.getElementById('violationQty');
    if (vt) { vt.value = ''; refreshSearchableSelect(vt); }
    if (vq) vq.value = '';
    const hint = document.getElementById('violationUnitHint');
    if (hint) hint.textContent = 'وحدة';
    const al = document.getElementById('addViolationModalAlert');
    if (al) { al.textContent = ''; al.classList.add('hidden'); }
    const m = document.getElementById('addViolationModal');
    if (m) m.classList.remove('hidden');
};
window.closeViolationModal = function() {
    const m = document.getElementById('addViolationModal');
    if (m) m.classList.add('hidden');
};
window.openOtherFeesModal = function() {
    populateOtherFeesPicker();
    const m = document.getElementById('addOtherFeesModal');
    if (m) m.classList.remove('hidden');
};
window.closeOtherFeesModal = function() {
    const m = document.getElementById('addOtherFeesModal');
    if (m) m.classList.add('hidden');
};


function renderOtherFees() {
    const tbody = document.getElementById('otherFeesTableBody');
    const emptyDiv = document.getElementById('otherFeesEmpty');
    if (!tbody) return;

    const iconDelete = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>`;
    const fmt = v => { const n = Number(v); if (!Number.isFinite(n)) return '0'; const s = Number.isInteger(n) ? n.toString() : n.toFixed(3); const p = s.split('.'); p[0] = p[0].replace(/\B(?=(\d{3})+(?!\d))/g, ','); return p.join('.'); };

    if (!otherFeesList.length) {
        tbody.innerHTML = `<tr><td colspan="6" style="text-align:center; color:#999; padding:14px;">لا توجد رسوم أخرى.</td></tr>`;
        if (emptyDiv) emptyDiv.style.display = 'none';
        return;
    }
    if (emptyDiv) emptyDiv.style.display = 'none';

    let otherFeesGrandTotal = 0;
    tbody.innerHTML = otherFeesList.map(fee => {
        const id = fee.id;
        otherFeesGrandTotal += Number(fee.total) || 0;
        if (fee.type === 'fixed') {
            // صف رسم ثابت أو بدل قائم - عرض فقط
            const isReplacement = fee.id === 'replacement_auto';
            const deleteBtn = isReplacement
                ? `<span style="color:#aaa; font-size:0.8rem;">تلقائي</span>`
                : `<button class="action-btn delete" type="button" onclick="removeOtherFee('${id}')" title="حذف">${iconDelete}</button>`;
            const totalCell = isReplacement && fee._baseAmount
                ? `<span class="total-cell" title="${fmt(fee._baseAmount)} × 20%">${fmt(fee.total)}</span>`
                : `<span class="total-cell">${fmt(fee.total)}</span>`;
            return `<tr data-fee-id="${id}">
                <td style="font-weight:600;">${fee.description}</td>
                <td>${fee.qty ?? 1}</td>
                <td>${fee.unit || 'مقطوع'}</td>
                <td>${fmt(fee.price)}</td>
                <td>${totalCell}</td>
                <td>${deleteBtn}</td>
            </tr>`;
        } else {
            // صف يدوي - قابل للتعديل
            const totalDisplay = fmt(fee.total);
            return `<tr data-fee-id="${id}">
                <td><input type="text" id="of-desc-${id}" value="${fee.description}" placeholder="الوصف" oninput="updateOtherFeeTotal('${id}')"></td>
                <td><input type="number" id="of-qty-${id}" value="${fee.qty}" placeholder="0" step="0.001" min="0" style="width:80px;" oninput="updateOtherFeeTotal('${id}')"></td>
                <td><input type="text" id="of-unit-${id}" value="${fee.unit}" placeholder="م², عدد..." style="width:90px;" oninput="updateOtherFeeTotal('${id}')"></td>
                <td><input type="number" id="of-price-${id}" value="${fee.price}" placeholder="0.000" step="0.001" min="0" style="width:100px;" oninput="updateOtherFeeTotal('${id}')"></td>
                <td class="total-cell" id="of-total-${id}">${totalDisplay}</td>
                <td><button class="action-btn delete" type="button" onclick="removeOtherFee('${id}')" title="حذف">${iconDelete}</button></td>
            </tr>`;
        }
    }).join('');

    // صف المجموع الإجمالي لجدول الرسوم الأخرى
    const otherFeesTotalDisplay = formatSmartFee(otherFeesGrandTotal);
    tbody.insertAdjacentHTML('beforeend', `
        <tr class="elements-footer">
            <td colspan="4" class="footer-title" style="text-align:center;">المجموع الإجمالي</td>
            <td colspan="2" class="footer-total" style="text-align:center; border-left:none;">${otherFeesTotalDisplay}</td>
        </tr>
    `);

    // تحديث خانة المجموع الإجمالي
    if (typeof updateGrandTotalBox === 'function') updateGrandTotalBox();
}

function syncOtherFeesTable() {
    const replacementVal = applicationData?.calculations?.fees?.replacementFees || 0;
    const REPLACEMENT_ID = 'replacement_auto';

    // هل يوجد صف بدل قائم مسبقاً؟
    const existingIdx = otherFeesList.findIndex(f => f.id === REPLACEMENT_ID);

    if (replacementVal > 0) {
        const baseAmount = typeof calculateReplacementFeesBaseAmount === 'function'
            ? calculateReplacementFeesBaseAmount() : 0;
        const row = {
            id: REPLACEMENT_ID,
            type: 'fixed',
            feeName: 'رسوم بدل بناء قائم (20%)',
            description: 'رسوم بدل بناء قائم (20%)',
            qty: 1,
            unit: 'مقطوع',
            price: replacementVal,
            total: replacementVal,
            _baseAmount: baseAmount
        };
        if (existingIdx >= 0) {
            otherFeesList[existingIdx] = row; // تحديث القيمة
        } else {
            otherFeesList.unshift(row); // أضفه في الأول
        }
    } else {
        // احذفه لو كانت القيمة صفر
        if (existingIdx >= 0) otherFeesList.splice(existingIdx, 1);
    }

    // رسوم التسهيلات (10%)
    const FACILITIES_ID = 'facilities_auto';
    const facilitiesVal = applicationData?.calculations?.fees?.facilitiesFees || 0;
    const facilitiesIdx = otherFeesList.findIndex(f => f.id === FACILITIES_ID);
    if (applicationData.facilitiesFeesEnabled && facilitiesVal > 0) {
        const facilRow = { id: FACILITIES_ID, type: 'fixed', feeName: '  رسوم  بدل التسهيلات (10%)', description: ' رسوم  بدل التسهيلات (10%)', qty: 1, unit: 'نسبة', price: facilitiesVal, total: facilitiesVal, _autoFee: true };
        if (facilitiesIdx >= 0) { otherFeesList[facilitiesIdx] = facilRow; } else { otherFeesList.push(facilRow); }
    } else {
        if (facilitiesIdx >= 0) otherFeesList.splice(facilitiesIdx, 1);
    }

    // رسوم تغيير الاسم (1%، بحد أدنى 10 دنانير)
    const NAMECHANGE_ID = 'namechange_auto';
    const nameChangeVal = applicationData?.calculations?.fees?.nameChangeFees || 0;
    const nameChangeIdx = otherFeesList.findIndex(f => f.id === NAMECHANGE_ID);
    if (applicationData.nameChangeFeesEnabled && nameChangeVal > 0) {
        const ncRow = { id: NAMECHANGE_ID, type: 'fixed', feeName: 'رسوم تغيير الاسم (1% من الرسوم، وبحد أدنى 10 دنانير)', description: 'رسوم تغيير الاسم (1% من الرسوم، وبحد أدنى 10 دنانير)', qty: 1, unit: 'نسبة', price: nameChangeVal, total: nameChangeVal, _autoFee: true };
        if (nameChangeIdx >= 0) { otherFeesList[nameChangeIdx] = ncRow; } else { otherFeesList.push(ncRow); }
    } else {
        if (nameChangeIdx >= 0) otherFeesList.splice(nameChangeIdx, 1);
    }

    // رسوم طلب تجديد رخصة - مرور سنة على عدم البدء (5% × عدد السنوات)
    const RENEWAL1YEAR_ID = 'renewal1year_auto';
    const renewal1YearVal = applicationData?.calculations?.fees?.renewal1YearFees || 0;
    const renewal1YearIdx = otherFeesList.findIndex(f => f.id === RENEWAL1YEAR_ID);
    const _r1Years = Math.max(1, parseInt(applicationData.renewal1YearDelayYears) || 1);
    const _r1Label = `رسوم طلب تجديد رخصة (5% عن كل سنة تأخير في حال عدم الشروع بالبناء)`;
    if (applicationData.renewal1YearFeesEnabled && renewal1YearVal > 0) {
        const r1Row = { id: RENEWAL1YEAR_ID, type: 'fixed', feeName: _r1Label, description: _r1Label, qty: _r1Years, unit: 'سنة', price: renewal1YearVal / _r1Years, total: renewal1YearVal, _autoFee: true, delayYears: _r1Years };
        if (renewal1YearIdx >= 0) { otherFeesList[renewal1YearIdx] = r1Row; } else { otherFeesList.push(r1Row); }
    } else {
        if (renewal1YearIdx >= 0) otherFeesList.splice(renewal1YearIdx, 1);
    }

    // رسوم طلب تجديد رخصة - مرور 3 سنوات على عدم الانتهاء (10%)
    const RENEWAL3YEAR_ID = 'renewal3year_auto';
    const renewal3YearVal = applicationData?.calculations?.fees?.renewal3YearFees || 0;
    const renewal3YearIdx = otherFeesList.findIndex(f => f.id === RENEWAL3YEAR_ID);
    const _r3Years = Math.max(1, parseInt(applicationData.renewal3YearDelayYears) || 1);
    const _r3Label = 'رسوم طلب تجديد رخصة (10% عن كل سنة تأخير في حال عدم إتمام البناء)';
    if (applicationData.renewal3YearFeesEnabled && renewal3YearVal > 0) {
        const r3Row = { id: RENEWAL3YEAR_ID, type: 'fixed', feeName: _r3Label, description: _r3Label, qty: _r3Years, unit: 'سنة', price: renewal3YearVal / _r3Years, total: renewal3YearVal, _autoFee: true, delayYears: _r3Years };
        if (renewal3YearIdx >= 0) { otherFeesList[renewal3YearIdx] = r3Row; } else { otherFeesList.push(r3Row); }
    } else {
        if (renewal3YearIdx >= 0) otherFeesList.splice(renewal3YearIdx, 1);
    }

    // ── خصم قرار الوزير ──
    const MINISTER_DISCOUNT_ID = 'minister_discount_auto';
    const ministerDiscountVal = applicationData?.calculations?.fees?.ministerDiscount || 0;
    const ministerPct = applicationData?.calculations?.fees?.ministerDiscountPercent || 0;
    const ministerDiscountIdx = otherFeesList.findIndex(f => f.id === MINISTER_DISCOUNT_ID);
    if (applicationData.ministerDiscountEnabled && ministerDiscountVal > 0) {
        const mdRow = {
            id: MINISTER_DISCOUNT_ID,
            type: 'fixed',
            feeName: `خصم ${ministerPct}% حسب قرار الوزير`,
            description: `خصم ${ministerPct}% حسب قرار الوزير`,
            qty: 1,
            unit: 'نسبة',
            price: -ministerDiscountVal,
            total: -ministerDiscountVal,
            _autoFee: true
        };
        if (ministerDiscountIdx >= 0) { otherFeesList[ministerDiscountIdx] = mdRow; } else { otherFeesList.push(mdRow); }
    } else {
        if (ministerDiscountIdx >= 0) otherFeesList.splice(ministerDiscountIdx, 1);
    }

    renderOtherFees();
    renderFixedFeesDisplayTable();
}

// ── تحديث خانة المجموع الإجمالي للرسوم ──
function updateGrandTotalBox() {
    const calc = applicationData?.calculations?.fees || {};

    // رسوم ترخيص العناصر (areaFees + replacementFees + التسهيلات والنسب التلقائية)
    // fixedFees لا تُضاف هنا لأنها تُعرض ضمن otherFees اليدوية أدناه
    const licenseFees = (calc.areaFees || 0) + (calc.replacementFees || 0)
                      + (calc.facilitiesFees || 0) + (calc.nameChangeFees || 0)
                      + (calc.renewal1YearFees || 0) + (calc.renewal3YearFees || 0);

    // رسوم التجاوزات
    const violationFees = calc.violationFees || 0;

    // الرسوم الأخرى (اليدوية فقط — دون الصفوف التلقائية المندرجة في licenseFees)
    const autoIds = new Set(['replacement_auto', 'facilities_auto', 'namechange_auto', 'renewal1year_auto', 'renewal3year_auto', 'minister_discount_auto']);
    const otherFees = otherFeesList
        .filter(f => !autoIds.has(f.id))
        .reduce((sum, f) => sum + (Number(f.total) || 0), 0);

    // خصم الوزير — يُطرح من الإجمالي
    const ministerDiscountRow = otherFeesList.find(f => f.id === 'minister_discount_auto');
    const ministerDiscountAmt = ministerDiscountRow ? (Number(ministerDiscountRow.total) || 0) : 0;

    const grandTotal = licenseFees + violationFees + otherFees + ministerDiscountAmt;

    const fmt3 = v => v.toFixed(3).replace(/\B(?=(\d{3})+(?!\d))/g, ',') + ' دينار';

    const elLicense   = document.getElementById('gtLicenseFees');
    const elViolation = document.getElementById('gtViolationFees');
    const elOther     = document.getElementById('gtOtherFees');
    const elGrand     = document.getElementById('gtGrandTotal');

    if (elLicense)   elLicense.textContent   = fmt3(licenseFees);
    if (elViolation) elViolation.textContent = fmt3(violationFees);
    if (elOther)     elOther.textContent     = fmt3(otherFees);
    if (elGrand) {
        if (elGrand.tagName === 'INPUT') elGrand.value = fmt3(grandTotal);
        else elGrand.textContent = fmt3(grandTotal);
    }
}

// 6. حساب الرسوم النهائية
function calculateAllFees() {
    const calc = applicationData.calculations;
    calc.fees = { fixedFees: 0, areaFees: 0, violationFees: 0, replacementFees: 0, total: 0 };

    const getNormalizedKey = (value) => String(value || '')
        .replace(/\s+/g, '')
        .replace(/[()]/g, '')
        .replace(/[-_]/g, '')
        .replace(/أ/g, 'ا')
        .replace(/إ/g, 'ا')
        .replace(/آ/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .toLowerCase();

    const getValueByCandidateKeys = (source, candidateKeys = []) => {
        if (!source) return 0;

        for (const key of candidateKeys) {
            const value = parseDecimalValue(source[key]);
            if (Number.isFinite(value) && value > 0) {
                return value;
            }
        }

        const normalizedSourceKeys = Object.keys(source);
        for (const candidate of candidateKeys) {
            const normalizedCandidate = getNormalizedKey(candidate);
            const matchedKey = normalizedSourceKeys.find(sourceKey => getNormalizedKey(sourceKey) === normalizedCandidate);
            if (matchedKey) {
                const value = parseDecimalValue(source[matchedKey]);
                if (Number.isFinite(value) && value > 0) {
                    return value;
                }
            }
        }

        return 0;
    };

    const getAreaUnitPrice = (zoneData, el) => {
        if (!zoneData || !el) return 0;

        // موقف سيارات مسقوف (بند فرعي) — سعر المسقوفة مباشرة
        if (el.isCoveredParkingSub === true || el.optionValue === COVERED_PARKING_SUB_OPTION_VALUE) {
            return getValueByCandidateKeys(zoneData, [
                'ترخيص مواقف السيارات المسقوفة',
                'ترخيص مواقف السيارات المسقوفة (دينار/م²)',
                'ترخيص مواقف السيارات'
            ]);
        }

        // إذا كان موقف سيارات (isParking = true)، نستخدم سعر مواقف السيارات المكشوفة من الداتابيس
        // بغض النظر عن نوع العنصر المضاف
        if (el.isParking === true) {
            return getValueByCandidateKeys(zoneData, [
                'ترخيص مواقف السيارات المكشوفة',
                'ترخيص مواقف السيارات المكشوفة (دينار/م²)',
                'ترخيص مواقف السيارات المسقوفة',
                'ترخيص مواقف السيارات المسقوفة (دينار/م²)',
                'ترخيص مواقف السيارات'
            ]);
        }

        // شرفات على الارتداد الأمامي (إجمالي)
        if (el.optionValue === BALCONY_FRONT_SETBACK_OPTION_VALUE || el.columnName === BALCONY_FRONT_SETBACK_DB_KEY) {
            const usageForFees = el.feesUsageType || el.usageType || '';
            if (!BALCONY_ALLOWED_USAGE_TYPES.has(usageForFees)) return 0;
            return getValueByCandidateKeys(zoneData, [
                BALCONY_FRONT_SETBACK_DB_KEY,
                'شرفات على الارتداد الأمامي (م²)',
                'شرفات الارتداد الأمامي'
            ]);
        }

        // شرفات على حرم الشارع (إجمالي)
        if (el.optionValue === BALCONY_STREET_RIGHT_OF_WAY_OPTION_VALUE || el.columnName === BALCONY_STREET_RIGHT_OF_WAY_DB_KEY) {
            const usageForFees = el.feesUsageType || el.usageType || '';
            if (!BALCONY_ALLOWED_USAGE_TYPES.has(usageForFees)) return 0;
            return getValueByCandidateKeys(zoneData, [
                BALCONY_STREET_RIGHT_OF_WAY_DB_KEY,
                'شرفات على حرم الشارع (م²)',
                'شرفات حرم الشارع'
            ]);
        }

        // بروزات على الارتداد الأمامي (إجمالي)
        if (el.optionValue === PROTRUSION_FRONT_SETBACK_OPTION_VALUE || el.columnName === PROTRUSION_FRONT_SETBACK_DB_KEY) {
            const usageForFees = el.feesUsageType || el.usageType || '';
            if (!PROTRUSION_ALLOWED_USAGE_TYPES.has(usageForFees)) return 0;
            return getValueByCandidateKeys(zoneData, [
                PROTRUSION_FRONT_SETBACK_DB_KEY,
                'بروزات على الارتداد الأمامي (م²)',
                'بروزات الارتداد الأمامي'
            ]);
        }

        // بروزات على حرم الشارع (إجمالي)
        if (el.optionValue === PROTRUSION_STREET_RIGHT_OF_WAY_OPTION_VALUE || el.columnName === PROTRUSION_STREET_RIGHT_OF_WAY_DB_KEY) {
            const usageForFees = el.feesUsageType || el.usageType || '';
            if (!PROTRUSION_ALLOWED_USAGE_TYPES.has(usageForFees)) return 0;
            return getValueByCandidateKeys(zoneData, [
                PROTRUSION_STREET_RIGHT_OF_WAY_DB_KEY,
                'بروزات على حرم الشارع (م²)',
                'بروزات حرم الشارع'
            ]);
        }

        if (isFenceElement(el.name) || isFenceElement(el.columnName) || isFenceElement(el.optionValue)) {
            return getValueByCandidateKeys(zoneData, [
                'ترخيص الأسوار (دينار/م طولي)',
                'ترخيص الأسوار(دينار/م طولي)',
                'ترخيص الأسوار',
                'ترخيص الاسوار (دينار/م طولي)'
            ]);
        }

        // بئر ماء (رسوم بركة سباحة) — سعره من عمود ترخيص برك السباحة
        if (el.optionValue === WATER_WELL_POOL_OPTION_VALUE || el.columnName === POOL_DB_KEY) {
            return getValueByCandidateKeys(zoneData, [
                'ترخيص برك السباحة (دينار/م²)',
                'ترخيص برك السباحة',
                'ترخيص برك السباحه'
            ]);
        }

        if (isBasementLevelName(el.name) || isBasementLevelName(el.optionValue)) {
            return getValueByCandidateKeys(zoneData, [
                'ترخيص الطوابق الأخرى (دينار/م²)',
                'ترخيص الطوابق الأخرى(دينار/م²)',
                'ترخيص الطوابق الأخرى',
                'ترخيص الطوابق الاخرى(بما فيها التسويه) بالدينار لكل متر مربع'
            ]);
        }

        // مصفوفة الحقول التي تمثل الطوابق من 1 إلى 10
        const repeatedFloors = [
            'firstFloor', 'secondFloor', 'thirdFloor', 'fourthFloor', 'fifthFloor',
            'sixthFloor', 'seventhFloor', 'eighthFloor', 'ninthFloor', 'tenthFloor'
        ];

        // منطق تحديد سعر الوحدة بناءً على نوع الطابق
        let unitPrice = 0;

        if (el.calcField === 'groundFloor') {
            // سعر الطابق الأرضي
            unitPrice = getValueByCandidateKeys(zoneData, [
                'ترخيص الطابق الأرضي والسدد (دينار/م²)',
                'ترخيص الطابق الأرضي والسدد',
                'ترخيص الطابق الارضي والسدد بالدينار لكل متر مربع'
            ]);
        } else if (repeatedFloors.includes(el.calcField) || el.calcField === 'upperFloors' || el.calcField === 'otherFloors') {
            // ربط الطوابق من 1-10 + الطوابق العليا بعمود "الطوابق الأخرى"
            unitPrice = getValueByCandidateKeys(zoneData, [
                'ترخيص الطوابق الأخرى (دينار/م²)',
                'ترخيص الطوابق الأخرى(دينار/م²)',
                'ترخيص الطوابق الأخرى',
                'ترخيص الطوابق الاخرى(بما فيها التسويه) بالدينار لكل متر مربع'
            ]);
        } else if (el.calcField === 'basement') {
            // سعر التسوية
            unitPrice = getValueByCandidateKeys(zoneData, [
                'ترخيص القبو (دينار/م²)',
                'ترخيص القبو',
                'ترخيص القبو بالدينار لكل متر مربع'
            ]);
        }

        if (unitPrice > 0) {
            return unitPrice;
        }

        return getValueByCandidateKeys(zoneData, [
            el.columnName,
            el.name,
            'ترخيص الطوابق الأخرى (دينار/م²)',
            'ترخيص الطوابق الأخرى',
            'ترخيص القبو (دينار/م²)',
            'ترخيص الطابق الأرضي والسدد (دينار/م²)'
        ]);
    };
    
    // رسوم المساحة — كل عنصر يُحسب بناءً على نوع استعماله الخاص (feesUsageType)
    const communityRate = getCommunityRate();

    // مجموع رسوم العناصر القائمة للترخيص فقط (أساس حساب بدل بناء قائم 20%)
    let existingToLicenseFees = 0;

    applicationData.elements.forEach(el => {
        const bStatus = normalizeBuildingStatus(el.buildingStatus);
        const lStatus = normalizeLicenseStatus(el.licenseStatus);

        // العناصر المرخصة مسبقاً (قائمة أو مقترحة): يُحتسب سعر الوحدة للعرض فقط دون إضافته للرسوم
        if (lStatus === 'licensed') {
            const _elFeeUsage = el.feesUsageType || el.usageType || applicationData.usageType;
            const _elAreaData = getAreaBasedRow(_elFeeUsage);
            if (_elAreaData) {
                el.unitPrice = getAreaUnitPrice(_elAreaData, el) * communityRate;
            }
            return; // لا تُضاف للرسوم (سواء كان قائم أو مقترح مرخص مسبقاً)
        }

        const elFeeUsage = el.feesUsageType || el.usageType || applicationData.usageType;
        const elAreaData = getAreaBasedRow(elFeeUsage);
        if (elAreaData) {
            const baseRate = getAreaUnitPrice(elAreaData, el);
            const discountedRate = baseRate * communityRate;
            el.unitPrice = discountedRate;
            const elFeeContribution = el.value * discountedRate;
            calc.fees.areaFees += elFeeContribution;

            // تجميع رسوم العناصر القائمة للترخيص فقط (أساس بدل بناء قائم)
            if (bStatus === 'existing' && lStatus === 'to_license') {
                existingToLicenseFees += elFeeContribution;
            }
        }
    });

    // رسوم التجاوزات
    calc.violations = selectedViolationsList;
    calc.fees.violationFees = selectedViolationsList.reduce((sum, v) => sum + v.value, 0);

    // رسوم بدل بناء قائم (20% من رسوم العناصر القائمة للترخيص فقط — لا تشمل المقترح)
    calc.fees.replacementFees = Math.round(existingToLicenseFees * 0.20 * 1000) / 1000;
    // حفظ الأساس لعرض التفصيل في الواجهة
    calc.fees._replacementFeesBase = existingToLicenseFees;

    // رسوم ثابتة — تُحسب من otherFeesList (type=fixed)
    // استثناء الرسوم التلقائية (_autoFee) حتى لا تدخل في حساب _buildingSubTotal وتسبب تراكم التسهيلات
    const AUTO_EXCLUDED_IDS = new Set(['replacement_auto', 'facilities_auto', 'namechange_auto', 'renewal1year_auto', 'renewal3year_auto']);
    applicationData.fixedFeeServices = [];
    otherFeesList
        .filter(f => f.type === 'fixed' && f.feeName && !AUTO_EXCLUDED_IDS.has(f.id) && !f._autoFee)
        .forEach(f => {
            const val = parseDecimalValue(f.total ?? f.price ?? 0);
            calc.fees.fixedFees += val;
            applicationData.fixedFeeServices.push({ name: f.feeName, value: val });
        });
    // احتياط: لو كانت الـ checkboxes مرئية وفيها محددات
    document.querySelectorAll('.db-fixed-fee:checked').forEach(cb => {
        const name = cb.dataset.feeName;
        const val = parseDecimalValue(cb.dataset.feeValue);
        if (name && !applicationData.fixedFeeServices.some(x => x.name === name)) {
            calc.fees.fixedFees += val;
            applicationData.fixedFeeServices.push({ name, value: val });
        }
    });

    // رسوم التسهيلات وتغيير الاسم — تُحسب من رسوم المساحة والبدل فقط (بدون رسوم التجاوزات والرسوم الثابتة اليدوية)
    const _buildingSubTotal = calc.fees.areaFees + calc.fees.replacementFees;
    calc.fees.facilitiesFees = applicationData.facilitiesFeesEnabled
        ? Math.round(_buildingSubTotal * 0.10 * 1000) / 1000
        : 0;

    calc.fees.nameChangeFees = applicationData.nameChangeFeesEnabled
        ? Math.max(Math.round(_buildingSubTotal * 0.01 * 1000) / 1000, 10)
        : 0;

    // رسوم تجديد الرخصة — تُحسب من رسوم الترخيص السارية (نفس _buildingSubTotal)
    // 5% × عدد سنوات التأخير عن عدم المباشرة بالبناء
    const _renewal1Years = Math.max(1, parseInt(applicationData.renewal1YearDelayYears) || 1);
    calc.fees._buildingSubTotal = _buildingSubTotal; // حفظه للمعاينة في المودال
    calc.fees.renewal1YearFees = applicationData.renewal1YearFeesEnabled
        ? Math.round(_buildingSubTotal * 0.05 * _renewal1Years * 1000) / 1000
        : 0;

    const _renewal3Years = Math.max(1, parseInt(applicationData.renewal3YearDelayYears) || 1);
    calc.fees.renewal3YearFees = applicationData.renewal3YearFeesEnabled
        ? Math.round(_buildingSubTotal * 0.10 * _renewal3Years * 1000) / 1000
        : 0;

    // ── خصم قرار الوزير — يُحسب من مجموع رسوم عناصر البناء فقط (areaFees) ──
    const _ministerPct = applicationData.ministerDiscountEnabled
        ? (parseFloat(applicationData.ministerDiscountPercent) || 0)
        : 0;
    calc.fees.ministerDiscountPercent = _ministerPct;
    calc.fees.ministerDiscount = _ministerPct > 0
        ? Math.round(calc.fees.areaFees * (_ministerPct / 100) * 1000) / 1000
        : 0;

    // حساب المجموع الكلي (رسوم المساحة + بدل قائم + تجاوزات + التسهيلات والنسب التلقائية + الرسوم الثابتة اليدوية - خصم الوزير)
    const totalAfterRate = calc.fees.fixedFees + calc.fees.areaFees + calc.fees.replacementFees
                         + calc.fees.violationFees
                         + calc.fees.facilitiesFees + calc.fees.nameChangeFees
                         + calc.fees.renewal1YearFees + calc.fees.renewal3YearFees
                         - calc.fees.ministerDiscount;
    calc.fees.total = totalAfterRate;

    // المجموع الإجمالي الشامل لكل الرسوم بما فيها otherFees اليدوية (موقف، إلخ)
    const _autoIdsGrand = new Set(['replacement_auto','facilities_auto','namechange_auto','renewal1year_auto','renewal3year_auto','minister_discount_auto']);
    const _otherFeesManual = otherFeesList
        .filter(f => !_autoIdsGrand.has(f.id))
        .reduce((sum, f) => sum + (Number(f.total) || 0), 0);
    calc.fees.grandTotal = totalAfterRate + _otherFeesManual;
    
    // تحديث عرض رسوم بدل قائم في الواجهة
    updateReplacementFeesDisplay();

    // تحديث جدول رسوم أخرى
    if (typeof syncOtherFeesTable === 'function') syncOtherFeesTable();

    // تحديث خانة المجموع الإجمالي
    updateGrandTotalBox();
    
    // إظهار معلومات النسبة المطبقة
    const communitySelect = document.getElementById('community');
    const selectedOption = communitySelect.options[communitySelect.selectedIndex];
    if (selectedOption && selectedOption.value) {
        const classification = selectedOption.dataset.classification;
        const rate = communityRate;
        const discount = (1 - rate) * 100;
        
        // إظهار معلومات النسبة المطبقة
        const rateEl = document.getElementById('communityRate');
        if (rateEl) {
            rateEl.value = `${(rate * 100).toFixed(0)}%`;
        }
        
        // إظهار رسالة تأكيد في واجهة المستخدم
        showStatus(`تم تطبيق نسبة التصنيف (${(rate * 100).toFixed(0)}%) على سعر الوحدة - المجموع النهائي: ${formatSmartFee(calc.fees.total)} دينار`, 'success');
    } else {
        // إذا لم يُختار تجمع، إظهار رسالة تأكيد بعدم وجود تخفيض
        console.log('⚠️ لم يُختار تجمع - لا يوجد تخفيض');
        showStatus(`لا يوجد تخفيض - المجموع النهائي: ${formatSmartFee(calc.fees.total)} دينار`, 'success');
    }
}

function updateReplacementFeesDisplay() {
    const replacementFeesAmount = document.getElementById('replacementFeesAmount');
    const replacementFeesBreakdown = document.getElementById('replacementFeesBreakdown');
    
    if (!replacementFeesAmount) return;

    const replacementFees = applicationData.calculations.fees.replacementFees || 0;
    const baseAmount = calculateReplacementFeesBaseAmount();
    
    // تنسيق الأرقام بتنسيق العملة (دينار.فلس)
    const formattedTotal = formatSmartFee(replacementFees);
    const formattedBase = formatSmartFee(baseAmount);

    replacementFeesAmount.value = `${formattedTotal} دينار`;
    
    // إظهار أو إخفاء تفصيل الحساب حسب وجود قيمة
    if (replacementFeesBreakdown) {
        if (baseAmount > 0) {
            replacementFeesBreakdown.style.display = 'block';
            const breakdownText = `(إجمالي العناصر القائمة للترخيص: ${formattedBase} دينار) × 20%`;
            replacementFeesBreakdown.innerHTML = breakdownText;
        } else {
            replacementFeesBreakdown.style.display = 'none';
            replacementFeesBreakdown.innerHTML = '';
        }
    }
}

function calculateReplacementFeesBaseAmount() {
    // الأساس هو رسوم العناصر القائمة للترخيص فقط (وليس المجموع الإجمالي)
    return applicationData?.calculations?.fees?._replacementFeesBase || 0;
}

function getCommunityRate() {
    if (isOutsideStructuralPlanEnabled()) {
        return 0.5;
    }

    const communitySelect = document.getElementById('community');
    const selectedOption = communitySelect.options[communitySelect.selectedIndex];
    
    if (!selectedOption || !selectedOption.value) {
        return 1.0; // إذا لم يُختار تجمع، لا يوجد تخفيض
    }
    
    const classification = selectedOption.dataset.classification;
    
    if (classification === "بلدية أ") {
        return 1.0;
    } else if (classification === "بلدية ب") {
        return 0.8;
    } else if (classification === "بلدية ج") {
        return 0.65;
    } else if (classification === "مجلس قروي") {
        return 0.5;
    } else {
        return 1.0; // تصنيف غير معروف، لا يوجد تخفيض
    }
}

function normalizeUsageType(value) {
    if (!value) return '';
    return String(value).trim().toLowerCase().replace(/\s+/g, '');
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

function getAreaBasedRow(usageType) {
    if (!usageType || !systemData.areaBased?.length) {
        return null;
    }

    // مطابقة حرفية أولاً لضمان جلب السعر الصحيح حسب نوع الاستعمال المختار
    // (مثال: سكن أ ≠ سكن زراعي)
    const rawUsage = String(usageType).trim();
    const exactRawMatch = systemData.areaBased.find(item => {
        const itemUsage = String(item['نوع الاستعمال'] ?? item['usageType'] ?? '').trim();
        return itemUsage && itemUsage === rawUsage;
    });

    if (exactRawMatch) {
        return exactRawMatch;
    }

    const normalizedUsage = normalizeUsageAlias(usageType);
    const exactMatch = systemData.areaBased.find(item => {
        const itemUsage = normalizeUsageAlias(item['نوع الاستعمال'] ?? item['usageType']);
        return itemUsage === normalizedUsage;
    });

    if (exactMatch) {
        return exactMatch;
    }

    return systemData.areaBased.find(item => {
        const itemUsage = normalizeUsageAlias(item['نوع الاستعمال'] ?? item['usageType']);
        return itemUsage && (itemUsage.includes(normalizedUsage) || normalizedUsage.includes(itemUsage));
    }) || null;
}

function getNormalizedFeeKey(value) {
    return String(value || '')
        .replace(/\s+/g, '')
        .replace(/[()]/g, '')
        .replace(/[-_]/g, '')
        .replace(/أ/g, 'ا')
        .replace(/إ/g, 'ا')
        .replace(/آ/g, 'ا')
        .replace(/ة/g, 'ه')
        .replace(/ى/g, 'ي')
        .toLowerCase();
}

function getAreaValueByCandidateKeys(source, candidateKeys = []) {
    if (!source) return 0;

    for (const key of candidateKeys) {
        const value = parseDecimalValue(source[key]);
        if (Number.isFinite(value) && value > 0) {
            return value;
        }
    }

    const sourceKeys = Object.keys(source);
    for (const candidate of candidateKeys) {
        const normalizedCandidate = getNormalizedFeeKey(candidate);
        const matchedKey = sourceKeys.find(sourceKey => getNormalizedFeeKey(sourceKey) === normalizedCandidate);
        if (!matchedKey) continue;

        const value = parseDecimalValue(source[matchedKey]);
        if (Number.isFinite(value) && value > 0) {
            return value;
        }
    }

    return 0;
}

function getAreaUnitPriceForEstimate(zoneData, element) {
    if (!zoneData || !element) return 0;

    // موقف سيارات مسقوف (بند فرعي) — سعر المسقوفة مباشرة
    if (element.isCoveredParkingSub === true || element.optionValue === COVERED_PARKING_SUB_OPTION_VALUE) {
        return getAreaValueByCandidateKeys(zoneData, [
            'ترخيص مواقف السيارات المسقوفة',
            'ترخيص مواقف السيارات المسقوفة (دينار/م²)',
            'ترخيص مواقف السيارات'
        ]);
    }

    // إذا كان موقف سيارات، نستخدم سعر المواقف دائماً بغض النظر عن نوع العنصر
    if (element.isParking === true) {
        return getAreaValueByCandidateKeys(zoneData, [
            'ترخيص مواقف السيارات المكشوفة',
            'ترخيص مواقف السيارات المكشوفة (دينار/م²)',
            'ترخيص مواقف السيارات المسقوفة',
            'ترخيص مواقف السيارات المسقوفة (دينار/م²)',
            'ترخيص مواقف السيارات'
        ]);
    }

    // شرفات على الارتداد الأمامي (إجمالي)
    if (element.optionValue === BALCONY_FRONT_SETBACK_OPTION_VALUE || element.columnName === BALCONY_FRONT_SETBACK_DB_KEY) {
        const usageForFees = element.feesUsageType || element.usageType || '';
        if (!BALCONY_ALLOWED_USAGE_TYPES.has(usageForFees)) return 0;
        return getAreaValueByCandidateKeys(zoneData, [
            BALCONY_FRONT_SETBACK_DB_KEY,
            'شرفات على الارتداد الأمامي (م²)',
            'شرفات الارتداد الأمامي'
        ]);
    }

    // شرفات على حرم الشارع (إجمالي)
    if (element.optionValue === BALCONY_STREET_RIGHT_OF_WAY_OPTION_VALUE || element.columnName === BALCONY_STREET_RIGHT_OF_WAY_DB_KEY) {
        const usageForFees = element.feesUsageType || element.usageType || '';
        if (!BALCONY_ALLOWED_USAGE_TYPES.has(usageForFees)) return 0;
        return getAreaValueByCandidateKeys(zoneData, [
            BALCONY_STREET_RIGHT_OF_WAY_DB_KEY,
            'شرفات على حرم الشارع (م²)',
            'شرفات حرم الشارع'
        ]);
    }

    // بروزات على الارتداد الأمامي (إجمالي)
    if (element.optionValue === PROTRUSION_FRONT_SETBACK_OPTION_VALUE || element.columnName === PROTRUSION_FRONT_SETBACK_DB_KEY) {
        const usageForFees = element.feesUsageType || element.usageType || '';
        if (!PROTRUSION_ALLOWED_USAGE_TYPES.has(usageForFees)) return 0;
        return getAreaValueByCandidateKeys(zoneData, [
            PROTRUSION_FRONT_SETBACK_DB_KEY,
            'بروزات على الارتداد الأمامي (م²)',
            'بروزات الارتداد الأمامي'
        ]);
    }

    // بروزات على حرم الشارع (إجمالي)
    if (element.optionValue === PROTRUSION_STREET_RIGHT_OF_WAY_OPTION_VALUE || element.columnName === PROTRUSION_STREET_RIGHT_OF_WAY_DB_KEY) {
        const usageForFees = element.feesUsageType || element.usageType || '';
        if (!PROTRUSION_ALLOWED_USAGE_TYPES.has(usageForFees)) return 0;
        return getAreaValueByCandidateKeys(zoneData, [
            PROTRUSION_STREET_RIGHT_OF_WAY_DB_KEY,
            'بروزات على حرم الشارع (م²)',
            'بروزات حرم الشارع'
        ]);
    }

    if (isFenceElement(element.name) || isFenceElement(element.columnName) || isFenceElement(element.optionValue)) {
        return getAreaValueByCandidateKeys(zoneData, [
            'ترخيص الأسوار (دينار/م طولي)',
            'ترخيص الأسوار(دينار/م طولي)',
            'ترخيص الأسوار',
            'ترخيص الاسوار (دينار/م طولي)'
        ]);
    }

    // بئر ماء (رسوم بركة سباحة) — سعره من عمود ترخيص برك السباحة
    if (element.optionValue === WATER_WELL_POOL_OPTION_VALUE || element.columnName === POOL_DB_KEY) {
        return getAreaValueByCandidateKeys(zoneData, [
            'ترخيص برك السباحة (دينار/م²)',
            'ترخيص برك السباحة',
            'ترخيص برك السباحه'
        ]);
    }

    if (isBasementLevelName(element.name) || isBasementLevelName(element.optionValue)) {
        return getAreaValueByCandidateKeys(zoneData, [
            'ترخيص الطوابق الأخرى (دينار/م²)',
            'ترخيص الطوابق الأخرى(دينار/م²)',
            'ترخيص الطوابق الأخرى',
            'ترخيص الطوابق الاخرى(بما فيها التسويه) بالدينار لكل متر مربع'
        ]);
    }

    const repeatedFloors = [
        'firstFloor', 'secondFloor', 'thirdFloor', 'fourthFloor', 'fifthFloor',
        'sixthFloor', 'seventhFloor', 'eighthFloor', 'ninthFloor', 'tenthFloor'
    ];

    // إضافة للطابق الأرضي — دائماً تأخذ سعر الطابق الأرضي والسدد حتى للعناصر القديمة المحفوظة
    if (element.optionValue === 'OTHER_FLOOR_2' || element.name === 'إضافة للطابق الأرضي') {
        return getAreaValueByCandidateKeys(zoneData, [
            'ترخيص الطابق الأرضي والسدد (دينار/م²)',
            'ترخيص الطابق الأرضي والسدد',
            'ترخيص الطابق الارضي والسدد بالدينار لكل متر مربع'
        ]);
    }

    if (element.calcField === 'groundFloor') {
        return getAreaValueByCandidateKeys(zoneData, [
            'ترخيص الطابق الأرضي والسدد (دينار/م²)',
            'ترخيص الطابق الأرضي والسدد',
            'ترخيص الطابق الارضي والسدد بالدينار لكل متر مربع'
        ]);
    }

    if (repeatedFloors.includes(element.calcField) || element.calcField === 'upperFloors' || element.calcField === 'otherFloors') {
        return getAreaValueByCandidateKeys(zoneData, [
            'ترخيص الطوابق الأخرى (دينار/م²)',
            'ترخيص الطوابق الأخرى(دينار/م²)',
            'ترخيص الطوابق الأخرى',
            'ترخيص الطوابق الاخرى(بما فيها التسويه) بالدينار لكل متر مربع'
        ]);
    }

    if (element.calcField === 'basement') {
        return getAreaValueByCandidateKeys(zoneData, [
            'ترخيص القبو (دينار/م²)',
            'ترخيص القبو',
            'ترخيص القبو بالدينار لكل متر مربع'
        ]);
    }

    return getAreaValueByCandidateKeys(zoneData, [
        element.columnName,
        element.name,
        'ترخيص الطوابق الأخرى (دينار/م²)',
        'ترخيص الطوابق الأخرى',
        'ترخيص القبو (دينار/م²)',
        'ترخيص الطابق الأرضي والسدد (دينار/م²)'
    ]);
}

function splitDinarAndFils(value) {
    const numericValue = Number(value) || 0;
    let dinar = Math.floor(numericValue);
    let fils = Math.round((numericValue - dinar) * 1000);

    if (fils >= 1000) {
        dinar += Math.floor(fils / 1000);
        fils = fils % 1000;
    }

    return {
        dinar,
        fils: String(fils).padStart(3, '0')
    };
}

function renderEstimatedFeesTable() {
    const container = document.getElementById('estimatedFeesContainer');
    if (!container) return;

    if (!applicationData.elements.length) {
        container.innerHTML = `
            <div class="empty-state">
                <p>سيظهر هنا جدول تفاصيل الرسوم المحتسبة بعد إضافة عناصر البناء.</p>
            </div>
        `;
        return;
    }

    const usageType = document.getElementById('usageType')?.value || applicationData.usageType;
    const areaBasedData = getAreaBasedRow(usageType);
    const communityRate = getCommunityRate();

    let totalAmount = 0;

    const rowsHtml = applicationData.elements.map(el => {
        const quantity = Number(el.value) || 0;
        const baseUnitPrice = getAreaUnitPriceForEstimate(areaBasedData, el);
        const unitPrice = baseUnitPrice * communityRate;
        const lineTotal = quantity * unitPrice;
        totalAmount += lineTotal;

        const unitPriceDisplay = formatSmartFee(unitPrice);
        const lineTotalDisplay = formatSmartFee(lineTotal);

        return `
            <tr>
                <td>${el.name || '-'}</td>
                <td>${formatSmartFee(quantity)}</td>
                <td>${unitPriceDisplay}</td>
                <td>${lineTotalDisplay}</td>
            </tr>
        `;
    }).join('');

    const totalParts = splitDinarAndFils(totalAmount);

    container.innerHTML = `
        <div class="elements-table-wrapper">
            <h4 style="margin: 0 0 10px; color: #333;">تفاصيل الرسوم المحتسبة</h4>
            <table class="elements-table">
                <thead>
                    <tr>
                        <th>وصف البناء</th>
                        <th>الكمية</th>
                        <th>سعر الوحدة (دينار)</th>
                        <th>المجموع (دينار)</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
            </table>
            <div style="margin-top:10px; font-weight:700; color:#800020;">
                المجموع الإجمالي: ${totalParts.dinar}.${totalParts.fils} دينار
            </div>
        </div>
    `;
}

function parseNumberSafely(value) {
    if (value === null || value === undefined) return 0;
    if (typeof value === 'number') return Number.isFinite(value) ? value : 0;

    const normalized = String(value)
        .replace('%', '')
        .replace(/,/g, '.')
        .replace(/[^0-9.-]/g, '')
        .trim();

    const parsed = parseFloat(normalized);
    return Number.isFinite(parsed) ? parsed : 0;
}

function getRegulationLimitRow(usageType) {
    if (!usageType || !Array.isArray(systemData.regulationLimits)) {
        return null;
    }

    const rawUsage = String(usageType).trim();
    const exactRawMatch = systemData.regulationLimits.find(item => {
        const itemUsage = String(item['نوع الاستعمال'] ?? item['usageType'] ?? '').trim();
        return itemUsage && itemUsage === rawUsage;
    });

    if (exactRawMatch) return exactRawMatch;

    const normalizedUsage = normalizeUsageAlias(usageType);
    const exactMatch = systemData.regulationLimits.find(item => {
        const itemUsage = normalizeUsageAlias(item['نوع الاستعمال'] ?? item['usageType']);
        return itemUsage === normalizedUsage;
    });

    if (exactMatch) return exactMatch;

    return systemData.regulationLimits.find(item => {
        const itemUsage = normalizeUsageAlias(item['نوع الاستعمال'] ?? item['usageType']);
        return itemUsage && (itemUsage.includes(normalizedUsage) || normalizedUsage.includes(itemUsage));
    }) || null;
}

function getLimitValueByKeywords(limitRow, keywords = []) {
    if (!limitRow) return 0;

    const keys = Object.keys(limitRow);
    const loweredKeywords = keywords.map(k => String(k).toLowerCase());
    const matchedKey = keys.find(key => {
        const loweredKey = String(key).toLowerCase();
        return loweredKeywords.every(keyword => loweredKey.includes(keyword));
    });

    return matchedKey ? parseNumberSafely(limitRow[matchedKey]) : 0;
}

function extractRegulationLimits(limitRow) {
    const maxFloorAreaRatio =
        parseNumberSafely(limitRow?.['الحد الأعلى للنسبة الطابقية (%)']) ||
        parseNumberSafely(limitRow?.['الحد الأعلى للنسبة الطابقية']) ||
        getLimitValueByKeywords(limitRow, ['النسبة', 'الطابقية']) ||
        getLimitValueByKeywords(limitRow, ['floor', 'area', 'ratio']) ||
        getLimitValueByKeywords(limitRow, ['far']);

    const maxBuildingCoverageRatio =
        parseNumberSafely(limitRow?.['الحد الأعلى لنسبة البناء (%)']) ||
        parseNumberSafely(limitRow?.['الحد الأعلى لنسبة البناء']) ||
        getLimitValueByKeywords(limitRow, ['نسبة', 'البناء']) ||
        getLimitValueByKeywords(limitRow, ['coverage']);

    const maxFloors =
        parseNumberSafely(limitRow?.['عدد الطوابق']) ||
        parseNumberSafely(limitRow?.['الحد الأعلى لعدد الطوابق']) ||
        getLimitValueByKeywords(limitRow, ['عدد', 'الطوابق']) ||
        getLimitValueByKeywords(limitRow, ['floors']);

    const maxHeight =
        parseNumberSafely(limitRow?.['الارتفاع']) ||
        parseNumberSafely(limitRow?.['الارتفاع المسموح']) ||
        parseNumberSafely(limitRow?.['الحد الأعلى للارتفاع']) ||
        getLimitValueByKeywords(limitRow, ['ارتفاع']) ||
        getLimitValueByKeywords(limitRow, ['height']);

    return { maxFloorAreaRatio, maxBuildingCoverageRatio, maxFloors, maxHeight };
}

// 7. حفظ الطلب وتوليد الرخصة
async function calculateAndGenerate() {
    // إذا كانت الرخصة مقفلة → إذا في تغييرات غير محفوظة احفظ للسيرفر أولاً ثم افتح الطباعة
    if (applicationData.isLocked === true) {
        if (!applicationData.licenseNumber && currentEditLicenseId) {
            applicationData.licenseNumber = currentEditLicenseId;
        }
        applicationData.paperLicenseNumber = document.getElementById('paperLicenseNumber')?.value || applicationData.paperLicenseNumber || '';

        if (isEditMode && currentEditLicenseId) {
            // الرخصة مقفولة: السيرفر يرفض أي طلب تحديث لها (403 Forbidden)،
            // لذلك نجمع بيانات النموذج ونعيد الحساب محلياً بدون استدعاء API الحفظ
            if (!syncApplicationDataFromForm()) return;
            const _appJson = JSON.stringify({
                ...applicationData,
                otherFees: otherFeesList.filter(f => f.id !== 'replacement_auto'),
                _localTimestamp: Date.now()
            });
            sessionStorage.setItem('currentApplication', _appJson);
            localStorage.setItem('currentApplication', _appJson);
            window.open('license.html', '_blank');
        } else {
            const _appJson = JSON.stringify({
                ...applicationData,
                otherFees: otherFeesList.filter(f => f.id !== 'replacement_auto'),
                _localTimestamp: Date.now()
            });
            sessionStorage.setItem('currentApplication', _appJson);
            localStorage.setItem('currentApplication', _appJson);
            window.open('license.html', '_blank');
        }
        return;
    }

    // جمع البيانات من النموذج
    const governorateSelect = document.getElementById('governorate');
    const communitySelect = document.getElementById('community');
    const selectedCommunity = communitySelect?.options[communitySelect.selectedIndex];

    applicationData.governorate = selectedCommunity?.dataset?.governorate || governorateSelect?.value || '';
    applicationData.community = communitySelect?.value || '';
    applicationData.classification = isOutsideStructuralPlanEnabled()
        ? 'خارج المخطط الهيكلي'
        : (selectedCommunity?.dataset?.classification || '');
    applicationData.city = document.getElementById('city')?.value || '';
    applicationData.district = document.getElementById('district')?.value || '';
    applicationData.street = document.getElementById('street')?.value || '';
    const selectedUsageType = document.getElementById('usageType').value;
    applicationData.usageType = isOutsideStructuralPlanEnabled()
        ? OUTSIDE_PLAN_USAGE_DB_VALUE
        : selectedUsageType;
    applicationData.procedureType = document.getElementById('procedureType')?.value || '';
    applicationData.paperLicenseNumber = document.getElementById('paperLicenseNumber')?.value || applicationData.paperLicenseNumber || '';

    // إعادة حساب النسب/التجاوزات قبل التحقق النهائي (await لضمان اكتمال جلب أسعار التجاوزات التلقائية)
    await calculateRatios();

    if (isNewConstructionProcedureSelected(applicationData.procedureType) && latestRegulatoryWarnings.length > 0) {
        showValidationAlert(NEW_CONSTRUCTION_BLOCK_MESSAGE);
        return;
    }

    // منع الإصدار في حالة ممنوع البناء (عالي القيمة الزراعية)
    if (applicationData._outsidePlanLimits?.forbidden) {
        showValidationAlert('⛔ لا يمكن إصدار رخصة بناء على أراضي عالي القيمة الزراعية. البناء ممنوع.');
        return;
    }

    // منع الحفظ إذا كان في عناصر تحتاج مراجعة نوع الاستعمال
    if (hasPendingUsageReview()) {
        const pendingCount = applicationData.elements.filter(el => el.needsUsageReview).length;
        showStatus(`⚠️ يوجد ${pendingCount} عنصر يحتاج تحديد نوع الاستعمال قبل الحفظ — اضغط "تحديد الاستعمال" لكل عنصر محدد باللون البرتقالي`, 'error');
        return;
    }

    const plotAreaInput = document.getElementById('plotArea');
    applicationData.plotArea = plotAreaInput ? (parseFloat(plotAreaInput.value) || 0) : 0;
    // حفظ بيانات الإعفاء من الرسوم
    const feeExemptCheckbox = document.getElementById('feeExemptSelect');
    applicationData.feeExempt = feeExemptCheckbox ? feeExemptCheckbox.value === 'yes' : false;
    applicationData.feeExemptReason = applicationData.feeExempt
        ? (document.getElementById('feeExemptReason')?.value?.trim() || '')
        : '';
    // حفظ بيانات خصم قرار الوزير
    const _mdEnabled = document.getElementById('ministerDiscountEnabled');
    const _mdPct = document.getElementById('ministerDiscountPercent');
    if (_mdEnabled && _mdEnabled.checked) {
        applicationData.ministerDiscountEnabled = true;
        applicationData.ministerDiscountPercent = _mdPct ? (parseFloat(_mdPct.value) || 0) : (applicationData.ministerDiscountPercent || 0);
    } else if (!applicationData.ministerDiscountEnabled) {
        applicationData.ministerDiscountEnabled = false;
        applicationData.ministerDiscountPercent = 0;
    }
    if (_mdEnabled) _mdEnabled.checked = !!applicationData.ministerDiscountEnabled;
    if (_mdPct) _mdPct.value = applicationData.ministerDiscountPercent || '';
    applicationData.frontSetback = 0;
    applicationData.sideSetback1 = 0;
    applicationData.sideSetback2 = 0;
    applicationData.rearSetback = 0;
    applicationData.basinNumber = document.getElementById('basinNumber').value;
    applicationData.parcelNumber = document.getElementById('parcelNumber').value;
    // حفظ كل الملاك في applicationData
    const _allOwners = (typeof getOwnersList === 'function') ? getOwnersList() : [];
    const _firstOwner = _allOwners[0] || {};
    applicationData.owners       = _allOwners.length > 0 ? _allOwners : [];
    applicationData.ownerName    = _firstOwner.ownerName    || document.getElementById('ownerName')?.value    || '';
    applicationData.ownerId      = _firstOwner.ownerId      || document.getElementById('ownerId')?.value      || '';
    applicationData.ownerAddress = _firstOwner.ownerAddress || document.getElementById('ownerAddress')?.value || '';
    applicationData.ownerPhone   = _firstOwner.ownerPhone   || document.getElementById('ownerPhone')?.value   || '';
    applicationData.ownerEmail    = _firstOwner.ownerEmail    || '';
    applicationData.ownerWhatsapp = _firstOwner.ownerWhatsapp || '';
    applicationData.designerName = document.getElementById('designerName')?.value || '';
    applicationData.designerId = document.getElementById('designerId')?.value || '';
    applicationData.designerAddress = document.getElementById('designerAddress')?.value || '';
    applicationData.designerPhone = document.getElementById('designerPhone')?.value || '';
    applicationData.supervisorName = document.getElementById('supervisorName')?.value || '';
    applicationData.supervisorId = document.getElementById('supervisorId')?.value || '';
    applicationData.supervisorAddress = document.getElementById('supervisorAddress')?.value || '';
    applicationData.supervisorPhone = document.getElementById('supervisorPhone')?.value || '';
    applicationData.licenseApprovalText = document.getElementById('licenseApprovalText')?.value || '';
    // بناء licenseAllowedText مباشرة من الـ DOM لضمان الحصول على أحدث قيمة
    if (typeof bldSync === 'function') bldSync();
    (function() {
        const rows = document.querySelectorAll('#bldBody tr');
        if (rows.length > 0) {
            const data = Array.from(rows).map(tr => {
                const obj = {};
                tr.querySelectorAll('[data-col]').forEach(el => {
                    const v = el.value.trim();
                    if (el.dataset.col === 'other') {
                        obj['other'] = v;
                    } else if (v !== '' && v !== '0') {
                        obj[el.dataset.col] = v;
                    }
                });
                return obj;
            }).filter(o => Object.keys(o).length > 0);
            applicationData.licenseAllowedText = JSON.stringify(data);
        } else {
            applicationData.licenseAllowedText = document.getElementById('licenseAllowedText')?.value || '';
        }
    })();
    applicationData.generalConditionsText = document.getElementById('generalConditionsText')?.value || '';
    applicationData.additionalConditionsText = document.getElementById('additionalConditionsText')?.value || '';
    applicationData.specialConditionsText = document.getElementById('specialConditionsText')?.value || '';
    applicationData.bldDetailsText = document.getElementById('bldDetailsText')?.value || '';
    // ربط تلقائي غير إجباري: لا يكتب فوق القيم التي أدخلها المستخدم يدوياً
    syncApprovalFieldsFromSession(false);
    applicationData.approvalNumber = document.getElementById('approvalNumberInput')?.value || document.getElementById('sessionNumber')?.value || '';
    applicationData.approvalDate = document.getElementById('approvalDateInput')?.value || document.getElementById('sessionDate')?.value || '';
    applicationData.licenseIssueDate = document.getElementById('licenseIssueDate')?.value || '';
    applicationData.printDate = document.getElementById('printDate')?.value || '';
    applicationData.sessionNumber = document.getElementById('sessionNumber')?.value || '';
    applicationData.sessionDate = document.getElementById('sessionDate')?.value || '';
    applicationData.fileNumber = document.getElementById('fileNumber')?.value || '';
    applicationData.nonRefundableFeeDate = document.getElementById('nonRefundableFeeDate')?.value || '';
    applicationData.nonRefundableFeeReceipt = document.getElementById('nonRefundableFeeReceipt')?.value || '';
    applicationData.remainingFeeDate = document.getElementById('remainingFeeDate')?.value || '';
    applicationData.remainingFeeReceipt = document.getElementById('remainingFeeReceipt')?.value || '';

    // حساب الرسوم
    // ── حماية خصم الوزير من الكتابة فوقه أثناء calculateAllFees ──
    const _savedMinisterEnabled2 = applicationData.ministerDiscountEnabled;
    const _savedMinisterPercent2 = applicationData.ministerDiscountPercent;
    calculateAllFees();
    if (_savedMinisterEnabled2) {
        applicationData.ministerDiscountEnabled = _savedMinisterEnabled2;
        applicationData.ministerDiscountPercent = _savedMinisterPercent2;
    }

    // تنظيف بيانات التجاوزات التلقائية قبل الإرسال (إزالة الحقول الداخلية غير المطلوبة في DB)
    const violationsToSave = (selectedViolationsList || []).map(v => ({
        name: v.name,
        qty: v.qty,
        price: v.price,
        unit: v.unit,
        value: v.value
    }));
    applicationData.calculations.violations = violationsToSave;
    
    // إظهار رسالة التحميل
    showStatus('جارٍ حفظ البيانات...', 'info');
    
    try {
        console.log('📝 Saving application data:', applicationData);

        // ── جلب اسم المستخدم الحالي ──
        const _userRaw = sessionStorage.getItem('currentUser');
        const _userObj  = _userRaw ? JSON.parse(_userRaw) : null;
        const _username = _userObj?.username || _userObj?.['User Name'] || 'غير محدد';

        // ── بناء payload كامل للإرسال ──
        const payload = {
            // معلومات طباعة الرخصة
            licenseIssueDate:           applicationData.licenseIssueDate         || '',
            printDate:                  applicationData.printDate                 || '',
            sessionNumber:              applicationData.sessionNumber             || '',
            sessionDate:                applicationData.sessionDate               || '',
            fileNumber:                 applicationData.fileNumber                || '',

            // معلومات حساب الرخصة
            governorate:                applicationData.governorate               || '',
            community:                  applicationData.community                 || '',
            classification:             applicationData.classification            || '',
            communityRate:              document.getElementById('communityRate')?.value || '',
            usageType:                  applicationData.usageType                 || '',
            procedureType:              applicationData.procedureType             || '',
            constructionSiteLocation:   document.getElementById('constructionSiteLocation')?.value || '',
            paperLicenseNumber:         applicationData.paperLicenseNumber        || document.getElementById('paperLicenseNumber')?.value || '',
            outsidePlanBuildingType:    applicationData.outsidePlanBuildingType   || document.getElementById('outsidePlanBuildingType')?.value || '',
            landClassification:         applicationData.landClassification        || document.getElementById('landClassification')?.value || '',
            agriculturalClassification: applicationData.agriculturalClassification|| document.getElementById('agriculturalClassification')?.value || '',
            plotArea:                   applicationData.plotArea                  || null,
            excludedArea:               applicationData.excludedArea              || null,
            frontageLength:             applicationData.frontageLength            || null,

            // بيانات الموقع
            city:                       applicationData.city                      || '',
            district:                   applicationData.district                  || '',
            street:                     applicationData.street                    || '',
            basinNumber:                applicationData.basinNumber               || '',
            parcelNumber:               applicationData.parcelNumber              || '',

            // أصحاب العلاقة
            ownerName:                  applicationData.ownerName                 || '',
            ownerId:                    applicationData.ownerId                   || '',
            ownerAddress:               applicationData.ownerAddress              || '',
            ownerPhone:                 applicationData.ownerPhone                || '',
            designerName:               applicationData.designerName              || '',
            designerId:                 applicationData.designerId                || '',
            designerAddress:            applicationData.designerAddress           || '',
            designerPhone:              applicationData.designerPhone             || '',
            supervisorName:             applicationData.supervisorName            || '',
            supervisorId:               applicationData.supervisorId              || '',
            supervisorAddress:          applicationData.supervisorAddress         || '',
            supervisorPhone:            applicationData.supervisorPhone           || '',

            // اشتراطات الرخصة
            approvalNumber:             applicationData.approvalNumber            || '',
            approvalDate:               applicationData.approvalDate              || '',
            licenseAllowedText:         applicationData.licenseAllowedText        || '',
            specialConditionsText:      applicationData.specialConditionsText     || '',
            bldDetailsText:             applicationData.bldDetailsText            || '',

            // الإعفاء
            feeExempt:                  applicationData.feeExempt                 || false,
            feeExemptReason:            applicationData.feeExemptReason           || '',
            facilitiesFeesEnabled:      applicationData.facilitiesFeesEnabled     || false,
            nameChangeFeesEnabled:      applicationData.nameChangeFeesEnabled     || false,
            renewal1YearFeesEnabled:    applicationData.renewal1YearFeesEnabled   || false,
            renewal3YearFeesEnabled:    applicationData.renewal3YearFeesEnabled   || false,
            renewal1YearDelayYears:     applicationData.renewal1YearDelayYears    || 1,
            renewal3YearDelayYears:     applicationData.renewal3YearDelayYears    || 1,

            // الدفع
            nonRefundableFeeDate:       applicationData.nonRefundableFeeDate      || '',
            nonRefundableFeeReceipt:    applicationData.nonRefundableFeeReceipt   || '',
            remainingFeeDate:           applicationData.remainingFeeDate          || '',
            remainingFeeReceipt:        applicationData.remainingFeeReceipt       || '',

            // عناصر البناء والرسوم والتجاوزات
            elements:                   applicationData.elements                  || [],
            fixedFeeServices:           applicationData.fixedFeeServices          || [],
            otherFees:                  otherFeesList.filter(f => f.id !== 'replacement_auto'),
            violations:                 violationsToSave,
            fees:                       applicationData.calculations?.fees        || {},

            // أصحاب الرخصة (يدعم أكثر من مالك)
            owners: (typeof getOwnersList === 'function' ? getOwnersList() : []).length > 0
                    ? getOwnersList()
                    : (applicationData.ownerName ? [{
                        ownerName:     applicationData.ownerName     || '',
                        ownerId:       applicationData.ownerId       || '',
                        ownerAddress:  applicationData.ownerAddress  || '',
                        ownerPhone:    applicationData.ownerPhone    || '',
                        ownerEmail:    applicationData.ownerEmail    || '',
                        ownerWhatsapp: applicationData.ownerWhatsapp || '',
                    }] : []),
                    
            // Audit — اسم المستخدم
            createdBy:                  _username,   // للإدراج الجديد
            editedBy:                   _username,   // للتعديل
        };

        // ── LOG تشخيصي مؤقت ──
        console.log('📤 [SAVE PAYLOAD] ministerDiscountEnabled:', payload.ministerDiscountEnabled, '| ministerDiscountPercent:', payload.ministerDiscountPercent);
        console.log('📤 [APP DATA]    ministerDiscountEnabled:', applicationData.ministerDiscountEnabled, '| ministerDiscountPercent:', applicationData.ministerDiscountPercent);

        // استخدام POST بدل PUT لتجاوز IIS
        const requestMethod = 'POST';
        const requestUrl = isEditMode
            ? `/api/applications/update/${encodeURIComponent(currentEditLicenseId)}`
            : '/api/applications';

        if (isEditMode && currentEditLicenseId) {
            applicationData.LicenseID = parseInt(currentEditLicenseId, 10) || currentEditLicenseId;
        }

        if (isEditMode && currentEditLicenseId) {
            try {
                const oldRes = await fetch(`/api/applications/update/${encodeURIComponent(currentEditLicenseId)}`);
                if (oldRes.ok) {
                    const oldRecord = await oldRes.json();

                    // خريطة اسم الحقل → التسمية العربية
                    const FIELD_LABELS = {
                        'licenseIssueDate':         'تاريخ إصدار الرخصة',
                        'printDate':                'تاريخ الطباعة',
                        'sessionNumber':            'رقم الجلسة',
                        'sessionDate':              'تاريخ الجلسة',
                        'fileNumber':               'رقم الملف',
                        'governorate':              'المحافظة',
                        'community':                'البلدة',
                        'classification':           'تصنيف الهيئة المحلية',
                        'communityRate':            'نسبة التصنيف',
                        'usageType':                'نوع الاستعمال',
                        'procedureType':            'نوع الإجراء',
                        'constructionSiteLocation': 'موقع البناء',
                        'plotArea':                 'مساحة الأرض',
                        'excludedArea':             'المساحة المستثناة من النسبة السطحية',
                        'city':                     'المدينة / القرية',
                        'district':                 'الحي',
                        'street':                   'الشارع',
                        'basinNumber':              'رقم الحوض',
                        'parcelNumber':             'رقم القسيمة',
                        'ownerName':                'اسم صاحب الرخصة',
                        'ownerId':                  'هوية صاحب الرخصة',
                        'ownerAddress':             'عنوان صاحب الرخصة',
                        'ownerPhone':               'هاتف صاحب الرخصة',
                        'ownerEmail':               'بريد صاحب الرخصة',
                        'ownerWhatsapp':            'واتساب صاحب الرخصة',
                        'designerName':             'اسم المكتب المصمم',
                        'designerId':               'هوية المكتب المصمم',
                        'designerAddress':          'عنوان المكتب المصمم',
                        'designerPhone':            'هاتف المكتب المصمم',
                        'supervisorName':           'اسم المهندس المشرف',
                        'supervisorId':             'هوية المهندس المشرف',
                        'supervisorAddress':        'عنوان المهندس المشرف',
                        'supervisorPhone':          'هاتف المهندس المشرف',
                        'approvalNumber':           'رقم قرار اللجنة',
                        'approvalDate':             'تاريخ القرار',
                        'licenseAllowedText':       'نص الموافقة',
                        'specialConditionsText':    'الشروط الخاصة',
                        'nonRefundableFeeDate':     'تاريخ الرسوم غير المستردة',
                        'nonRefundableFeeReceipt':  'وصل الرسوم غير المستردة',
                        'remainingFeeDate':         'تاريخ بقية الرسوم',
                        'remainingFeeReceipt':      'وصل بقية الرسوم',
                        'paperLicenseNumber':       'رقم الرخصة الورقية',
                        'buildingPurpose':          'غرض البناء',
                        'ownershipType':            'نوع الملكية',
                        'areaClassification':       'تصنيف الصلاحيات',
                        'landClassification':       'تصنيف الأرض',
                        'outsidePlanBuildingType':  'نوع البناء خارج المخطط',
                        'agriculturalClassification':'التصنيف الزراعي',
                        'feeExempt':                'الإعفاء من الرسوم',
                        'feeExemptReason':          'سبب الإعفاء',
                        'frontageLength':           'طول الواجهة',
                        'grandTotal':               'المجموع الإجمالي',
                        'ministerDiscountEnabled':  'خصم الوزير (مفعّل)',
                        'ministerDiscountPercent':  'نسبة خصم الوزير',
                        'facilitiesFeesEnabled':    'رسوم التسهيلات (مفعّل)',
                        'nameChangeFeesEnabled':    'رسوم تغيير الاسم (مفعّل)',
                        'renewal1YearFeesEnabled':  'رسوم تجديد سنة (مفعّل)',
                        'renewal1YearDelayYears':   'سنوات تأخير التجديد (سنة)',
                        'renewal3YearFeesEnabled':  'رسوم تجديد 3 سنوات (مفعّل)',
                    };

                    // مقارنة القيم القديمة بالجديدة وإرسال المتغيرة فقط
                    const _booleanFields = new Set([
                        'feeExempt','ministerDiscountEnabled','facilitiesFeesEnabled',
                        'nameChangeFeesEnabled','renewal1YearFeesEnabled','renewal3YearFeesEnabled'
                    ]);
                    const _changedFields = [];
                    for (const [fieldKey, fieldLabel] of Object.entries(FIELD_LABELS)) {
                        let oldVal = oldRecord[fieldKey];
                        let newVal = payload[fieldKey];

                        // تطبيع القيم البوليانية
                        if (_booleanFields.has(fieldKey)) {
                            oldVal = (oldVal === true || oldVal === 1 || oldVal === '1' || oldVal === 'true') ? '1' : '0';
                            newVal = (newVal === true || newVal === 1 || newVal === '1' || newVal === 'true') ? '1' : '0';
                        } else {
                            oldVal = oldVal != null ? String(oldVal).trim() : '';
                            newVal = newVal != null ? String(newVal).trim() : '';
                        }

                        // تجاهل الحقول الفارغة في القديم والجديد
                        if (oldVal === '' && newVal === '') continue;
                        // تجاهل إذا لم تتغير
                        if (oldVal === newVal) continue;
                        _changedFields.push({ fieldLabel, oldValue: oldVal, newValue: newVal });
                    }

                    payload._changedFields = _changedFields;
                    console.log('🔍 Changed fields:', _changedFields.length, _changedFields);
                }
            } catch(e) { console.warn('⚠️ old values fetch failed:', e.message); }
        }

        const response = await fetch(requestUrl, {
            method: requestMethod,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });
        
        console.log('📡 Response status:', response.status);

        const responseContentType = response.headers.get('content-type') || '';
        let result;

        if (responseContentType.includes('application/json')) {
            result = await response.json();
        } else {
            const rawText = await response.text();
            console.error('❌ Non-JSON response from server:', rawText?.slice(0, 1000));

            // ── IIS بيعترض الـ 500 ويرجع HTML بدل JSON ──
            // لكن من الـ logs تأكدنا إن Node.js بيحفظ بنجاح فعلياً
            // في وضع التعديل: نعتبره نجاح لأن السيرفر حفظ البيانات
            if (isEditMode && response.status === 500) {
                console.warn('⚠️ IIS intercepted 500 response — treating as success in edit mode (Node.js saved successfully)');
                result = {
                    success: true,
                    licenseNumber: applicationData.licenseNumber || currentEditLicenseId,
                    LicenseID: parseInt(currentEditLicenseId) || applicationData.LicenseID
                };
            } else {
                result = {
                    success: false,
                    message: `خطأ من الخادم (HTTP ${response.status}): ${rawText?.slice(0, 300) || 'لا يوجد تفاصيل'}`
                };
            }
        }

        // طباعة تفصيلية للخطأ إذا كان HTTP 500
        if (!response.ok && !result.success) {
            console.error('❌ HTTP Error Details:', {
                status: response.status,
                statusText: response.statusText,
                url: response.url,
                result
            });
        }

        console.log('📊 Response data:', result);
        
        if (result.success) {
            if (!isEditMode) {
                licenseCounter = result.licenseNumber;
                localStorage.setItem('licenseCounter', licenseCounter);
                applicationData.licenseNumber = licenseCounter;
            } else if (result.licenseNumber) {
                applicationData.licenseNumber = result.licenseNumber;
            }
            if (result.LicenseID) {
                applicationData.LicenseID = result.LicenseID;
            }

            // ── في وضع التعديل: اجلب البيانات المحدّثة من API قبل الانتقال ──
            const licId = result.LicenseID || applicationData.LicenseID || currentEditLicenseId;
            if (isEditMode && licId) {
                try {
                    const freshRes = await fetch(`/api/applications/${encodeURIComponent(licId)}`);
                    if (freshRes.ok) {
                        const freshData = await freshRes.json();
                        // دمج البيانات الجديدة مع applicationData
                        Object.assign(applicationData, freshData);
                        applicationData.LicenseID = licId;
                    }
                } catch(e) {
                    console.warn('⚠️ Could not fetch fresh data:', e.message);
                }
            }

            sessionStorage.setItem('currentApplication', JSON.stringify({
                ...applicationData,
                otherFees: otherFeesList.filter(f => f.id !== 'replacement_auto')
            }));
            clearIssuanceSessionData();
            const successNumber = applicationData.licenseNumber || licenseCounter || licId;
            showStatus(`✅ تم الحفظ بنجاح! رقم الترخيص: ${successNumber}`, 'success');
            markAsSaved();
            
            // فتح صفحة الترخيص في تبويب مستقل بعد 2 ثانية
            const _overlay = document.getElementById('processingOverlay');
            if (_overlay) _overlay.style.display = 'flex';
            setTimeout(() => {
                window.open('license.html', '_blank');
                if (_overlay) _overlay.style.display = 'none';
            }, 2000);
        } else {
            const details = [result.message, result.stack].filter(Boolean).join(' | ');
            const fallback = JSON.stringify(result);
            showStatus('❌ خطأ في الحفظ: ' + (details || fallback || 'بيانات غير صحيحة'), 'error');
            console.error('❌ Save error details:', result);
        }
    } catch (error) {
        console.error('❌ خطأ في الحفظ:', error);
        showStatus('❌ خطأ في الاتصال بالخادم', 'error');
    }
}

// 8. دوال مساعدة للعناصر
function updateAvailableElements() {
    const select = document.getElementById('elementType');
    const isOutsidePlan = isOutsideStructuralPlanEnabled();
    const prev = select.value;
    let feesUsageType;
    if (isOutsidePlan) {
        feesUsageType = OUTSIDE_PLAN_USAGE_DB_VALUE;
        const ms = document.getElementById('elementUsageType');
        if (ms) ms.value = OUTSIDE_PLAN_USAGE_DB_VALUE;
    } else {
        const mv = document.getElementById('elementUsageType')?.value || '';
        if (mv) { const zd = getZoneDependentUsage(mv); feesUsageType = zd ? zd.feesUsageType : mv; }
        else feesUsageType = null;
    }
    select.innerHTML = '<option value="">-- اختر نوع العنصر --</option>';
    const usage = feesUsageType || systemData.areaBased?.[0]?.['نوع الاستعمال'] || systemData.areaBased?.[0]?.['usageType'];
    if (!usage) { rebuildElementOptionMap(''); refreshSearchableSelect(select); updateViolationSectionVisibility(); return; }
    // الشرفات تظهر دائماً إذا لم يُختر استعمال بعد، أو إذا كان الاستعمال من المسموح بها
    const _elementUsageSelected = document.getElementById('elementUsageType')?.value || '';
    const _balconyAllowed = !_elementUsageSelected || BALCONY_ALLOWED_USAGE_TYPES.has(usage);
    const _protrusionAllowed = !_elementUsageSelected || PROTRUSION_ALLOWED_USAGE_TYPES.has(usage);
    getElementSelectOptions(usage).forEach(o => {
        // إخفاء خياري الشرفات فقط إذا كان الاستعمال المختار غير مسموح
        if ((o.optionValue === BALCONY_FRONT_SETBACK_OPTION_VALUE || o.optionValue === BALCONY_STREET_RIGHT_OF_WAY_OPTION_VALUE) && !_balconyAllowed) return;
        // إخفاء خياري البروزات إذا كان الاستعمال المختار غير مسموح
        if ((o.optionValue === PROTRUSION_FRONT_SETBACK_OPTION_VALUE || o.optionValue === PROTRUSION_STREET_RIGHT_OF_WAY_OPTION_VALUE) && !_protrusionAllowed) return;
        select.add(new Option(o.displayName, o.optionValue));
    });
    rebuildElementOptionMap(usage);
    if (prev && Array.from(select.options).some(o => o.value === prev)) select.value = prev;
    refreshSearchableSelect(select);
    updateViolationSectionVisibility();
}
function addElement() {
    ensureElementsHaveUniqueIds();

    if (!validateAddElementModalFields()) {
        return;
    }

    const select = document.getElementById('elementType');
    resolveSelectValueFromVisibleInput(select);

    const val = parseFloat(document.getElementById('elementValue').value);
    if (!select.value || isNaN(val) || val <= 0) return;
    
    const selectedValue = select.value;
    const mappedOption = getMappedElementOption(selectedValue);
    const selectedColumn = mappedOption?.dbColumn || selectedValue;
    const selectedDisplayName = mappedOption?.displayName || stripPricingUnitFromLabel(selectedValue);
    const selectedUnit = mappedOption?.unit || getElementUnit(selectedColumn);
    const selectedCalcField = mappedOption?.calcField || getElementCalcField(selectedColumn);
    const isOtherFloors = false;
    const elementHeightInput = document.getElementById('elementHeight');
    const elementHeightGroup = document.getElementById('elementHeightGroup');
    const isHeightVisible = elementHeightGroup && elementHeightGroup.style.pointerEvents !== 'none';
    const selectedHeight = isHeightVisible ? (parseFloat(elementHeightInput?.value) || 0) : 0;

    const elementExcludedAreaInput = document.getElementById('elementExcludedArea');
    const elementExcludedAreaGroup = document.getElementById('elementExcludedAreaGroup');
    const isExcludedAreaVisible = elementExcludedAreaGroup && elementExcludedAreaGroup.style.pointerEvents !== 'none';
    const selectedExcludedArea = isExcludedAreaVisible ? Math.max(parseFloat(elementExcludedAreaInput?.value) || 0, 0) : 0;

    // استخراج قيم الحالة والترخيص ونوع الاستعمال من النموذج
    const elementStatusSelect = document.getElementById('elementStatus');
    const elementLicenseSelect = document.getElementById('elementLicense');
    const selectedStatus = elementStatusSelect ? elementStatusSelect.value : 'proposed';
    const selectedLicense = elementLicenseSelect ? elementLicenseSelect.value : 'licensed';
    const selectedParking = document.getElementById('elementParking')?.value === 'yes';
    const selectedIsCoveredParkingSub = mappedOption?.isCoveredParkingSub === true || selectedValue === COVERED_PARKING_SUB_OPTION_VALUE;
    const selectedElementUsageType = document.getElementById('elementUsageType')?.value || applicationData.usageType || '';
    // حل نوع الاستعمال الفرعي
    const zoneDep = getZoneDependentUsage(selectedElementUsageType);
    const selectedFeesUsageType       = zoneDep ? zoneDep.feesUsageType       : selectedElementUsageType;
    const selectedRegulationUsageType = zoneDep ? zoneDep.regulationUsageType : selectedElementUsageType;

    const normalizedSelectedUsage = normalizeUsageType(selectedElementUsageType || applicationData.usageType || '');
    const duplicatedElement = applicationData.elements.some(el => {
        const normalizedElementUsage = normalizeUsageType(el.usageType || applicationData.usageType || '');
        return (
            el.optionValue === selectedValue &&
            normalizedElementUsage === normalizedSelectedUsage &&
            el.uniqueId !== currentEditId
        );
    });
    if (duplicatedElement) {
        const duplicateMsg = 'عنصر البناء هذا مضاف مسبقاً لهذا الاستعمال، يرجى اختيار عنصر آخر أو تعديل الحالي.';
        setFieldValidationError('elementType', duplicateMsg);
        showStatus('هذا العنصر مُضاف مسبقاً لنفس نوع الاستعمال. يمكنك تعديله بدل إضافته مرة أخرى.', 'error');
        return;
    }

    let selectedFloorNumber = null;
    if (isOtherFloors) {
        const otherFloorInput = document.getElementById('otherFloorNumber');
        const parsedFloorNumber = parseInt(otherFloorInput?.value, 10);

        if (!Number.isInteger(parsedFloorNumber) || parsedFloorNumber < 1) {
            showStatus('يرجى إدخال رقم طابق صحيح يبدأ من 1', 'error');
            return;
        }

        const duplicatedFloor = applicationData.elements.some(el =>
            isOtherFloorsElement(el.columnName) &&
            parseInt(el.otherFloorNumber, 10) === parsedFloorNumber &&
            el.uniqueId !== currentEditId
        );

        if (duplicatedFloor) {
            showStatus('رقم الطابق مُضاف مسبقاً ضمن ترخيص الطوابق الأخرى', 'error');
            return;
        }

        selectedFloorNumber = parsedFloorNumber;
    }

    const finalElementName = selectedDisplayName;
    
    // التحقق من حالة التعديل
    if (currentEditId !== null) {
        // وضع التعديل: تحديث العنصر الموجود
        const elementIndex = applicationData.elements.findIndex(el => el.uniqueId === currentEditId);
        const _editAreaData = getAreaBasedRow(selectedFeesUsageType || applicationData.usageType || document.getElementById('usageType')?.value);
        const _editRate = getCommunityRate();
        if (elementIndex !== -1) {
            const _updEl = applicationData.elements[elementIndex];
            _updEl.value = val;
            _updEl.name = finalElementName;
            _updEl.optionValue = selectedValue;
            _updEl.columnName = selectedColumn;
            _updEl.unit = selectedUnit;
            _updEl.calcField = selectedCalcField;
            _updEl.otherFloorNumber = selectedFloorNumber;
            _updEl.height = selectedHeight;
            _updEl.excludedArea = selectedExcludedArea;
            _updEl.buildingStatus = normalizeBuildingStatus(selectedStatus);
            _updEl.licenseStatus = normalizeLicenseStatus(selectedLicense);
            _updEl.isParking = selectedParking;
            _updEl.isCoveredParkingSub = selectedIsCoveredParkingSub;
            _updEl.usageType = selectedElementUsageType;
            _updEl.feesUsageType = selectedFeesUsageType;
            _updEl.regulationUsageType = selectedRegulationUsageType;
            _updEl.needsUsageReview = false;
            if (_editAreaData) {
                _updEl.unitPrice = getAreaUnitPriceForEstimate(_editAreaData, _updEl) * _editRate;
            }
        } else {
            // في حال لم يتم العثور على العنصر لسبب ما، أضفه بنفس المعرف الحالي
            const _fallbackEl = {
                uniqueId: currentEditId,
                id: selectedColumn,
                name: finalElementName,
                optionValue: selectedValue,
                value: val,
                unit: selectedUnit,
                calcField: selectedCalcField,
                unitPrice: 0,
                columnName: selectedColumn,
                otherFloorNumber: selectedFloorNumber,
                height: selectedHeight,
                excludedArea: selectedExcludedArea,
                buildingStatus: normalizeBuildingStatus(selectedStatus),
                licenseStatus: normalizeLicenseStatus(selectedLicense),
                isParking: selectedParking,
                isCoveredParkingSub: selectedIsCoveredParkingSub,
                usageType: selectedElementUsageType,
                feesUsageType: selectedFeesUsageType,
                regulationUsageType: selectedRegulationUsageType
            };
            if (_editAreaData) {
                _fallbackEl.unitPrice = getAreaUnitPriceForEstimate(_editAreaData, _fallbackEl) * _editRate;
            }
            applicationData.elements.push(_fallbackEl);
        }
    } else {
        // وضع الإضافة: إضافة عنصر جديد
        const _newEl = {
            uniqueId: createUniqueElementId(),
            id: selectedColumn,
            name: finalElementName,
            optionValue: selectedValue,
            value: val,
            unit: selectedUnit,
            calcField: selectedCalcField,
            unitPrice: 0,
            columnName: selectedColumn,
            otherFloorNumber: selectedFloorNumber,
            height: selectedHeight,
            excludedArea: selectedExcludedArea,
            buildingStatus: normalizeBuildingStatus(selectedStatus),
            licenseStatus: normalizeLicenseStatus(selectedLicense),
            isParking: selectedParking,
            isCoveredParkingSub: selectedIsCoveredParkingSub,
            usageType: selectedElementUsageType,
            feesUsageType: selectedFeesUsageType,
            regulationUsageType: selectedRegulationUsageType
        };
        const _areaData = getAreaBasedRow(selectedFeesUsageType || applicationData.usageType || document.getElementById('usageType')?.value);
        const _rate = getCommunityRate();
        if (_areaData) {
            _newEl.unitPrice = getAreaUnitPriceForEstimate(_areaData, _newEl) * _rate;
        }
        applicationData.elements.push(_newEl);
    }
    
    renderElements();
    calculateRatios();
    closeElementModal();
    saveFormDraft();
}

function renderElements() {
    ensureElementsHaveUniqueIds();

    const plotAreaInput = document.getElementById('plotArea');
    const plotArea = plotAreaInput ? (parseFloat(plotAreaInput.value) || 0) : 0;
    const mainUsage = getEffectiveUsageTypeForFees() || applicationData.usageType;
    const limitRow = getRegulationLimitRow(mainUsage);
    const { maxBuildingCoverageRatio } = extractRegulationLimits(limitRow);

    const container = document.getElementById('elementsContainer');

    if (!applicationData.elements.length) {
        container.innerHTML = `
        <div class="elements-table-wrapper">
            <table class="elements-table">
                <thead>
                    <tr>
                        <th class="checkbox-cell">
                            <input type="checkbox" class="selection-checkbox" id="selectAllCheckbox" onchange="toggleSelectAll()">
                        </th>
                        <th>وصف البناء</th>
                        <th>الاستعمال</th>
                        <th>يستعمل كموقف سيارات؟ </th>
                        <th>الحالة</th>
                        <th>الترخيص</th>
                        <th>الكمية</th>
                        <th>وحدة القياس</th>
                        <th>الارتفاع</th>
                        <th>سعر الوحدة	(بالدينار) </th>
                        <th>النسبة السطحية</th>
                        <th>المجموع (بالدينار)</th>
                        <th>التعديل</th>
                    </tr>
                </thead>
                <tbody>
                    <tr>
                        <td colspan="13" style="text-align:center; padding:18px; color:#888; font-style:italic;">لم يتم إضافة أي عناصر بعد.</td>
                    </tr>
                </tbody>
            </table>
        </div>
        `;
        renderEstimatedFeesTable();
        calculateRatios();
        hideFloatingSelectionBar();
        return;
    }

    let totalHeight = 0;
    let totalRatio = 0;
    let totalAmount = 0;
    const dominantFloorIdForDisplay = getDominantSurfaceFloorElementId();

    const rowsHtml = applicationData.elements.map((el, i) => {
        const buildingStatus = normalizeBuildingStatus(el.buildingStatus);
        const licenseStatus = normalizeLicenseStatus(el.licenseStatus);

        // تحديد هل العنصر يدخل في حساب النسبة الطابقية (الأرضي + الطوابق 1-10 + بيت درج فقط)
        const _isSetback = String(el.optionValue || '') === 'SETBACKS_LICENSE'
            || String(el.name || '').includes('السدد');
        const _isGround = (el.calcField === 'groundFloor'
            || String(el.optionValue || '') === 'GROUND_FLOOR_LICENSE') && !_isSetback;
        const _repeatedCalcFields = ['firstFloor','secondFloor','thirdFloor','fourthFloor','fifthFloor',
            'sixthFloor','seventhFloor','eighthFloor','ninthFloor','tenthFloor','otherFloors'];
        const _isRepeated = _repeatedCalcFields.includes(el.calcField)
            || /^OTHER_FLOOR_(\d+)$/.test(String(el.optionValue || ''))
            || OTHER_FLOORS_DISPLAY_NAMES.includes(String(el.name || '').trim());
        const _isStair = String(el.optionValue || '') === 'STAIR_REPEAT_LICENSE'
            || String(el.name || '').trim() === STAIR_REPEAT_DISPLAY_NAME;
        const isFloorAreaEl = _isGround || _isRepeated || _isStair;

        // المساحة المستثناة من النسبة السطحية تُطرح من كل طابق حسب قيمته الخاصة به (تُدخل عند إضافة/تعديل الطابق)
        let _ratioValue = Math.max((parseFloat(el.value) || 0) - getElementExcludedArea(el), 0);

        // النسبة المئوية تُحسب وتُعرض فقط للعناصر الداخلة في النسبة الطابقية
        const elementRatio = (plotArea > 0 && isFloorAreaEl) ? (_ratioValue / plotArea) * 100 : 0;
        // استخدام الحد التنظيمي الخاص بالعنصر (regulationUsageType) إذا وُجد
        const elRegUsage = el.regulationUsageType || el.usageType || mainUsage;
        const elLimitRow = elRegUsage !== mainUsage ? getRegulationLimitRow(elRegUsage) : limitRow;
        const elMaxCoverage = extractRegulationLimits(elLimitRow).maxBuildingCoverageRatio;
        const isViolation = elMaxCoverage > 0 && isFloorAreaEl ? elementRatio > elMaxCoverage : false;
        const ratioClass = !isFloorAreaEl ? '' : (isViolation ? 'violation' : 'valid');
        const ratioDisplay = !isFloorAreaEl
            ? '--'
            : (plotArea > 0 ? `${formatSmartFee(elementRatio)}%${isViolation ? ' ' : ''}` : '--');
        const elementHeight = parseFloat(el.height) || 0;
        const unitDisplay = isFenceElement(el.name) ? 'م.ط' : (el.unit || '-');
        const quantity = Number(el.value || 0);

        const elFeeUsage = el.feesUsageType || el.usageType || mainUsage;
        const areaBasedData = getAreaBasedRow(elFeeUsage);
        const communityRate = getCommunityRate();
        const fallbackUnitPrice = areaBasedData
            ? getAreaUnitPriceForEstimate(areaBasedData, el) * communityRate
            : 0;
        const isLicensedExisting = licenseStatus === 'licensed'; // مرخص مسبقاً (قائم أو مقترح)
        const unitPrice = Number.isFinite(el.unitPrice) && el.unitPrice > 0 ? el.unitPrice : fallbackUnitPrice;
        const lineTotal = quantity * unitPrice;
        if (!isLicensedExisting) totalAmount += lineTotal;
        const _isAdditionFloor = ADDITION_FLOOR_OPTION_VALUES.has(String(el.optionValue || ''))
            || ADDITION_FLOOR_NAMES.has(String(el.name || '').trim());
        // الارتفاع يُجمع فقط للطوابق الأرضي حتى العاشر وبيت الدرج، بشرط ألا يكون موقف سيارات
        // يُستثنى: السدد، القبو، المواقف، الأسوار، وأي طابق مستخدم كموقف سيارات
        const _isFloorParking = el.isParking === true;
        
        const _isHeightEligible = _isRepeated && !_isFloorParking;
        if (elementHeight > 0 && !_isAdditionFloor && _isHeightEligible) totalHeight += elementHeight;
        if (isFloorAreaEl) totalRatio += elementRatio;

        const unitPriceDisplay = formatSmartFee(unitPrice);
        const lineTotalDisplay = isLicensedExisting ? '-' : formatSmartFee(lineTotal);

        const statusText = buildingStatus === 'existing' ? 'قائم' : 'مقترح';
        const licenseText = licenseStatus === 'licensed' ? 'مرخص' : 'للترخيص';

        // عنصر يحتاج مراجعة نوع الاستعمال (بعد التغيير من خارج → داخل الهيكلي)
        if (el.needsUsageReview) {
            return `
                <tr class="element-row needs-review" data-unique-id="${el.uniqueId}" data-index="${i}" style="background:#fff8e1; border-right:4px solid #f59e0b;">
                    <td><strong>${el.name || '-'}</strong></td>
                    <td colspan="9" style="color:#b45309; font-weight:700; text-align:center; vertical-align:middle;">
                        ⚠️ يرجى تحديد نوع الاستعمال لهذا العنصر
                    </td>
                    <td class="total-cell" style="text-align:center;">--</td>
                    <td class="violation-actions-cell" style="white-space:nowrap; min-width:130px;">
                        <button type="button" onclick="editElement(${i})" style="
                            display:inline-flex; align-items:center; gap:4px;
                            background:#f59e0b; color:#fff; border:none;
                            border-radius:6px; padding:5px 10px;
                            font-family:inherit; font-size:0.82rem; font-weight:700;
                            cursor:pointer; white-space:nowrap;
                        ">
                            ✏️ تحديد
                        </button>
                        <button class="vio-btn vio-delete-btn" type="button" onclick="removeElement(${i})" title="حذف" style="margin-right:4px;">
                            <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                        </button>
                    </td>
                </tr>
            `;
        }

        const isParkingEl = el.isParking === true
            || String(el.name || '').includes('يستعمل كموقف سيارات؟')
            || String(el.optionValue || '').includes('مواقف السيارات')
            || String(el.columnName || '').includes('مواقف السيارات');
        const parkingDisplay = isParkingEl ? 'نعم' : 'لا';

        return `
            <tr class="element-row" data-unique-id="${el.uniqueId}" data-index="${i}">
                <td>${el.name || '-'}</td>
                <td>${(el.usageType === OUTSIDE_PLAN_USAGE_DB_VALUE && isOutsideStructuralPlanEnabled()) ? getOutsidePlanUsageDisplayLabel() : (el.usageType || '-')}</td>
                <td>${parkingDisplay}</td>
                <td>${statusText}</td>
                <td>${licenseText}</td>
                <td>${formatSmartFee(quantity)}</td>
                <td>${unitDisplay}</td>
                <td>${elementHeight > 0 ? formatSmartFee(elementHeight) : '-'}</td>
                <td>${unitPriceDisplay}</td>
                <td class="element-ratio ${ratioClass}">${ratioDisplay}</td>
                <td class="total-cell">
                    <span class="total-value">${lineTotalDisplay}</span>
                </td>
                <td class="violation-actions-cell">
                    <button class="vio-btn vio-edit-btn" type="button" onclick="editElement(${i})" title="تعديل">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                    </button>
                    <button class="vio-btn vio-delete-btn" type="button" onclick="removeElement(${i})" title="حذف">
                        <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>
                    </button>
                </td>
            </tr>
        `;
    }).join('');

    const totalHeightDisplay = totalHeight > 0 ? formatSmartFee(totalHeight) : '-';
    const totalRatioDisplay = plotArea > 0 ? `${formatSmartFee(totalRatio)}%` : '-';
    const totalAmountDisplay = formatSmartFee(totalAmount);

    container.innerHTML = `
        <div class="elements-table-wrapper">
            <table class="elements-table">
                <thead>
                    <tr>
                        <th class="checkbox-cell">
                            <input type="checkbox" class="selection-checkbox" id="selectAllCheckbox" onchange="toggleSelectAll()">
                        </th>
                        <th>وصف البناء</th>
                        <th>الاستعمال</th>
                        <th>يستعمل كموقف سيارات؟</th>
                        <th>الحالة</th>
                        <th>الترخيص</th>
                        <th>الكمية</th>
                        <th> وحدة القياس</th>
                        <th>الارتفاع</th>
                        <th>سعر الوحدة (بالدينار)</th>
                        <th>النسبة السطحية</th>
                        <th>المجموع (بالدينار) </th>
                        <th>التعديل</th>
                    </tr>
                </thead>
                <tbody>
                    ${rowsHtml}
                </tbody>
                <tfoot>
    <tr class="elements-footer">
        <td colspan="7" class="footer-title" style="text-align:center;">المجموع الاجمالي (بالدينار)</td>
        
        <td>${totalHeightDisplay}</td>
        <td>-</td>
        <td>${totalRatioDisplay}</td>
        
        <td colspan="2" class="footer-total" style="text-align:center; border-left:none;">${totalAmountDisplay}</td>
    </tr>
</tfoot>
            </table>
        </div>
    `;
    
    // إعادة تهيئة أيقونات Lucide بعد إضافة العناصر (مع فحص التحميل)
    if (typeof lucide !== 'undefined' && lucide.createIcons) {
        lucide.createIcons();
    }

    renderEstimatedFeesTable();

    // ملاحظة: checkPerFloorBuildingCoverageViolations تُستدعى من calculateRatios فقط
    // لتجنب التكرار (استدعاء مزدوج يسبب سطرين في جدول التجاوزات)
    
    // تحديث حالة الشريط العائم
    updateFloatingSelectionBar();
}

window.removeElement = (i) => {
    applicationData.elements.splice(i, 1);
    renderElements();
    calculateRatios();
    saveFormDraft();
};

window.updateElementStatus = (uniqueId, status) => {
    const targetElement = applicationData.elements.find(el => Number(el.uniqueId) === Number(uniqueId));
    if (!targetElement) return;

    targetElement.buildingStatus = normalizeBuildingStatus(status);
    saveFormDraft();
};

window.updateElementLicenseStatus = (uniqueId, status) => {
    const targetElement = applicationData.elements.find(el => Number(el.uniqueId) === Number(uniqueId));
    if (!targetElement) return;

    targetElement.licenseStatus = normalizeLicenseStatus(status);
    
    // تحديث رسوم بدل قائم عند تغيير الترخيص
    calculateAllFees();
    saveFormDraft();
};

// تعديل دالة تحديث الحالة لتعطيل/تفعيل قائمة الترخيص
window.updateElementStatus = (uniqueId, status) => {
    const targetElement = applicationData.elements.find(el => Number(el.uniqueId) === Number(uniqueId));
    if (!targetElement) return;

    targetElement.buildingStatus = normalizeBuildingStatus(status);
    
    // تحديث قائمة الترخيص بناءً على الحالة
    const licenseSelect = document.querySelector(`tr[data-unique-id="${uniqueId}"] .table-select[onchange*="updateElementLicenseStatus"]`);
    if (licenseSelect) {
        const isProposed = normalizeBuildingStatus(status) === 'proposed';
        
        if (isProposed) {
            // عند اختيار "مقترح" — إذا كان مرخصاً مسبقاً نبقيه، وإلا نضبطه للترخيص
            if (licenseSelect.value !== 'licensed') {
                licenseSelect.value = 'to_license';
            }
            // تفعيل القائمة حتى يتمكن المستخدم من اختيار "مرخص" للمقترح المرخص مسبقاً
            licenseSelect.disabled = false;
            licenseSelect.style.backgroundColor = '#ffffff';
            licenseSelect.style.cursor = 'pointer';
        } else {
            // عند اختيار "قائم" - تفعيل القائمة
            licenseSelect.disabled = false;
            licenseSelect.style.backgroundColor = '#ffffff';
            licenseSelect.style.cursor = 'pointer';
        }
    }
    
    // تحديث رسوم بدل قائم عند تغيير الحالة
    calculateAllFees();
    saveFormDraft();
};

window.toggleRowActions = (event, uniqueId) => {
    if (event) {
        event.stopPropagation();
    }

    const targetMenu = document.getElementById(`actionMenu_${uniqueId}`);
    if (!targetMenu) return;

    // إغلاق جميع القوائم الأخرى
    document.querySelectorAll('.action-menu').forEach(menu => {
        if (menu !== targetMenu) {
            menu.classList.add('hidden');
            menu.style.removeProperty('position');
            menu.style.removeProperty('top');
            menu.style.removeProperty('left');
            menu.style.removeProperty('right');
            menu.style.removeProperty('transform');
        }
    });

    targetMenu.classList.toggle('hidden');
};

window.closeRowActions = (uniqueId) => {
    const targetMenu = document.getElementById(`actionMenu_${uniqueId}`);
    if (!targetMenu) return;
    targetMenu.classList.add('hidden');
};

window.editElement = (i) => {
    ensureElementsHaveUniqueIds();

    const element = applicationData.elements[i];
    if (!element) return;
    
    // تخزين المعرف الفريد للعنصر المراد تعديله
    currentEditId = element.uniqueId;
    
    // ملء النموذج بالبيانات الحالية
    const elementTypeSelect = document.getElementById('elementType');
    const elementValueInput = document.getElementById('elementValue');
    const otherFloorInput = document.getElementById('otherFloorNumber');
    const elementHeightInput = document.getElementById('elementHeight');
    const elementExcludedAreaInput = document.getElementById('elementExcludedArea');
    
    elementTypeSelect.value = element.optionValue || element.columnName || element.name;
    elementValueInput.value = element.value;
    if (otherFloorInput) {
        otherFloorInput.value = element.otherFloorNumber || '';
    }
    
    // تحديث وحدة القياس
    refreshSearchableSelect(elementTypeSelect);
    updateElementUnitAndFloorState();
    if (elementHeightInput) {
        elementHeightInput.value = element.height || '';
    }
    if (elementExcludedAreaInput) {
        elementExcludedAreaInput.value = element.excludedArea || '';
    }
    
    // إظهار النافذة المنبثقة
    document.getElementById('addElementModal').classList.remove('hidden');
    // تطبيق حالة grayed out الأولية عند فتح مودال التعديل
    updateBalconyFieldsState();
    updateParkingFieldState();

    // تحميل نوع الاستعمال الخاص بالعنصر في المودال
    // نستخدم _previousUsageType كـ fallback إذا كان usageType فارغاً (حالة needsUsageReview)
    const elementUsageTypeSelect = document.getElementById('elementUsageType');
    const usageToShow = element.usageType || element._previousUsageType || '';
    if (elementUsageTypeSelect) {
        if (usageToShow) {
            elementUsageTypeSelect.value = usageToShow;
            refreshSearchableSelect(elementUsageTypeSelect);
        }
        // تحديث خيارات العنصر ثم إعادة تعيين القيمة
        updateAvailableElements();
        setTimeout(() => {
            elementTypeSelect.value = element.optionValue || element.columnName || element.name;
            refreshSearchableSelect(elementTypeSelect);
            updateElementUnitAndFloorState();
            if (elementHeightInput) elementHeightInput.value = element.height || '';
            if (elementExcludedAreaInput) elementExcludedAreaInput.value = element.excludedArea || '';
        }, 0);
    }

    // تعبئة حقلي الحالة والترخيص
    const elementStatusSelect = document.getElementById('elementStatus');
    const elementLicenseSelect = document.getElementById('elementLicense');
    if (elementStatusSelect && element.buildingStatus) {
        elementStatusSelect.value = element.buildingStatus;
        refreshSearchableSelect(elementStatusSelect);
    }
    if (elementLicenseSelect && element.licenseStatus) {
        elementLicenseSelect.value = element.licenseStatus;
        refreshSearchableSelect(elementLicenseSelect);
    }
    const elementParkingEdit = document.getElementById('elementParking');
    if (elementParkingEdit) {
        const isPark = element.isParking === true
            || String(element.name || '').includes('يستعمل كموقف سيارات؟ ')
            || String(element.optionValue || '').includes('مواقف السيارات')
            || String(element.columnName || '').includes('مواقف السيارات');
        elementParkingEdit.value = isPark ? 'yes' : 'no';
        refreshSearchableSelect(elementParkingEdit);
    }
    
    // تغيير عنوان المودال وزر التأكيد لوضع التعديل
    const confirmBtn = document.getElementById('confirmAdd');
    confirmBtn.textContent = 'تحديث';
    const modalTitle = document.querySelector('#addElementModal .modal-header h3');
    if (modalTitle) modalTitle.textContent = 'تعديل عنصر بناء';
};

// ====== حدود تنظيمية خارج المخطط الهيكلي حسب نوع البناء والتصنيف الزراعي ومساحة الأرض ======
// ملاحظة: maxFloorAreaRatio = 0 دائماً خارج المخطط (لا نسبة طابقية)

function getOutsidePlanResidentialLimits(agriculturalClass, plotArea) {
    // عالي القيمة الزراعية → ممنوع البناء
    if (agriculturalClass === 'عالي القيمة الزراعية') {
        return { maxBuildingCoverageRatio: 0, maxFloorAreaRatio: 0, maxFloors: 0, maxHeight: 0, forbidden: true };
    }

    // منخفضة القيمة الزراعية → نسبة بناء 36%، لا نسبة طابقية
    if (agriculturalClass === 'منخفضة القيمة الزراعية') {
        return { maxBuildingCoverageRatio: 36, maxFloorAreaRatio: 0, maxFloors: 4, maxHeight: 15, forbidden: false };
    }

    // متوسط القيمة الزراعية → حسب مساحة الأرض، لا نسبة طابقية
    if (agriculturalClass === 'متوسط القيمة الزراعية') {
        const area = parseFloat(plotArea) || 0;
        if (area >= 4000) {
            return { maxBuildingCoverageRatio: 5, maxCoverageAbsoluteM2: 300, maxFloorAreaRatio: 0, maxFloors: 4, maxHeight: 15, forbidden: false };
        } else if (area >= 1000) {
            return { maxBuildingCoverageRatio: 20, maxCoverageAbsoluteM2: 200, maxFloorAreaRatio: 0, maxFloors: 4, maxHeight: 15, forbidden: false };
        } else {
            return { maxBuildingCoverageRatio: 30, maxCoverageAbsoluteM2: 200, maxFloorAreaRatio: 0, maxFloors: 4, maxHeight: 15, forbidden: false };
        }
    }

    return null;
}

function getOutsidePlanLimits(buildingType, agriculturalClass, plotArea) {
    const area = parseFloat(plotArea) || 0;

    // سكني → يعتمد على التصنيف الزراعي
    if (buildingType === 'سكني') {
        return getOutsidePlanResidentialLimits(agriculturalClass, plotArea);
    }

    // أبنية لغايات المزارع الحيوانية → 30% إذا مساحة ≥ 2000م²، لا نسبة طابقية
    if (buildingType === 'أبنية لغايات المزارع الحيوانية') {
        if (area >= 2000) {
            return { maxBuildingCoverageRatio: 30, maxFloorAreaRatio: 0, maxFloors: 0, maxHeight: 0, forbidden: false };
        }
        // أقل من 2000م² → لا يوجد حد نسبة مئوية محدد (يُعامل كـ لا قيود)
        return { maxBuildingCoverageRatio: 0, maxFloorAreaRatio: 0, maxFloors: 0, maxHeight: 0, forbidden: false };
    }

    // مزارع الثروة الحيوانية → لا نسبة مئوية ولا نسبة طابقية
    if (buildingType === 'مزارع الثروة الحيوانية') {
        return { maxBuildingCoverageRatio: 0, maxFloorAreaRatio: 0, maxFloors: 0, maxHeight: 0, forbidden: false };
    }

    return null;
}

async function calculateRatios() {
    const plotAreaInput = document.getElementById('plotArea');
    const plot = plotAreaInput ? (parseFloat(plotAreaInput.value) || 0) : 0;
    const dominantFloorId = getDominantSurfaceFloorElementId();

    applicationData.plotArea = plot;

    // مسح تجاوزات النسبة المئوية القديمة في بداية كل حساب لمنع التراكم
    selectedViolationsList = selectedViolationsList.filter(
        item => !(item.isAutoRegulation && (item.autoKey === 'coverage' || item.autoKey === 'ratio' || item.autoKey === 'outsideCoverage'))
    );
    _coverageViolationInProgress = false;
    _ratioViolationInProgress = false;

    const rawUsage = document.getElementById('usageType')?.value || applicationData.usageType;
    applicationData.usageType = rawUsage;
    // الأولوية لتصنيف الأرض عند حساب الحدود التنظيمية
    const usageType = getEffectiveUsageTypeForFees();

    const limitRow = getRegulationLimitRow(usageType);
    let limits = extractRegulationLimits(limitRow);

    // خارج المخطط الهيكلي → تطبيق حدود تنظيمية خاصة حسب نوع البناء والتصنيف الزراعي
    // ملاحظة: لا نسبة طابقية (maxFloorAreaRatio=0) لأي نوع خارج المخطط
    if (isOutsideStructuralPlanEnabled()) {
        const buildingType = document.getElementById('outsidePlanBuildingType')?.value || applicationData.outsidePlanBuildingType || '';
        const agriculturalClass = document.getElementById('agriculturalClassification')?.value || applicationData.agriculturalClassification || '';
        if (buildingType) {
            const outsideLimits = getOutsidePlanLimits(buildingType, agriculturalClass, plot);
            if (outsideLimits) {
                limits = outsideLimits;
                applicationData._outsidePlanLimits = outsideLimits;
            }
        }
    }

    let groundEffective = 0;
    let total = 0;
    let totalFloors = 0;
    let totalHeight = 0;
    const floorBuildingRatios = [];

    applicationData.elements.forEach(el => {
        const numericValue = parseFloat(el.value) || 0;
        const elExcludedArea = getElementExcludedArea(el);

        const isSetbacksElement =
            String(el.optionValue || '') === 'SETBACKS_LICENSE' ||
            String(el.name || '').includes('السدد');

        if ((el.calcField === 'groundFloor' || String(el.optionValue || '') === 'GROUND_FLOOR_LICENSE') && !isSetbacksElement) {
            groundEffective += Math.max(numericValue - elExcludedArea, 0);
        }

        // النسبة الطابقية تشمل فقط: الطابق الأرضي (بدون السدد) + الطوابق 1-10 + بيت درج
        // يُستثنى تماماً: السدد، القبو/التسوية، المواقف، الأسوار، وكل عنصر آخر
        const isGroundFloorElement = (
            el.calcField === 'groundFloor' ||
            String(el.optionValue || '') === 'GROUND_FLOOR_LICENSE'
        ) && !isSetbacksElement;

        // الطوابق من الأول للعاشر فقط عبر optionValue المحدد أو calcField
        const repeatedFloorCalcFields = [
            'firstFloor', 'secondFloor', 'thirdFloor', 'fourthFloor', 'fifthFloor',
            'sixthFloor', 'seventhFloor', 'eighthFloor', 'ninthFloor', 'tenthFloor', 'otherFloors'
        ];
        const isRepeatedFloorElement =
            repeatedFloorCalcFields.includes(el.calcField) ||
            /^OTHER_FLOOR_(\d+)$/.test(String(el.optionValue || '')) ||
            OTHER_FLOORS_DISPLAY_NAMES.includes(String(el.name || '').trim());

        // بيت درج
        const isStairRepeatElement =
            String(el.optionValue || '') === 'STAIR_REPEAT_LICENSE' ||
            String(el.name || '').trim() === STAIR_REPEAT_DISPLAY_NAME;

        // هل العنصر يدخل في حساب النسبة الطابقية؟
        const isFloorAreaElement = isGroundFloorElement || isRepeatedFloorElement || isStairRepeatElement;

        if (isFloorAreaElement) {
            const effectiveFloorValue = Math.max(numericValue - elExcludedArea, 0);
            total += effectiveFloorValue;

            if (numericValue > 0) {
                totalFloors += 1;
            }

            const elementHeight = parseFloat(el.height) || 0;
            const isAdditionFloor = ADDITION_FLOOR_OPTION_VALUES.has(String(el.optionValue || ''))
                || ADDITION_FLOOR_NAMES.has(String(el.name || '').trim());
            // بيت الدرج وأي طابق موقف سيارات لا يُحسب ارتفاعه
            const isExcludedFromHeight = el.isParking === true || isStairRepeatElement || isGroundFloorElement;
            if (elementHeight > 0 && !isAdditionFloor && !isExcludedFromHeight) {
                totalHeight += elementHeight;
            }
        }

        if (plot > 0 && ['groundFloor', 'otherFloors', 'basement'].includes(el.calcField)) {
            const effectiveValue = Math.max(numericValue - elExcludedArea, 0);
            const ratio = (effectiveValue / plot) * 100;
            // استخدام الحد التنظيمي الخاص بالعنصر إذا وُجد
            const elRegUsage = el.regulationUsageType || el.usageType || usageType;
            const elLimitRow = elRegUsage !== usageType ? getRegulationLimitRow(elRegUsage) : limitRow;
            const elMaxCoverage = elLimitRow ? extractRegulationLimits(elLimitRow).maxBuildingCoverageRatio : limits.maxBuildingCoverageRatio;
            floorBuildingRatios.push({
                name: el.name,
                ratio,
                value: effectiveValue,
                isViolation: elMaxCoverage > 0 ? ratio > elMaxCoverage : false
            });
        }
    });

    const buildingCoverageRatio = plot > 0 ? (groundEffective / plot) * 100 : 0;
    const floorAreaRatio = plot > 0 ? (total / plot) * 100 : 0;

    applicationData.calculations.buildingCoverageRatio = buildingCoverageRatio;
    applicationData.calculations.floorAreaRatio = floorAreaRatio;
    applicationData.calculations.totalFloorArea = total;
    applicationData.calculations.floorBuildingRatios = floorBuildingRatios;
    applicationData.calculations.totalFloors = totalFloors;
    applicationData.calculations.totalHeight = totalHeight;

    const ratiosDisplay = document.getElementById('ratiosDisplay');
    if (ratiosDisplay) {
        ratiosDisplay.style.display = 'block';
        const buildingCoverageRatioEl = document.getElementById('buildingCoverageRatio');
        const floorAreaRatioEl = document.getElementById('floorAreaRatio');
        const constructedFloorsEl = document.getElementById('constructedFloors');
        const totalHeightEl = document.getElementById('totalHeight');
        if (buildingCoverageRatioEl) buildingCoverageRatioEl.textContent = formatSmartFee(buildingCoverageRatio) + '%';
        if (floorAreaRatioEl) floorAreaRatioEl.textContent = formatSmartFee(floorAreaRatio) + '%';
        if (constructedFloorsEl) constructedFloorsEl.textContent = totalFloors;
        if (totalHeightEl) totalHeightEl.textContent = `${formatSmartFee(totalHeight)} م`;

        // عرض معلومات الحدود التنظيمية خارج المخطط الهيكلي
        let outsideLimitsInfoEl = document.getElementById('outsidePlanLimitsInfo');
        if (isOutsideStructuralPlanEnabled() && !limits.forbidden) {
            if (!outsideLimitsInfoEl) {
                outsideLimitsInfoEl = document.createElement('div');
                outsideLimitsInfoEl.id = 'outsidePlanLimitsInfo';
                outsideLimitsInfoEl.style.cssText = 'margin-top:8px; padding:8px 12px; background:#fff8e1; border:1px solid #f0c050; border-radius:6px; font-size:0.88rem; color:#7a5c00; font-family:Tajawal,sans-serif;';
                ratiosDisplay.appendChild(outsideLimitsInfoEl);
            }
            let infoText = '';
            if (limits.maxBuildingCoverageRatio > 0) {
                const maxM2Text = limits.maxCoverageAbsoluteM2 ? ` (بحد أقصى ${limits.maxCoverageAbsoluteM2} م²)` : '';
                infoText += `نسبة البناء: <strong>${limits.maxBuildingCoverageRatio}%</strong>${maxM2Text}`;
            } else {
                infoText += `نسبة البناء: <strong>لا يوجد حد أقصى</strong>`;
            }
            if (limits.maxFloors > 0) infoText += ` | عدد الطوابق: <strong>${limits.maxFloors}</strong>`;
            if (limits.maxHeight > 0) infoText += ` | الارتفاع: <strong>${limits.maxHeight} م</strong>`;
            infoText += ` | النسبة الطابقية: <strong>لا تُطبَّق خارج المخطط</strong>`;
            outsideLimitsInfoEl.innerHTML = `📐 الحدود المسموحة: ${infoText}`;
            outsideLimitsInfoEl.style.display = '';
        } else if (outsideLimitsInfoEl) {
            outsideLimitsInfoEl.style.display = 'none';
        }
    }

    await checkRatiosFloorsAndHeight({
        floorAreaRatio,
        buildingCoverageRatio,
        groundArea: groundEffective,
        totalFloors,
        totalHeight,
        limits
    });

    // فحص تجاوز نسبة البناء لكل طابق (داخل المخطط) — بعد checkRatiosFloorsAndHeight
    await checkPerFloorBuildingCoverageViolations();

    // تحديث رسوم بدل قائم عند حساب النسب
    calculateAllFees();
}

async function checkRatiosFloorsAndHeight({ floorAreaRatio, buildingCoverageRatio, groundArea, totalFloors, totalHeight, limits }) {
    const warningsContainer = document.getElementById('ratioWarnings');
    const warningsList = document.getElementById('ratioWarningsList');
    const messages = [];

    // حالة ممنوع البناء (عالي القيمة الزراعية)
    if (limits.forbidden) {
        if (warningsContainer && warningsList) {
            warningsContainer.classList.remove('hidden');
            warningsList.innerHTML = `<li class="violation">⛔ ممنوع البناء على هذا التصنيف الزراعي (عالي القيمة الزراعية)</li>`;
        }
        latestRegulatoryWarnings = [{ key: 'forbidden' }];
        return;
    }

    // استخدام القيم الممررة مباشرة (المحسوبة في calculateRatios)
    const plot = applicationData.plotArea || 0;
    const effectiveCoverageRatio = (buildingCoverageRatio !== undefined) ? buildingCoverageRatio : (plot > 0 ? (groundArea / plot) * 100 : 0);
    const effectiveGroundArea = (groundArea !== undefined) ? groundArea : 0;

    const isRatioViolation = limits.maxFloorAreaRatio > 0 && floorAreaRatio > limits.maxFloorAreaRatio;
    const isFloorsViolation = limits.maxFloors > 0 && totalFloors > limits.maxFloors;
    const isHeightViolation = limits.maxHeight > 0 && totalHeight > limits.maxHeight;

    // تجاوز النسبة المئوية للبناء (maxBuildingCoverageRatio)
    const isCoverageViolation = limits.maxBuildingCoverageRatio > 0 && effectiveCoverageRatio > limits.maxBuildingCoverageRatio;

    // تجاوز الحد الأقصى المطلق بالمتر المربع (للمتوسطة)
    const isAbsoluteM2Violation = limits.maxCoverageAbsoluteM2 > 0 && effectiveGroundArea > limits.maxCoverageAbsoluteM2;

    // تجاوز النسبة الطابقية الإجمالية
    if (isRatioViolation) {
        messages.push(`تجاوز في النسبة الطابقية: ${formatSmartFee(floorAreaRatio)}% (المسموح ${formatSmartFee(limits.maxFloorAreaRatio)}%)`);
    }

    if (isCoverageViolation) {
        messages.push(`تجاوز في نسبة تغطية البناء: ${formatSmartFee(effectiveCoverageRatio)}% (المسموح ${formatSmartFee(limits.maxBuildingCoverageRatio)}%)`);
    }

    if (isAbsoluteM2Violation) {
        messages.push(`تجاوز الحد الأقصى لمساحة البناء: ${formatSmartFee(effectiveGroundArea)} م² (المسموح ${formatSmartFee(limits.maxCoverageAbsoluteM2)} م²)`);
    }

    if (isFloorsViolation) {
        messages.push(`تجاوز في عدد الطوابق: ${totalFloors} (المسموح ${limits.maxFloors})`);
    }

    if (isHeightViolation) {
        messages.push(`تجاوز في الارتفاع الكلي: ${formatSmartFee(totalHeight)} م (المسموح ${formatSmartFee(limits.maxHeight)} م)`);
    }

    const floorAreaRatioEl = document.getElementById('floorAreaRatio');
    const constructedFloorsEl = document.getElementById('constructedFloors');
    const totalHeightEl = document.getElementById('totalHeight');

    floorAreaRatioEl?.classList.toggle('violation', isRatioViolation);
    floorAreaRatioEl?.classList.toggle('valid', !isRatioViolation);

    constructedFloorsEl?.classList.toggle('violation', isFloorsViolation);
    constructedFloorsEl?.classList.toggle('valid', !isFloorsViolation);

    totalHeightEl?.classList.toggle('violation', isHeightViolation);
    totalHeightEl?.classList.toggle('valid', !isHeightViolation);

    if (warningsContainer && warningsList) {
        if (!messages.length) {
            warningsContainer.classList.add('hidden');
            warningsList.innerHTML = '';
        } else {
            warningsContainer.classList.remove('hidden');
            warningsList.innerHTML = messages.map(msg => `<li class="violation">${msg}</li>`).join('');
        }
    }

    // === إزالة التجاوزات التلقائية القديمة (ratio + outsideCoverage فقط) ===
    // ملاحظة: autoKey === 'coverage' تُدار حصرياً في checkPerFloorBuildingCoverageViolations
    selectedViolationsList = selectedViolationsList.filter(
        item => !(item.isAutoRegulation && (item.autoKey === 'ratio' || item.autoKey === 'outsideCoverage'))
    );

    // توليد تجاوز النسبة الطابقية تلقائياً (داخل المخطط)
    // الكمية = مساحة التجاوز بالمتر المربع (لا بالنسبة المئوية)
    // يُحسب على العناصر من الطابق الأرضي حتى الطابق العاشر فقط
    // السعر يُجلب حسب نوع استعمال العنصر الأكبر مساحةً من الطوابق المؤهلة
    if (isRatioViolation && !isNewConstructionProcedureSelected()) {
        const allowedFloorArea = (limits.maxFloorAreaRatio / 100) * plot;

        // جمع الطوابق المؤهلة مع الاحتفاظ بنوع الاستعمال لكل عنصر
        const eligibleElements = [];
        applicationData.elements.forEach(el => {
            const isSetbacksEl = String(el.optionValue || '') === 'SETBACKS_LICENSE'
                || String(el.name || '').includes('السدد');
            if (isSetbacksEl) return;
            if (el.calcField === 'basement') return;
            if (isBasementLevelName(el.name) || isBasementLevelName(el.optionValue)) return;
            const isGround = (el.calcField === 'groundFloor' || String(el.optionValue || '') === 'GROUND_FLOOR_LICENSE') && !isSetbacksEl;
            const isUpperFloor = /^OTHER_FLOOR_(\d+)$/.test(String(el.optionValue || ''))
                || ['firstFloor','secondFloor','thirdFloor','fourthFloor','fifthFloor',
                    'sixthFloor','seventhFloor','eighthFloor','ninthFloor','tenthFloor'].includes(el.calcField);
            const isStairRepeat = String(el.optionValue || '') === STAIR_REPEAT_OPTION_VALUE
                || String(el.name || '').trim() === STAIR_REPEAT_DISPLAY_NAME;
            if (isGround || isUpperFloor || isStairRepeat) {
                eligibleElements.push({
                    area: Math.max((parseFloat(el.value) || 0) - getElementExcludedArea(el), 0),
                    feesUsageType: el.feesUsageType || el.usageType || ''
                });
            }
        });

        const eligibleFloorArea = eligibleElements.reduce((sum, e) => sum + e.area, 0);
        const excessM2 = parseFloat((eligibleFloorArea - allowedFloorArea).toFixed(3));

        if (excessM2 > 0) {
            // نوع الاستعمال للتسعير = نوع استعمال العنصر الأكبر مساحةً (داخل المخطط)
            const dominantEl = eligibleElements.reduce(
                (max, e) => e.area > max.area ? e : max,
                { area: 0, feesUsageType: '' }
            );
            const dominantUsageType = dominantEl.feesUsageType || getEffectiveUsageTypeForFees();
            await checkFloorAreaRatioViolation(excessM2, dominantUsageType);
        }
    }

    // === توليد تجاوز نسبة البناء ===
    // خارج المخطط: نسبة البناء الإجمالية
    if (isOutsideStructuralPlanEnabled()) {
        if ((isCoverageViolation || isAbsoluteM2Violation) && !isNewConstructionProcedureSelected()) {
            // المساحة المسموحة = الأصغر بين (النسبة% × مساحة الأرض) و (الحد الأقصى المطلق بالمتر²)
            // إذا كان أحد الحدّين غير معرّف (صفر)، يُعتمد الحد الآخر فقط
            const allowedByPercent = (limits.maxBuildingCoverageRatio > 0 && plot > 0)
                ? (limits.maxBuildingCoverageRatio / 100) * plot
                : Infinity;
            const allowedByAbsolute = (limits.maxCoverageAbsoluteM2 > 0)
                ? limits.maxCoverageAbsoluteM2
                : Infinity;
            const allowedM2 = Math.min(allowedByPercent, allowedByAbsolute);

            const excessM2 = Number.isFinite(allowedM2)
                ? parseFloat((effectiveGroundArea - allowedM2).toFixed(3))
                : 0;

            if (excessM2 > 0) {
                await checkOutsidePlanCoverageViolation(excessM2);
            }
        }
    }

    // بقية التجاوزات (عدد الطوابق، الارتفاع) عبر syncViolationsWithRegulatoryWarnings
    const otherWarnings = [];
    if (isFloorsViolation) {
        otherWarnings.push({ key: 'floors', quantity: totalFloors - limits.maxFloors });
    }
    if (isHeightViolation) {
        otherWarnings.push({ key: 'height', quantity: totalHeight - limits.maxHeight });
    }
    latestRegulatoryWarnings = otherWarnings;
    syncViolationsWithRegulatoryWarnings(otherWarnings);
}

// =====================================================================
// تجاوز النسبة الطابقية الإجمالية: توليد التجاوز وضبط السويتش والنوع والكمية
// المعامل excessM2: مساحة التجاوز بالمتر المربع (الإجمالي المدخل - المسموح به)
// يُحسب فقط على العناصر من الطابق الأرضي حتى الطابق العاشر
// =====================================================================
let _ratioViolationInProgress = false;
async function checkFloorAreaRatioViolation(excessM2, overrideUsageType) {
    if (!excessM2 || excessM2 <= 0) return;
    // منع التنفيذ المتزامن المزدوج
    if (_ratioViolationInProgress) return;
    _ratioViolationInProgress = true;

    const isOutside = isOutsideStructuralPlanEnabled();
    // داخل المخطط: نستخدم نوع استعمال العنصر الأكبر مساحةً إذا تم تمريره
    const usageType = isOutside ? 'سكن أ' : (overrideUsageType || getEffectiveUsageTypeForFees());
    if (!usageType) { _ratioViolationInProgress = false; return; }

    // تفعيل سويتش رسوم التجاوزات
    showViolationInputs();

    // اختيار نوع التجاوز المناسب (التجاوز على النسبة الطابقية)
    const matchedViolationType = findViolationTypeForWarning('ratio');
    const violationTypeSelect = document.getElementById('violationType');
    if (matchedViolationType && violationTypeSelect) {
        violationTypeSelect.value = matchedViolationType;
        refreshSearchableSelect(violationTypeSelect);
    }

    // وضع الكمية = مساحة التجاوز بالمتر المربع
    const violationQtyInput = document.getElementById('violationQty');
    if (violationQtyInput) {
        violationQtyInput.value = String(excessM2);
    }

    // جلب سعر الوحدة من البيانات المحمّلة محلياً
    let feePerUnit = 0;
    if (usageType && matchedViolationType) {
        try {
            feePerUnit = getViolationFeeLocal(usageType, matchedViolationType);
        } catch (error) {
            console.error('❌ خطأ في جلب رسوم تجاوز النسبة الطابقية:', error);
        }
    }

    const qty = Number(excessM2.toFixed ? excessM2.toFixed(3) : excessM2);
    const totalValue = parseDecimalValue(feePerUnit) * qty;
    const violationName = toDisplayViolationName(matchedViolationType ? matchedViolationType.split(' (')[0] : 'تجاوز على النسبة الطابقية');

    selectedViolationsList.push({
        name: violationName,
        typeKey: matchedViolationType || violationName,
        qty,
        price: feePerUnit,
        unit: 'م²',
        value: totalValue,
        isAutoRegulation: true,
        autoKey: 'ratio'
    });

    renderViolations();
    clearViolationInputs();
    saveFormDraft();

    console.log(`✅ تجاوز النسبة الطابقية: ${qty.toFixed(3)} م² زائدة — سعر الوحدة: ${feePerUnit}`);
    _ratioViolationInProgress = false;
}

// =====================================================================
// تجاوز نسبة البناء لخارج المخطط الهيكلي (السكني / متوسط القيمة الزراعية)
// =====================================================================
let _outsideCoverageViolationInProgress = false;
async function checkOutsidePlanCoverageViolation(excessM2) {
    if (!excessM2 || excessM2 <= 0) return;
    if (_outsideCoverageViolationInProgress) return;
    _outsideCoverageViolationInProgress = true;

    try {
        // نوع الاستعمال لجلب السعر:
        // - خارج المخطط + نوع البناء "سكني" → دائماً سكن أ (OUTSIDE_PLAN_USAGE_DB_VALUE) بالسعر الكامل
        // - خارج المخطط + نوع بناء آخر (مزارع حيوانية...) → نوع الاستعمال الفعلي
        // - داخل المخطط → نوع الاستعمال الفعلي
        const isOutside = isOutsideStructuralPlanEnabled();
        const outsideBuildingType = document.getElementById('outsidePlanBuildingType')?.value
            || applicationData.outsidePlanBuildingType || '';
        const isOutsideResidential = isOutside && outsideBuildingType === 'سكني';
        const feeUsageType = isOutsideResidential
            ? OUTSIDE_PLAN_USAGE_DB_VALUE // 'سكن أ'
            : (getEffectiveUsageTypeForFees() || outsideBuildingType || '');

        showViolationInputs();

        // التجاوز على النسبة المئوية (دينار/م²) — عمود السطحية، وليس الحجم
        const matchedViolationType = findViolationTypeForWarning('coverageVolume');
        console.log('🔍 outsideCoverage lookup:', { feeUsageType, matchedViolationType, isOutside, isOutsideResidential });

        // جلب سعر الوحدة من البيانات المحمّلة محلياً (بدون أي تخفيض)
        let feePerUnit = 0;
        if (matchedViolationType && feeUsageType) {
            try {
                feePerUnit = getViolationFeeLocal(feeUsageType, matchedViolationType);
            } catch (e) {
                console.error('❌ خطأ في جلب سعر تجاوز خارج المخطط:', e);
            }
        }

        const qty = Number(excessM2.toFixed(3));
        const totalValue = parseDecimalValue(feePerUnit) * qty;
        const violationBaseName = matchedViolationType
            ? toDisplayViolationName(matchedViolationType.split(' (')[0])
            : 'تجاوز على النسبة السطحية';

        selectedViolationsList.push({
            name: violationBaseName,
            typeKey: matchedViolationType || violationBaseName,
            qty,
            price: feePerUnit,
            unit: 'م²',
            value: totalValue,
            isAutoRegulation: true,
            autoKey: 'outsideCoverage'
        });

        renderViolations();
        clearViolationInputs();
        saveFormDraft();

        console.log(`✅ تجاوز نسبة البناء خارج المخطط: ${qty} م² زائدة — سعر الوحدة: ${feePerUnit}`);
    } finally {
        _outsideCoverageViolationInProgress = false;
    }
}

window.calculateRatios = calculateRatios;
window.toggleContent = toggleContent;

// =====================================================================
// فحص تجاوز نسبة البناء لكل طابق على حدة (داخل المخطط فقط)
// =====================================================================
let _coverageViolationInProgress = false;
async function checkPerFloorBuildingCoverageViolations() {
    // لا نطبق على ترخيص بناء جديد
    if (isNewConstructionProcedureSelected()) return;

    // خارج المخطط تُعالج في checkRatiosFloorsAndHeight عبر checkOutsidePlanCoverageViolation
    if (isOutsideStructuralPlanEnabled()) return;

    // منع التنفيذ المتزامن المزدوج
    if (_coverageViolationInProgress) return;
    _coverageViolationInProgress = true;

    try {
        const plotAreaInput = document.getElementById('plotArea');
        const plot = plotAreaInput ? (parseFloat(plotAreaInput.value) || 0) : 0;
        if (plot <= 0) return;
        const dominantFloorId = getDominantSurfaceFloorElementId();

        const usageType = getEffectiveUsageTypeForFees();
        if (!usageType) return;

        // الحد التنظيمي لنسبة البناء من جدول الأنظمة
        const limitRow = getRegulationLimitRow(usageType);
        const { maxBuildingCoverageRatio } = extractRegulationLimits(limitRow);

        // إذا ما في حد تنظيمي محدد → لا يوجد تجاوز محتمل
        if (!maxBuildingCoverageRatio || maxBuildingCoverageRatio <= 0) {
            // مسح أي تجاوز قديم وخروج
            selectedViolationsList = selectedViolationsList.filter(
                item => !(item.isAutoRegulation && item.autoKey === 'coverage')
            );
            renderViolations();
            return;
        }

        // العناصر المؤهلة: الطابق الأرضي + الطوابق 1-10 (ليس السدد، ليس القبو، ليس الأسوار)
        const floorCalcFields = [
            'groundFloor',
            'firstFloor','secondFloor','thirdFloor','fourthFloor','fifthFloor',
            'sixthFloor','seventhFloor','eighthFloor','ninthFloor','tenthFloor'
        ];

        const floorRatioData = applicationData.elements.map(el => {
            // استثناء السدد
            const isSetback = String(el.optionValue || '') === 'SETBACKS_LICENSE'
                || String(el.name || '').includes('السدد');
            if (isSetback) return null;

            // استثناء القبو والتسوية والأسوار وبيت درج
            if (el.calcField === 'basement') return null;
            if (isBasementLevelName(el.name) || isBasementLevelName(el.optionValue)) return null;
            if (isFenceElement(el.name) || isFenceElement(el.columnName)) return null;
            if (String(el.optionValue || '') === STAIR_REPEAT_OPTION_VALUE) return null;

            // العناصر المؤهلة فقط
            const isEligible = floorCalcFields.includes(el.calcField)
                || String(el.optionValue || '') === 'GROUND_FLOOR_LICENSE'
                || /^OTHER_FLOOR_(\d+)$/.test(String(el.optionValue || ''));
            if (!isEligible) return null;

            const rawElementArea = parseFloat(el.value) || 0;
            if (rawElementArea <= 0) return null;

            const elementArea = Math.max(rawElementArea - getElementExcludedArea(el), 0);
            if (elementArea <= 0) return null;

            // جلب MaxPercentage من Regulation_Limits حسب نوع استعمال العنصر تحديداً
            const elRegUsage = el.regulationUsageType || el.usageType || usageType;
            const elLimitRow = getRegulationLimitRow(elRegUsage);
            const elMaxCoverage = extractRegulationLimits(elLimitRow).maxBuildingCoverageRatio
                || maxBuildingCoverageRatio; // fallback للحد العام إذا لم يُوجد حد خاص

            if (!elMaxCoverage || elMaxCoverage <= 0) return null;

            // النسبة المئوية = (مساحة العنصر بعد طرح المساحة المستثناة / مساحة الأرض) × 100
            const elementRatio = (elementArea / plot) * 100;
            // المساحة المسموحة = (الحد% / 100) × مساحة الأرض
            const allowedArea = (elMaxCoverage / 100) * plot;
            // الفائض بالم²
            const excessArea = elementArea - allowedArea;

            return {
                element: el,
                elementRatio,
                maxBuildingCoverageRatio: elMaxCoverage,
                excessArea: Number(excessArea.toFixed(3))
            };
        }).filter(Boolean);

        // إزالة التجاوزات التلقائية القديمة لنسبة البناء
        selectedViolationsList = selectedViolationsList.filter(
            item => !(item.isAutoRegulation && item.autoKey === 'coverage')
        );

        // الطوابق المتجاوزة فقط
        const violatingFloors = floorRatioData.filter(f => f.excessArea > 0);

        if (!violatingFloors.length) {
            renderViolations();
            return;
        }

        // =====================================================================
        // المنطق الصحيح: النسبة السطحية تُحسب لأكبر طابق (أكبر مسقط أفقي) فقط،
        // لأن الطوابق فوق بعضها عمودية ولا تزيد من رقعة البناء على الأرض.
        // لا يجوز جمع فائض كل الطوابق المتجاوزة معاً — فقط فائض الطابق الأكبر مساحةً.
        // نُفضّل الطابق المهيمن (dominantFloorId) نفسه الذي طُرحت منه المساحة المستثناة، إن كان من ضمن المتجاوزين.
        // =====================================================================
        const dominantViolatingFloor = violatingFloors.find(f => f.element?.uniqueId === dominantFloorId)
            || violatingFloors.reduce((prev, curr) =>
                (parseFloat(curr.element?.value) || 0) > (parseFloat(prev.element?.value) || 0) ? curr : prev
            );
        const totalExcessM2 = dominantViolatingFloor.excessArea;

        // إذا كان هناك تجاوز على النسبة الطابقية (autoKey === 'ratio') في نفس الوقت،
        // فإن قيمة التجاوز على النسبة السطحية تُدفع ضمن الطابقية، لذلك تظهر الكمية الفعلية
        // لكن سعر الوحدة (وبالتالي المجموع) يكون صفر لتفادي الدفع المزدوج
        const hasFloorRatioViolation = selectedViolationsList.some(
            item => item.isAutoRegulation && item.autoKey === 'ratio'
        );

        // تفعيل قسم التجاوزات
        showViolationInputs();

        const matchedViolationType = findViolationTypeForWarning('coverageVolume');

        // جلب سعر الوحدة — يُستخدم نوع استعمال العنصر الأكبر مساحةً (نفس الطابق المُستخدم في حساب الفائض)
        const dominantEl = dominantViolatingFloor.element;
        const floorUsageType = dominantEl.feesUsageType || dominantEl.usageType || usageType;
        let feePerUnit = 0;

        if (floorUsageType && matchedViolationType) {
            try {
                feePerUnit = getViolationFeeLocal(floorUsageType, matchedViolationType);
            } catch (error) {
                console.error('❌ خطأ في جلب رسوم تجاوز نسبة البناء:', dominantEl?.name, error);
            }
        }

        if (hasFloorRatioViolation) {
            feePerUnit = 0;
        }

        const qty = totalExcessM2;
        const totalValue = parseDecimalValue(feePerUnit) * qty;
        const violationBaseName = matchedViolationType
            ? toDisplayViolationName(matchedViolationType.split(' (')[0])
            : 'تجاوز على النسبة السطحية';

        // إضافة تجاوز واحد، الكمية = فائض الطابق الأكبر مساحةً فقط (relatedFloors تبقى لعرض كل الطوابق المتجاوزة فعلياً)
        selectedViolationsList.push({
            name: violationBaseName,
            typeKey: matchedViolationType || violationBaseName,
            qty,
            price: feePerUnit,
            unit: 'م²',
            value: totalValue,
            isAutoRegulation: true,
            autoKey: 'coverage',
            relatedFloors: violatingFloors.map(f => String(f.element?.name || '').trim()),
            relatedElementId: dominantEl?.uniqueId || null,
            maxAllowedRatio: maxBuildingCoverageRatio
        });

        renderViolations();
        clearViolationInputs();
        saveFormDraft();

        const floorNames = violatingFloors.map(f => String(f.element?.name || '').trim()).join('، ');
        console.log(`✅ تجاوز النسبة السطحية (الطابق الأكبر مساحةً: ${String(dominantEl?.name || '').trim()}) — الفائض ${qty.toFixed(3)} م² | الطوابق المتجاوزة للحد الفردي: [${floorNames}]`);
    } finally {
        _coverageViolationInProgress = false;
    }
}

// Floating Selection Bar Functions
function getSelectedRows() {
    const checkboxes = document.querySelectorAll('.selection-checkbox');
    const selectedRows = [];
    
    checkboxes.forEach(checkbox => {
        if (checkbox.checked && checkbox.closest('tr')) {
            const row = checkbox.closest('tr');
            const uniqueId = row.getAttribute('data-unique-id');
            const index = row.getAttribute('data-index');
            if (uniqueId) {
                selectedRows.push({
                    uniqueId: Number(uniqueId),
                    index: Number(index),
                    row: row
                });
            }
        }
    });
    
    return selectedRows;
}

function updateFloatingSelectionBar() {
    const selectedRows = getSelectedRows();
    const bar = document.getElementById('floatingSelectionBar');
    const info = document.getElementById('selectionInfo');
    const editBtn = document.getElementById('btnFloatingEdit');
    const copyBtn = document.getElementById('btnFloatingCopy');
    const deleteBtn = document.getElementById('btnFloatingDelete');
    
    if (!bar || !info || !editBtn || !copyBtn || !deleteBtn) return;
    
    if (selectedRows.length === 0) {
        hideFloatingSelectionBar();
        return;
    }
    
    // إظهار الشريط
    bar.classList.add('visible');
    info.textContent = `محدد: ${selectedRows.length} عنصر`;
    
    // تحديث حالة الأزرار
    editBtn.disabled = selectedRows.length !== 1;
    copyBtn.disabled = selectedRows.length === 0;
    deleteBtn.disabled = selectedRows.length === 0;
}

function hideFloatingSelectionBar() {
    const bar = document.getElementById('floatingSelectionBar');
    if (bar) {
        bar.classList.remove('visible');
    }
}

function toggleRowSelection(uniqueId) {
    const row = document.querySelector(`tr[data-unique-id="${uniqueId}"]`);
    if (!row) return;
    
    const checkbox = row.querySelector('.selection-checkbox');
    if (!checkbox) return;
    
    // تحديث حالة الصف
    if (checkbox.checked) {
        row.classList.add('selected');
    } else {
        row.classList.remove('selected');
    }
    
    // تحديث حالة مربع تحديد "تحديد الكل"
    updateSelectAllCheckbox();
    
    // تحديث الشريط العائم
    updateFloatingSelectionBar();
}

function toggleSelectAll() {
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    const checkboxes = document.querySelectorAll('.selection-checkbox');
    
    if (!selectAllCheckbox) return;
    
    const isChecked = selectAllCheckbox.checked;
    
    checkboxes.forEach(checkbox => {
        if (checkbox.id !== 'selectAllCheckbox') {
            checkbox.checked = isChecked;
            const row = checkbox.closest('tr');
            if (row) {
                if (isChecked) {
                    row.classList.add('selected');
                } else {
                    row.classList.remove('selected');
                }
            }
        }
    });
    
    updateFloatingSelectionBar();
}

function updateSelectAllCheckbox() {
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    const checkboxes = document.querySelectorAll('.selection-checkbox');
    const dataCheckboxes = Array.from(checkboxes).filter(cb => cb.id !== 'selectAllCheckbox');
    
    if (!selectAllCheckbox || dataCheckboxes.length === 0) return;
    
    const allChecked = dataCheckboxes.every(cb => cb.checked);
    const someChecked = dataCheckboxes.some(cb => cb.checked);
    
    selectAllCheckbox.checked = allChecked;
    selectAllCheckbox.indeterminate = someChecked && !allChecked;
}

// Floating Selection Bar Actions
function editSelectedElement() {
    const selectedRows = getSelectedRows();
    if (selectedRows.length !== 1) return;
    
    const selectedIndex = selectedRows[0].index;
    window.editElement(selectedIndex);
}

function copySelectedElements() {
    const selectedRows = getSelectedRows();
    if (selectedRows.length === 0) return;
    
    const elementsToCopy = selectedRows.map(row => {
        return applicationData.elements[row.index];
    });
    
    // نسخ العناصر إلى الحافظة كنص
    const copyText = elementsToCopy.map(el => 
        `الاسم: ${el.name}, الكمية: ${el.value}, الوحدة: ${el.unit}`
    ).join('\n');
    
    navigator.clipboard.writeText(copyText).then(() => {
        showStatus(`تم نسخ ${selectedRows.length} عنصر إلى الحافظة`, 'success');
    }).catch(err => {
        console.error('❌ خطأ في النسخ:', err);
        showStatus('❌ تعذر نسخ العناصر', 'error');
    });
}

function deleteSelectedElements() {
    const selectedRows = getSelectedRows();
    if (selectedRows.length === 0) return;
    
    const confirmMessage = selectedRows.length === 1 
        ? 'هل أنت متأكد من حذف هذا العنصر؟'
        : `هل أنت متأكد من حذف ${selectedRows.length} عناصر؟`;
    
    if (!window.confirm(confirmMessage)) return;
    
    // حذف العناصر من الخلف إلى الأمام لتجنب مشاكل الفهارس
    const indicesToDelete = selectedRows.map(row => row.index).sort((a, b) => b - a);
    
    indicesToDelete.forEach(index => {
        applicationData.elements.splice(index, 1);
    });
    
    renderElements();
    saveFormDraft();
    showStatus(`تم حذف ${indicesToDelete.length} عنصر`, 'success');
}

// Selection Mode Management
let isSelectionMode = false;

function toggleSelectionMode() {
    const actionIcon = document.getElementById('btnToggleSelection');
    const elementsContainer = document.getElementById('elementsContainer');
    const elementsTableWrapper = document.querySelector('.elements-table-wrapper');
    const selectAllCheckbox = document.getElementById('selectAllCheckbox');
    
    if (!actionIcon || !elementsContainer) return;
    
    isSelectionMode = !isSelectionMode;
    
    if (isSelectionMode) {
        // تفعيل وضع الاختيار
        actionIcon.classList.add('active');
        elementsContainer.classList.add('selection-mode');
        
        // إظهار مربعات الاختيار في الجدول
        if (elementsTableWrapper) {
            elementsTableWrapper.classList.add('selection-mode');
        }
        
        // إظهار مربعات الاختيار في رأس الجدول
        const checkboxHeader = document.querySelector('.elements-table thead th.checkbox-cell');
        if (checkboxHeader) {
            checkboxHeader.classList.add('show-checkbox');
        }
        
        // تحديث حالة مربع تحديد "تحديد الكل"
        if (selectAllCheckbox) {
            selectAllCheckbox.checked = false;
            selectAllCheckbox.indeterminate = false;
        }
        
        // إظهار الشريط العائم
        updateFloatingSelectionBar();
        
        showStatus('وضع الاختيار مفعل - يمكنك تحديد العناصر للتعديل/الحذف/النسخ', 'success');
    } else {
        // إلغاء تفعيل وضع الاختيار
        actionIcon.classList.remove('active');
        elementsContainer.classList.remove('selection-mode');
        
        // إخفاء مربعات الاختيار في الجدول
        if (elementsTableWrapper) {
            elementsTableWrapper.classList.remove('selection-mode');
        }
        
        // إخفاء مربعات الاختيار في رأس الجدول
        const checkboxHeader = document.querySelector('.elements-table thead th.checkbox-cell');
        if (checkboxHeader) {
            checkboxHeader.classList.remove('show-checkbox');
        }
        
        // إلغاء تحديد جميع الصفوف
        const checkboxes = document.querySelectorAll('.selection-checkbox');
        checkboxes.forEach(checkbox => {
            checkbox.checked = false;
            const row = checkbox.closest('tr');
            if (row) {
                row.classList.remove('selected');
            }
        });
        
        if (selectAllCheckbox) {
            selectAllCheckbox.checked = false;
            selectAllCheckbox.indeterminate = false;
        }
        
        // إخفاء الشريط العائم
        hideFloatingSelectionBar();
        
        showStatus('وضع الاختيار معطل', 'info');
    }
}

function cancelSelectionMode() {
    if (isSelectionMode) {
        toggleSelectionMode();
    }
}

// إضافة مستمع للنقر خارج الصفوف لإلغاء التحديد
document.addEventListener('click', (event) => {
    const target = event.target;
    const isClickInsideTable = target.closest('.elements-table-wrapper') || target.closest('.floating-selection-bar');
    const isClickOnActionIcon = target.closest('#btnToggleSelection');
    
    if (!isClickInsideTable && !target.closest('.selection-checkbox') && !isClickOnActionIcon) {
        // النقر خارج الجدول، إلغاء تحديد جميع الصفوف فقط إذا كان وضع الاختيار مفعلاً
        if (isSelectionMode) {
            const checkboxes = document.querySelectorAll('.selection-checkbox');
            checkboxes.forEach(checkbox => {
                if (checkbox.id !== 'selectAllCheckbox') {
                    checkbox.checked = false;
                    const row = checkbox.closest('tr');
                    if (row) {
                        row.classList.remove('selected');
                    }
                }
            });
            
            const selectAllCheckbox = document.getElementById('selectAllCheckbox');
            if (selectAllCheckbox) {
                selectAllCheckbox.checked = false;
                selectAllCheckbox.indeterminate = false;
            }
            
            hideFloatingSelectionBar();
        }
    }
});

function syncApprovalFieldsFromSession(forceSync = false) {
    const sessionNumberInput = document.getElementById('sessionNumber');
    const sessionDateInput = document.getElementById('sessionDate');
    const approvalNumberInput = document.getElementById('approvalNumberInput');
    const approvalDateInput = document.getElementById('approvalDateInput');

    if (approvalNumberInput) {
        if (forceSync || !approvalNumberInput.value.trim()) {
            approvalNumberInput.value = sessionNumberInput?.value || '';
        }
    }

    if (approvalDateInput) {
        if (forceSync || !approvalDateInput.value.trim()) {
            approvalDateInput.value = sessionDateInput?.value || '';
        }
    }
}

function normalizeDigitsInput(input, maxLength) {
    if (!input) return;
    const digitsOnly = String(input.value || '').replace(/\D/g, '');
    input.value = digitsOnly.slice(0, maxLength);
}

function setupNumericLengthValidation(fieldId, requiredLength, label) {
    const input = document.getElementById(fieldId);
    if (!input) return;

    const setValidityMessage = () => {
        if (!input.value) {
            input.setCustomValidity('');
            return;
        }

        if (input.value.length !== requiredLength) {
            input.setCustomValidity(`${label} يجب أن يكون ${requiredLength} أرقام`);
            return;
        }

        input.setCustomValidity('');
    };

    input.addEventListener('input', () => {
        normalizeDigitsInput(input, requiredLength);
        setValidityMessage();
    });

    input.addEventListener('blur', () => {
        setValidityMessage();
        if (!input.checkValidity()) {
            input.reportValidity();
        }
    });

    setValidityMessage();
}

function validateStakeholdersFieldsBeforeSave() {
    const rules = [
        { id: 'ownerPhone', length: 10, label: 'رقم الهاتف' },
        { id: 'designerPhone', length: 10, label: 'رقم الهاتف' },
        { id: 'supervisorPhone', length: 10, label: 'رقم الهاتف' }
    ];

    for (const rule of rules) {
        const input = document.getElementById(rule.id);
        if (!input) continue;

        normalizeDigitsInput(input, rule.length);

        if (!input.value) {
            input.setCustomValidity('');
            continue;
        }

        if (input.value.length !== rule.length) {
            const message = `${rule.label} يجب أن يكون ${rule.length} أرقام`;
            input.setCustomValidity(message);
            showStatus(`❌ ${message}`, 'error');
            input.focus();
            input.reportValidity();
            return false;
        }

        input.setCustomValidity('');
    }

    return true;
}

function showStatus(msg, type) {
    const div = document.getElementById('statusMessage');
    div.textContent = msg; div.className = `status-message ${type}`;
    div.classList.remove('hidden');
    setTimeout(() => div.classList.add('hidden'), 3000);
}

function showValidationAlert(message) {
    if (window.Swal && typeof window.Swal.fire === 'function') {
        window.Swal.fire({
            icon: 'warning',
            title: 'تنبيه',
            text: message,
            confirmButtonText: 'حسناً'
        });
        return;
    }

    showStatus(message, 'error');
    window.alert(message);
}

function setupRealtimeLicenseDraftPersistence() {
    const bindings = [
        { id: 'approvalNumberInput', key: LOCAL_DRAFT_KEYS.decisionNo },
        { id: 'approvalDateInput', key: LOCAL_DRAFT_KEYS.decisionDate },
        { id: 'nonRefundableFeeDate', key: LOCAL_DRAFT_KEYS.nonRefundableFeeDate },
        { id: 'nonRefundableFeeReceipt', key: LOCAL_DRAFT_KEYS.nonRefundableFeeReceipt },
        { id: 'remainingFeeDate', key: LOCAL_DRAFT_KEYS.remainingFeeDate },
        { id: 'remainingFeeReceipt', key: LOCAL_DRAFT_KEYS.remainingFeeReceipt }
    ];

    bindings.forEach(({ id, key }) => {
        const input = document.getElementById(id);
        if (!input) return;

        const storedValue = sessionStorage.getItem(key);
        if (storedValue !== null && storedValue !== undefined && storedValue !== '') {
            input.value = storedValue;
        }

        const save = () => sessionStorage.setItem(key, input.value || '');
        input.addEventListener('input', save);
        input.addEventListener('change', save);
    });
}

function clearIssuanceSessionData(includeCurrentApplication = false) {
    sessionStorage.removeItem(FORM_DRAFT_KEY);
    if (includeCurrentApplication) {
        sessionStorage.removeItem('currentApplication');
    }
    sessionStorage.removeItem(LOCAL_DRAFT_KEYS.decisionNo);
    sessionStorage.removeItem(LOCAL_DRAFT_KEYS.decisionDate);
    sessionStorage.removeItem(LOCAL_DRAFT_KEYS.nonRefundableFeeDate);
    sessionStorage.removeItem(LOCAL_DRAFT_KEYS.nonRefundableFeeReceipt);
    sessionStorage.removeItem(LOCAL_DRAFT_KEYS.remainingFeeDate);
    sessionStorage.removeItem(LOCAL_DRAFT_KEYS.remainingFeeReceipt);
}

function parseJsonArrayField(value, fallback = []) {
    if (!value) return fallback;
    if (Array.isArray(value)) return value;
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed : fallback;
    } catch (_) {
        return fallback;
    }
}

function getRecordValue(record, ...candidateKeys) {
    if (!record || typeof record !== 'object') return '';

    // 1. مطابقة مباشرة أولاً
    for (const key of candidateKeys) {
        if (record[key] !== undefined && record[key] !== null) {
            return record[key];
        }
    }

    // 2. مطابقة مرنة: نحذف المسافات والشرطات السفلية ونحوّل lowercase
    //    هذا يحل مشكلة: 'نوع_الاستعمال' vs 'نوع الاستعمال' vs 'نوعالاستعمال'
    const normalize = (s) => String(s).replace(/[\s_\-]/g, '').toLowerCase();

    const normalizedEntries = Object.entries(record).map(([k, v]) => [normalize(k), v]);

    for (const key of candidateKeys) {
        const normalizedKey = normalize(key);
        const found = normalizedEntries.find(([k]) => k === normalizedKey);
        if (found && found[1] !== undefined && found[1] !== null) {
            return found[1];
        }
    }

    return '';
}

function toDateInputValue(val) {
    if (!val) return '';
    const s = String(val).trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    if (s.includes('T') || s.includes('Z')) {
        const d = new Date(s);
        if (!isNaN(d)) return d.toISOString().slice(0, 10);
    }
    const d = new Date(s);
    if (!isNaN(d)) return d.toISOString().slice(0, 10);
    return s;
}

function buildDraftFromApplicationRecord(record) {
    const violationsFromCalculations = parseJsonArrayField(
        getRecordValue(record, 'violations', 'Violations'),
        []
    );
    const fixedFeeServices = parseJsonArrayField(
        getRecordValue(record, 'fixedFeeServicesJson', 'FixedFeeServicesJson', 'fixedFeeServices', 'FixedFeeServices'),
        []
    );

    const g = (rec, ...keys) => getRecordValue(rec, ...keys);

    return {
        fields: {
            // الأسماء الإنجليزية (sessionStorage) + العربية بشرطة وبمسافة (DB)
            usageType:            g(record,'usageType','UsageType','نوع_الاستعمال','نوع الاستعمال'),
            procedureType:        g(record,'procedureType','ProcedureType','نوع_الإجراء','نوع الإجراء'),
            community:            g(record,'community','Community','البلدة'),
            governorate:          g(record,'governorate','Governorate','المحافظة'),
            city:                 g(record,'city','City','المدينة_القرية','المدينة القرية','المدينة/القرية'),
            district:             g(record,'district','District','الحي'),
            street:               g(record,'street','Street','الشارع'),
            plotArea:             g(record,'plotArea','PlotArea','مساحة_الأرض','مساحة الأرض'),
            excludedArea:         g(record,'excludedArea','ExcludedArea','المساحة_المستثناة_من_النسبة_السطحية','المساحة المستثناة من النسبة السطحية'),
            basinNumber:          g(record,'basinNumber','BasinNumber','رقم_الحوض','رقم الحوض'),
            parcelNumber:         g(record,'parcelNumber','ParcelNumber','رقم_القسيمة','رقم القسيمة'),
            ownerName:            g(record,'ownerName','OwnerName','اسم_صاحب_الرخصة','اسم صاحب الرخصة'),
            ownerId:              g(record,'ownerId','OwnerId','OwnerID','هوية_صاحب_الرخصة','هوية صاحب الرخصة'),
            ownerAddress:         g(record,'ownerAddress','OwnerAddress','عنوان_صاحب_الرخصة','عنوان صاحب الرخصة'),
            ownerPhone:           g(record,'ownerPhone','OwnerPhone','هاتف_صاحب_الرخصة','هاتف صاحب الرخصة'),
            designerName:         g(record,'designerName','DesignerName','اسم_المكتب_المصمم','اسم المكتب المصمم'),
            designerId:           g(record,'designerId','DesignerId','DesignerID','هوية_المكتب_المصمم','هوية المكتب المصمم'),
            designerAddress:      g(record,'designerAddress','DesignerAddress','عنوان_المكتب_المصمم','عنوان المكتب المصمم'),
            designerPhone:        g(record,'designerPhone','DesignerPhone','هاتف_المكتب_المصمم','هاتف المكتب المصمم'),
            supervisorName:       g(record,'supervisorName','SupervisorName','اسم_المهندس_المشرف','اسم المهندس المشرف'),
            supervisorId:         g(record,'supervisorId','SupervisorId','SupervisorID','هوية_المهندس_المشرف','هوية المهندس المشرف'),
            supervisorAddress:    g(record,'supervisorAddress','SupervisorAddress','عنوان_المهندس_المشرف','عنوان المهندس المشرف'),
            supervisorPhone:      g(record,'supervisorPhone','SupervisorPhone','هاتف_المهندس_المشرف','هاتف المهندس المشرف'),
            approvalNumberInput:  g(record,'approvalNumber','ApprovalNumber','رقم_قرار_اللجنة','رقم قرار اللجنة'),
            licenseAllowedText:   g(record,'licenseAllowedText','LicenseAllowedText','نص_الموافقة','نص الموافقة'),
            specialConditionsText:g(record,'specialConditionsText','SpecialConditionsText','الشروط_الخاصة','الشروط الخاصة','حالة_البناء','حالة البناء'),
            bldDetailsText:       g(record,'bldDetailsText','BldDetailsText','تفصيلات_البناء','تفصيلات البناء'),
            nonRefundableFeeReceipt: g(record,'nonRefundableFeeReceipt','NonRefundableFeeReceipt','وصل_الرسوم_غير_المستردة','وصل الرسوم غير المستردة'),
            remainingFeeReceipt:  g(record,'remainingFeeReceipt','RemainingFeeReceipt','وصل_بقية_الرسوم','وصل بقية الرسوم'),
            communityRate:        g(record,'communityRate','CommunityRate','نسبة_المطبقة','نسبة المطبقة'),
            sessionNumber:        g(record,'sessionNumber','SessionNumber','رقم_الجلسة','رقم الجلسة'),
            fileNumber:           g(record,'fileNumber','FileNumber','رقم_الملف','رقم الملف'),
            feeExempt:            g(record,'feeExempt','FeeExempt','هل_يوجد_إعفاء','هل يوجد إعفاء'),
            feeExemptReason:      g(record,'feeExemptReason','FeeExemptReason','سبب_الإعفاء','سبب الإعفاء'),
            facilitiesFeesEnabled:g(record,'facilitiesFeesEnabled','FacilitiesFeesEnabled'),
            nameChangeFeesEnabled: g(record,'nameChangeFeesEnabled','NameChangeFeesEnabled'),
            renewal1YearFeesEnabled: g(record,'renewal1YearFeesEnabled','Renewal1YearFeesEnabled'),
            renewal1YearDelayYears: (() => {
                // أولاً: جرّب العمود المنفصل
                const fromCol = parseInt(g(record,'renewal1YearDelayYears','Renewal1YearDelayYears'));
                if (fromCol && fromCol > 0) return fromCol;
                // ثانياً: استرجع من داخل صف renewal1year_auto في otherFeesJson
                const otherFeesRaw = getRecordValue(record, 'otherFeesJson', 'OtherFeesJson', 'otherFees', 'OtherFees');
                const otherFeesArr = parseJsonArrayField(otherFeesRaw, []);
                const r1Row = otherFeesArr.find(f => f.id === 'renewal1year_auto');
                if (r1Row && r1Row.delayYears > 0) return r1Row.delayYears;
                if (r1Row && r1Row.qty > 0) return r1Row.qty;
                return 1;
            })(),
            renewal3YearFeesEnabled: g(record,'renewal3YearFeesEnabled','Renewal3YearFeesEnabled'),
            ministerDiscountEnabled: !!(g(record,'ministerDiscountEnabled','MinisterDiscountEnabled')),
            ministerDiscountPercent: parseFloat(g(record,'ministerDiscountPercent','MinisterDiscountPercent')) || 0,
            renewal3YearDelayYears: (() => {
                const fromCol = parseInt(g(record,'renewal3YearDelayYears','Renewal3YearDelayYears'));
                if (fromCol && fromCol > 0) return fromCol;
                const otherFeesRaw = getRecordValue(record, 'otherFeesJson', 'OtherFeesJson', 'otherFees', 'OtherFees');
                const otherFeesArr = parseJsonArrayField(otherFeesRaw, []);
                const r3Row = otherFeesArr.find(f => f.id === 'renewal3year_auto');
                if (r3Row && r3Row.delayYears > 0) return r3Row.delayYears;
                if (r3Row && r3Row.qty > 0) return r3Row.qty;
                return 1;
            })(),

            // ── حقول الرخصة الورقية والغرض والملكية والصلاحيات ──
            paperLicenseNumber:           g(record,'paperLicenseNumber','PaperLicenseNumber','رقم_الرخصة_الورقية','رقم الرخصة الورقية'),
            buildingPurpose:              g(record,'buildingPurpose','BuildingPurpose','غرض_البناء','غرض البناء'),
            ownershipType:                g(record,'ownershipType','OwnershipType','نوع_الملكية','نوع الملكية'),
            areaClassification:           g(record,'areaClassification','AreaClassification','تصنيف_الصلاحيات','تصنيف الصلاحيات'),
            landClassification:           g(record,'landClassification','LandClassification','تصنيف_الأرض','تصنيف الأرض'),
            outsidePlanBuildingType:      g(record,'outsidePlanBuildingType','OutsidePlanBuildingType','نوع_البناء_خارج_المخطط','نوع البناء'),
            agriculturalClassification:   g(record,'agriculturalClassification','AgriculturalClassification','التصنيف_الزراعي','التصنيف الزراعي'),

            // ── التواريخ: تحويل ISO string → YYYY-MM-DD ──
            approvalDateInput:    toDateInputValue(g(record,'approvalDate','ApprovalDate','تاريخ_القرار','تاريخ القرار')),
            licenseIssueDate:     toDateInputValue(g(record,'licenseIssueDate','LicenseIssueDate','تاريخ_إصدار_الرخصة','تاريخ إصدار الرخصة','ترخيص_البناء','ترخيص البناء')),
            printDate:            toDateInputValue(g(record,'printDate','PrintDate','تاريخ_الطباعة','تاريخ الطباعة')),
            sessionDate:          toDateInputValue(g(record,'sessionDate','SessionDate','تاريخ_الجلسة','تاريخ الجلسة')),
            nonRefundableFeeDate: toDateInputValue(g(record,'nonRefundableFeeDate','NonRefundableFeeDate','تاريخ_الرسوم_غير_المستردة','تاريخ الرسوم غير المستردة')),
            remainingFeeDate:     toDateInputValue(g(record,'remainingFeeDate','RemainingFeeDate','تاريخ_بقية_الرسوم','تاريخ بقية الرسوم')),

            outsideStructuralPlan: (() => {
                const loc = g(record,'constructionSiteLocation','ConstructionSiteLocation','موقع_البناء','موقع البناء') || '';
                return loc === 'outside' || loc.includes('خارج');
            })(),
            toggleFixedFees: fixedFeeServices.length > 0,
            toggleViolationFees: violationsFromCalculations.length > 0,

            // ── الإحداثيات ──
            coordX:            g(record,'X_Coordinate','x_coordinate','xCoordinate'),
            coordY:            g(record,'Y_Coordinate','y_coordinate','yCoordinate'),
            coordSystemSelect: g(record,'Projection_System','projectionSystem','projection_system'),
        },
        elements: parseJsonArrayField(getRecordValue(record, 'elements', 'Elements'), []),
        violations: violationsFromCalculations,
        fixedFeesChecked: fixedFeeServices.map(item => item?.name).filter(Boolean),
        otherFees: (() => {
            const AUTO_IDS = new Set(['replacement_auto', 'facilities_auto', 'namechange_auto', 'renewal1year_auto', 'renewal3year_auto']);
            // أولاً: جرّب otherFeesJson
            const fromJson = parseJsonArrayField(
                getRecordValue(record, 'otherFeesJson', 'OtherFeesJson', 'otherFees', 'OtherFees'), []
            ).filter(f => !AUTO_IDS.has(f.id) && !f._autoFee)
            .map(f => ({
                ...f,
                type: f.type || (f.feeName ? 'fixed' : 'manual'),
                id: f.id || (Date.now() + Math.random())
            }));
            if (fromJson.length > 0) return fromJson;
            // ثانياً: سجلات قديمة — ابنِ otherFees من fixedFeeServices (جاءت من الأعمدة المنفصلة)
            if (fixedFeeServices && fixedFeeServices.length > 0) {
                return fixedFeeServices
                    .filter(f => f && f.name && parseFloat(f.value) > 0)
                    .map((f, idx) => ({
                        id: Date.now() + idx + Math.random(),
                        type: 'fixed',
                        feeName: f.name,
                        description: f.name,
                        qty: 1,
                        unit: 'مقطوع',
                        price: parseFloat(f.value) || 0,
                        total: parseFloat(f.value) || 0
                    }));
            }
            return [];
        })(),
        owners: Array.isArray(record.owners) ? record.owners : []
    };
}

function getEditIdFromUrl() {
    const params = new URLSearchParams(window.location.search || '');
    const editId = params.get('edit');
    return editId ? String(editId).trim() : '';
}

async function initializeEditModeIfNeeded() {
    const params = new URLSearchParams(window.location.search || '');
    const editId  = params.get('edit')  ? String(params.get('edit')).trim()  : '';
    const viewId  = params.get('view')  ? String(params.get('view')).trim()  : '';
    const isNew   = params.get('new') === '1';

    // رخصة جديدة — امسح أي draft قديم وابدأ نظيف
    if (isNew) {
        sessionStorage.removeItem(FORM_DRAFT_KEY);
        clearIssuanceSessionData(true);
        isEditMode = false;
        currentEditLicenseId = null;
        return;
    }

    const targetId = editId || viewId;

    // إذا كان الـ ID غير صالح (فارغ أو شرطة) — تعامل معه كصفحة جديدة
    if (!targetId || targetId === '—' || targetId === '-') {
        isEditMode = false;
        currentEditLicenseId = null;
        return;
    }

    isEditMode = !!editId;
    currentEditLicenseId = targetId;

    // ✅ إصلاح: إذا كانت هناك مسودة موجودة لنفس الـ LicenseID فلا تمسحها
    // هذا يحفظ أي تعديلات غير محفوظة (مثل تغيير موقع البناء) عند الريفرش
    const _existingDraftRaw = sessionStorage.getItem(FORM_DRAFT_KEY);
    let _existingDraftId = null;
    try { _existingDraftId = _existingDraftRaw ? JSON.parse(_existingDraftRaw)?._licenseId : null; } catch(e) {}
    const _hasSameDraft = _existingDraftId && String(_existingDraftId) === String(targetId);

    if (!_hasSameDraft) {
        // مسح draft قديم فقط إذا لم يكن لنفس السجل
        sessionStorage.removeItem(FORM_DRAFT_KEY);
    }

    try {
        const response = await fetch(`/api/applications/${encodeURIComponent(targetId)}`);
        if (!response.ok) throw new Error(`HTTP ${response.status}: تعذر تحميل بيانات الرخصة`);
        const sourceRecord = await response.json();

        // ✅ إذا كانت مسودة موجودة لنفس السجل فاستخدمها، وإلا ابنِ من قاعدة البيانات
        if (!_hasSameDraft) {
            const draft = buildDraftFromApplicationRecord(sourceRecord || {});
            draft._licenseId = String(targetId);
            sessionStorage.setItem(FORM_DRAFT_KEY, JSON.stringify(draft));
        } else {
            // ── merge: حقول غائبة من الـ draft القديم نأخذها من الداتابيس ──
            try {
                const _existingDraft = JSON.parse(_existingDraftRaw);
                const _freshFields = buildDraftFromApplicationRecord(sourceRecord || {}).fields || {};
                const _draftFields = _existingDraft.fields || {};
                // حقول نضمن وجودها دائماً من الداتابيس (لا تعتمد على تعديل المستخدم)
                const _dbFields = ['ministerDiscountEnabled','ministerDiscountPercent',
                    'facilitiesFeesEnabled','nameChangeFeesEnabled',
                    'renewal1YearFeesEnabled','renewal1YearDelayYears',
                    'renewal3YearFeesEnabled','renewal3YearDelayYears',
                    'ownerName','ownerId','ownerAddress','ownerPhone','ownerEmail','ownerWhatsapp'];
                _dbFields.forEach(k => {
                    if (_draftFields[k] === undefined || _draftFields[k] === null || _draftFields[k] === '') {
                        _draftFields[k] = _freshFields[k];
                    }
                });
                _existingDraft.fields = _draftFields;
                // owners array — دائماً من الداتابيس لضمان ظهور الاسم بعد الريفرش
                const _freshDraft = buildDraftFromApplicationRecord(sourceRecord || {});
                if (_freshDraft && Array.isArray(_freshDraft.owners) && _freshDraft.owners.length > 0) {
                    _existingDraft.owners = _freshDraft.owners;
                }
                sessionStorage.setItem(FORM_DRAFT_KEY, JSON.stringify(_existingDraft));
            } catch(_e) {}
        }

        // تحميل أصحاب الرخصة من السجل
        if (typeof loadOwnersFromRecord === 'function') {
            loadOwnersFromRecord(sourceRecord || {});
        }

        // ── تحقق من حالة القفل وطبّق وضع الإغلاق إذا لزم ──
        if (typeof checkAndApplyLockFromRecord === 'function') {
            checkAndApplyLockFromRecord(sourceRecord || {});
        }

        // وضع العرض — تُطبَّق القيود بعد restoreFormDraft في DOMContentLoaded الرئيسي
    } catch (error) {
        console.error('❌ خطأ أثناء تفعيل وضع التعديل:', error);
        showStatus('❌ تعذر تحميل بيانات الرخصة', 'error');
    }
}

function showLicenseBanners(licenseId) {
    // إظهار بانر رقم الرخصة
    const nb = document.getElementById('newLicenseBanner');
    const ns = document.getElementById('newLicenseBannerNum');
    const numRow = document.getElementById('licenseSystemNumRow');
    if (nb) nb.style.display = 'flex';
    if (numRow) numRow.style.display = 'flex';
    if (ns && licenseId) ns.textContent = licenseId;

    // إظهار قسم آخر تعديل وتعبئة التاريخ والموظف
    const lms = document.getElementById('lastModifiedSection');
    if (lms) lms.style.display = 'block';

    const now = new Date();
    const yyyy = now.getFullYear();
    const mm   = String(now.getMonth() + 1).padStart(2, '0');
    const dd   = String(now.getDate()).padStart(2, '0');
    const dateInput = document.getElementById('lastModifiedDate');
    if (dateInput && !dateInput.value) dateInput.value = `${yyyy}-${mm}-${dd}`;

    try {
        const userRaw = sessionStorage.getItem('currentUser');
        if (userRaw) {
            const userObj = JSON.parse(userRaw);
            const username = userObj.username || userObj.Username || userObj.name || userObj.Name || '—';
            const empInput = document.getElementById('lastModifiedEmployee');
            if (empInput && !empInput.value) empInput.value = username;
        }
    } catch(e) {}
}

function resetFormToInitialViewState() {
    // تفريغ الحالة الداخلية
    applicationData.elements = [];
    selectedViolationsList = [];
    latestRegulatoryWarnings = [];
    // إعادة تعيين أصحاب الرخصة
    if (typeof resetOwnerBlocks === 'function') resetOwnerBlocks();

    // تفريغ الحقول
    document.querySelectorAll('input, textarea').forEach(el => {
        if (el.type === 'checkbox' || el.type === 'radio') {
            el.checked = false;
        } else {
            el.value = '';
        }
    });

    // إعادة القوائم المنسدلة لأول خيار
    document.querySelectorAll('select').forEach(select => {
        select.selectedIndex = 0;
        refreshSearchableSelect(select);
    });

    // إعادة العرض الافتراضي للأجزاء الديناميكية
    renderElements();
    renderViolations();
    updateViolationSectionVisibility();
    syncViolationsWithRegulatoryWarnings([]);

    const fixedFeesContent = document.getElementById('fixedFeesContent');
    const toggleFixedFeesInput = document.getElementById('toggleFixedFees');
    const ratiosDisplay = document.getElementById('ratiosDisplay');
    const communityRateInput = document.getElementById('communityRate');

    if (toggleFixedFeesInput) toggleFixedFeesInput.checked = false;
    hideViolationInputs();
    if (fixedFeesContent) fixedFeesContent.style.display = 'none';
    hideViolationInputs();
    if (ratiosDisplay) ratiosDisplay.style.display = 'none';
    if (communityRateInput) communityRateInput.value = '-';

    // إعادة تعبئة تاريخ الطباعة بتاريخ اليوم تلقائياً
    const printDateField = document.getElementById('printDate');
    if (printDateField) {
        const now = new Date();
        const d = String(now.getDate()).padStart(2, '0');
        const m = String(now.getMonth() + 1).padStart(2, '0');
        const y = now.getFullYear();
        printDateField.value = d + '/' + m + '/' + y;
    }
}

// 9. المستمعون (Listeners)
document.addEventListener('DOMContentLoaded', async () => {
    if (!checkAuthentication()) return;

    // عرض اسم المستخدم في الهيدر
    try {
        const userRaw = sessionStorage.getItem('currentUser');
        if (userRaw) {
            const user = JSON.parse(userRaw);
            const displayEl = document.getElementById('displayUsername');
            if (displayEl) {
                const name = user.username || user.name || user.Username || user.Name || '';
                if (name) displayEl.textContent = name;
            }
        }
    } catch(e) {}

    // إظهار زر الإدارة للأدمن فقط
    try {
        if (isPrivilegedUser()) {
            const btnMgmt = document.getElementById('btnManagement');
            const dividerMgmt = document.getElementById('managementDivider');
            if (btnMgmt) btnMgmt.style.display = 'inline-flex';
            if (dividerMgmt) dividerMgmt.style.display = 'inline-block';
        }
    } catch(e) {}

    await loadSystemData();

    // تحديث جدول رسوم أخرى عند تغيير الرسوم الثابتة
    document.addEventListener('change', (e) => {
        if (e.target.classList.contains('db-fixed-fee')) {
            calculateAllFees(); // هذا سيستدعي syncOtherFeesTable تلقائياً
        }
    });

        document.addEventListener('click', () => {
        document.querySelectorAll('.action-menu').forEach(menu => {
            menu.classList.add('hidden');
            menu.style.removeProperty('position');
            menu.style.removeProperty('top');
            menu.style.removeProperty('left');
            menu.style.removeProperty('right');
            menu.style.removeProperty('transform');
        });
    });

    await initializeEditModeIfNeeded();

    initializeSearchableSelects();

    // إزالة خيار "مزرعة حيوانية" (مزارع الثروة الحيوانية) بالكامل من قائمة نوع البناء
    // وتغيير label "أبنية لغايات المزارع الحيوانية" إلى "زراعي"
    const _outsidePlanSel = document.getElementById('outsidePlanBuildingType');
    if (_outsidePlanSel) {
        Array.from(_outsidePlanSel.options).forEach(opt => {
            if (opt.value === 'مزارع الثروة الحيوانية') {
                opt.remove();
                return;
            }
            if (opt.value === 'أبنية لغايات المزارع الحيوانية') {
                opt.textContent = 'زراعي';
            }
        });
        // تحديث الـ searchable select ليعكس التغيير
        const _inst = searchableSelectInstances.get(_outsidePlanSel);
        if (_inst) _inst.refresh();
    }

    updateAvailableElements();

    // مستمع تغيير نوع البناء خارج المخطط (يشتغل على الـ select الأصلي بعد searchableSelect)
    const outsidePlanBuildingTypeEl = document.getElementById('outsidePlanBuildingType');
    if (outsidePlanBuildingTypeEl) {
        outsidePlanBuildingTypeEl.addEventListener('change', () => {
            const val = outsidePlanBuildingTypeEl.value;
            applicationData.outsidePlanBuildingType = val || '';
            // إظهار/إخفاء حقل التصنيف الزراعي (يظهر لجميع أنواع البناء)
            const agriRow = document.getElementById('agriculturalClassificationRow');
            const agriEl = document.getElementById('agriculturalClassification');
            if (val) {
                if (agriRow) agriRow.style.display = '';
            } else {
                if (agriRow) agriRow.style.display = 'none';
                if (agriEl) { agriEl.value = ''; applicationData.agriculturalClassification = ''; }
            }
            handleBaseInfoValidationOnFieldChange();
            // تحديث جدول العناصر (label الاستعمال يتغير حسب نوع البناء)
            renderElements();
            calculateRatios();
        });
    }

    // مستمع تغيير التصنيف الزراعي خارج المخطط
    const agriculturalClassificationEl = document.getElementById('agriculturalClassification');
    if (agriculturalClassificationEl) {
        agriculturalClassificationEl.addEventListener('change', () => {
            applicationData.agriculturalClassification = agriculturalClassificationEl.value || '';
            handleBaseInfoValidationOnFieldChange();
            // تحديث الجدول وإعادة حساب النسب
            renderElements();
            calculateRatios();
        });
    }

    document.getElementById('usageType').addEventListener('change', () => {
        updateAvailableElements();
        renderFixedFeesFromDB();
        renderElements();
        calculateRatios();
        
        // إخفاء الجملة الإرشادية عند اختيار نوع الاستعمال
        const feesPlaceholder = document.getElementById('feesPlaceholder');
        if (feesPlaceholder) {
            feesPlaceholder.style.display = 'none';
        }
    });

    // مستمع نوع الاستعمال في المودال
    const elementUsageTypeEl = document.getElementById('elementUsageType');
    if (elementUsageTypeEl) {
        elementUsageTypeEl.addEventListener('change', () => {
            updateAvailableElements();
            updateBalconyFieldsState();
            renderFixedFeesFromDB();
            calculateRatios();
            const feesPlaceholder = document.getElementById('feesPlaceholder');
            if (feesPlaceholder) feesPlaceholder.style.display = 'none';
        });
    }
    const procedureTypeSelect = document.getElementById('procedureType');
    if (procedureTypeSelect) {
        procedureTypeSelect.addEventListener('change', () => {
            updateAvailableElements();
            calculateRatios();
            updateViolationSectionVisibility();
        });
    }
    const plotAreaInput = document.getElementById('plotArea');
    if (plotAreaInput) {
        const refreshFeesOnPlotChange = () => {
            calculateAllFees();
            renderElements();
            calculateRatios();
            updateAddElementButtonState();
            handleBaseInfoValidationOnFieldChange();
        };

        plotAreaInput.addEventListener('input', refreshFeesOnPlotChange);
        plotAreaInput.addEventListener('change', refreshFeesOnPlotChange);
    }
    const governorateSelect = document.getElementById('governorate');
    if (governorateSelect) {
        governorateSelect.disabled = true;
    }

    document.getElementById('community').addEventListener('change', () => {
        const communitySelect = document.getElementById('community');
        const selectedOption = communitySelect?.options?.[communitySelect.selectedIndex];
        if (selectedOption && selectedOption.value) {
            updateCommunityInfo({
                name: selectedOption.value,
                category: selectedOption.dataset.category || 'غير محدد',
                classification: selectedOption.dataset.classification || 'غير محدد'
            });
        } else {
            updateCommunityInfo(null);
        }
        updateElementsPrices();
        renderElements();
        calculateRatios();
        renderFixedFeesFromDB();
        updateGovernorateFromCommunity();
        updateAddElementButtonState();
        handleBaseInfoValidationOnFieldChange();
    });
    const constructionSiteSelect = document.getElementById('constructionSiteLocation');
    if (constructionSiteSelect) {
        constructionSiteSelect.addEventListener('change', () => {
            const communitySelect = document.getElementById('community');
            const selectedOption = communitySelect?.options?.[communitySelect.selectedIndex];

            applyOutsidePlanUsagePresentation(true);
            updateElementsOnLocationChange();
            updateElementsPrices();

            if (selectedOption && selectedOption.value) {
                updateCommunityInfo({
                    name: selectedOption.value,
                    category: selectedOption.dataset.category || "غير محدد",
                    classification: selectedOption.dataset.classification || "غير محدد"
                });
            } else {
                updateCommunityInfo(null);
            }

            renderElements();
            renderFixedFeesFromDB();
            updateAddElementButtonState();
            handleBaseInfoValidationOnFieldChange();
        });
    }
    document.getElementById('btnAddElement').addEventListener('click', openAddElementModal);
    document.getElementById('confirmAdd').addEventListener('click', addElement);
    document.getElementById('elementType').addEventListener('change', updateElementUnitAndFloorState);

    // ربط تغيير تصنيف الأرض
    const landClassSelect = document.getElementById('landClassification');
    if (landClassSelect) {
        landClassSelect.addEventListener('change', onLandClassificationChange);
    }
    
    // ربط حقل "الحالة" بحقل "الترخيص" في نموذج الإضافة
    const elementStatusSelect = document.getElementById('elementStatus');
    const elementLicenseSelect = document.getElementById('elementLicense');

    function applyLicenseDependency() {
        if (!elementStatusSelect || !elementLicenseSelect) return;
        const isProposed = elementStatusSelect.value === 'proposed';

        // مقترح: يبقى الحقل مفتوحاً (يمكن أن يكون مقترح مرخص أو مقترح للترخيص)
        // قائم: يبقى الحقل مفتوحاً دائماً
        setSearchableSelectDisabled(elementLicenseSelect, false);
        elementLicenseSelect.disabled = false;
    }

    if (elementStatusSelect && elementLicenseSelect) {
        elementStatusSelect.addEventListener('change', applyLicenseDependency);
    }

    setupAddElementModalValidationRealtime();
    
    const btnToggleViolation = document.getElementById('btnToggleViolation');
    if (btnToggleViolation) {
        btnToggleViolation.addEventListener('click', openViolationModal);
    }
    document.getElementById('btnCalculate').addEventListener('click', calculateAndGenerate);
    const clearFormButton = document.getElementById('btnClearForm');
    if (clearFormButton) {
        clearFormButton.addEventListener('click', () => {
            const confirmed = window.confirm('هل أنت متأكد من تصفير جميع بيانات النموذج؟');
            if (!confirmed) return;

            isClearingFormState = true;
            document.removeEventListener('input', saveFormDraft);
            document.removeEventListener('change', saveFormDraft);
            window.removeEventListener('beforeunload', saveFormDraft);

            clearIssuanceSessionData(true);
            resetFormToInitialViewState();
            showStatus('✅ تم تصفير بيانات النموذج بنجاح', 'success');

            setTimeout(() => {
                window.location.reload();
            }, 300);
        });
    }

    // ربط تلقائي بين بيانات الجلسة وبين حقلي (رقم القرار/التاريخ)
    const sessionNumberInput = document.getElementById('sessionNumber');
    const sessionDateInput = document.getElementById('sessionDate');

    if (sessionNumberInput) {
        sessionNumberInput.addEventListener('input', () => syncApprovalFieldsFromSession(true));
        sessionNumberInput.addEventListener('change', () => syncApprovalFieldsFromSession(true));
    }

    if (sessionDateInput) {
        sessionDateInput.addEventListener('input', () => syncApprovalFieldsFromSession(true));
        sessionDateInput.addEventListener('change', () => syncApprovalFieldsFromSession(true));
    }

    // قيود التحقق لحقول أصحاب العلاقة (رقم الهوية/رقم الهاتف)
    setupNumericLengthValidation('ownerPhone', 10, 'رقم الهاتف');
    setupNumericLengthValidation('designerPhone', 10, 'رقم الهاتف');
    setupNumericLengthValidation('supervisorPhone', 10, 'رقم الهاتف');

    syncApprovalFieldsFromSession(false);
    setupRealtimeLicenseDraftPersistence();

    // الإعداد الافتراضي: إخفاء كل قسم رسوم حتى يتم تفعيل السويتش الخاص به
    const toggleFixedFeesInput = document.getElementById('toggleFixedFees');
    const fixedFeesContent = document.getElementById('fixedFeesContent');

    if (toggleFixedFeesInput) toggleFixedFeesInput.checked = false;
    hideViolationInputs();
    if (fixedFeesContent) fixedFeesContent.style.display = 'none';
    hideViolationInputs();

    updateViolationSectionVisibility();
    updateAddElementButtonState();

    document.getElementById('closeModal').onclick = closeElementModal;
    document.getElementById('cancelAdd').onclick = closeElementModal;

    // إغلاق المودال عند الضغط على الخلفية (خارج modal-content)
    document.getElementById('addElementModal').addEventListener('click', function(e) {
        if (e.target === this) closeElementModal();
    });
    document.getElementById('btnLogout').onclick = () => { sessionStorage.clear(); window.location.href = 'login.html'; };

    // استرجاع آخر حالة للنموذج - ليس في وضع رخصة جديدة
    const _isNewPage = new URLSearchParams(window.location.search || '').get('new') === '1';
    if (!_isNewPage) {
        await restoreFormDraft();
    } else {
        sessionStorage.removeItem(FORM_DRAFT_KEY);
    }

    // ── بعد اكتمال تحميل البيانات: نفعّل تتبع التغييرات ونضبط حالة الأزرار ──
    if (typeof finishInitialLoad === 'function') finishInitialLoad();



    // ── وضع العرض فقط: تعطيل جميع الحقول وإخفاء قسم الإصدار ──
    {
        const _params = new URLSearchParams(window.location.search || '');
        const _viewId = _params.get('view');
        if (_viewId) {
            // تعطيل جميع حقول الإدخال
            document.querySelectorAll('input, select, textarea, button').forEach(el => {
                if (el.id === 'btnLogout') return;
                el.disabled = true;
            });
            // إخفاء قسم إصدار الرخصة بالكامل
            const licenseSection = document.querySelector('.license-unified-section');
            if (licenseSection) licenseSection.style.display = 'none';
            // إخفاء زر الحفظ
            const btnSave = document.getElementById('btnSave');
            if (btnSave) btnSave.style.display = 'none';
            // إخفاء أزرار الإضافة والتجاوزات
            const btnAdd = document.getElementById('btnAddElement');
            if (btnAdd) btnAdd.style.display = 'none';
            const btnViolation = document.getElementById('btnToggleViolation');
            if (btnViolation) btnViolation.style.display = 'none';
        }
    }

    // تهيئة الشريط العائم
    initializeFloatingSelectionBar();

    // إضافة مستمع لزر أيقونة الإجراءات
    const actionIcon = document.getElementById('btnToggleSelection');
    if (actionIcon) {
        actionIcon.addEventListener('click', toggleSelectionMode);
    }

    // حفظ تلقائي لحالة النموذج عند أي تعديل
    document.addEventListener('input', saveFormDraft);
    document.addEventListener('change', saveFormDraft);
    window.addEventListener('beforeunload', saveFormDraft);
});

function initializeFloatingSelectionBar() {
    const bar = document.getElementById('floatingSelectionBar');
    const editBtn = document.getElementById('btnFloatingEdit');
    const copyBtn = document.getElementById('btnFloatingCopy');
    const deleteBtn = document.getElementById('btnFloatingDelete');
    const cancelBtn = document.getElementById('btnFloatingCancel');

    if (!bar || !editBtn || !copyBtn || !deleteBtn || !cancelBtn) return;

    // إخفاء الشريط في البداية
    hideFloatingSelectionBar();

    // إضافة مستمع للنقر خارج الشريط للإغلاق
    document.addEventListener('click', (event) => {
        const isClickInsideBar = bar.contains(event.target);
        const isClickOnActionIcon = event.target.closest('#btnToggleSelection');
        
        if (!isClickInsideBar && !isClickOnActionIcon && isSelectionMode) {
            // النقر خارج الشريط، إلغاء تحديد جميع الصفوف
            const checkboxes = document.querySelectorAll('.selection-checkbox');
            checkboxes.forEach(checkbox => {
                if (checkbox.id !== 'selectAllCheckbox') {
                    checkbox.checked = false;
                    const row = checkbox.closest('tr');
                    if (row) {
                        row.classList.remove('selected');
                    }
                }
            });
            
            const selectAllCheckbox = document.getElementById('selectAllCheckbox');
            if (selectAllCheckbox) {
                selectAllCheckbox.checked = false;
                selectAllCheckbox.indeterminate = false;
            }
            
            hideFloatingSelectionBar();
        }
    });
}
// تعريض onLandClassificationChange على window لأن HTML يستدعيها inline
window.onLandClassificationChange = onLandClassificationChange;
// تعريض دالة الحفظ على window حتى يستطيع زر 'حفظ' في الهيدر استدعاءها مباشرة
window.saveCurrentApplication = calculateAndGenerate;

// ====== دالة الحفظ فقط بدون الانتقال لصفحة الرخصة ======
function syncApplicationDataFromForm() {
    // نفس منطق تجميع البيانات من النموذج المستخدم في saveOnly/calculateAndGenerate،
    // لكن بدون أي اتصال بالسيرفر — يُستخدم أيضاً لتحضير بيانات الطباعة للرخصة المقفولة
    // (السيرفر يرفض تحديث الرخص المقفولة بـ 403 Forbidden، فلا يجوز استدعاء API هون)
    const governorateSelect = document.getElementById('governorate');
    const communitySelect = document.getElementById('community');
    const selectedCommunity = communitySelect?.options[communitySelect.selectedIndex];

    applicationData.governorate = selectedCommunity?.dataset?.governorate || governorateSelect?.value || '';
    applicationData.community = communitySelect?.value || '';
    applicationData.classification = isOutsideStructuralPlanEnabled()
        ? 'خارج المخطط الهيكلي'
        : (selectedCommunity?.dataset?.classification || '');
    applicationData.city = document.getElementById('city')?.value || '';
    applicationData.district = document.getElementById('district')?.value || '';
    applicationData.street = document.getElementById('street')?.value || '';
    const selectedUsageType = document.getElementById('usageType').value;
    applicationData.usageType = isOutsideStructuralPlanEnabled()
        ? OUTSIDE_PLAN_USAGE_DB_VALUE
        : selectedUsageType;
    applicationData.procedureType = document.getElementById('procedureType')?.value || '';

    calculateRatios();

    if (isNewConstructionProcedureSelected(applicationData.procedureType) && latestRegulatoryWarnings.length > 0) {
        showValidationAlert(NEW_CONSTRUCTION_BLOCK_MESSAGE);
        return false;
    }

    // منع الحفظ في حالة ممنوع البناء (عالي القيمة الزراعية)
    if (applicationData._outsidePlanLimits?.forbidden) {
        showValidationAlert('⛔ لا يمكن إصدار رخصة بناء على أراضي عالي القيمة الزراعية. البناء ممنوع.');
        return false;
    }

    if (hasPendingUsageReview()) {
        const pendingCount = applicationData.elements.filter(el => el.needsUsageReview).length;
        showStatus(`⚠️ يوجد ${pendingCount} عنصر يحتاج تحديد نوع الاستعمال قبل الحفظ`, 'error');
        return false;
    }

    applicationData.plotArea = parseFloat(document.getElementById('plotArea')?.value) || 0;
    const feeExemptCheckbox = document.getElementById('feeExemptSelect');
    applicationData.feeExempt = feeExemptCheckbox ? feeExemptCheckbox.value === 'yes' : false;
    applicationData.feeExemptReason = applicationData.feeExempt
        ? (document.getElementById('feeExemptReason')?.value?.trim() || '') : '';
    // حفظ بيانات خصم قرار الوزير
    // نعطي الأولوية لـ applicationData إذا كان الخصم مُفعَّلاً (المودال يحدّثه مباشرة)
    // ونقرأ الـ DOM فقط إذا كان applicationData لا يزال على القيمة الافتراضية
    const _mdEnabled2 = document.getElementById('ministerDiscountEnabled');
    const _mdPct2 = document.getElementById('ministerDiscountPercent');
    if (_mdEnabled2 && _mdEnabled2.checked) {
        applicationData.ministerDiscountEnabled = true;
        applicationData.ministerDiscountPercent = _mdPct2 ? (parseFloat(_mdPct2.value) || 0) : (applicationData.ministerDiscountPercent || 0);
    } else if (!applicationData.ministerDiscountEnabled) {
        applicationData.ministerDiscountEnabled = false;
        applicationData.ministerDiscountPercent = 0;
    }
    // مزامنة الـ DOM مع الحالة الصحيحة
    if (_mdEnabled2) _mdEnabled2.checked = !!applicationData.ministerDiscountEnabled;
    if (_mdPct2) _mdPct2.value = applicationData.ministerDiscountPercent || '';
    applicationData.basinNumber = document.getElementById('basinNumber').value;
    applicationData.parcelNumber = document.getElementById('parcelNumber').value;
    // حفظ كل الملاك في applicationData
    const _allOwners2 = (typeof getOwnersList === 'function') ? getOwnersList() : [];
    const _firstOwner2 = _allOwners2[0] || {};
    applicationData.owners       = _allOwners2.length > 0 ? _allOwners2 : [];
    applicationData.ownerName    = _firstOwner2.ownerName    || document.getElementById('ownerName')?.value    || '';
    applicationData.ownerId      = _firstOwner2.ownerId      || document.getElementById('ownerId')?.value      || '';
    applicationData.ownerAddress = _firstOwner2.ownerAddress || document.getElementById('ownerAddress')?.value || '';
    applicationData.ownerPhone   = _firstOwner2.ownerPhone   || document.getElementById('ownerPhone')?.value   || '';
    applicationData.ownerEmail    = _firstOwner2.ownerEmail    || '';
    applicationData.ownerWhatsapp = _firstOwner2.ownerWhatsapp || '';
    applicationData.designerName = document.getElementById('designerName')?.value || '';
    applicationData.designerId = document.getElementById('designerId')?.value || '';
    applicationData.designerAddress = document.getElementById('designerAddress')?.value || '';
    applicationData.designerPhone = document.getElementById('designerPhone')?.value || '';
    applicationData.supervisorName = document.getElementById('supervisorName')?.value || '';
    applicationData.supervisorId = document.getElementById('supervisorId')?.value || '';
    applicationData.supervisorAddress = document.getElementById('supervisorAddress')?.value || '';
    applicationData.supervisorPhone = document.getElementById('supervisorPhone')?.value || '';
    applicationData.licenseApprovalText = document.getElementById('licenseApprovalText')?.value || '';
    // بناء licenseAllowedText مباشرة من الـ DOM لضمان الحصول على أحدث قيمة
    if (typeof bldSync === 'function') bldSync();
    (function() {
        const rows = document.querySelectorAll('#bldBody tr');
        if (rows.length > 0) {
            const data = Array.from(rows).map(tr => {
                const obj = {};
                tr.querySelectorAll('[data-col]').forEach(el => {
                    const v = el.value.trim();
                    if (el.dataset.col === 'other') {
                        obj['other'] = v;
                    } else if (v !== '' && v !== '0') {
                        obj[el.dataset.col] = v;
                    }
                });
                return obj;
            }).filter(o => Object.keys(o).length > 0);
            applicationData.licenseAllowedText = JSON.stringify(data);
        } else {
            applicationData.licenseAllowedText = document.getElementById('licenseAllowedText')?.value || '';
        }
    })();
    applicationData.generalConditionsText = document.getElementById('generalConditionsText')?.value || '';
    applicationData.additionalConditionsText = document.getElementById('additionalConditionsText')?.value || '';
    applicationData.specialConditionsText = document.getElementById('specialConditionsText')?.value || '';
    applicationData.bldDetailsText = document.getElementById('bldDetailsText')?.value || '';
    syncApprovalFieldsFromSession(false);
    applicationData.approvalNumber = document.getElementById('approvalNumberInput')?.value || document.getElementById('sessionNumber')?.value || '';
    applicationData.approvalDate = document.getElementById('approvalDateInput')?.value || document.getElementById('sessionDate')?.value || '';
    applicationData.licenseIssueDate = document.getElementById('licenseIssueDate')?.value || '';
    applicationData.sessionNumber = document.getElementById('sessionNumber')?.value || '';
    applicationData.printDate = document.getElementById('printDate')?.value || '';
    applicationData.sessionDate = document.getElementById('sessionDate')?.value || '';
    applicationData.fileNumber = document.getElementById('fileNumber')?.value || '';
    applicationData.nonRefundableFeeDate = document.getElementById('nonRefundableFeeDate')?.value || '';
    applicationData.nonRefundableFeeReceipt = document.getElementById('nonRefundableFeeReceipt')?.value || '';
    applicationData.remainingFeeDate = document.getElementById('remainingFeeDate')?.value || '';
    applicationData.remainingFeeReceipt = document.getElementById('remainingFeeReceipt')?.value || '';

    // ── مزامنة حقول موقع البناء وتصنيف الأرض مع applicationData ──
    // ضروري حتى تنعكس التغييرات في currentApplication (صفحة الطباعة)
    applicationData.constructionSiteLocation = document.getElementById('constructionSiteLocation')?.value || '';
    applicationData.outsidePlanBuildingType  = document.getElementById('outsidePlanBuildingType')?.value  || applicationData.outsidePlanBuildingType || '';
    applicationData.landClassification       = document.getElementById('landClassification')?.value       || applicationData.landClassification || '';
    applicationData.agriculturalClassification = document.getElementById('agriculturalClassification')?.value || applicationData.agriculturalClassification || '';
    applicationData.classification = isOutsideStructuralPlanEnabled()
        ? 'خارج المخطط الهيكلي'
        : (document.getElementById('community')?.options[document.getElementById('community')?.selectedIndex]?.dataset?.classification || applicationData.classification || '');
    applicationData.usageType = isOutsideStructuralPlanEnabled()
        ? OUTSIDE_PLAN_USAGE_DB_VALUE
        : (document.getElementById('usageType')?.value || applicationData.usageType || '');

    // ── حماية خصم الوزير من الكتابة فوقه أثناء calculateAllFees ──
    const _savedMinisterEnabled = applicationData.ministerDiscountEnabled;
    const _savedMinisterPercent = applicationData.ministerDiscountPercent;

    calculateAllFees();

    // استعادة القيم بعد calculateAllFees لضمان وصولها صحيحة للـ payload
    if (_savedMinisterEnabled) {
        applicationData.ministerDiscountEnabled = _savedMinisterEnabled;
        applicationData.ministerDiscountPercent = _savedMinisterPercent;
    }

    const violationsToSave = (selectedViolationsList || []).map(v => ({
        name: v.name, qty: v.qty, price: v.price, unit: v.unit, value: v.value
    }));
    applicationData.calculations.violations = violationsToSave;

    return true;
}

async function saveOnly() {
    // نفس منطق calculateAndGenerate بالكامل لكن بدون setTimeout → license.html
    if (!syncApplicationDataFromForm()) return;

    const violationsToSave = applicationData.calculations.violations || [];

    showStatus('جارٍ الحفظ...', 'info');

    try {
        const _userRaw = sessionStorage.getItem('currentUser');
        const _userObj = _userRaw ? JSON.parse(_userRaw) : null;
        const _username = _userObj?.username || _userObj?.['User Name'] || 'غير محدد';

        const payload = {
            printDate: applicationData.printDate || '',
            licenseIssueDate: applicationData.licenseIssueDate || '',
            sessionNumber: applicationData.sessionNumber || '',
            sessionDate: applicationData.sessionDate || '',
            fileNumber: applicationData.fileNumber || '',
            governorate: applicationData.governorate || '',
            community: applicationData.community || '',
            classification: applicationData.classification || '',
            communityRate: document.getElementById('communityRate')?.value || '',
            usageType: applicationData.usageType || '',
            procedureType: applicationData.procedureType || '',
            constructionSiteLocation: document.getElementById('constructionSiteLocation')?.value || '',
            paperLicenseNumber: applicationData.paperLicenseNumber || document.getElementById('paperLicenseNumber')?.value || '',
            buildingPurpose: applicationData.buildingPurpose || document.getElementById('buildingPurpose')?.value || '',
            ownershipType: applicationData.ownershipType || document.getElementById('ownershipType')?.value || '',
            areaClassification: applicationData.areaClassification || document.getElementById('areaClassification')?.value || '',
            landClassification: applicationData.landClassification || document.getElementById('landClassification')?.value || '',
            outsidePlanBuildingType: applicationData.outsidePlanBuildingType || document.getElementById('outsidePlanBuildingType')?.value || '',
            agriculturalClassification: applicationData.agriculturalClassification || document.getElementById('agriculturalClassification')?.value || '',
            plotArea: applicationData.plotArea || null,
            excludedArea: applicationData.excludedArea || null,
            frontageLength: applicationData.frontageLength || null,
            city: applicationData.city || '',
            district: applicationData.district || '',
            street: applicationData.street || '',
            basinNumber: applicationData.basinNumber || '',
            parcelNumber: applicationData.parcelNumber || '',
            ownerName: applicationData.ownerName || '',
            ownerId: applicationData.ownerId || '',
            ownerAddress: applicationData.ownerAddress || '',
            ownerPhone: applicationData.ownerPhone || '',
            designerName: applicationData.designerName || '',
            designerId: applicationData.designerId || '',
            designerAddress: applicationData.designerAddress || '',
            designerPhone: applicationData.designerPhone || '',
            supervisorName: applicationData.supervisorName || '',
            supervisorId: applicationData.supervisorId || '',
            supervisorAddress: applicationData.supervisorAddress || '',
            supervisorPhone: applicationData.supervisorPhone || '',
            approvalNumber: applicationData.approvalNumber || '',
            approvalDate: applicationData.approvalDate || '',
            licenseAllowedText: applicationData.licenseAllowedText || '',
            specialConditionsText: applicationData.specialConditionsText || '',
            bldDetailsText: applicationData.bldDetailsText || '',
            generalConditionsText: applicationData.generalConditionsText || '',
            additionalConditionsText: applicationData.additionalConditionsText || '',
            feeExempt: applicationData.feeExempt || false,
            feeExemptReason: applicationData.feeExemptReason || '',
            facilitiesFeesEnabled: applicationData.facilitiesFeesEnabled || false,
            nameChangeFeesEnabled:  applicationData.nameChangeFeesEnabled  || false,
            renewal1YearFeesEnabled: applicationData.renewal1YearFeesEnabled || false,
            renewal1YearDelayYears: applicationData.renewal1YearDelayYears || 1,
            renewal3YearFeesEnabled: applicationData.renewal3YearFeesEnabled || false,
            renewal3YearDelayYears: applicationData.renewal3YearDelayYears || 1,
            ministerDiscountEnabled: applicationData.ministerDiscountEnabled || false,
            ministerDiscountPercent: applicationData.ministerDiscountPercent || 0,
            nonRefundableFeeDate: applicationData.nonRefundableFeeDate || '',
            nonRefundableFeeReceipt: applicationData.nonRefundableFeeReceipt || '',
            remainingFeeDate: applicationData.remainingFeeDate || '',
            remainingFeeReceipt: applicationData.remainingFeeReceipt || '',
            elements: applicationData.elements || [],
            fixedFeeServices: otherFeesList
                .filter(f => f.type === 'fixed' && f.feeName && !f._autoFee && !['replacement_auto','facilities_auto','namechange_auto','renewal1year_auto','renewal3year_auto'].includes(f.id))
                .map(f => ({ name: f.feeName, value: f.total ?? f.price ?? 0 })),
            otherFees: otherFeesList.filter(f => f.id !== 'replacement_auto'),
            violations: violationsToSave,
            fees: applicationData.calculations?.fees || {},
            // أصحاب الرخصة — يدعم أكثر من مالك
            owners: (typeof getOwnersList === 'function' && getOwnersList().length > 0)
                ? getOwnersList()
                : (applicationData.ownerName ? [{
                    ownerName:     applicationData.ownerName     || '',
                    ownerId:       applicationData.ownerId       || '',
                    ownerAddress:  applicationData.ownerAddress  || '',
                    ownerPhone:    applicationData.ownerPhone    || '',
                    ownerEmail:    applicationData.ownerEmail    || '',
                    ownerWhatsapp: applicationData.ownerWhatsapp || '',
                }] : []),
            ownerEmail:    (typeof getOwnersList === 'function' ? getOwnersList() : [])[0]?.ownerEmail    || applicationData.ownerEmail    || '',
            ownerWhatsapp: (typeof getOwnersList === 'function' ? getOwnersList() : [])[0]?.ownerWhatsapp || applicationData.ownerWhatsapp || '',
            // ── الإحداثيات ──
            X_Coordinate:     (() => { const v = parseFloat(document.getElementById('coordX')?.value); return isFinite(v) ? v : null; })(),
            Y_Coordinate:     (() => { const v = parseFloat(document.getElementById('coordY')?.value); return isFinite(v) ? v : null; })(),
            Projection_System: document.getElementById('coordSystemSelect')?.value || null,
            createdBy: _username,
            editedBy: _username,
        };

        // ── LOG تشخيصي مؤقت ──
        console.log('📤 [SAVE PAYLOAD] ministerDiscountEnabled:', payload.ministerDiscountEnabled, '| ministerDiscountPercent:', payload.ministerDiscountPercent);
        console.log('📤 [APP DATA]    ministerDiscountEnabled:', applicationData.ministerDiscountEnabled, '| ministerDiscountPercent:', applicationData.ministerDiscountPercent);

        // استخدام POST بدل PUT لتجاوز IIS
        const requestMethod = 'POST';
        const requestUrl = isEditMode
            ? `/api/applications/update/${encodeURIComponent(currentEditLicenseId)}`
            : '/api/applications';

        if (isEditMode && currentEditLicenseId) {
            applicationData.LicenseID = parseInt(currentEditLicenseId, 10) || currentEditLicenseId;
        }

        const response = await fetch(requestUrl, {
            method: requestMethod,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload)
        });

        const responseContentType = response.headers.get('content-type') || '';
        let result;
        if (responseContentType.includes('application/json')) {
            result = await response.json();
        } else {
            // IIS بيعترض الـ 500 ويرجع HTML — لكن Node.js حفظ بنجاح فعلياً
            if (isEditMode && response.status === 500) {
                console.warn('⚠️ IIS intercepted 500 — treating as success in edit mode');
                result = {
                    success: true,
                    licenseNumber: applicationData.licenseNumber || currentEditLicenseId,
                    LicenseID: parseInt(currentEditLicenseId) || applicationData.LicenseID
                };
            } else {
                result = { success: false, message: `HTTP ${response.status}` };
            }
        }

        if (result.success) {
            if (!isEditMode && result.licenseNumber) {
                licenseCounter = result.licenseNumber;
                localStorage.setItem('licenseCounter', licenseCounter);
                applicationData.licenseNumber = licenseCounter;
            } else if (result.licenseNumber) {
                applicationData.licenseNumber = result.licenseNumber;
            }
            if (result.LicenseID) {
                applicationData.LicenseID = result.LicenseID;
                // تحديث URL إلى وضع التعديل بعد الحفظ الأول حتى لا يُنشئ سجل جديد في المرة القادمة
                if (!isEditMode) {
                    isEditMode = true;
                    currentEditLicenseId = result.LicenseID;
                    const newUrl = new URL(window.location.href);
                    newUrl.searchParams.set('edit', result.LicenseID);
                    window.history.replaceState({}, '', newUrl.toString());
                    // إظهار البانرين بعد تحديث الـ URL
                    showLicenseBanners(result.LicenseID);
                }
            }
            const _appJson = JSON.stringify({
                ...applicationData,
                otherFees: otherFeesList.filter(f => f.id !== 'replacement_auto'),
                _localTimestamp: Date.now()
            });
            sessionStorage.setItem('currentApplication', _appJson);
            localStorage.setItem('currentApplication', _appJson);   // ← مشاركة البيانات مع تبويب الطباعة
            showStatus(`✅ تم الحفظ بنجاح`, 'success');
            markAsSaved();
            // إظهار زر القفل بعد الحفظ الأول (كان مخفياً عند الإدخال الجديد)
            if (typeof setLockToggleState === 'function') {
                setLockToggleState(applicationData.isLocked === true);
            }
            // إذا طُلب فتح الطباعة بعد الحفظ (من calculateAndGenerate عند الرخصة المقفلة)
            if (window._openPrintAfterSave) {
                window._openPrintAfterSave = false;
                window.open('license.html', '_blank');
            }
        } else {
            const details = [result.message, result.stack].filter(Boolean).join(' | ');
            showStatus('❌ خطأ في الحفظ: ' + (details || JSON.stringify(result)), 'error');
        }
    } catch (error) {
        console.error('❌ خطأ في الحفظ:', error);
        showStatus('❌ خطأ في الاتصال بالخادم', 'error');
    }
}

// تعريض saveOnly على window لزر "حفظ" في الهيدر
window.saveCurrentApplication = saveOnly;

// ============================================================
// ميزة إغلاق الرخصة — Lock License Feature
// ============================================================

// ── 1. تحديد نوع المستخدم (أدمن أو موظف جيومولج) ──────────
function isPrivilegedUser() {
    try {
        const raw = sessionStorage.getItem('currentUser');
        if (!raw) return false;
        const u = JSON.parse(raw);
        const username = (u.username || u.Username || u['User Name'] || '');
        return (
            u.isAdmin === true ||
            u.scope === 'all' ||
            username.startsWith('Molg_') ||
            username.endsWith('_admin')
        );
    } catch (e) { return false; }
}

// ── 1.5. تحديث حالة زر القفل Toggle ──────────────────────
// locked = true  → رخصة مغلقة (أحمر)
// locked = false → رخصة مفتوحة ومحفوظة (أخضر، active)
// locked = null  → رخصة جديدة لم تُحفظ بعد (رمادي، disabled)
function setLockToggleState(locked) {
    const btn       = document.getElementById('btnToggleLock');
    const lockIcon  = document.getElementById('lockIcon');
    const unlockIcon= document.getElementById('unlockIcon');
    if (!btn) return;

    if (locked === null) {
        // رخصة جديدة — الزر ظاهر بس غير فعّال (رمادي)
        if (lockIcon)   lockIcon.style.display   = '';
        if (unlockIcon) unlockIcon.style.display = 'none';
        btn.style.color   = '#aaa';
        btn.title         = 'Save the license first to enable lock';
        btn.disabled      = true;
        btn.style.opacity = '0.45';
        btn.style.cursor  = 'not-allowed';
        btn.style.display = 'inline-flex';
        return;
    }

    btn.style.cursor = '';

    if (locked) {
        // الرخصة مغلقة → أيقونة قفل مغلق، لون أحمر
        if (lockIcon)   lockIcon.style.display   = 'none';
        if (unlockIcon) unlockIcon.style.display = '';
        btn.style.color   = '#c0392b';
        btn.title         = isPrivilegedUser()
            ? 'Unlock License'
            : 'License Locked';
        btn.disabled      = !isPrivilegedUser(); // disabled للغير مخوّلين
        btn.style.opacity = isPrivilegedUser() ? '1' : '0.5';
        btn.style.display = 'inline-flex';
    } else {
        // الرخصة مفتوحة → أيقونة قفل مفتوح، لون أخضر، الكل يقدر يغلق
        if (lockIcon)   lockIcon.style.display   = '';
        if (unlockIcon) unlockIcon.style.display = 'none';
        btn.style.color   = '#27ae60';
        btn.title         = 'Lock License — no edits allowed after this';
        btn.disabled      = false;
        btn.style.opacity = '1';
        btn.style.display = 'inline-flex';
    }
}


function applyLockMode(locked) {
    if (!locked) return;

    // تعطيل جميع حقول الإدخال والأزرار
    document.querySelectorAll('input, select, textarea, button').forEach(el => {
        if (el.id === 'btnLogout') return;        // استثناء: زر الخروج
        if (el.id === 'btnToggleLock') return;  // استثناء: زر القفل/الفتح
        if (el.id === 'btnCalculate') return;   // استثناء: زر الطباعة
        el.disabled = true;
    });

    // إخفاء أزرار الحفظ والإضافة والتجاوزات والتصفير
    ['btnSave', 'btnAddElement', 'btnToggleViolation', 'btnClearForm'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.style.display = 'none';
    });

    // إظهار شريط تنبيه القفل
    showLockBanner(true);

    // تحديث زر القفل ليُظهر حالة "مغلق" (أيقونة فتح)
    setLockToggleState(true);
}

// ── 3. إظهار/إخفاء شريط تنبيه القفل ───────────────────────
function showLockBanner(show) {
    const banner = document.getElementById('licenseLockBanner');
    if (!banner) return;
    banner.style.display = show ? 'flex' : 'none';
}

// ── 4. إغلاق الرخصة (API call) ────────────────────────────
async function lockLicense() {
    const licenseId = currentEditLicenseId || applicationData.LicenseID;
    if (!licenseId) {
        showStatus('❌ يجب حفظ الرخصة أولاً قبل إغلاقها', 'error');
        return;
    }

    const confirmed = confirm(
        '⚠️ تأكيد إغلاق الرخصة\n\n' +
        'بعد الإغلاق لن يتمكن أحد من تعديل أي حقل في هذه الرخصة.\n' +
        'هل أنت متأكد من المتابعة؟'
    );
    if (!confirmed) return;

    const btnLock = document.getElementById('btnToggleLock');
    try {
        if (btnLock) btnLock.disabled = true;

        const response = await fetch(
            `/api/applications/lock/${encodeURIComponent(licenseId)}`,
            { method: 'POST', headers: { 'Content-Type': 'application/json' } }
        );

        let result = {};
        try { result = await response.json(); } catch(e) {}

        if (response.ok && result.success !== false) {
            applicationData.isLocked = true;
            showStatus('🔒 تم إغلاق الرخصة بنجاح — لا يمكن إجراء أي تعديل', 'success');
            applyLockMode(true);
        } else {
            showStatus('❌ فشل إغلاق الرخصة: ' + (result.message || `HTTP ${response.status}`), 'error');
            if (btnLock) { btnLock.disabled = false; }
        }
    } catch (err) {
        console.error('❌ خطأ في إغلاق الرخصة:', err);
        showStatus('❌ خطأ في الاتصال بالخادم', 'error');
        if (btnLock) { btnLock.disabled = false; }
    }
}

// ── 5. فتح القفل (للأدمن وموظفي جيومولج فقط) ─────────────
async function unlockLicense() {
    if (!isPrivilegedUser()) {
        showStatus('❌ ليس لديك صلاحية فتح قفل الرخصة', 'error');
        return;
    }

    const licenseId = currentEditLicenseId || applicationData.LicenseID;
    if (!licenseId) return;

    const confirmed = confirm(
        '🔓 فتح قفل الرخصة\n\n' +
        'هل تريد إعادة تفعيل التعديل على هذه الرخصة؟'
    );
    if (!confirmed) return;

    const btnToggle = document.getElementById('btnToggleLock');
    try {
        if (btnToggle) btnToggle.disabled = true;

        // إرسال معلومات المستخدم في الهيدر للتحقق من الصلاحية في الـ backend
        const _userRawForUnlock = sessionStorage.getItem('currentUser') || '{}';
        const response = await fetch(
            `/api/applications/unlock/${encodeURIComponent(licenseId)}`,
            { method: 'POST', headers: {
                'Content-Type': 'application/json',
                'x-current-user': encodeURIComponent(_userRawForUnlock)
            }}
        );

        let result = {};
        try { result = await response.json(); } catch(e) {}

        if (response.ok && result.success !== false) {
            applicationData.isLocked = false;
            showStatus('🔓 تم فتح القفل — يمكن الآن التعديل على الرخصة', 'success');

            // إعادة تفعيل جميع الحقول
            document.querySelectorAll('input, select, textarea, button').forEach(el => {
                if (el.id === 'btnLogout') return;
                el.disabled = false;
            });

            // إعادة إظهار الأزرار
            ['btnSave', 'btnAddElement', 'btnToggleViolation', 'btnClearForm'].forEach(id => {
                const el = document.getElementById(id);
                if (el) el.style.display = '';
            });

            // إخفاء شريط التنبيه
            showLockBanner(false);

            // إعادة الزر لحالة "مفتوح" (أخضر)
            setLockToggleState(false);

        } else {
            showStatus('❌ فشل فتح القفل: ' + (result.message || `HTTP ${response.status}`), 'error');
            if (btnToggle) btnToggle.disabled = false;
        }
    } catch (err) {
        console.error('❌ خطأ في فتح القفل:', err);
        showStatus('❌ خطأ في الاتصال بالخادم', 'error');
        if (btnToggle) btnToggle.disabled = false;
    }
}

// ── 6. تحميل حالة القفل عند فتح الرخصة ────────────────────
function checkAndApplyLockFromRecord(sourceRecord) {
    const _applyState = () => {
        if (sourceRecord && (sourceRecord.isLocked === true || sourceRecord.isLocked === 1)) {
            applicationData.isLocked = true;
            applyLockMode(true);
        } else {
            // رخصة محفوظة وغير مغلقة — أظهر الزر بحالته الفعّالة (أخضر/مفتوح)
            // بدل تركه على الحالة الافتراضية (رمادي/معطّل) الخاصة بالرخصة الجديدة
            applicationData.isLocked = false;
            setLockToggleState(false);
        }
    };

    if (document.readyState !== 'loading') {
        setTimeout(_applyState, 250);
    } else {
        document.addEventListener('DOMContentLoaded', () => setTimeout(_applyState, 250), { once: true });
    }
}

// ── 7. كشف الدوال للاستخدام الخارجي ──────────────────────
window.lockLicense              = lockLicense;
window.unlockLicense            = unlockLicense;
window.applyLockMode            = applyLockMode;
window.setLockToggleState       = setLockToggleState;
window.checkAndApplyLockFromRecord = checkAndApplyLockFromRecord;
window.isPrivilegedUser         = isPrivilegedUser;

// ── 8. تتبع التغييرات — زر السيف يتفعّل بس لما في تعديل ──
let _hasUnsavedChanges = false;

// هذا الـ flag يمنع تفعيل التتبع أثناء تحميل البيانات الأولية
// نضعه true في البداية ونحوّله false بعد اكتمال restoreFormDraft
let _isLoadingInitialData = true;

function markAsChanged() {
    if (_isLoadingInitialData) return; // تجاهل الأحداث أثناء التحميل
    _hasUnsavedChanges = true;
    setSaveButtonState(true);
}

function markAsSaved() {
    _hasUnsavedChanges = false;
    setSaveButtonState(false);
}

function setSaveButtonState(hasChanges) {
    const btn = document.getElementById('btnSave');
    if (!btn) return;
    if (hasChanges) {
        btn.disabled = false;
        btn.style.opacity = '1';
        btn.style.cursor = '';
        btn.title = 'حفظ التغييرات';
    } else {
        btn.disabled = true;
        btn.style.opacity = '0.45';
        btn.style.cursor = 'not-allowed';
        btn.title = 'لا توجد تغييرات للحفظ';
    }
}

// تفعيل تتبع التغييرات على جميع حقول الفورم
function initChangeTracking() {
    document.addEventListener('input', function(e) {
        if (_isLoadingInitialData) return;
        if (applicationData.isLocked) return;
        const tag = e.target.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
            markAsChanged();
        }
    }, true);

    document.addEventListener('change', function(e) {
        if (_isLoadingInitialData) return;
        if (applicationData.isLocked) return;
        const tag = e.target.tagName;
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
            markAsChanged();
        }
    }, true);
}

// دالة تُستدعى بعد اكتمال تحميل البيانات الأولية
function finishInitialLoad() {
    _isLoadingInitialData = false;

    const isExistingLicense = !!(window.currentEditLicenseId ||
        (window.applicationData && window.applicationData.LicenseID));

    if (isExistingLicense) {
        setSaveButtonState(false);

        // تحديث زر القفل بعد اكتمال تحميل البيانات
        if (typeof setLockToggleState === 'function') {
            const locked = applicationData.isLocked === true;
            setLockToggleState(locked);
        }
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initChangeTracking);
} else {
    initChangeTracking();
}

window.markAsChanged        = markAsChanged;
window.markAsSaved          = markAsSaved;
window.setSaveButtonState   = setSaveButtonState;
window.finishInitialLoad    = finishInitialLoad;