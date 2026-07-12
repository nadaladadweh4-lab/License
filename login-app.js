// ==========================================
// الجزء الأول: نظام تسجيل الدخول (Login System)
// ==========================================

async function validateLogin(username, password) {
    try {
        console.log('🔐 Sending login request:', { username, passwordLength: password ? password.length : 0 });
        
        const response = await fetch('/api/auth/login', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                username: username,
                password: password
            })
        });
        
        console.log('📡 Response status:', response.status);
        console.log('📡 Response headers:', response.headers);
        
        if (!response.ok) {
            console.error('❌ Server responded with error:', response.status, response.statusText);
            return { success: false, message: `خطأ في الخادم: ${response.status}` };
        }
        
        const result = await response.json();
        console.log('✅ Login response:', result);
        return result;
    } catch (error) {
        console.error('❌ خطأ في الاتصال بالخادم:', error);
        return { success: false, message: 'تعذر الاتصال بالخادم' };
    }
}

async function handleLogin(event) {
    event.preventDefault();
    const username = document.getElementById('username').value;
    const password = document.getElementById('password').value;
    const loadingOverlay = document.getElementById('loadingOverlay');
    const btnLogin = document.getElementById('btnLogin');

    if (!username || !password) {
        showError("يرجى إدخال كافة البيانات");
        return;
    }

    if (loadingOverlay) loadingOverlay.classList.remove('hidden');
    if (btnLogin) btnLogin.disabled = true;

    const timeoutId = setTimeout(() => {
        if (loadingOverlay) loadingOverlay.classList.add('hidden');
        if (btnLogin) btnLogin.disabled = false;
        showError("انتهت مهلة الاتصال. تأكد من تشغيل الخادم وقاعدة البيانات.");
    }, 10000);

    try {
        const result = await validateLogin(username, password);
        clearTimeout(timeoutId);

        if (result.success) {
            // الـ server يُرجع الآن user مع role وscope وgovernorate وpermissions
            let userObj = result.user;

            // محاولة جلب الصلاحيات المفصّلة من endpoint مخصص (احتياطي)
            try {
                const permRes = await fetch('/api/user-permissions/' + encodeURIComponent(userObj.username));
                if (permRes.ok) {
                    const permData = await permRes.json();
                    if (permData.success) {
                        userObj = {
                            ...userObj,
                            role:        permData.role        || userObj.role,
                            roleName:    permData.roleName    || userObj.roleName,
                            scope:       permData.scope       || userObj.scope,
                            governorate: permData.governorate || userObj.governorate,
                            isAdmin:     (permData.scope === 'all') || userObj.isAdmin,
                            permissions: Object.keys(permData.permissions || {}).length > 0
                                ? permData.permissions
                                : userObj.permissions
                        };
                    }
                }
            } catch(permErr) {
                console.warn('⚠️ Could not fetch permissions endpoint:', permErr.message);
            }

            sessionStorage.setItem('currentUser', JSON.stringify(userObj));
            window.location.href = 'https://analytics.geomolg.ps/search.html';
        } else {
            showError(result.message || "اسم المستخدم أو كلمة المرور غير صحيحة");
        }
    } catch (error) {
        clearTimeout(timeoutId);
        showError("تعذر الاتصال بالخادم. تأكد من تشغيل السيرفر على المنفذ 3000.");
    } finally {
        clearTimeout(timeoutId);
        if (loadingOverlay) loadingOverlay.classList.add('hidden');
        if (btnLogin) btnLogin.disabled = false;
    }
}

function showError(msg) {
    const errorDiv = document.getElementById('errorMessage');
    if (errorDiv) {
        errorDiv.textContent = msg;
        errorDiv.classList.remove('hidden');
    }
}

// ==========================================
// الجزء الثاني: نظام عرض الرخصة (License System)
// ==========================================

