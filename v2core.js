/* ============================================================
   مركز المستقبل — النسخة المشتركة (v2)
   طبقة: تخزين في الذاكرة + باكند (stub محلي / Supabase) + مزامنة + أدوار
   الملف ده بيتحمّل قبل كود التطبيق الأصلي، وبيدّي التطبيق بديل localStorage
   فكل الشاشات والوظائف القديمة تشتغل زي ما هي بالظبط.
   ============================================================ */
const V2 = (function () {
    'use strict';

    const DEVICE = window.localStorage;                 // تخزين الجهاز الحقيقي (كاش + طابور + جلسة)
    const SYNC_KEYS = ['center_students', 'center_teachers', 'center_gradegroups', 'center_attendance',
        'center_finances', 'center_gradebook', 'center_groupcolors', 'center_parentlog', 'center_questions',
        'center_staffsubj'];
    const CFG = Object.assign({
        backend: 'local',            // 'local' (stub للتجربة) أو 'supabase'
        supabaseUrl: '',
        supabaseAnonKey: '',
        pollSeconds: 12
    }, window.CENTER_V2_CONFIG || {});

    const API = { cfg: CFG, SYNC_KEYS, role: null, session: null, staff: null, net: 'online', lastError: null, pending: 0 };
    const mem = {};               // القيم الخام (نص) لكل مفتاح متزامن
    const listeners = [];

    /* ---------- 1) الذاكرة + الكاش ---------- */
    function loadCache() {
        let c = {};
        try { c = JSON.parse(DEVICE.getItem('center_v2_cache') || '{}') || {}; } catch (e) { c = {}; }
        Object.keys(c).forEach(k => { if (SYNC_KEYS.indexOf(k) !== -1 && typeof c[k] === 'string') mem[k] = c[k]; });
    }
    let cacheTimer = null;
    function saveCacheSoon() {
        if (cacheTimer) return;
        cacheTimer = setTimeout(() => {
            cacheTimer = null;
            try { DEVICE.setItem('center_v2_cache', JSON.stringify(mem)); } catch (e) { }
        }, 400);
    }
    function snapshot() { const o = {}; SYNC_KEYS.forEach(k => { if (k in mem) o[k] = mem[k]; }); return o; }
    function replaceAll(next, opts) {
        Object.keys(mem).forEach(k => { delete mem[k]; });
        Object.keys(next || {}).forEach(k => { if (SYNC_KEYS.indexOf(k) !== -1 && next[k] != null) mem[k] = next[k]; });
        saveCacheSoon();
        if (!opts || opts.render !== false) notify();
    }

    /* ---------- 2) بديل localStorage ---------- */
    const shim = {};
    function define(name, value) { Object.defineProperty(shim, name, { value: value, enumerable: false, configurable: false, writable: false }); }
    define('getItem', function (k) {
        k = String(k);
        if (SYNC_KEYS.indexOf(k) !== -1) return (k in mem) ? mem[k] : null;
        return DEVICE.getItem(k);
    });
    define('setItem', function (k, v) {
        k = String(k); v = String(v);
        if (SYNC_KEYS.indexOf(k) !== -1) {
            const prev = (k in mem) ? mem[k] : null;
            if (prev === v) return;
            mem[k] = v;
            saveCacheSoon();
            queueDiff(k, prev, v);
            return;
        }
        DEVICE.setItem(k, v);
    });
    define('removeItem', function (k) {
        k = String(k);
        if (SYNC_KEYS.indexOf(k) !== -1) {
            if (!(k in mem)) return;
            const prev = mem[k];
            delete mem[k];
            saveCacheSoon();
            queueDiff(k, prev, null);
            return;
        }
        DEVICE.removeItem(k);
    });
    define('clear', function () {
        SYNC_KEYS.forEach(k => { if (k in mem) { const p = mem[k]; delete mem[k]; queueDiff(k, p, null); } });
        saveCacheSoon();
        DEVICE.clear();
    });
    define('key', function (i) { const ks = Object.keys(shim); return i < ks.length ? ks[i] : null; });
    Object.defineProperty(shim, 'length', { get: function () { return Object.keys(shim).length; }, enumerable: false, configurable: false });
    API.shim = shim;
    API.mem = mem;
    API.snapshot = snapshot;
    API.replaceAll = replaceAll;

    /* ---------- 3) تحويل المجموعات لصفوف ---------- */
    // كل مجموعة (مفتاح center_*) بتتحول لصفوف في جدول واحد أو أكتر.
    const TABLE_OF = {
        center_students: 'students',
        center_teachers: 'teachers',
        center_gradegroups: 'groups',
        center_attendance: 'attendance',
        center_finances: 'finances',
        center_gradebook: 'gradebook',
        center_groupcolors: 'settings',
        center_parentlog: 'parentlog',
        center_questions: 'settings',
        center_staffsubj: 'settings'
    };
    function parse(v) { if (v == null) return null; try { return JSON.parse(v); } catch (e) { return null; } }
    function rowId(x) { return String(x == null ? '' : x); }
    function stripGroup(g) { const c = Object.assign({}, g); delete c.students; delete c.sessions; return c; }

    // يرجع [{t,id,group_id,data}] لكل صفوف مجموعة
    function rowsOf(key, value) {
        const out = [];
        const v = value;
        if (key === 'center_students') {
            (Array.isArray(v) ? v : []).forEach(s => out.push({ t: 'students', id: rowId(s.id), group_id: null, data: s }));
        } else if (key === 'center_teachers') {
            (Array.isArray(v) ? v : []).forEach(t => {
                const pay = {}; const prof = Object.assign({}, t);
                ['payType', 'payValue', 'payHist'].forEach(k => { if (k in prof) { pay[k] = prof[k]; delete prof[k]; } });
                out.push({ t: 'teachers', id: rowId(t.id), group_id: null, data: prof });
                out.push({ t: 'teacher_pay', id: rowId(t.id), group_id: null, data: pay });
            });
        } else if (key === 'center_gradegroups') {
            (Array.isArray(v) ? v : []).forEach(g => {
                out.push({ t: 'groups', id: rowId(g.id), group_id: rowId(g.id), data: stripGroup(g) });
                (g.students || []).forEach(e => out.push({ t: 'enrollments', id: rowId(e.id), group_id: rowId(g.id), student_id: rowId(e.sid), data: e }));
                (g.sessions || []).forEach(s => out.push({ t: 'sessions', id: rowId(s.id), group_id: rowId(g.id), data: s }));
            });
        } else if (key === 'center_attendance') {
            (Array.isArray(v) ? v : []).forEach(a => out.push({ t: 'attendance', id: rowId(a.id), group_id: a.groupId ? rowId(a.groupId) : null, student_id: rowId(a.studentId), date: a.date || null, data: a }));
        } else if (key === 'center_finances') {
            (Array.isArray(v) ? v : []).forEach(f => out.push({ t: 'finances', id: rowId(f.id), group_id: f.groupId ? rowId(f.groupId) : null, data: f }));
        } else if (key === 'center_gradebook') {
            const o = (v && typeof v === 'object') ? v : {};
            Object.keys(o).forEach(k => out.push({ t: 'gradebook', id: k, group_id: String(k).split('|')[0] || null, data: o[k] }));
        } else if (key === 'center_groupcolors') {
            out.push({ t: 'settings', id: 'groupcolors', group_id: null, data: v || {} });
        } else if (key === 'center_staffsubj') {
            // مادة كل حساب في صف settings واحد (staffsubj) — جدول الفريق مفيهوش عمود مادة
            out.push({ t: 'settings', id: 'staffsubj', group_id: null, data: v || {} });
        } else if (key === 'center_parentlog') {
            (Array.isArray(v) ? v : []).forEach(p => out.push({ t: 'parentlog', id: rowId(p.id), group_id: null, student_id: rowId(p.student), data: p }));
        } else if (key === 'center_questions') {
            // السؤال في صف q: ، ومفاتيح الإجابة (answer / note) في صف qk: منفصل
            // بوليسي قراءة qk: للمالك بس — المساعد بيشوف السؤال من غير الإجابة
            (Array.isArray(v) ? v : []).forEach(q => {
                const pub = Object.assign({}, q);
                const keyRow = {};
                ['answer', 'note'].forEach(f => { if (f in pub) { if (pub[f] !== '' && pub[f] != null) keyRow[f] = pub[f]; delete pub[f]; } });
                out.push({ t: 'settings', id: 'q:' + rowId(q.id), group_id: null, data: pub });
                if (Object.keys(keyRow).length) out.push({ t: 'settings', id: 'qk:' + rowId(q.id), group_id: null, data: keyRow });
            });
        }
        return out;
    }

    // فرق بين قيمتين لمجموعة واحدة → عمليات upsert/delete
    function diffKey(key, prevRaw, nextRaw) {
        const prev = parse(prevRaw) || (key === 'center_groupcolors' || key === 'center_gradebook' ? {} : []);
        const next = parse(nextRaw) || (key === 'center_groupcolors' || key === 'center_gradebook' ? {} : []);
        const a = {}; rowsOf(key, prev).forEach(r => { a[r.t + '|' + r.id + '|' + (r.group_id || '')] = r; });
        const b = {}; rowsOf(key, next).forEach(r => { b[r.t + '|' + r.id + '|' + (r.group_id || '')] = r; });
        const ops = [];
        Object.keys(b).forEach(k => {
            const nb = b[k], ob = a[k];
            if (!ob || JSON.stringify(ob.data) !== JSON.stringify(nb.data)) ops.push(Object.assign({}, nb, { del: false }));
        });
        // الحذف بيمشي بنفس بيانات الصف (العمود data مش بيقبل فاضي على السيرفر)
        Object.keys(a).forEach(k => { if (!b[k]) ops.push(Object.assign({}, a[k], { del: true })); });
        return ops;
    }

    /* ---------- 4) طابور المزامنة ---------- */
    let queue = [];
    function loadQueue() { try { queue = JSON.parse(DEVICE.getItem('center_v2_queue') || '[]') || []; } catch (e) { queue = []; } }
    function saveQueue() { try { DEVICE.setItem('center_v2_queue', JSON.stringify(queue)); } catch (e) { } API.pending = queue.length; paintStatus(); }
    function queueDiff(key, prevRaw, nextRaw) {
        if (!API.session) return;                       // قبل الدخول مفيش رفع
        // ألوان المجموعات حاجة شكلية: المعلم ممنوع يكتبها على السيرفر، فبتفضل على جهازه بس
        if (key === 'center_groupcolors' && API.session.role === 'teacher') return;
        // مواد الفريق: صاحب السنتر ومديرة السنتر بس اللي بيغيروها
        if (key === 'center_staffsubj' && !(API.session.role === 'owner' || API.session.role === 'manager')) return;
        // بنك الأسئلة للمالك بس: أي حساب تاني مابيرفعش صفوف أسئلة خالص
        if (key === 'center_questions' && API.session.role !== 'owner' && API.session.role !== 'manager') return;
        const ops = diffKey(key, prevRaw, nextRaw);
        if (!ops.length) return;
        ops.forEach(o => queue.push(o));
        saveQueue();
        flushSoon();
    }
    API.queue = function () { return queue.slice(); };
    API.diffKey = diffKey; API.rowsOf = rowsOf;

    /* ---------- 5) الباكند: stub محلي ---------- */
    // نفس الواجهة اللي Supabase بيقدمها، بس البيانات في الجهاز — للتجربة والاختبار.
    function stubState() {
        let s = null;
        try { s = JSON.parse(DEVICE.getItem('center_v2_stub') || 'null'); } catch (e) { s = null; }
        if (!s) s = { users: [], rows: {}, seq: 0, cursor: 0 };
        if (!s.rows) s.rows = {};
        return s;
    }
    function stubSave(s) { DEVICE.setItem('center_v2_stub', JSON.stringify(s)); }
    function stubStamp() { return new Date().toISOString() + '#' + (stubState().seq++); }
    function putRow(s, table, row) {
        if (!s.rows[table]) s.rows[table] = {};
        const key = table === 'enrollments' ? (row.group_id + '|' + row.id) : row.id;
        s.rows[table][key] = row;
    }
    function visibleRows(s, table, user) {
        const all = Object.keys(s.rows[table] || {}).map(k => s.rows[table][k]).filter(r => !r.deleted_at);
        if (!user) return [];
        // زي بوليسي القراءة على السيرفر: صفوف qk: (مفاتيح الإجابة) للمالك بس
        if (table === 'settings' && user.role !== 'owner' && user.role !== 'manager') return all.filter(r => String(r.id).indexOf('qk:') !== 0);
        if (user.role === 'owner' || user.role === 'assistant' || user.role === 'manager') return all;
        const my = user.groups || [];
        if (table === 'groups') return all.filter(r => my.indexOf(r.id) !== -1);
        if (table === 'enrollments' || table === 'sessions' || table === 'attendance' || table === 'gradebook') return all.filter(r => my.indexOf(r.group_id) !== -1);
        if (table === 'students') {
            const sids = {};
            Object.keys(s.rows.enrollments || {}).forEach(k => { const e = s.rows.enrollments[k]; if (my.indexOf(e.group_id) !== -1) sids[String(e.student_id)] = 1; });
            return all.filter(r => sids[String(r.id)]);
        }
        if (table === 'teachers') return all.filter(r => String(r.id) === String(user.teacherId || ''));
        if (table === 'teacher_pay' || table === 'finances' || table === 'staff' || table === 'staff_groups') return [];
        if (table === 'parentlog') {
            const sids = {};
            Object.keys(s.rows.enrollments || {}).forEach(k => { const e = s.rows.enrollments[k]; if (my.indexOf(e.group_id) !== -1) sids[String(e.student_id)] = 1; });
            return all.filter(r => sids[String(r.student_id)]);
        }
        return all; // teachers / settings
    }
    const localBackend = {
        kind: 'local',
        async currentSession() {
            let raw = null;
            try { raw = JSON.parse(DEVICE.getItem('center_v2_session') || 'null'); } catch (e) { raw = null; }
            if (!raw || !raw.username) return null;
            const s = stubState();
            const u = s.users.find(x => x.username === raw.username);
            if (!u) return null;
            return { userId: u.userId, username: u.username, name: u.name, role: u.role, groups: u.groups || [], teacherId: u.teacherId || null, backend: 'local' };
        },
        async signIn(username, password) {
            const s = stubState();
            const u = s.users.find(x => x.username === String(username || '').trim().toLowerCase());
            if (!u) return { ok: false, error: 'الاسم أو كلمة السر غلط' };
            if (u.password !== password) return { ok: false, error: 'الاسم أو كلمة السر غلط' };
            DEVICE.setItem('center_v2_session', JSON.stringify({ username: u.username }));
            return { ok: true, session: { userId: u.userId, username: u.username, name: u.name, role: u.role, groups: u.groups || [], teacherId: u.teacherId || null, backend: 'local' } };
        },
        async signOut() { DEVICE.removeItem('center_v2_session'); },
        async hasStaff() { return stubState().users.length > 0; },
        async createStaff(p) {
            const s = stubState();
            const un = String(p.username || '').trim().toLowerCase();
            if (!un) return { ok: false, error: 'اكتب اسم دخول' };
            if (s.users.some(x => x.username === un)) return { ok: false, error: 'اسم الدخول مستخدم قبل كده' };
            s.users.push({ userId: 'u' + (s.users.length + 1), username: un, password: p.password, name: p.name || un, role: p.role, groups: p.groups || [], teacherId: p.teacherId || null });
            stubSave(s);
            return { ok: true, userId: s.users[s.users.length - 1].userId };
        },
        async listStaff() {
            const s = stubState();
            return s.users.map(u => ({ userId: u.userId, username: u.username, name: u.name, role: u.role, groups: u.groups || [], teacherId: u.teacherId || null }));
        },
        async updateStaff(userId, patch) {
            const s = stubState();
            const u = s.users.find(x => x.userId === userId);
            if (!u) return { ok: false, error: 'الحساب مش موجود' };
            if (patch.password) u.password = patch.password;
            if (patch.name != null) u.name = patch.name;
            if (patch.role) u.role = patch.role;
            if (patch.groups) u.groups = patch.groups;
            if (patch.teacherId !== undefined) u.teacherId = patch.teacherId;
            stubSave(s); return { ok: true };
        },
        async setStaffPassword(username, password) {
            const s = stubState();
            const u = s.users.find(x => String(x.username).toLowerCase() === String(username).toLowerCase());
            if (!u) return { ok: false, error: 'الحساب مش موجود' };
            u.password = password; stubSave(s); return { ok: true };
        },
        async deleteStaff(userId) {
            const s = stubState();
            s.users = s.users.filter(x => x.userId !== userId);
            stubSave(s); return { ok: true };
        },
        async pullAll() {
            const s = stubState();
            const user = await this.currentSession();
            const tables = {};
            ['students', 'teachers', 'teacher_pay', 'groups', 'enrollments', 'sessions', 'attendance', 'gradebook', 'finances', 'settings', 'parentlog', 'staff', 'staff_groups'].forEach(t => { tables[t] = visibleRows(s, t, user); });
            return { tables, cursor: String(s.cursor) };
        },
        async pullSince() { return this.pullAll(); },
        async push(ops) {
            const s = stubState();
            const user = await this.currentSession();
            if (!user) return { ok: false, error: 'مش مسجل دخول' };
            const my = user.groups || [];
            for (const o of ops) {
                if (o.del && (o.t === 'students' || o.t === 'finances') && user.role !== 'owner' && user.role !== 'manager') return { ok: false, error: 'الحذف من صلاحيات صاحب السنتر أو مديرة السنتر بس' };
                if (user.role === 'teacher') {
                    const okTable = (o.t === 'attendance' || o.t === 'gradebook');
                    if (!okTable) return { ok: false, error: 'مش مسموح تعدّل ' + o.t };
                    if (my.indexOf(o.group_id) === -1) return { ok: false, error: 'المجموعة دي مش بتاعتك' };
                }
                putRow(s, o.t, { id: o.id, group_id: o.group_id || null, student_id: o.student_id || null, date: o.date || null, data: o.data, deleted_at: o.del ? new Date().toISOString() : null, updated_at: new Date().toISOString() + '#' + (s.seq++) });
            }
            stubSave(s);
            return { ok: true };
        }
    };
    /* ---------- 6) الباكند: Supabase ---------- */
    function internalEmail(username) { return 'u_' + String(username).toLowerCase().replace(/[^a-z0-9._-]/g, '') + '@center.example.com'; }
    let sbClient = null, sbAdminClient = null, sbLoad = null;
    function loadSupabase() {
        if (sbLoad) return sbLoad;
        sbLoad = new Promise((res, rej) => {
            if (window.supabase && window.supabase.createClient) return res();
            // النسخة المحلية الأول: بتتخزن مع التطبيق فبتشتغل من غير نت. والـCDN احتياطي.
            const tryLoad = (src, next) => {
                const s = document.createElement('script');
                s.src = src;
                s.onload = () => res();
                s.onerror = () => { if (next) next(); };
                document.head.appendChild(s);
            };
            tryLoad('supabase.js', () => tryLoad('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.120.0/dist/umd/supabase.js', () => rej(new Error('مش قادر أحمّل مكتبة الاتصال'))));
        });
        return sbLoad;
    }
    function sb() {
        if (!CFG.supabaseUrl || !CFG.supabaseAnonKey) throw new Error('إعدادات السيرفر ناقصة');
        if (!sbClient) sbClient = window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: true, autoRefreshToken: true } });
        return sbClient;
    }
    function clearProfile() { try { window.localStorage.removeItem('center_v2_profile'); } catch (e) { } }
    // عميل منفصل: إنشاء حساب جديد من غير ما يلمس جلسة صاحب السنتر
    function sbTemp() {
        return window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey, { auth: { persistSession: false, autoRefreshToken: false, storageKey: 'center_v2_tmp_' + Date.now() } });
    }
    // جداول البيانات اللي بتتسحب بالمزامنة (فيها updated_at و deleted_at).
    // staff / staff_groups بيتقروا لوحدهم من listStaff.
    const TABLES = ['students', 'teachers', 'teacher_pay', 'groups', 'enrollments', 'sessions', 'attendance', 'gradebook', 'finances', 'settings', 'parentlog'];
    // السحب بيقرا صفحة صفحة: Supabase بيرجع 1000 صف كحد أقصى للطلب الواحد،
    // والسحب القديم كان طلب واحد بس — فكان بياخد أول 1000 صف ويسقط الباقي،
    // وبعدها الاستبدال كان بيمسح من الجهاز كل صف مش في الـ1000 دول.
    const PULL_PAGE = 1000;
    async function pullOneTable(c, t, filter) {
        const acc = [];
        for (let from = 0; from < 200000; from += PULL_PAGE) {
            let q = c.from(t).select('*');
            q = filter === 'all' ? q.is('deleted_at', null) : q.gte('updated_at', filter);
            q = q.order('updated_at', { ascending: true }).order('id', { ascending: true }).range(from, from + PULL_PAGE - 1);
            const r = await q;
            if (r.error) throw new Error(t + ': ' + r.error.message);
            const rows = r.data || [];
            rows.forEach(x => acc.push(x));
            if (rows.length < PULL_PAGE) return { rows: acc, complete: true };
        }
        return { rows: acc, complete: false };
    }
    async function pullTablesPaged(filter) {
        await loadSupabase();
        const c = sb();
        const tables = {};
        let complete = true;
        for (const t of TABLES) {
            const r = await pullOneTable(c, t, filter);
            tables[t] = r.rows;
            if (!r.complete) complete = false;
        }
        return { tables: tables, complete: complete };
    }
    const supabaseBackend = {
        kind: 'supabase',
        async currentSession() {
            await loadSupabase();
            const c = sb();
            let g = null;
            try { g = await c.auth.getSession(); }
            catch (e) { API.authProblem = 'offline'; throw e; }        // مفيش شبكة أصلاً
            const u = g && g.data && g.data.session && g.data.session.user;
            if (!u) {
                if (!navigator.onLine) { API.authProblem = 'offline'; throw new Error('offline'); }
                // مفيش جلسة محفوظة/صالحة: بنحاول نجدد صريح عشان نفرّق بين «مفيش نت» و«السيرفر رفض»
                let r = null;
                try { r = await c.auth.refreshSession(); }
                catch (e) { API.authProblem = 'offline'; throw e; }
                const u2 = r && r.data && r.data.session && r.data.session.user;
                if (r && r.error) {
                    const msg = String((r.error && r.error.message) || r.error || '');
                    const st = Number((r.error && (r.error.status || r.error.statusCode)) || 0);
                    // السيرفر رفض صريح = رد بـ400/401/403. أي فشل تاني (شبكة/سيرفر واقف) يبقى «مفيش نت»
                    const rejected = (st === 400 || st === 401 || st === 403) && !/network|fetch|offline|load failed|timeout|abort/i.test(msg);
                    if (!navigator.onLine || !rejected) { API.authProblem = 'offline'; throw new Error(msg); }
                    API.authProblem = 'rejected';
                    return null;
                }
                if (!u2) { API.authProblem = 'offline'; throw new Error('مفيش جلسة'); }
                API.authProblem = '';
                return await this.profile(u2.id);
            }
            API.authProblem = '';
            return await this.profile(u.id);
        },
        async profile(userId) {
            const c = sb();
            const { data: st } = await c.from('staff').select('*').eq('user_id', userId).maybeSingle();
            if (!st) { clearProfile(); return null; }
            const { data: gs } = await c.from('staff_groups').select('group_id').eq('user_id', userId);
            const p = { userId: userId, username: st.username, name: st.name, role: st.role, groups: (gs || []).map(x => x.group_id), teacherId: st.teacher_id || null, backend: 'supabase' };
            // بنحفظ بروفايل الجلسة على الجهاز: التطبيق بيفتح بيه على طول من غير ما يستنى الشبكة
            try { window.localStorage.setItem('center_v2_profile', JSON.stringify(p)); } catch (e) { }
            return p;
        },
        cachedProfile() {
            try { const p = JSON.parse(window.localStorage.getItem('center_v2_profile') || 'null'); return (p && p.userId) ? p : null; } catch (e) { return null; }
        },
        async signIn(username, password) {
            await loadSupabase();
            const c = sb();
            const email = internalEmail(username);
            const r = await c.auth.signInWithPassword({ email: email, password: password });
            if (r.error) return { ok: false, error: 'الاسم أو كلمة السر غلط' };
            const p = await this.profile(r.data.user.id);
            if (!p) { await c.auth.signOut(); return { ok: false, error: 'الحساب مش متسجل في قايمة الفريق' }; }
            return { ok: true, session: p };
        },
        async signOut() { clearProfile(); try { await sb().auth.signOut(); } catch (e) { } },
        async hasStaff() {
            await loadSupabase();
            const c = sb();
            // الفحص لو فشل لأي سبب (شبكة، خطأ سيرفر، صلاحيات) بنفترض إن فيه حسابات:
            // شاشة «أول تشغيل» تظهر بس لما السيرفر يقول صريح إن مفيش ولا حساب.
            try {
                const rpc = await c.rpc('staff_exists');
                if (!rpc.error) return !!rpc.data;
            } catch (e) { return true; }
            try {
                const r = await c.from('staff').select('user_id').limit(1);
                if (r.error) return true;          // مش قادرين نتأكد: الدخول أأمن
                return !!(r.data && r.data.length);
            } catch (e) { return true; }
        },
        async createStaff(p) {
            await loadSupabase();
            const main = sb();
            const hasSession = !!(await main.auth.getSession()).data.session;
            const tmp = sbTemp();
            const email = internalEmail(p.username);
            let su = await tmp.auth.signUp({ email: email, password: p.password });
            let reusedLogin = false;
            if (su.error && /already|registered|exists/i.test(su.error.message || '')) {
                su = await tmp.auth.signInWithPassword({ email: email, password: p.password });
                if (su.error) return { ok: false, code: 'pass_mismatch', username: String(p.username || '').trim().toLowerCase(), error: 'اسم الدخول ده مستخدم بالفعل — افتح حسابه من الفريق وعدّله' };
                reusedLogin = true;   // الحساب ده موجود أصلاً وصاحب الباسورد دخل بيه
            }
            if (su.error) return { ok: false, error: su.error.message || 'مش قادر أعمل الحساب' };
            const uid = su.data && su.data.user && su.data.user.id;
            if (!uid) return { ok: false, error: 'الحساب اتعمل بس مش قادر أجيب رقمه' };
            // أول حساب (صاحب السنتر): بنكتب صف الفريق بجلسة الحساب الجديد نفسه.
            // أي حساب بعده: صاحب السنتر هو اللي بيكتبه من جلسته.
            const c = hasSession ? main : tmp;
            const uname = String(p.username || '').trim().toLowerCase();
            // الحساب ممكن يكون موجود أصلاً (محاولة قديمة اتقطعت في النص) — بنشوف قبل ما نكتب
            // عشان مفيش تصادم على staff_pkey ولا صفوف مكررة
            let existed = false;
            try {
                const cur = await c.from('staff').select('user_id').eq('user_id', uid).maybeSingle();
                existed = !!(cur && cur.data && cur.data.user_id);
            } catch (e) { }
            if (!existed) {
                // صف تاني بنفس اسم الدخول بس برقم مستخدم مختلف؟ بنقول له صريح بدل رسالة قاعدة البيانات
                try {
                    const byName = await c.from('staff').select('user_id').eq('username', uname).maybeSingle();
                    if (byName && byName.data && byName.data.user_id && byName.data.user_id !== uid) {
                        try { await tmp.auth.signOut(); } catch (e) { }
                        return { ok: false, error: 'اسم الدخول «' + uname + '» متسجل لحساب تاني في الفريق — اختار اسم دخول مختلف أو عدّل الحساب القديم' };
                    }
                } catch (e) { }
                const ins = await c.from('staff').insert({ user_id: uid, username: uname, name: p.name || p.username, role: p.role, teacher_id: p.teacherId || null });
                if (ins.error) {
                    const m = String(ins.error.message || '');
                    if (!/duplicate key|staff_pkey|staff_username_key/i.test(m)) {
                        try { await tmp.auth.signOut(); } catch (e) { }
                        return { ok: false, error: 'الحساب اتعمل بس الصلاحية مش اتسجلت: ' + m };
                    }
                    existed = true; // الصف موجود فعلاً — بنكمّل بتحديثه بدل ما نفشل
                }
            }
            if (existed) {
                // ممنوع: إنشاء حساب مش بيغيّر حساب موجود. ده اللي كان بيخلّي حساب صاحب السنتر يتحوّل بالغلط.
                try { await tmp.auth.signOut(); } catch (e) { }
                return { ok: false, code: 'exists', error: 'اسم الدخول ده مستخدم بالفعل — افتح حسابه من الفريق وعدّله' };
            }
            if (p.role === 'teacher' && (p.groups || []).length) {
                const rows = p.groups.map(g => ({ user_id: uid, group_id: g }));
                const gi = await c.from('staff_groups').insert(rows);
                if (gi.error) { try { await tmp.auth.signOut(); } catch (e) { } return { ok: false, error: 'الحساب اتعمل بس المجموعات مش اتسجلت: ' + gi.error.message }; }
            }
            try { await tmp.auth.signOut(); } catch (e) { }
            return { ok: true, userId: uid, existed: existed };
        },
        async listStaff() {
            await loadSupabase();
            const c = sb();
            const { data: st } = await c.from('staff').select('*');
            const { data: gs } = await c.from('staff_groups').select('*');
            return (st || []).map(s => ({ userId: s.user_id, username: s.username, name: s.name, role: s.role, teacherId: s.teacher_id, groups: (gs || []).filter(g => g.user_id === s.user_id).map(g => g.group_id) }));
        },
        async updateStaff(userId, patch) {
            await loadSupabase();
            const c = sb();
            // حماية صاحب السنتر: مفيش حد يقدر يحوّل حسابه لنوع تاني من الشاشة
            if (patch.role && patch.role !== 'owner') {
                try {
                    const cur = await c.from('staff').select('role, username').eq('user_id', userId).maybeSingle();
                    if (cur && cur.data && cur.data.role === 'owner') {
                        return { ok: false, code: 'owner_guard', error: 'حساب صاحب السنتر مش بيتغيّر نوعه — لو ده مطلوب اعمله من قاعدة البيانات بس' };
                    }
                } catch (e) { }
            }
            const row = {};
            if (patch.name != null) row.name = patch.name;
            if (patch.role) row.role = patch.role;
            if (patch.teacherId !== undefined) row.teacher_id = patch.teacherId;
            if (Object.keys(row).length) {
                const r = await c.from('staff').update(row).eq('user_id', userId);
                if (r.error) return { ok: false, error: r.error.message };
            }
            if (patch.groups) {
                await c.from('staff_groups').delete().eq('user_id', userId);
                if (patch.groups.length) {
                    const r2 = await c.from('staff_groups').insert(patch.groups.map(g => ({ user_id: userId, group_id: g })));
                    if (r2.error) return { ok: false, error: r2.error.message };
                }
            }
            return { ok: true };
        },
        async setStaffPassword(username, password) {
            await loadSupabase();
            const c = sb();
            const r = await c.rpc('set_staff_password', { p_username: String(username || '').toLowerCase(), p_password: String(password || '') });
            if (r.error) {
                const m = String(r.error.message || '');
                if (/Could not find the function|does not exist|PGRST202|schema cache/i.test(m)) return { ok: false, error: 'الخاصية دي محتاجة تشغّل صفحة «كود الجداول» في Supabase مرة واحدة' };
                return { ok: false, error: m };
            }
            return { ok: true };
        },
        async deleteStaff(userId, username) {
            await loadSupabase();
            const c = sb();
            let freed = false, note = '';
            // بنشيل حساب الدخول نفسه (auth) مش صف الفريق بس — عشان اسم الدخول يتحرر وميفضلش حساب معلّق
            if (username) {
                const rp = await c.rpc('delete_staff_account', { p_username: String(username).toLowerCase() });
                if (!rp.error) freed = true;
                else if (!/Could not find the function|does not exist|PGRST202|schema cache/i.test(String(rp.error.message || ''))) note = String(rp.error.message || '');
            }
            await c.from('staff_groups').delete().eq('user_id', userId);
            const r = await c.from('staff').delete().eq('user_id', userId);
            if (r.error) return { ok: false, error: r.error.message };
            if (!freed) return { ok: true, warning: note || 'اتحذف من الفريق، بس اسم الدخول لسه محجوز على السيرفر — شغّل صفحة «كود الجداول» مرة واحدة عشان يتحرر.' };
            return { ok: true, freed: true };
        },
        // كل الجداول بتتسحب مع بعض (مش واحدة ورا التانية) — الدخول بيخلص في ثانية تقريباً
        async pullAll() {
            const r = await pullTablesPaged('all');
            return { tables: r.tables, cursor: maxUpdated(r.tables), complete: r.complete };
        },
        async pullSince(cursor) {
            if (!cursor) return this.pullAll();
            // بنرجع 5 دقايق لورا: updated_at بيتكتب من ساعة الأجهزة، وأي فرق في الساعة
            // (أو صف بنفس اللحظة) كان بيخلي الصف ما يوصلش للجهاز ده خالص.
            const t = Date.parse(cursor);
            const from = isNaN(t) ? cursor : new Date(t - 5 * 60 * 1000).toISOString();
            const r = await pullTablesPaged(from);
            return { tables: r.tables, cursor: maxUpdated(r.tables) || cursor, complete: r.complete };
        },
        async push(ops) {
            await loadSupabase();
            const c = sb();
            const byTable = {};
            ops.forEach(o => { (byTable[o.t] = byTable[o.t] || []).push(o); });
            for (const t of Object.keys(byTable)) {
                // نفس الصف مرتين في نفس الطلب بيرجّع من السيرفر: ON CONFLICT DO UPDATE cannot affect row a second time
                // (بيحصل لو استيرادين اتصفّوا في الطابور) — بنسيب الأحدث ونشيل الباقي
                const seen = {}, list = [];
                byTable[t].forEach(o => {
                    const k = String(o.id) + '|' + String(o.group_id || '');
                    if (k in seen) list[seen[k]] = o; else { seen[k] = list.length; list.push(o); }
                });
                const rows = list.map(o => {
                    // updated_at لازم يتبعت مع كل تغيير: القيمة الافتراضية في الجدول بتتحسب وقت الإضافة بس،
                    // فالتعديل على صف موجود كان بيسيب updated_at قديم والسحب الجزئي ما كانش بيوصله لجهاز تاني
                    const r = { id: o.id, data: o.data, deleted_at: o.del ? new Date().toISOString() : null, updated_at: new Date().toISOString() };
                    if (t === 'enrollments') { r.group_id = o.group_id; r.student_id = o.student_id || null; }
                    if (['attendance', 'gradebook', 'sessions', 'groups', 'finances', 'parentlog'].indexOf(t) !== -1) r.group_id = o.group_id || null;
                    if (t === 'attendance') { r.student_id = o.student_id || null; r.date = o.date || null; }
                    if (t === 'parentlog') r.student_id = o.student_id || null;
                    return r;
                });
                const onConflict = (t === 'enrollments') ? 'group_id,id' : 'id';
                // دفعات صغيرة: طلب واحد فيه مئات الصفوف كان بيقع على نت الموبايل ويعلّق الطابور كله
                for (let i = 0; i < rows.length; i += 40) {
                    const { error } = await c.from(t).upsert(rows.slice(i, i + 40), { onConflict: onConflict });
                    if (error) return { ok: false, error: t + ': ' + error.message };
                }
            }
            return { ok: true };
        }
    };

    // علامة المزامنة = أكبر updated_at جاي من السيرفر (مش ساعة التليفون)
    function maxUpdated(tables) {
        let max = null;
        TABLES.forEach(t => (tables[t] || []).forEach(r => { if (r && r.updated_at && (!max || String(r.updated_at) > String(max))) max = r.updated_at; }));
        return max;
    }

    let backend = localBackend;
    API.backend = function () { return backend; };

    /* ---------- 7) الصفوف → المجموعات (الشكل اللي التطبيق فاهمه) ---------- */
    function tablesToCollections(tables) {
        const T = tables || {};
        const rows = (n) => (T[n] || []).filter(r => !r.deleted_at);
        const out = {};
        const students = rows('students').map(r => r.data).filter(Boolean);
        const pay = {}; rows('teacher_pay').forEach(r => { pay[r.id] = r.data || {}; });
        const teachers = rows('teachers').map(r => Object.assign({}, r.data, pay[r.id] || {})).filter(Boolean);
        const enr = {}; rows('enrollments').forEach(r => { (enr[r.group_id] = enr[r.group_id] || []).push(r.data); });
        const ses = {}; rows('sessions').forEach(r => { (ses[r.group_id] = ses[r.group_id] || []).push(r.data); });
        const groups = rows('groups').map(r => {
            const g = Object.assign({}, r.data);
            g.students = (enr[r.id] || []).filter(Boolean);
            g.sessions = (ses[r.id] || []).filter(Boolean).sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
            return g;
        }).filter(Boolean);
        const attendance = rows('attendance').map(r => r.data).filter(Boolean);
        const finances = rows('finances').map(r => r.data).filter(Boolean);
        const parentlog = rows('parentlog').map(r => r.data).filter(Boolean);
        const book = {}; rows('gradebook').forEach(r => { book[r.id] = r.data; });
        const colorsRow = rows('settings').find(r => r.id === 'groupcolors');
        out.center_students = students;
        out.center_teachers = teachers;
        out.center_gradegroups = groups;
        out.center_attendance = attendance;
        out.center_finances = finances;
        out.center_gradebook = book;
        out.center_parentlog = parentlog;
        out.center_groupcolors = (colorsRow && colorsRow.data) || {};
        const subjRow = rows('settings').find(r => r.id === 'staffsubj');
        out.center_staffsubj = (subjRow && subjRow.data) || {};
        // بنك الأسئلة: صفوف جدول settings اللي بتبدأ بـ q:
        const qrows = rows('settings').filter(r => String(r.id).indexOf('q:') === 0).map(r => Object.assign({}, r.data)).filter(Boolean);
        // مفاتيح الإجابة في صفوف qk: — بترجع للسؤال لو الحساب شايفها (المالك بس)
        rows('settings').forEach(r => {
            const rid = String(r.id);
            if (rid.indexOf('qk:') !== 0 || !r.data) return;
            const qid = rid.slice(3);
            const q = qrows.find(x => String(x.id) === qid);
            if (q) Object.assign(q, r.data);
        });
        if (qrows.length) out.center_questions = qrows;
        return out;
    }
    API.tablesToCollections = tablesToCollections;

    // بنحتفظ بكل صفوف السيرفر عندنا، والسحب الجزئي بيدمج الجديد فيهم (مش بيستبدل الكل)
    let srvRows = null;
    function rowKeyOf(t, r) { return t === 'enrollments' ? (r.group_id + '|' + r.id) : r.id; }
    function applyTables(tables, full) {
        if (full || !srvRows) srvRows = {};
        Object.keys(tables || {}).forEach(t => {
            const m = srvRows[t] = srvRows[t] || {};
            (tables[t] || []).forEach(r => { if (r && r.id != null) m[rowKeyOf(t, r)] = r; });
        });
        const plain = {};
        Object.keys(srvRows).forEach(t => { plain[t] = Object.keys(srvRows[t]).map(k => srvRows[t][k]); });
        const cols = tablesToCollections(plain);
        const next = {};
        Object.keys(cols).forEach(k => { next[k] = JSON.stringify(cols[k]); });
        // لو مفيش أي تغيير حقيقي في البيانات: منعملش إعادة رسم كاملة للشاشة.
        // قبل كده كل سحب (كل 12 ثانية) كان بيعيد بناء الشاشة اللي هو واقف عليها.
        let same = true;
        for (let i = 0; i < SYNC_KEYS.length; i++) {
            const k = SYNC_KEYS[i];
            const cur = (k in mem) ? mem[k] : null;
            const nv = (k in next) ? next[k] : null;
            if (cur !== nv) { same = false; break; }
        }
        if (same) return;
        replaceAll(next);
    }
    API.resetServerRows = function () { srvRows = null; };
    /* ---------- 8) محرك المزامنة ---------- */
    function notify() { listeners.forEach(f => { try { f(); } catch (e) { } }); }
    API.onChange = function (f) { listeners.push(f); };
    function render() {
        try { if (typeof window.renderContent === 'function') window.renderContent(); } catch (e) { }
        paintStatus();
    }
    let flushTimer = null, flushing = false, lastSyncAt = null, cursor = null, flushFails = 0;
    function flushSoon() { if (flushTimer) return; flushTimer = setTimeout(() => { flushTimer = null; flush(); }, 350); }
    async function flush() {
        if (flushing || !API.session || !queue.length) { paintStatus(); return; }
        if (!navigator.onLine) { API.net = 'offline'; paintStatus(); return; }
        flushing = true;
        const batch = queue.slice();
        try {
            // قبل أي رفع: لازم جلسة دخول سارية فعلاً. من غيرها الطلب بيروح للسيرفر باسم anon
            // وبيرجع «permission denied» — وكانت الصفوف بتتحسب مرفوضة نهائي بدل ما تفضل مستنية.
            if (backend.kind === 'supabase') {
                let hasSess = false;
                try { const g = await sb().auth.getSession(); hasSess = !!(g && g.data && g.data.session); } catch (e) { hasSess = false; }
                if (!hasSess) {
                    API.net = 'error';
                    API.lastError = 'الجلسة مش سارية — الشغل محفوظ ومستني الدخول';
                    flushing = false; paintStatus(); return;
                }
            }
            const r = await backend.push(batch);
            if (r && r.ok) {
                queue = queue.slice(batch.length);
                saveQueue(); API.net = 'online'; API.lastError = null; flushFails = 0;
                lastSyncAt = new Date();
                if (queue.length) flushSoon();
            } else {
                const msg = (r && r.error) || 'الرفع فشل';
                if (isPermanent(msg)) { await dropBadOps(batch); flushFails = 0; }
                else {
                    flushFails++;
                    API.net = 'error'; API.lastError = msg;
                    // نفس الدفعة بتفشل مرتين ورا بعض والنت شغال: بنجرّب كل عملية لوحدها
                    // عشان عملية واحدة بايظة ما تقفلش المزامنة كلها (كان بيخلّي الشريط الأحمر ثابت)
                    if (flushFails >= 2 && navigator.onLine) { await dropBadOps(batch); flushFails = 0; }
                }
            }
        } catch (e) {
            API.net = 'error'; API.lastError = e.message || String(e);
        }
        flushing = false;
        paintStatus();
    }
    // خطأ دائم = السيرفر رافض التغيير نفسه (صلاحية أو قيد) — مش هيعدي لو استنينا
    function isPermanent(msg) {
        return /row-level security|permission denied|violates|constraint|does not exist|invalid input|null value|cannot affect row a second time|duplicate key value|21000|22P02/i.test(String(msg || ''));
    }
    // بنجرّب كل عملية لوحدها: اللي بتنجح بتتشال، واللي مرفوضة نهائياً بتتسقط،
    // والباقي (مشكلة نت) بيفضل في الطابور. كده عملية واحدة مرفوضة مش بتعلّق الشغل كله.
    async function dropBadOps(batch) {
        let doneCount = 0, dropped = 0, kept = 0;
        const droppedOps = [];
        for (let i = 0; i < batch.length; i++) {
            const op = batch[i];
            let one = null;
            try { one = await backend.push([op]); } catch (e) { kept = batch.length - i; break; }
            if (one && one.ok) { doneCount++; continue; }
            if (isPermanent(one && one.error)) { dropped++; doneCount++; droppedOps.push({ op: op, error: String((one && one.error) || '') }); continue; }
            kept = batch.length - i;
            break;
        }
        if (doneCount) queue = queue.slice(doneCount);
        saveQueue();
        // اللي السيرفر رفضه مش بيتمسح من الدنيا: بيتحفظ على الجهاز عشان يتشاف ويتعاد
        if (droppedOps.length) saveFailedOps(droppedOps);
        API.lastError = dropped ? ('اترفض ' + dropped + ' تغيير من السيرفر — محفوظ عندك في «تغييرات مرفوضة»') : null;
        if (dropped) {
            // التغيير مش هيوصل للسيرفر — لازم المستخدم يعرف فوراً بدل ما يفتكره اتحفظ
            try { if (typeof showToast === 'function') showToast('التغيير ده اترفض من السيرفر (' + dropped + ') — مش اتحفظ', 'error'); } catch (e) { }
        }
        API.net = kept ? 'error' : 'online';
        if (!kept) lastSyncAt = new Date();
    }
    // تغييرات السيرفر رفضها: بتتحفظ على الجهاز بدل ما تضيع
    function failedOps() { try { return JSON.parse(DEVICE.getItem('center_v2_failed') || '[]') || []; } catch (e) { return []; } }
    function saveFailedOps(list) {
        try {
            const prev = failedOps();
            list.forEach(d => prev.push({ at: new Date().toISOString(), t: (d.op && d.op.t) || '', id: (d.op && d.op.id) || '', op: d.op, error: d.error }));
            DEVICE.setItem('center_v2_failed', JSON.stringify(prev.slice(-300)));
        } catch (e) { }
    }
    API.failedOps = failedOps;
    // نعيد اللي اترفض على الطابور تاني (بعد ما المشكلة تتصلح)
    API.retryFailed = function () {
        const list = failedOps();
        if (!list.length) return 0;
        list.forEach(d => { if (d.op) queue.push(d.op); });
        try { DEVICE.removeItem('center_v2_failed'); } catch (e) { }
        saveQueue(); flushSoon(); paintStatus();
        return list.length;
    };
    let pulling = false, sessionReady = false, needPull = false;
    async function waitIdle(maxMs) {
        const t0 = Date.now();
        while (pulling && Date.now() - t0 < (maxMs || 10000)) await new Promise(r => setTimeout(r, 150));
    }
    async function pull(full) {
        if (!sessionReady) return;                 // مفيش سحب قبل ما الجلسة تستقر
        if (!API.session || !navigator.onLine) { API.net = navigator.onLine ? API.net : 'offline'; paintStatus(); return; }
        if (pulling) { needPull = needPull || !!full; return; }   // سحب واحد بس في نفس الوقت — والطلب الجديد بيتنفذ بعده
        pulling = true;
        let lastErr = null;
        for (let attempt = 0; attempt < 3; attempt++) {
            try {
                const useFull = !!full && attempt === 0;
                const res = useFull ? await backend.pullAll() : await backend.pullSince(cursor);
                API.lastPull = { at: new Date().toISOString(), full: !!full, attempt: attempt, counts: (function () { const o = {}; Object.keys(res.tables || {}).forEach(k => { o[k] = (res.tables[k] || []).length; }); return o; })() };
                cursor = res.cursor || cursor;
                // الاستبدال بس لما السحب يبقى كامل (كل الصفحات رجعت). لو ناقص، دمج بس —
                // عشان سحب مقطوع ما يمسحش صفوف موجودة على الجهاز.
                const safeFull = useFull && res.complete !== false;
                API.lastPullComplete = res.complete !== false;
                applyTables(res.tables, safeFull);
                lastSyncAt = new Date(); API.net = 'online'; API.lastError = null; lastErr = null;
                if (useFull) API.lastFullAt = Date.now();
                break;
            } catch (e) {
                lastErr = e;
                API.lastPull = { at: new Date().toISOString(), full: !!full, attempt: attempt, error: String(e && e.message || e) };
                // أول ثانية بعد الدخول ممكن التوكن لسه بيتركب — بنستنى ونعيد
                await new Promise(r => setTimeout(r, 900));
            }
        }
        if (lastErr) { API.net = 'error'; API.lastError = lastErr.message || String(lastErr); }
        pulling = false;
        paintStatus();
        if (needPull) { const f = needPull; needPull = false; await pull(f); }
    }
    API.flush = flush; API.pull = pull;
    API.pullFull = function () { cursor = null; return pull(true); };
    // قراءة صفوف جدول واحد من السيرفر مباشرة (للتحقق إن الكتابة وصلت فعلًا)
    API.readRows = async function (table, opts) {
        try {
            if (!API.session) return { ok: false, error: 'مش مسجل دخول' };
            await loadSupabase();
            const c = sb();
            let q = c.from(table).select('*');
            opts = opts || {};
            if (opts.eq) Object.keys(opts.eq).forEach(k => { q = q.eq(k, opts.eq[k]); });
            const r = await q;
            if (r.error) return { ok: false, error: r.error.message };
            return { ok: true, rows: r.data || [] };
        } catch (e) { return { ok: false, error: String((e && e.message) || e) }; }
    };
    // نوع الحساب (ومادته) بيتقرا من السيرفر كل شوية — عشان تغيير النوع في قاعدة البيانات يوصل من غير خروج ودخول
    let roleTimer = null, roleBusy = false;
    async function refreshRole() {
        if (!API.session || roleBusy || document.hidden) return;
        roleBusy = true;
        try {
            const s = await backend.currentSession();
            if (s && API.session && (s.role !== API.session.role || s.name !== API.session.name || String(s.teacherId || '') !== String(API.session.teacherId || ''))) {
                API.session = s;
                try { render(); } catch (e) { }
                paintStatus();
            }
        } catch (e) { }
        roleBusy = false;
    }
    API.refreshRole = refreshRole;
    function startRoleWatch() {
        if (roleTimer) clearInterval(roleTimer);
        roleTimer = setInterval(refreshRole, 120000);
        document.addEventListener('visibilitychange', function () { if (!document.hidden) refreshRole(); });
    }
    let pollTimer = null;
    function startPolling() {
        if (pollTimer) clearInterval(pollTimer);
        pollTimer = setInterval(async () => {
            if (document.hidden || !API.session) return;
            await flush();
            await pull(false);
        }, Math.max(5, CFG.pollSeconds) * 1000);
    }
    window.addEventListener('online', async () => {
        API.net = 'online'; paintStatus();
        // رجوع النت: نجدد الجلسة بهدوء في الخلفية (من غير أي طلب دخول)، وبعدها نرفع ونحدّث
        try { await refreshRole(); } catch (e) { }
        await flush(); await pull(false);
    });
    window.addEventListener('offline', () => { API.net = 'offline'; paintStatus(); });
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', async () => {
        if (document.hidden) { hiddenAt = Date.now(); return; }
        if (!API.session) return;
        await flush();
        // رجع بعد أكتر من 5 دقايق؟ سحب كامل — السحب الجزئي كان بيسيب الجهاز ناقص صفوف
        if (hiddenAt && Date.now() - hiddenAt > 5 * 60 * 1000) { cursor = null; await pull(true); }
        else await pull(false);
        hiddenAt = 0;
    });

    /* ---------- 9) شريط الحالة ---------- */
    function paintStatus() {
        const el = document.getElementById('v2-status');
        if (!el) return;
        const who = API.session ? (API.session.name || API.session.username) : '';
        const roleTxt = API.session ? roleLabel(API.session.role) : '';
        let state = '', cls = 'bg-slate-100 text-slate-600';
        if (!navigator.onLine || API.net === 'offline') { state = 'مفيش نت · الشغل محفوظ وهيرفع لما يرجع'; cls = 'bg-amber-100 text-amber-800'; }
        else if (API.net === 'error') {
            state = 'فيه مشكلة في المزامنة' + (queue.length ? ' · ' + queue.length + ' في الانتظار' : '');
            cls = 'bg-rose-100 text-rose-700';
        }
        else if (queue.length) { state = queue.length + ' تغيير في الانتظار'; cls = 'bg-amber-50 text-amber-700'; }
        else if (failedOps().length) { state = failedOps().length + ' تغيير السيرفر رفضه (محفوظ)'; cls = 'bg-rose-100 text-rose-700'; }
        else if (lastSyncAt) { state = 'متزامن ' + lastSyncAt.toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }); cls = 'bg-emerald-50 text-emerald-700'; }
        el.className = 'fixed top-0 left-0 right-0 z-40 text-[10px] font-bold px-3 py-1 flex items-center justify-between ' + cls;
        el.innerHTML = '<span>' + (who ? who + ' · ' + roleTxt : '') + '</span><span>' + state + '</span>';
        el.style.display = API.session ? 'flex' : 'none';
        // الضغط على الشريط بيوريك نص آخر خطأ جاي من السيرفر — عشان المشكلة تتشخص من الموبايل نفسه
        el.title = API.lastError || '';
        el.onclick = function () {
            const f = failedOps();
            if (f.length && !queue.length) {
                try {
                    const lines = f.slice(-8).map(x => '• ' + (x.t || '') + ' ' + (x.id || '') + ' — ' + String(x.error || '').slice(0, 120)).join('\n');
                    if (confirm('فيه ' + f.length + ' تغيير السيرفر رفضه، ومحفوظ على الجهاز:\n\n' + lines + '\n\nتحاول ترفعهم تاني؟')) {
                        const n = API.retryFailed();
                        try { if (typeof showToast === 'function') showToast('حطيت ' + n + ' تغيير في الطابور تاني'); } catch (e) { }
                    }
                } catch (e) { }
                return;
            }
            if (API.lastError) { try { alert('آخر خطأ في المزامنة:\n' + API.lastError + (queue.length ? '\n\nعدد التغييرات المنتظرة: ' + queue.length : '')); } catch (e) { } }
        };
    }
    function roleLabel(r) { return r === 'owner' ? 'صاحب السنتر' : (r === 'manager' ? 'مديرة السنتر' : (r === 'assistant' ? 'مساعد' : 'معلم')); }
    API.roleLabel = roleLabel;
    // الفلوس لصاحب السنتر بس (المساعد والمعلم: حضور ودرجات وطلاب)
    API.canFinance = function () { return !!(API.session && (API.session.role === 'owner' || API.session.role === 'manager')); };
    API.isManager = function () { return !!(API.session && API.session.role === 'manager'); };
    API.canManageStaff = function () { return !!(API.session && (API.session.role === 'owner' || API.session.role === 'manager')); };
    API.isOwner = function () { return API.session && API.session.role === 'owner'; };
    API.isTeacher = function () { return API.session && API.session.role === 'teacher'; };

    /* ---------- 10) شاشة الدخول ---------- */
    function gateEl() {
        let g = document.getElementById('v2-gate');
        if (!g) {
            g = document.createElement('div');
            g.id = 'v2-gate';
            g.className = 'fixed inset-0 z-[60] bg-slate-900/70 backdrop-blur-sm flex items-end sm:items-center justify-center';
            document.body.appendChild(g);
        }
        return g;
    }
    function hideGate() { const g = document.getElementById('v2-gate'); if (g) g.remove(); }
    const gateCls = {
        card: 'bg-white w-full max-w-md rounded-t-3xl sm:rounded-3xl p-6 shadow-2xl max-h-[92vh] overflow-y-auto',
        inp: 'w-full bg-slate-50 border border-slate-200 rounded-xl p-3 text-sm outline-none focus:border-indigo-500 mb-3',
        lbl: 'block text-xs font-bold text-slate-600 mb-1.5',
        btn: 'w-full bg-indigo-600 text-white py-3 rounded-xl text-sm font-black shadow-md shadow-indigo-200'
    };
    function showLogin(msg) {
        const g = gateEl();
        g.innerHTML = `<div class="${gateCls.card}" dir="rtl">
            <div class="text-center mb-5">
                <div class="w-14 h-14 mx-auto rounded-2xl bg-indigo-50 text-indigo-600 flex items-center justify-center mb-3"><i class="fa-solid fa-lock text-xl"></i></div>
                <h2 class="text-lg font-black text-slate-800">سنتر المستقبل</h2>
                <p class="text-[11px] text-slate-400 mt-1">ادخل باسم الدخول اللي صاحب السنتر اداهولك</p>
            </div>
            ${msg ? `<div class="bg-rose-50 border border-rose-200 text-rose-700 text-[11px] font-bold rounded-xl p-2.5 mb-3">${msg}</div>` : ''}
            <label class="${gateCls.lbl}">اسم الدخول</label>
            <input id="v2-u" class="${gateCls.inp}" autocapitalize="none" autocomplete="username" dir="ltr">
            <label class="${gateCls.lbl}">كلمة السر</label>
            <input id="v2-p" type="password" class="${gateCls.inp}" autocomplete="current-password" dir="ltr">
            <button id="v2-go" class="${gateCls.btn}">دخول</button>
            <p id="v2-err" class="text-[11px] font-bold text-rose-600 mt-3 text-center"></p>
        </div>`;
        document.getElementById('v2-go').onclick = doLogin;
        document.getElementById('v2-p').onkeydown = (e) => { if (e.key === 'Enter') doLogin(); };
    }
    async function doLogin() {
        const u = document.getElementById('v2-u').value.trim();
        const p = document.getElementById('v2-p').value;
        const err = document.getElementById('v2-err');
        if (!u || !p) { err.textContent = 'اكتب الاسم وكلمة السر'; return; }
        err.textContent = 'بستنى...';
        try {
            const r = await backend.signIn(u, p);
            if (!r.ok) { err.textContent = r.error || 'الدخول فشل'; return; }
            API.session = r.session;
            await afterLogin();
        } catch (e) { err.textContent = e.message || 'مش قادر أدخل'; }
    }
    function showBootstrap() {
        const g = gateEl();
        g.innerHTML = `<div class="${gateCls.card}" dir="rtl">
            <div class="text-center mb-4">
                <div class="w-14 h-14 mx-auto rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center mb-3"><i class="fa-solid fa-user-shield text-xl"></i></div>
                <h2 class="text-lg font-black text-slate-800">أول تشغيل</h2>
                <p class="text-[11px] text-slate-400 mt-1 leading-5">اعمل حساب صاحب السنتر. الحساب ده بيشوف كل حاجة وبيعمل حسابات الفريق.</p>
            </div>
            <label class="${gateCls.lbl}">الاسم</label>
            <input id="v2-n" class="${gateCls.inp}" placeholder="مستر يحيى">
            <label class="${gateCls.lbl}">اسم الدخول (حروف إنجليزي وأرقام)</label>
            <input id="v2-u" class="${gateCls.inp}" dir="ltr" autocapitalize="none">
            <label class="${gateCls.lbl}">كلمة السر</label>
            <input id="v2-p" type="password" class="${gateCls.inp}" dir="ltr">
            <button id="v2-go" class="${gateCls.btn}">اعمل الحساب وابدأ</button>
            <p id="v2-err" class="text-[11px] font-bold text-rose-600 mt-3 text-center"></p>
            <div class="mt-4 pt-3 border-t border-slate-100 text-center">
                <p class="text-[11px] text-slate-500 leading-5">السنتر شغال وعندك حساب بالفعل؟ متعملش حساب جديد — الحساب الجديد بيعمل صاحب سنتر تاني.</p>
                <button id="v2-have" class="mt-2 w-full py-3 rounded-xl bg-white border border-indigo-200 text-indigo-700 text-sm font-black">عندي حساب بالفعل — دخول</button>
            </div>
        </div>`;
        const have = document.getElementById('v2-have');
        if (have) have.onclick = function () { showLogin(); };
        document.getElementById('v2-go').onclick = async () => {
            const n = document.getElementById('v2-n').value.trim();
            const u = document.getElementById('v2-u').value.trim().toLowerCase();
            const p = document.getElementById('v2-p').value;
            const err = document.getElementById('v2-err');
            if (!u || !p) { err.textContent = 'اكتب اسم الدخول وكلمة السر'; return; }
            if (!/^[a-z0-9._-]{3,}$/.test(u)) { err.textContent = 'اسم الدخول 3 حروف على الأقل، إنجليزي وأرقام بس'; return; }
            if (p.length < 6) { err.textContent = 'كلمة السر 6 حروف على الأقل'; return; }
            err.textContent = 'بستنى...';
            const c = await backend.createStaff({ username: u, password: p, name: n || u, role: 'owner', groups: [] });
            if (!c.ok) { err.textContent = c.error || 'مش قادر أعمل الحساب'; return; }
            const r = await backend.signIn(u, p);
            if (!r.ok) { err.textContent = r.error || 'الدخول فشل'; return; }
            API.session = r.session;
            await afterLogin();
        };
    }
    async function afterLogin() {
        sessionReady = false;
        hideGate();
        // أول رسم فورًا من الكاش اللي على الجهاز — الشاشة بتظهر من غير ما تستنى الشبكة
        try { render(); } catch (e) { }
        paintStatus();
        await new Promise(r => setTimeout(r, 300));   // فرصة للجلسة إنها تستقر قبل أول سحب
        sessionReady = true;
        cursor = null;                                 // أول سحب بعد الدخول لازم يكون كامل
        const t0 = Date.now();
        for (let i = 0; i < 4; i++) {
            await waitIdle(15000);
            await pull(true);
            const lp = API.lastPull || {};
            if (lp.full && !lp.error && Date.parse(lp.at || 0) >= t0) break;
            await new Promise(r => setTimeout(r, 700));
        }
        render();
        // بيانات الفريق بتتجاب في الخلفية — مش بتوقف فتح التطبيق
        if (API.canManageStaff()) { try { refreshStaff().then(function () { try { render(); } catch (e) { } }); } catch (e) { } }
        startPolling();
        startRoleWatch();
        await flush();
        if (API.canManageStaff()) maybeFirstRunTip();
    }
    API.logout = async function () {
        sessionReady = false;
        await flush();
        try { await backend.signOut(); } catch (e) { }
        API.session = null; API.role = null;
        cursor = null; needPull = false; API.lastPull = null;
        if (API.resetServerRows) API.resetServerRows();
        replaceAll({}, { render: false });
        try { DEVICE.removeItem('center_v2_cache'); } catch (e) { }
        if (pollTimer) clearInterval(pollTimer);
        render();
        showLogin();
    };
    function maybeFirstRunTip() {
        const empty = !(JSON.parse(mem['center_students'] || '[]') || []).length;
        if (!empty) return;
        setTimeout(() => {
            try {
                openModal(modalHead('ابدأ ببياناتك') + `
                    <p class="text-sm text-slate-700 leading-6 mb-3">قاعدة البيانات المشتركة لسه فاضية. استرجع نسخة احتياطية من تليفونك (نفس زرار «استرجاع من نسخة» أو «الصق نسخة نصية» اللي في «المزيد») وهتلاقي كل الطلاب والمجموعات والحضور والدرجات والمالية هنا، وكل الفريق هيشوفها.</p>
                    <button onclick="closeModal(); switchTab('more')" class="${btnPrimary}">تمام، هروح لصفحة النسخة الاحتياطية</button>`);
            } catch (e) { }
        }, 900);
    }

    /* ---------- 11) شاشة الفريق (لصاحب السنتر) ---------- */
    API.staffHTML = function () {
        // أسماء الفريق أبجديًا برضه
        const staff = (typeof byName === 'function') ? byName(API.staffList || [], 'name') : (API.staffList || []);
        const groups = JSON.parse(mem['center_gradegroups'] || '[]') || [];
        const subjMap = (function () { try { return JSON.parse(mem['center_staffsubj'] || '{}') || {}; } catch (e) { return {}; } })();
        const rows = staff.map(s => {
            const gs = (s.groups || []).map(gid => { const g = groups.find(x => x.id === gid); return g ? g.name : gid; }).join('، ');
            return `<div class="bg-white border border-slate-100 rounded-2xl p-3 shadow-sm flex items-center justify-between gap-2">
                <div class="min-w-0">
                    <p class="text-sm font-black text-slate-800">${s.name || s.username}</p>
                    <p class="text-[10px] text-slate-400 mt-0.5">${roleLabel(s.role)} · ${s.username}${subjMap[s.userId] ? ' · مادة: ' + subjMap[s.userId] : ' · من غير مادة'}${gs ? ' · ' + gs : ''}</p>
                </div>
                <div class="flex gap-1 shrink-0">
                    ${(s.role === 'owner' && !API.isOwner()) ? '' : `<button onclick="V2.editStaffModal('${s.userId}')" class="w-9 h-9 rounded-xl bg-slate-50 text-slate-600 flex items-center justify-center"><i class="fa-solid fa-pen text-xs"></i></button>`}
                    ${s.role === 'owner' ? '' : `<button onclick="V2.deleteStaff('${s.userId}')" class="w-9 h-9 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center"><i class="fa-solid fa-trash text-xs"></i></button>`}
                </div>
            </div>`;
        }).join('') || '<p class="text-xs text-slate-400 text-center py-4">لسه مفيش حسابات</p>';
        return `<div class="space-y-3 pb-4" dir="rtl">
            <div class="bg-white border border-slate-100 rounded-2xl p-4 shadow-sm">
                <h2 class="text-lg font-black text-slate-800">الفريق</h2>
                <p class="text-[11px] text-slate-400 mt-1 leading-5">كل واحد بيدخل بحسابه. <b>مديرة السنتر</b> بتشوف وتعمل كل حاجة زي صاحب السنتر بالظبط، بما فيها المالية والفريق. المساعد بيشوف كل المجموعات ويسجل حضور ودرجات ومدفوعات. المعلم بيشوف مجموعاته بس ويسجل حضور ودرجات، ومفيش مالية.</p>
                <button onclick="V2.addStaffModal()" class="w-full mt-3 bg-indigo-600 text-white py-2.5 rounded-xl text-xs font-black"><i class="fa-solid fa-user-plus ml-1"></i> إضافة حساب</button>
            </div>
            <div class="space-y-2">${rows}</div>
        </div>`;
    };
    API.addStaffModal = function () { staffForm(null); };
    API.editStaffModal = function (uid) { staffForm((API.staffList || []).find(s => s.userId === uid)); };
    function staffForm(s) {
        const groups = JSON.parse(mem['center_gradegroups'] || '[]') || [];
        const teachers = (typeof byName === 'function') ? byName(JSON.parse(mem['center_teachers'] || '[]') || [], 'name') : (JSON.parse(mem['center_teachers'] || '[]') || []);
        const isNew = !s;
        const gBoxes = groups.map(g => `<label class="flex items-center gap-2 text-[11px] font-bold text-slate-700 bg-slate-50 rounded-xl px-3 py-2">
            <input type="checkbox" class="v2-g" value="${g.id}" ${s && (s.groups || []).indexOf(g.id) !== -1 ? 'checked' : ''}> ${g.name}</label>`).join('');
        const tOpts = teachers.map(t => `<option value="${t.id}" ${s && String(s.teacherId) === String(t.id) ? 'selected' : ''}>${t.name}</option>`).join('');
        openModal(modalHead(isNew ? 'إضافة حساب' : 'تعديل حساب') + `
            <div dir="rtl">
                <label class="block text-xs font-bold text-slate-600 mb-1.5">الاسم</label>
                <input id="sf-name" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs mb-3" value="${s ? (s.name || '') : ''}">
                ${isNew ? `<label class="block text-xs font-bold text-slate-600 mb-1.5">اسم الدخول (بيستخدمه في الدخول)</label>
                <input id="sf-user" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs mb-3" dir="ltr" autocapitalize="none" placeholder="ahmed">
                <label class="block text-xs font-bold text-slate-600 mb-1.5">كلمة السر (6 حروف على الأقل)</label>
                <input id="sf-pass" type="password" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs mb-3" dir="ltr">` : ''}
                <label class="block text-xs font-bold text-slate-600 mb-1.5">المادة (اللي بيشوفها في شاشة الدرجات)</label>
                <input id="sf-subject" list="subject-options" autocomplete="off" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs mb-1" value="${s && (function(){ try { return (JSON.parse(mem['center_staffsubj'] || '{}') || {})[s.userId] || ''; } catch (e) { return ''; } })() ? esc((JSON.parse(mem['center_staffsubj'] || '{}') || {})[s.userId]) : ''}" placeholder="مثال: اللغة الإنجليزية">
                <p class="text-[10px] text-slate-400 mb-3 leading-4">مديرة السنتر بس هي اللي بتشوف كل المواد. أي حساب تاني بيشوف مجموعات المادة دي بس في الدرجات.</p>
                <label class="block text-xs font-bold text-slate-600 mb-1.5">النوع</label>
                <select id="sf-role" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs mb-3">
                    ${s && s.role === 'owner' ? '<option value="owner" selected>صاحب السنتر — كل الصلاحيات</option>' : ''}
                    <option value="manager" ${s && s.role === 'manager' ? 'selected' : ''}>مديرة السنتر — كل صلاحيات صاحب السنتر بما فيها المالية والفريق</option>
                    <option value="assistant" ${s && s.role === 'assistant' ? 'selected' : ''}>مساعد — كل المجموعات وكل الشاشات ما عدا الفريق</option>
                    <option value="teacher" ${s && s.role === 'teacher' ? 'selected' : ''}>معلم — مجموعاته بس، من غير مالية</option>
                </select>
                <div id="sf-tblock" class="${s && s.role === 'teacher' ? '' : 'hidden'}">
                    <label class="block text-xs font-bold text-slate-600 mb-1.5">اسمه في قائمة المعلمين</label>
                    <select id="sf-teacher" class="w-full bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs mb-3">
                        <option value="">— من غير ربط —</option>${tOpts}
                    </select>
                    <label class="block text-xs font-bold text-slate-600 mb-1.5">المجموعات المسندة ليه (اختار واحدة على الأقل)</label>
                    <div class="space-y-1.5 mb-4">${gBoxes || '<p class="text-[11px] text-slate-400">مفيش مجموعات لسه</p>'}</div>
                </div>
                <button id="sf-save" class="${btnPrimary}">${isNew ? 'اعمل الحساب' : 'حفظ'}</button>
                <p id="sf-err" class="text-[11px] font-bold text-rose-600 mt-2 text-center"></p>
                ${isNew ? '' : `<div class="mt-4 pt-3 border-t border-slate-100">
                    <label class="block text-xs font-bold text-slate-600 mb-1.5">كلمة سر جديدة (لو نسيها)</label>
                    <div class="flex gap-2">
                        <input id="sf-newpass" type="text" dir="ltr" autocapitalize="none" class="flex-1 bg-slate-50 border border-slate-200 rounded-xl p-2.5 text-xs" placeholder="6 حروف على الأقل">
                        <button id="sf-setpass" class="bg-slate-800 text-white px-3 rounded-xl text-[11px] font-black shrink-0">غيّرها</button>
                    </div>
                    <p id="sf-passmsg" class="text-[11px] font-bold text-slate-400 mt-2 text-center"></p>
                </div>`}
            </div>`);
        const roleSel = document.getElementById('sf-role');
        roleSel.onchange = () => {
            const isT = roleSel.value === 'teacher';
            document.getElementById('sf-tblock').classList.toggle('hidden', !isT);
        };
        const passBtn = document.getElementById('sf-setpass');
        if (passBtn) passBtn.onclick = async () => {
            const np = (document.getElementById('sf-newpass').value || '').trim();
            const pmsg = document.getElementById('sf-passmsg');
            if (np.length < 6) { pmsg.textContent = 'كلمة السر 6 حروف على الأقل'; pmsg.className = 'text-[11px] font-bold text-rose-600 mt-2 text-center'; return; }
            pmsg.textContent = 'بستنى...'; pmsg.className = 'text-[11px] font-bold text-slate-400 mt-2 text-center';
            const pr = await backend.setStaffPassword(s.username, np);
            if (!pr.ok) { pmsg.textContent = pr.error || 'فشل'; pmsg.className = 'text-[11px] font-bold text-rose-600 mt-2 text-center'; return; }
            document.getElementById('sf-newpass').value = '';
            pmsg.textContent = 'كلمة السر اتغيرت — ابعتها ليه وخلاص';
            pmsg.className = 'text-[11px] font-bold text-emerald-600 mt-2 text-center';
        };
        document.getElementById('sf-save').onclick = async () => {
            const name = document.getElementById('sf-name').value.trim();
            const role = roleSel.value;
            if (role === 'owner' && !(s && s.role === 'owner')) { err.textContent = 'مش من صلاحياتك تعيّن صاحب سنتر'; return; }
            if (!isNew && s.role === 'owner' && !API.isOwner()) { err.textContent = 'حساب صاحب السنتر مش من صلاحياتك — بيتعدل من حسابه هو بس'; return; }
            const groups = Array.from(document.querySelectorAll('.v2-g:checked')).map(x => x.value);
            const tSel = document.getElementById('sf-teacher');
            const teacherId = role === 'teacher' && tSel && tSel.value ? tSel.value : null;
            const err = document.getElementById('sf-err');
            if (role === 'teacher' && !groups.length) { err.textContent = 'اختار للمعلم مجموعة واحدة على الأقل'; return; }
            if (!isNew && s.role === 'owner' && role !== 'owner' && !API.isOwner()) { err.textContent = 'مش من صلاحياتك تغيّر حساب صاحب السنتر'; return; }
            err.textContent = 'بستنى...';
            let r;
            if (isNew) {
                const u = document.getElementById('sf-user').value.trim().toLowerCase();
                const p = document.getElementById('sf-pass').value;
                if (!/^[a-z0-9._-]{3,}$/.test(u)) { err.textContent = 'اسم الدخول 3 حروف إنجليزي على الأقل'; return; }
                if (p.length < 6) { err.textContent = 'كلمة السر 6 حروف على الأقل'; return; }
                const dup = (API.staffList || []).filter(x => String(x.username || '').toLowerCase() === u)[0];
                if (dup) { err.textContent = 'الحساب «' + u + '» موجود بالفعل في الفريق — اقفل النافذة واضغط القلم على حسابه وغيّر «النوع» بدل ما تعمله من جديد'; return; }
                r = await backend.createStaff({ username: u, password: p, name: name || u, role: role === 'manager' ? 'assistant' : role, groups: role === 'teacher' ? groups : [], teacherId: teacherId });
                if (r.ok && role === 'manager') {
                    const up = await backend.updateStaff(r.userId, { name: name || u, role: 'manager', groups: [], teacherId: null });
                    if (!up.ok) { closeModal(); await refreshStaff(); render(); showToast('الحساب اتعمل كمساعد — عشان يبقى «مديرة السنتر» شغّل صفحة «كود الجداول» مرة واحدة في Supabase وبعدين غيّر نوعه', 'error'); return; }
                }
            } else {
                r = await backend.updateStaff(s.userId, { name: name, role: role, groups: role === 'teacher' ? groups : [], teacherId: teacherId });
            }
            if (r.ok) {
                // لو كتب كلمة سر جديدة وضغط «حفظ» — بنغيّرها برضه مش بس الحفظ
                const npEl = document.getElementById('sf-newpass');
                const np2 = npEl ? String(npEl.value || '').trim() : '';
                if (np2.length >= 6) {
                    const pr2 = await backend.setStaffPassword(s.username, np2);
                    if (!pr2.ok) { err.textContent = 'اتحفظ، بس كلمة السر مش اتغيرت: ' + (pr2.error || ''); return; }
                }
            }
            if (!r.ok && r.code === 'pass_mismatch') {
                err.innerHTML = 'اسم الدخول ده متسجل بحساب قديم بكلمة سر تانية.<br><button id="sf-fixpass" class="mt-2 bg-slate-800 text-white px-3 py-2 rounded-xl text-[11px] font-black">اغيّر باسورد الحساب ده وكمّل</button>';
                const fx = document.getElementById('sf-fixpass');
                if (fx) fx.onclick = async () => {
                    fx.disabled = true; fx.textContent = 'بستنى...';
                    const pr = await backend.setStaffPassword(r.username, (document.getElementById('sf-pass').value || ''));
                    if (!pr.ok) { err.textContent = pr.error || 'فشل'; return; }
                    err.textContent = 'الباسورد اتغيّر — بكمّل الحساب...';
                    document.getElementById('sf-save').click();
                };
                return;
            }
            if (!r.ok) {
                const e2 = String(r.error || '');
                err.textContent = /staff_role_check|check constraint/i.test(e2) ? 'دور «مديرة السنتر» محتاج تشغّل صفحة «كود الجداول» في Supabase مرة واحدة الأول' : (e2 || 'فشل');
                return;
            }
            // المادة: بتتخزن في settings (صف staffsubj) — بنكتبها بعد ما الحساب يتحفظ
            try {
                const subjEl = document.getElementById('sf-subject');
                const subjVal = subjEl ? String(subjEl.value || '').trim() : '';
                const uidForSubj = isNew ? String((r && r.userId) || '') : String(s.userId || '');
                if (uidForSubj) {
                    let m = {};
                    try { m = JSON.parse(localStorage.getItem('center_staffsubj') || '{}') || {}; } catch (e) { m = {}; }
                    if (subjVal) m[uidForSubj] = subjVal; else delete m[uidForSubj];
                    localStorage.setItem('center_staffsubj', JSON.stringify(m));
                }
            } catch (e) { }
            closeModal();
            await refreshStaff();
            render();
            showToast(isNew ? (r && r.existed ? 'الحساب ده كان موجود — اتحدّث بدل ما يتكرر' : 'الحساب اتعمل') : 'اتحفظ');
        };
    }
    async function refreshStaff() {
        try { API.staffList = await backend.listStaff(); } catch (e) { API.staffList = []; }
    }
    API.refreshStaff = refreshStaff;
    API.deleteStaff = async function (uid) {
        const s0 = (API.staffList || []).filter(x => x.userId === uid)[0] || {};
        const nm = s0.name || s0.username || 'الحساب';
        try { if (typeof confirm === 'function' && !confirm('تحذف حساب «' + nm + '» خالص؟ اسم الدخول بتاعه هيتحرر ومش هيعرف يدخل تاني.')) return; } catch (e) { }
        const r = await backend.deleteStaff(uid, s0.username);
        if (!r.ok) { showToast(r.error || 'مش قادر أحذف', 'error'); return; }
        await refreshStaff(); render();
        if (r.warning) { showToast(r.warning, 'error'); return; }
        showToast('اتحذف — اسم الدخول بقى متاح');
    };

    /* ---------- 12) التشغيل ---------- */
    async function boot() {
        loadCache();
        loadQueue();
        const st = document.createElement('div');
        st.id = 'v2-status';
        st.style.display = 'none';
        document.body.appendChild(st);
        if (CFG.backend === 'supabase') backend = supabaseBackend;
        paintStatus();
        // جلسة محفوظة على الجهاز؟ التطبيق يفتح على طول، والتحقق من السيرفر ييجي في الخلفية
        const cached = backend.cachedProfile ? backend.cachedProfile() : null;
        if (cached) {
            API.session = cached;
            afterLogin();
            backend.currentSession().then(function (s) {
                if (!s) {
                    // منعرضش شاشة دخول إلا لو السيرفر رفض الجلسة فعلاً وهو متاح.
                    // لو مفيش نت أو الطلب فشل بشبكة: بنكمّل بالجلسة المحفوظة على الجهاز.
                    if (!navigator.onLine || API.authProblem === 'offline') { API.net = 'offline'; paintStatus(); return; }
                    API.session = null;
                    try { showLogin('الجلسة انتهت من السيرفر — ادخل تاني بكلمة السر'); } catch (e) { }
                    return;
                }
                const changed = JSON.stringify(s) !== JSON.stringify(cached);
                API.session = s;
                if (changed) { try { render(); } catch (e) { } }
            }).catch(function () {
                // فشل شبكة أثناء التحقق: الشغل بيكمل بالجلسة المحفوظة
                API.net = navigator.onLine ? API.net : 'offline';
                paintStatus();
            });
            return;
        }
        try {
            // الطلبين مع بعض بدل واحد ورا التاني — أسرع بحوالي رحلة شبكة كاملة
            const both = await Promise.all([
                backend.hasStaff().catch(function () { return true; }),
                backend.currentSession().catch(function () { return null; })
            ]);
            const has = both[0], s = both[1];
            if (s) { API.session = s; await afterLogin(); return; }
            if (!has) { showBootstrap(); return; }
            showLogin();
        } catch (e) {
            showLogin(e.message || 'مش قادر أوصل للسيرفر');
        }
    }
    API.boot = boot;
    API.ready = true;
    return API;
})();

/* بديل localStorage العالمي: كل كود التطبيق بيشوفه بدل تخزين المتصفح */
const localStorage = V2.shim;
try { window.V2 = V2; } catch (e) { }
