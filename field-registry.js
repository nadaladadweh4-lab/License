/* ============================================================================
 * field-registry.js
 * ----------------------------------------------------------------------------
 * محرك تخصيص حقول نموذج الترخيص (بدون أي تعديل على الكود):
 *   - فهرس واحد لكل الحقول القابلة للتحكم (FIELD_DEFS) — هذا هو مصدر الحقيقة.
 *   - يُستخدم من index.html لتطبيق التخصيصات (تسمية / إظهار / ترتيب / خيارات)
 *     ولعرض الحقول الإضافية التي يضيفها المدير من لوحة الإدارة.
 *   - يُستخدم أيضاً من management.html (تبويب "تخصيص النموذج") لبناء واجهة
 *     التحرير، عبر تحليل نسخة من index.html بدلاً من تكرار تعريف الحقول.
 *
 * ملاحظة مهمة: هذا الملف لا يغيّر أي منطق حسابي أو شرطي موجود في app.js.
 * هو فقط يضيف طبقة عرض (تسمية/ظهور/ترتيب/خيارات) فوق الحقول الموجودة.
 * ============================================================================ */
(function (global) {
    'use strict';

    var ROW_SELECTOR = '.print-info-row, .plot-area-row';

    /* ───────────────────────────── تعريف المناطق (Zones) ─────────────────────────────
     * reorderable: هل يسمح بإعادة ترتيب الحقول داخل هذه المنطقة؟
     *   (معطّل لـ "معلومات حساب الرخصة" لأن ترتيب حقولها مرتبط بمنطق شرطي متتابع
     *    في حساب الرسوم — تغييره قد يكسر تجربة التعبئة. التسمية/الإظهار يبقى متاحاً)
     * insertable: هل يمكن إضافة حقل جديد ضمن هذه المنطقة من لوحة الإدارة؟
     * ------------------------------------------------------------------------------- */
    var ZONES = {
        banner:      { label: 'الشريط العلوي لمعلومات الرخصة', reorderable: true,  insertable: false },
        accountInfo: { label: 'معلومات حساب الرخصة',            reorderable: false, insertable: false },
        siteInfo:    { label: 'بيانات الموقع',                   reorderable: true,  insertable: true  },
        designer:    { label: 'المكتب المصمم',                   reorderable: true,  insertable: true  },
        supervisor:  { label: 'المهندس المشرف',                   reorderable: true,  insertable: true  },
        payment:     { label: 'بيانات الدفع',                     reorderable: true,  insertable: true  },
        feesGroups:  { label: 'مجموعات الرسوم والشروط',           reorderable: true,  insertable: false },
        extra:       { label: 'حقول إضافية (قسم جديد أسفل النموذج)', reorderable: true, insertable: true }
    };

    /* ───────────────────────────── تعريف الحقول ─────────────────────────────
     * kind:
     *   'row'   حقل داخل صف عادي (label + control) — نجد الصف عبر rowId أو closest()
     *   'flat'  حقل ضمن الشريط العلوي (label وcontrol أخوة مباشرة بدون صف غلاف)
     *   'group' قسم كامل (بدون قيمة بسيطة) — تسمية/إظهار/ترتيب فقط، بدون خيارات
     *
     * optionsEditable: يسمح للمدير بتحرير/إضافة عناصر القائمة المنسدلة
     * valuesLocked: لو true — لا يمكن تغيير "قيمة" عنصر موجود مسبقاً (فقط نصّه
     *   الظاهر)، لأن القيمة مستخدمة داخل app.js لمنطق حسابي/شرطي. يمكن إضافة
     *   عناصر جديدة بقيمة جديدة بأمان.
     * ------------------------------------------------------------------------ */
    var FIELD_DEFS = [
        // ===== الشريط العلوي =====
        { key: 'paperLicenseNumber', kind: 'flat', type: 'text', zone: 'banner' },
        { key: 'bannerOwnerName',    kind: 'flat', type: 'text', zone: 'banner' },
        { key: 'buildingPurpose',    kind: 'flat', type: 'select', zone: 'banner', optionsEditable: false, dynamicNote: 'قائمة "أغراض البناء" — تُحرَّر من تبويب الإعدادات' },
        { key: 'ownershipType',      kind: 'flat', type: 'select', zone: 'banner', optionsEditable: false, dynamicNote: 'قائمة "أنواع الملكية" — تُحرَّر من تبويب الإعدادات' },
        { key: 'sessionNumber',      kind: 'flat', type: 'text', zone: 'banner' },
        { key: 'sessionDate',        kind: 'flat', type: 'date', zone: 'banner' },
        { key: 'fileNumber',         kind: 'flat', type: 'text', zone: 'banner' },

        // ===== معلومات حساب الرخصة (ترتيب غير متاح للسبب أعلاه) =====
        { key: 'constructionSiteLocation', kind: 'row', type: 'select', zone: 'accountInfo', optionsEditable: true, valuesLocked: true },
        { key: 'community',                kind: 'row', type: 'select', zone: 'accountInfo', optionsEditable: false, dynamicNote: 'قائمة الهيئات المحلية — تُدار من بيانات البلديات' },
        { key: 'landClassification',       kind: 'row', rowId: 'landClassificationRow', type: 'select', zone: 'accountInfo', optionsEditable: false, dynamicNote: 'مشتقة تلقائياً من جدول الرسوم الثابتة' },
        { key: 'outsidePlanBuildingType',  kind: 'row', rowId: 'outsidePlanBuildingTypeRow', type: 'select', zone: 'accountInfo', optionsEditable: true, valuesLocked: true },
        { key: 'agriculturalClassification', kind: 'row', rowId: 'agriculturalClassificationRow', type: 'select', zone: 'accountInfo', optionsEditable: true, valuesLocked: true },
        { key: 'areaClassification',       kind: 'row', type: 'select', zone: 'accountInfo', optionsEditable: false, dynamicNote: 'قائمة "تصنيف الصلاحيات" — تُحرَّر من تبويب الإعدادات' },
        { key: 'plotArea',                  kind: 'row', type: 'number', zone: 'accountInfo' },
        { key: 'buildingElementsSection',   kind: 'group', rowId: 'buildingElementsSection', zone: 'accountInfo', dynamicNote: 'عناصر البناء نفسها تُدار من تبويب "عناصر البناء"' },

        // ===== بيانات الموقع =====
        { key: 'governorateAuto', kind: 'row', type: 'text', zone: 'siteInfo' },
        { key: 'city',            kind: 'row', type: 'text', zone: 'siteInfo' },
        { key: 'district',        kind: 'row', type: 'text', zone: 'siteInfo' },
        { key: 'street',          kind: 'row', type: 'text', zone: 'siteInfo' },
        { key: 'basinNumber',     kind: 'row', type: 'text', zone: 'siteInfo' },
        { key: 'parcelNumber',    kind: 'row', type: 'text', zone: 'siteInfo' },

        // ===== المكتب المصمم =====
        { key: 'designerName',    kind: 'row', type: 'text', zone: 'designer' },
        { key: 'designerId',      kind: 'row', type: 'text', zone: 'designer' },
        { key: 'designerPhone',   kind: 'row', type: 'text', zone: 'designer' },
        { key: 'designerAddress', kind: 'row', type: 'text', zone: 'designer' },

        // ===== المهندس المشرف =====
        { key: 'supervisorName',    kind: 'row', type: 'text', zone: 'supervisor' },
        { key: 'supervisorId',      kind: 'row', type: 'text', zone: 'supervisor' },
        { key: 'supervisorPhone',   kind: 'row', type: 'text', zone: 'supervisor' },
        { key: 'supervisorAddress', kind: 'row', type: 'text', zone: 'supervisor' },

        // ===== بيانات الدفع =====
        { key: 'nonRefundableFeeDate',    kind: 'row', type: 'date', zone: 'payment' },
        { key: 'nonRefundableFeeReceipt', kind: 'row', type: 'text', zone: 'payment' },
        { key: 'feeExemptSelect',         kind: 'row', type: 'select', zone: 'payment', optionsEditable: true, valuesLocked: true },
        { key: 'feeExemptReason',         kind: 'row', rowId: 'feeExemptReasonGroup', type: 'textarea', zone: 'payment' },
        { key: 'licenseIssueDate',        kind: 'row', type: 'date', zone: 'payment' },
        { key: 'printDate',               kind: 'row', type: 'date', zone: 'payment' },
        { key: 'remainingFeeDate',        kind: 'row', type: 'date', zone: 'payment' },
        { key: 'remainingFeeReceipt',     kind: 'row', type: 'text', zone: 'payment' },

        // ===== مجموعات الرسوم والشروط =====
        { key: 'violationFeesSection', kind: 'group', rowId: 'violationFeesSection', zone: 'feesGroups' },
        { key: 'otherFeesSection',     kind: 'group', rowId: 'otherFeesSection', zone: 'feesGroups' },
        { key: 'bldSection',           kind: 'group', rowId: 'bldSection', zone: 'feesGroups' },
        { key: 'specialConditionsText', kind: 'row', rowId: 'specialConditionsSection', type: 'textarea', zone: 'feesGroups' }
    ];

    var FIELD_DEFS_BY_KEY = {};
    FIELD_DEFS.forEach(function (d) { FIELD_DEFS_BY_KEY[d.key] = d; });

    /* ───────────────────────────── أدوات DOM عامة ───────────────────────────── */

    function byId(doc, id) { return id ? doc.getElementById(id) : null; }

    function getControlEl(doc, def) {
        if (def.kind === 'group') return null;
        return byId(doc, def.key);
    }

    function getRowEl(doc, def) {
        if (def.kind === 'flat') return null;
        if (def.rowId) return byId(doc, def.rowId);
        var ctrl = getControlEl(doc, def);
        if (!ctrl) return null;
        return ctrl.closest ? ctrl.closest(ROW_SELECTOR) : null;
    }

    // للحقول المسطحة (الشريط العلوي): يرجع [عنصر التسمية, العنصر/الحاوية المقابلة]
    function getFlatNodes(doc, def) {
        var ctrl = getControlEl(doc, def);
        if (!ctrl) return [null, null];
        var byConvention = byId(doc, def.key + 'Label');
        if (byConvention) return [byConvention, ctrl];
        var prev = ctrl.previousElementSibling;
        if (prev && prev.tagName === 'LABEL') return [prev, ctrl];
        var parent = ctrl.parentElement;
        if (parent && parent.previousElementSibling && parent.previousElementSibling.tagName === 'LABEL') {
            return [parent.previousElementSibling, parent];
        }
        return [null, ctrl];
    }

    function getLabelEl(doc, def) {
        var byFor = doc.querySelector('label[for="' + def.key + '"]');
        if (byFor) return byFor;
        if (def.kind === 'flat') return getFlatNodes(doc, def)[0];
        var row = getRowEl(doc, def);
        return row ? row.querySelector('label') : null;
    }

    // الصف/الكتلة الفعلية المستخدَمة للإخفاء/إعادة الترتيب
    function getMoveableNodes(doc, def) {
        if (def.kind === 'flat') {
            var pair = getFlatNodes(doc, def);
            return pair.filter(Boolean);
        }
        var row = getRowEl(doc, def);
        return row ? [row] : [];
    }

    function cleanLabelText(txt) {
        return (txt || '').replace(/\s*[\*✱]\s*$/, '').trim();
    }

    function getDefaultOptionsFromSelect(selectEl) {
        if (!selectEl) return [];
        return Array.prototype.slice.call(selectEl.options)
            .filter(function (o) { return o.value !== ''; })
            .map(function (o) { return { value: o.value, label: o.textContent.trim() }; });
    }

    /* ───────────────────────────── بناء الفهرس (Catalog) ─────────────────────────────
     * doc: أي Document — وثيقة index.html الحيّة، أو نسخة محلَّلة (DOMParser) منها.
     * يرجع فقط الحقول الموجودة فعلياً في الصفحة (دفاعي في حال تغيّر الفورم لاحقاً).
     * ------------------------------------------------------------------------------- */
    function buildCatalog(doc) {
        doc = doc || global.document;
        var out = [];
        FIELD_DEFS.forEach(function (def) {
            var ctrl = getControlEl(doc, def);
            var nodes = getMoveableNodes(doc, def);
            if (!ctrl && !nodes.length) return; // الحقل غير موجود في هذه النسخة من النموذج
            var labelEl = getLabelEl(doc, def);
            var visRefNode = nodes[0] || null;
            var defaultOptions = (def.optionsEditable && ctrl && ctrl.tagName === 'SELECT') ? getDefaultOptionsFromSelect(ctrl) : null;
            out.push({
                key: def.key,
                zone: def.zone,
                zoneLabel: (ZONES[def.zone] || {}).label || def.zone,
                kind: def.kind,
                type: def.type || (def.kind === 'group' ? 'group' : 'text'),
                optionsEditable: !!def.optionsEditable,
                valuesLocked: !!def.valuesLocked,
                dynamicNote: def.dynamicNote || null,
                defaultLabel: cleanLabelText(labelEl ? labelEl.textContent : def.key),
                defaultVisible: visRefNode ? (visRefNode.style.display !== 'none') : true,
                defaultOptions: defaultOptions
            });
        });
        return out;
    }

    /* ───────────────────────────── المناطق القابلة للإدراج ─────────────────────────────
     * تحدد، اعتماداً على الفهرس الحالي، أي الحقول (موجودة) تقع داخل كل منطقة —
     * يُستخدم في لوحة الإدارة لعرض "أضف بعد..." ولتحديد عيّنة من الحقول الموجودة بكل منطقة.
     * ------------------------------------------------------------------------------- */
    function getInsertableZones(catalog) {
        var byZone = {};
        (catalog || []).forEach(function (c) {
            (byZone[c.zone] = byZone[c.zone] || []).push(c);
        });
        return Object.keys(ZONES).filter(function (z) { return ZONES[z].insertable; }).map(function (z) {
            return { zone: z, label: ZONES[z].label, existingFields: byZone[z] || [] };
        });
    }

    global.FieldRegistry = {
        ZONES: ZONES,
        FIELD_DEFS: FIELD_DEFS,
        FIELD_DEFS_BY_KEY: FIELD_DEFS_BY_KEY,
        buildCatalog: buildCatalog,
        getInsertableZones: getInsertableZones,
        getRowEl: getRowEl,
        getLabelEl: getLabelEl,
        getMoveableNodes: getMoveableNodes,
        getDefaultOptionsFromSelect: getDefaultOptionsFromSelect,
        cleanLabelText: cleanLabelText
    };

    /* ============================================================================
     * FieldRegistryRuntime — يعمل فقط داخل index.html (على الوثيقة الحيّة).
     * يُستدعى من app.js في نقطتين فقط (إضافات صغيرة جداً، انظر ملاحظات التركيب):
     *   1) قبل initializeEditModeIfNeeded()  →  await FieldRegistryRuntime.applyConfig()
     *   2) داخل initializeEditModeIfNeeded()، بعد جلب سجل الرخصة →
     *      FieldRegistryRuntime.restoreCustomFieldValues(sourceRecord)
     *   3) عند بناء payload الحفظ، إضافة:
     *      customFieldsJson: JSON.stringify(FieldRegistryRuntime.collectCustomFieldValues())
     * ============================================================================ */
    var Runtime = (function () {
        var customFieldElements = {};   // fieldKey -> عنصر التحكم (input/select/textarea)
        var customFieldDefs = {};       // fieldKey -> تعريف الحقل المخصص كما أتى من الـ API
        var hiddenNodes = [];           // كل العناصر التي يجب أن تبقى مخفية بقرار من المدير
        var applied = false;
        var CUSTOM_DRAFT_KEY = 'fc_custom_fields_draft_v1';

        function fetchConfig() {
            return fetch('/api/field-config').then(function (r) { return r.ok ? r.json() : { success: false }; })
                .catch(function () { return { success: false, overrides: {}, customFields: [] }; });
        }

        function applyLabel(def, override) {
            if (!override || override.label === undefined || override.label === null) return;
            var labelEl = getLabelEl(document, def);
            if (!labelEl) return;
            // نحافظ على أي عنصر فرعي (مثل علامة * الإلزامية) إن وُجد كعنصر HTML منفصل
            var starEl = labelEl.querySelector ? labelEl.querySelector('span') : null;
            if (starEl) {
                labelEl.textContent = override.label + ' ';
                labelEl.appendChild(starEl);
            } else {
                labelEl.textContent = override.label;
            }
        }

        function applyVisibility(def, override) {
            var visible = (override && override.visible !== undefined && override.visible !== null) ? !!override.visible : null;
            if (visible === null) return; // لا تخصيص — اترك الوضع الافتراضي كما هو
            var nodes = getMoveableNodes(document, def);
            nodes.forEach(function (n) {
                n.style.display = visible ? '' : 'none';
                if (!visible) hiddenNodes.push(n);
            });
        }

        function applyOptions(def, override, ctrl) {
            if (!def.optionsEditable || !override || !override.options || !ctrl || ctrl.tagName !== 'SELECT') return;
            var currentVal = ctrl.value;
            var firstOpt = ctrl.options.length ? ctrl.options[0] : null;
            var keepPlaceholder = firstOpt && firstOpt.value === '';
            var placeholderText = keepPlaceholder ? firstOpt.textContent : null;
            ctrl.innerHTML = '';
            if (keepPlaceholder) {
                var ph = document.createElement('option');
                ph.value = ''; ph.textContent = placeholderText; ph.disabled = true; ph.selected = true;
                ctrl.appendChild(ph);
            }
            override.options.filter(function (o) { return !o.hidden; }).forEach(function (o) {
                var op = document.createElement('option');
                op.value = o.value; op.textContent = o.label;
                ctrl.appendChild(op);
            });
            if (currentVal && Array.prototype.some.call(ctrl.options, function (o) { return o.value === currentVal; })) {
                ctrl.value = currentVal;
            }
        }

        // إعادة ترتيب صفوف منطقة واحدة بحسب sortOrder (موجودة + مخصّصة معاً)
        function reorderZone(zoneKey, items) {
            if (!ZONES[zoneKey] || !ZONES[zoneKey].reorderable) return;
            var withOrder = items.filter(function (it) { return it.sortOrder !== null && it.sortOrder !== undefined; });
            if (!withOrder.length) return; // لا تخصيص ترتيب بهذه المنطقة — لا تلمس DOM
            items.sort(function (a, b) {
                var sa = (a.sortOrder === null || a.sortOrder === undefined) ? a.naturalIndex : a.sortOrder;
                var sb = (b.sortOrder === null || b.sortOrder === undefined) ? b.naturalIndex : b.sortOrder;
                return sa - sb;
            });
            var prevNode = null;
            items.forEach(function (it) {
                if (!it.node) return;
                if (prevNode) {
                    if (prevNode.nextSibling !== it.node && prevNode.parentElement) {
                        prevNode.parentElement.insertBefore(it.node, prevNode.nextSibling);
                    }
                }
                prevNode = it.node;
            });
        }

        function ensureExtraZoneContainer() {
            var existing = document.getElementById('fcExtraFieldsRows');
            if (existing) return existing;
            var anchor = document.getElementById('feesSection');
            var section = document.createElement('section');
            section.className = 'form-section';
            section.id = 'fcExtraFieldsSection';
            section.innerHTML =
                '<div class="section-header"><h2 class="section-title">حقول إضافية</h2></div>' +
                '<div class="print-info-rows" id="fcExtraFieldsRows"></div>';
            if (anchor && anchor.parentElement) {
                anchor.insertAdjacentElement('afterend', section);
            } else {
                document.body.appendChild(section);
            }
            return document.getElementById('fcExtraFieldsRows');
        }

        function getZoneContainer(zoneKey) {
            if (zoneKey === 'extra') return ensureExtraZoneContainer();
            var def = FIELD_DEFS.filter(function (d) { return d.zone === zoneKey; })[0];
            if (!def) return null;
            var nodes = getMoveableNodes(document, def);
            var ref = nodes[0];
            return ref ? ref.parentElement : null;
        }

        function createCustomFieldRow(cf) {
            var row = document.createElement('div');
            row.className = 'print-info-row fc-custom-row';
            row.setAttribute('data-fc-custom', cf.fieldKey);

            var label = document.createElement('label');
            label.className = 'form-label';
            label.textContent = cf.label + (cf.required ? ' *' : '');
            row.appendChild(label);

            var ctrl;
            if (cf.fieldType === 'select') {
                ctrl = document.createElement('select');
                ctrl.className = 'form-select print-info-input';
                var ph = document.createElement('option');
                ph.value = ''; ph.textContent = '-- اختر --';
                ctrl.appendChild(ph);
                (cf.options || []).forEach(function (o) {
                    var op = document.createElement('option');
                    op.value = o.value; op.textContent = o.label;
                    ctrl.appendChild(op);
                });
            } else if (cf.fieldType === 'textarea') {
                ctrl = document.createElement('textarea');
                ctrl.className = 'form-input print-info-input';
                ctrl.rows = 3;
                ctrl.style.resize = 'vertical';
            } else {
                ctrl = document.createElement('input');
                ctrl.type = (cf.fieldType === 'number') ? 'number' : 'text';
                ctrl.className = 'form-input print-info-input';
                if (cf.fieldType === 'date') ctrl.setAttribute('data-datepicker', 'true');
            }
            ctrl.id = cf.fieldKey;
            ctrl.setAttribute('autocomplete', 'off');
            if (cf.placeholder) ctrl.placeholder = cf.placeholder;
            if (cf.required) ctrl.required = true;
            row.appendChild(ctrl);

            if (!cf.visible) row.style.display = 'none';
            return { row: row, ctrl: ctrl };
        }

        function renderCustomFields(customFields) {
            var byZone = {};
            (customFields || []).forEach(function (cf) {
                (byZone[cf.zone] = byZone[cf.zone] || []).push(cf);
            });
            Object.keys(byZone).forEach(function (zoneKey) {
                var container = getZoneContainer(zoneKey);
                if (!container) return;
                byZone[zoneKey]
                    .sort(function (a, b) { return (a.sortOrder || 0) - (b.sortOrder || 0); })
                    .forEach(function (cf) {
                        var built = createCustomFieldRow(cf);
                        container.appendChild(built.row);
                        customFieldElements[cf.fieldKey] = built.ctrl;
                        customFieldDefs[cf.fieldKey] = cf;
                        if (!cf.visible) hiddenNodes.push(built.row);
                    });
            });
            if (global.cdpAttachAll) { try { global.cdpAttachAll(); } catch (e) {} }
        }

        function enforceHidden() {
            hiddenNodes.forEach(function (n) { if (n && n.isConnected !== false) n.style.display = 'none'; });
        }

        function isNewPage() {
            try { return new URLSearchParams(window.location.search || '').get('new') === '1'; } catch (e) { return false; }
        }
        function currentEditOrViewId() {
            try {
                var p = new URLSearchParams(window.location.search || '');
                return (p.get('edit') || p.get('view') || '').trim();
            } catch (e) { return ''; }
        }

        function saveCustomDraft() {
            try {
                sessionStorage.setItem(CUSTOM_DRAFT_KEY, JSON.stringify({
                    refId: currentEditOrViewId(),
                    values: collectCustomFieldValues()
                }));
            } catch (e) {}
        }

        function restoreCustomDraftIfMatching() {
            if (isNewPage()) { try { sessionStorage.removeItem(CUSTOM_DRAFT_KEY); } catch (e) {} return; }
            try {
                var raw = sessionStorage.getItem(CUSTOM_DRAFT_KEY);
                if (!raw) return;
                var draft = JSON.parse(raw);
                if ((draft.refId || '') !== currentEditOrViewId()) return;
                Object.keys(draft.values || {}).forEach(function (k) {
                    var el = customFieldElements[k];
                    if (el && !el.value) el.value = draft.values[k];
                });
            } catch (e) {}
        }

        function collectCustomFieldValues() {
            var out = {};
            Object.keys(customFieldElements).forEach(function (k) {
                var el = customFieldElements[k];
                if (el) out[k] = el.value;
            });
            return out;
        }

        function restoreCustomFieldValues(record) {
            if (!record) return;
            var raw = record.customFieldsJson || record.CustomFieldsJson;
            if (!raw) return;
            var data;
            try { data = JSON.parse(raw); } catch (e) { return; }
            Object.keys(data || {}).forEach(function (k) {
                var el = customFieldElements[k];
                if (el) el.value = (data[k] === null || data[k] === undefined) ? '' : data[k];
            });
        }

        function applyConfig() {
            if (applied) return Promise.resolve();
            applied = true;
            return fetchConfig().then(function (resp) {
                var overrides = (resp && resp.overrides) || {};
                var customFields = (resp && resp.customFields) || [];

                // 1) تسمية + إظهار لكل الحقول المعروفة
                var zoneItems = {}; // zone -> [{key, node, sortOrder, naturalIndex}]
                FIELD_DEFS.forEach(function (def, idx) {
                    var ctrl = getControlEl(document, def);
                    var nodes = getMoveableNodes(document, def);
                    if (!ctrl && !nodes.length) return;
                    var ov = overrides[def.key];
                    if (ov) {
                        applyLabel(def, ov);
                        applyVisibility(def, ov);
                        if (def.optionsEditable && ctrl) applyOptions(def, ov, ctrl);
                    }
                    (zoneItems[def.zone] = zoneItems[def.zone] || []).push({
                        key: def.key,
                        node: nodes[0] || null,
                        sortOrder: ov ? ov.sortOrder : null,
                        naturalIndex: idx
                    });
                });

                // 2) الحقول المخصّصة تدخل على نفس قوائم الترتيب الخاصة بمنطقتها
                customFields.forEach(function (cf) {
                    (zoneItems[cf.zone] = zoneItems[cf.zone] || []).push({
                        key: cf.fieldKey, node: null, sortOrder: cf.sortOrder, naturalIndex: 99999, __custom: cf
                    });
                });

                // 3) إنشاء عناصر الحقول المخصّصة في الصفحة أولاً (لتحصل على node صالح للترتيب)
                renderCustomFields(customFields);
                Object.keys(zoneItems).forEach(function (zoneKey) {
                    zoneItems[zoneKey].forEach(function (it) {
                        if (it.__custom) {
                            var elKey = it.__custom.fieldKey;
                            var el = customFieldElements[elKey];
                            it.node = el ? el.closest('.print-info-row, .plot-area-row') || el.parentElement : null;
                        }
                    });
                });

                // 4) تطبيق الترتيب لكل منطقة فيها أي تخصيص ترتيب
                Object.keys(zoneItems).forEach(function (zoneKey) { reorderZone(zoneKey, zoneItems[zoneKey]); });

                // 5) استرجاع أي مسودة محفوظة محلياً لحقول مخصّصة (رخصة جديدة لم تُحفظ بعد)
                restoreCustomDraftIfMatching();

                // 6) فرض الإخفاء باستمرار حتى لو حاول كود آخر إظهار العنصر
                document.addEventListener('change', function () { setTimeout(enforceHidden, 0); }, true);
                document.addEventListener('click', function () { setTimeout(enforceHidden, 0); }, true);
                document.addEventListener('input', saveCustomDraft, true);
                document.addEventListener('change', saveCustomDraft, true);
                enforceHidden();
            }).catch(function (e) { console.warn('FieldRegistryRuntime.applyConfig failed:', e); });
        }

        return {
            applyConfig: applyConfig,
            restoreCustomFieldValues: restoreCustomFieldValues,
            collectCustomFieldValues: collectCustomFieldValues,
            customFieldElements: customFieldElements
        };
    })();

    global.FieldRegistryRuntime = Runtime;

})(window);