function loadLicenseData() {
    const appData = JSON.parse(sessionStorage.getItem('currentApplication'));
    if (!appData) return;

    // 1. تعبئة المعلومات الأساسية
    const usageElem = document.getElementById('usage');
    const licenseNumElem = document.getElementById('licenseNum');
    const basinElem = document.getElementById('basin');
    const parcelElem = document.getElementById('parcel');

    if (usageElem) usageElem.textContent = appData.usageType;
    if (licenseNumElem) licenseNumElem.textContent = appData.licenseNumber || "02993";
    if (basinElem) basinElem.textContent = appData.basinNumber || "_______";
    if (parcelElem) parcelElem.textContent = appData.parcelNumber || "_______";

    // 2. تعبئة جدول الرسوم الأساسي
    const feesTableBody = document.getElementById('feesTableBody');
    if (feesTableBody) {
        feesTableBody.innerHTML = ''; 
        
        // إضافة العناصر (المساحات)
        if (appData.elements) {
            appData.elements.forEach(el => {
                const row = `<tr>
                    <td>${el.name}</td>
                    <td>${el.value}</td>
                    <td>${el.unit}</td>
                    <td>000</td><td>--</td> 
                    <td>000</td><td>--</td> 
                </tr>`;
                feesTableBody.insertAdjacentHTML('beforeend', row);
            });
        }

        // إضافة الرسوم الثابتة المختارة
        if (appData.fixedFeeServices) {
            appData.fixedFeeServices.forEach(fee => {
                const row = `<tr>
                    <td>${fee.name}</td>
                    <td>1</td>
                    <td>مقطوع</td>
                    <td>000</td><td>${fee.value}</td> 
                    <td>000</td><td>${fee.value}</td> 
                </tr>`;
                feesTableBody.insertAdjacentHTML('beforeend', row);
            });
        }
    }

    // 3. إضافة رسوم التجاوزات
    const violationsBody = document.getElementById('violationsTableBody');
    const violationsSection = document.getElementById('violationsSection');
    
    if (appData.calculations && appData.calculations.violations && appData.calculations.violations.length > 0) {
        if (violationsSection) violationsSection.style.display = 'block';
        if (violationsBody) {
            violationsBody.innerHTML = ''; 
            appData.calculations.violations.forEach(v => {
                const vRow = `
                    <tr>
                        <td class="red-text" style="font-weight:bold;">${v.name}</td>
                        <td>${v.qty}</td>
                        <td>${v.price}</td>
                        <td class="red-text" style="font-weight:bold;">${v.value.toFixed(2)}</td>
                    </tr>
                `;
                violationsBody.insertAdjacentHTML('beforeend', vRow);
            });
        }
    }

    // 4. تحديث المجموع النهائي
    const totalDinarElem = document.getElementById('totalDinar');
    const totalFilsElem = document.getElementById('totalFils');
    
    if (appData.calculations && appData.calculations.fees) {
        const totalDinar = appData.calculations.fees.total || 0;
        if (totalDinarElem) totalDinarElem.textContent = totalDinar.toFixed(2);
        if (totalFilsElem) totalFilsElem.textContent = "000";
    }
}

// ==========================================
// تشغيل العمليات عند تحميل الصفحة
// ==========================================

document.addEventListener('DOMContentLoaded', () => {
    // تشغيل وظائف تسجيل الدخول إذا كان النموذج موجوداً
    const loginForm = document.getElementById('loginForm');
    if (loginForm) loginForm.addEventListener('submit', handleLogin);
    
    const toggleBtn = document.getElementById('togglePassword');
    if (toggleBtn) {
        toggleBtn.addEventListener('click', () => {
            const passInput = document.getElementById('password');
            passInput.type = passInput.type === 'password' ? 'text' : 'password';
        });
    }

    // تشغيل وظائف الرخصة إذا كنا في صفحة الرخصة
    if (document.getElementById('feesTableBody') || document.getElementById('violationsTableBody')) {
        loadLicenseData();
    }
});