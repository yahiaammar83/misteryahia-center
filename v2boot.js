/* v2boot.js — بيتحمّل بعد كود التطبيق: حراسة الأدوار + تشغيل الدخول والمزامنة */
(function () {
    'use strict';
    function wrap(name, fn) {
        const orig = window[name];
        if (typeof orig !== 'function') return;
        window[name] = function () { return fn(orig, arguments); };
    }
    const noTeacher = (msg) => function (orig, args) {
        if (V2.isTeacher()) { try { showToast(msg, 'error'); } catch (e) { } return; }
        return orig.apply(null, args);
    };
    const ownerOnly = (msg) => function (orig, args) {
        if (!V2.isOwner()) { try { showToast(msg, 'error'); } catch (e) { } return; }
        return orig.apply(null, args);
    };
    // الحذف (طالب أو بند مالي) لصاحب السنتر بس
    wrap('deleteStudent', ownerOnly('حذف الطالب من صلاحيات صاحب السنتر بس'));
    wrap('askDeleteFinance', ownerOnly('حذف البند المالي من صلاحيات صاحب السنتر بس'));
    wrap('doDeleteFinance', ownerOnly('حذف البند المالي من صلاحيات صاحب السنتر بس'));
    wrap('openAddStudentModal', noTeacher('إضافة الطلاب من صلاحيات صاحب السنتر أو المساعد'));
    wrap('openImport', noTeacher('الاستيراد من صلاحيات صاحب السنتر أو المساعد'));
    // المعلم: الحضور والدرجات لازم يكونوا على مجموعة من مجموعاته (مش «كل الطلاب»)
    wrap('openAddAttendanceModal', function (orig, args) {
        if (V2.isTeacher()) {
            const mine = (V2.session && V2.session.groups) || [];
            if (mine.length && typeof window.attFilter === 'function') window.attFilter(mine[0]);
        }
        return orig.apply(null, args);
    });
    // كل شاشات الفلوس مقفولة لغير صاحب السنتر، حتى لو اتنادت من مكان تاني
    const noMoney = function (orig, args) {
        if (!V2.canFinance()) { try { showToast('المالية لصاحب السنتر بس', 'error'); } catch (e) { } return; }
        return orig.apply(null, args);
    };
    ['spOpen', 'stuPayOpen', 'grpPayOpen', 'grpPayTab', 'openMonthReport', 'openBulkPayModal'].forEach(function (n) { wrap(n, noMoney); });
    wrap('switchTab', function (orig, args) {
        const t = args[0];
        if ((t === 'finances' || t === 'sessionpay') && !V2.canFinance()) { try { showToast('المالية لصاحب السنتر بس', 'error'); } catch (e) { } return; }
        if (t === 'staff' && !V2.canManageStaff()) { try { showToast('شاشة الفريق لصاحب السنتر أو مديرة السنتر', 'error'); } catch (e) { } return; }
        if (t === 'staff') {
            // بنفتح الشاشة على طول، وقايمة الفريق بتتحدث في الخلفية — عشان شبكة بطيئة ما تمنعش الفتح
            var opened = false;
            var openNow = function () { if (opened) return; opened = true; orig.apply(null, args); };
            try { V2.refreshStaff().then(openNow, openNow); } catch (e) { openNow(); }
            setTimeout(openNow, 1200);
            return;
        }
        return orig.apply(null, args);
    });
    // تابات الفلوس بتتشال من الشريط خالص لغير صاحب السنتر
    function hideMoneyTabs() {
        try {
            const ok = V2.canFinance();
            ['nav-sessionpay'].forEach(function (id) {
                const el = document.getElementById(id);
                if (el) el.style.display = ok ? '' : 'none';
            });
            const card = document.querySelector('[onclick*="switchTab(\'finances\')"]');
            if (card) card.style.display = ok ? '' : 'none';
        } catch (e) { }
    }
    if (V2.onChange) V2.onChange(hideMoneyTabs);
    // أول ما التطبيق يخلص تحميل، نشغّل الدخول والمزامنة
    setTimeout(function () { V2.boot(); }, 0);
    setTimeout(hideMoneyTabs, 300);
    setInterval(hideMoneyTabs, 1200);
})();

/* ===== تحديث التطبيق: لما نسخة جديدة تاخد التحكم، الصفحة تعيد التحميل مرة واحدة ===== */
(function () {
    if (!('serviceWorker' in navigator)) return;
    var hadController = !!navigator.serviceWorker.controller;
    var done = false;
    navigator.serviceWorker.addEventListener('controllerchange', function () {
        if (!hadController || done) return;      // أول تثبيت مش محتاج ريلود
        done = true;
        try { window.location.reload(); } catch (e) { }
    });
    navigator.serviceWorker.ready.then(function (reg) {
        try { reg.update(); } catch (e) { }
        setInterval(function () { try { reg.update(); } catch (e) { } }, 30 * 60 * 1000);
    }).catch(function () { });
})();
