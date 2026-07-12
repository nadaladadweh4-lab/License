// تطبيق تسجيل التراخيص
// License Entry Application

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
    lguData: []
};

// 3. تحميل البيانات من SQL Server
async function loadSystemData() {
    try {
        const response = await fetch('/api/system-data');
        systemData = await response.json();
        
        populateGovernorates();
        populateCommunities();
    } catch (error) {
        console.error('❌ خطأ في تحميل البيانات:', error);
        showStatus('❌ خطأ في تحميل البيانات', 'error');
    }
}

function populateGovernorates() {
    const governorateSelect = document.getElementById('governorate');
    if (!governorateSelect) return;
    
    // جمع جميع المحافظات من قاعدة البيانات
    const governorates = new Set();
    
    if (systemData.lguData.length > 0) {
        const firstItem = systemData.lguData[0];
        
        // إذا كانت الحقول مخزنة كـ F1, F2, F3, F4
        if (firstItem.F1 === 'CommunityName_Arabic' && firstItem.F2 === 'GovernorateName_Arabic') {
            // البيانات في تنسيق Sheet1 (السطر الأول هو العناوين)
            for (let i = 1; i < systemData.lguData.length; i++) {
                const item = systemData.lguData[i];
                if (item.F2) { // F2 = GovernorateName_Arabic
                    governorates.add(item.F2);
                }
            }
        } else {
            // البيانات في التنسيق العادي
            systemData.lguData.forEach(item => {
                if (item["GovernorateName_Arabic"]) {
                    governorates.add(item["GovernorateName_Arabic"]);
                }
            });
        }
    }
    
    // ملء قائمة المحافظات
    governorateSelect.innerHTML = '<option value="">اختر المحافظة</option>';
    governorates.forEach(gov => {
        const opt = new Option(gov, gov);
        governorateSelect.add(opt);
    });
}

function populateCommunities() {
    const communitySelect = document.getElementById('community');
    
    if (!communitySelect) return;
    
    // جمع التجمعات التابعة للمحافظة المختارة
    const communities = [];
    
    if (systemData.lguData.length > 0) {
        const firstItem = systemData.lguData[0];
        
        // إذا كانت الحقول مخزنة كـ F1, F2, F3, F4
        if (firstItem.F1 === 'CommunityName_Arabic' && firstItem.F2 === 'GovernorateName_Arabic') {
            // البيانات في تنسيق Sheet1 (السطر الأول هو العناوين)
            for (let i = 1; i < systemData.lguData.length; i++) {
                const item = systemData.lguData[i];
                if (item.F1) { // F2 = GovernorateName_Arabic, F1 = CommunityName_Arabic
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
    
    // ملء قائمة التجمعات
    communitySelect.innerHTML = '<option value="">اختر البلدة</option>';
    communities.forEach(comm => {
        const opt = new Option(comm.name, comm.name);
        opt.dataset.category = comm.category;
        opt.dataset.classification = comm.classification;
        opt.dataset.governorate = comm.governorate;
        communitySelect.add(opt);
    });
}

function updateGovernorateFromCommunity() {
    const governorateSelect = document.getElementById('governorate');
    const communitySelect = document.getElementById('community');
    if (!governorateSelect || !communitySelect) return;

    const selectedOption = communitySelect.options[communitySelect.selectedIndex];
    if (!selectedOption || !selectedOption.value) {
        governorateSelect.value = '';
        return;
    }

    governorateSelect.value = selectedOption.dataset.governorate || '';
}

// 4. حفظ الترخيص
async function saveLicense() {
    const form = document.getElementById('licenseForm');
    const formData = new FormData(form);
    
    // جمع البيانات في كائن
    // ملاحظة: اسم العمود الصحيح في قاعدة البيانات هو LicenseID وليس LicenseNumber
    const licenseData = {
        Governorate: document.getElementById('governorate').value,
        Community: document.getElementById('community').value,
        Classification: document.getElementById('classification').value,
        LicenseType: document.getElementById('licenseType').value,
        LicenseID: document.getElementById('licenseNumber').value,  // ← تصحيح: LicenseNumber → LicenseID
        LicenseDate: document.getElementById('licenseDate').value,
        ApplicantName: document.getElementById('applicantName').value,
        ApplicantID: document.getElementById('applicantID').value,
        PlotArea: parseFloat(document.getElementById('plotArea').value) || null,
        BuildingArea: parseFloat(document.getElementById('buildingArea').value) || null,
        NumberOfFloors: parseInt(document.getElementById('numberOfFloors').value) || null,
        Purpose: document.getElementById('purpose').value,
        Status: document.getElementById('status').value,
        Notes: document.getElementById('notes').value
    };
    
    // إظهار رسالة التحميل
    showLoading(true);
    hideMessages();
    
    try {
        const response = await fetch('/api/license-entries', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify(licenseData)
        });
        
        const result = await response.json();
        
        if (result.success) {
            // إظهار رسالة النجاح مع رقم الترخيص
            showSuccess(result.message);
            
            // مسح الحقول بعد الحفظ الناجح
            clearForm();
        } else {
            // إظهار رسالة الخطأ
            showError(result.message || 'فشل في حفظ الترخيص');
        }
    } catch (error) {
        console.error('❌ خطأ في حفظ الترخيص:', error);
        showError('خطأ في الاتصال بالخادم');
    } finally {
        showLoading(false);
    }
}

// 5. دوال المساعدة
function clearForm() {
    document.getElementById('licenseForm').reset();
    
    // إعادة تعيين قائمة التجمعات
    const communitySelect = document.getElementById('community');
    if (communitySelect) {
        communitySelect.innerHTML = '<option value="">اختر البلدة</option>';
    }
    
    // إظهار رسالة مسح الحقول
    showSuccess('تم مسح الحقول بنجاح');
}

function showSuccess(message) {
    const successMessage = document.getElementById('successMessage');
    const successText = document.getElementById('successText');
    
    successText.textContent = message;
    successMessage.style.display = 'block';
    successMessage.style.opacity = '1';
    
    // إخفاء الرسالة تلقائيًا بعد 5 ثوانٍ
    setTimeout(() => {
        successMessage.style.opacity = '0';
        setTimeout(() => {
            successMessage.style.display = 'none';
        }, 500);
    }, 5000);
}

function showError(message) {
    const errorMessage = document.getElementById('errorMessage');
    const errorText = document.getElementById('errorText');
    
    errorText.textContent = message;
    errorMessage.style.display = 'block';
    errorMessage.style.opacity = '1';
    
    // إخفاء الرسالة تلقائيًا بعد 5 ثوانٍ
    setTimeout(() => {
        errorMessage.style.opacity = '0';
        setTimeout(() => {
            errorMessage.style.display = 'none';
        }, 500);
    }, 5000);
}

function showLoading(show) {
    const loadingMessage = document.getElementById('loadingMessage');
    if (show) {
        loadingMessage.style.display = 'block';
    } else {
        loadingMessage.style.display = 'none';
    }
}

function hideMessages() {
    const successMessage = document.getElementById('successMessage');
    const errorMessage = document.getElementById('errorMessage');
    
    successMessage.style.display = 'none';
    errorMessage.style.display = 'none';
}

// 6. المستمعون (Listeners)
document.addEventListener('DOMContentLoaded', () => {
    if (!checkAuthentication()) return;
    loadSystemData();

    const governorateSelect = document.getElementById('governorate');
    if (governorateSelect) {
        governorateSelect.disabled = true;
    }
    
    // مستمع لاختيار البلدة
    document.getElementById('community').addEventListener('change', updateGovernorateFromCommunity);
    
    // مستمع لنموذج الحفظ
    document.getElementById('licenseForm').addEventListener('submit', (e) => {
        e.preventDefault();
        saveLicense();
    });
    
    // مستمع لتسجيل الخروج
    document.getElementById('btnLogout')?.addEventListener('click', () => {
        sessionStorage.clear();
        window.location.href = 'login.html';
    });
});