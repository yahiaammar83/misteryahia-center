/* ============================================================
   بنك الأسئلة + توليد نماذج الامتحانات
   ملف مستقل بيتحمّل بعد كود التطبيق. البيانات في localStorage
   تحت المفتاح center_questions وبتتزامن زي باقي الجداول.
   ============================================================ */
const QB = (function () {
    'use strict';

    const KEY = 'questions';
    const GRADES = [1, 2, 3, 4, 5, 6];
    const SKILLS = [
        { id: 'reading', name: 'قراءة (Reading)' },
        { id: 'writing', name: 'كتابة (Writing)' },
        { id: 'listening', name: 'استماع (Listening)' }
    ];
    const TYPES = [
        { id: 'mcq', name: 'اختيار من متعدد (a / b / c)' },
        { id: 'fill', name: 'أكمل بالكلمات' },
        { id: 'passage', name: 'قطعة + أسئلة' },
        { id: 'reorder', name: 'رتّب الكلمات' },
        { id: 'paragraph', name: 'اكتب براجراف' },
        { id: 'short', name: 'سؤال قصير' },
        { id: 'listen', name: 'استماع — الحرف الناقص' }
    ];
    const VARIANTS = [
        { id: 'a', name: 'نموذج أ' },
        { id: 'b', name: 'نموذج ب' },
        { id: 'c', name: 'نموذج ج' },
        { id: 'd', name: 'نموذج د' }
    ];
    const GRADE_AR = { 1: 'الأول', 2: 'الثاني', 3: 'الثالث', 4: 'الرابع', 5: 'الخامس', 6: 'السادس' };
    const SKILL_EN = { reading: 'Reading', writing: 'Writing', listening: 'Listening' };
    const DISABILITY = {
        a: 'ضعف الإعاقة السمعية   (Hard Hearing)',
        b: 'ضعف الإعاقة',
        c: 'ضعف الإبصار',
        d: 'إعاقة سمعية'
    };

    const state = { grade: 4, skill: '', type: '', q: '', open: false, editId: null, pick: {} };

    function all() {
        const v = DB.get(KEY);
        return Array.isArray(v) ? v : [];
    }
    function save(list) { DB.set(KEY, list); }
    function uid() { return 'q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
    function canEdit() { try { return V2.canManageStaff ? V2.canManageStaff() : V2.isOwner(); } catch (e) { return false; } }
    function esc(s) {
        return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    }
    function typeName(id) { const t = TYPES.find((x) => x.id === id); return t ? t.name : id; }
    function skillName(id) { const s = SKILLS.find((x) => x.id === id); return s ? s.name : id; }
    function filtered() {
        return all().filter((x) => {
            if (state.grade && Number(x.grade) !== Number(state.grade)) return false;
            if (state.skill && x.skill !== state.skill) return false;
            if (state.type && x.type !== state.type) return false;
            if (state.q) {
                const t = (x.prompt || '') + ' ' + (x.answer || '') + ' ' + (x.tags || []).join(' ');
                if (t.toLowerCase().indexOf(state.q.toLowerCase()) === -1) return false;
            }
            return true;
        });
    }

    /* ---------- شاشة البنك ---------- */
    function screen() {
        const list = filtered();
        const total = all().length;
        const chips = (arr, cur, fn, lbl) => arr.map((x) => {
            const on = String(cur) === String(x.id);
            return `<button onclick="${fn}('${x.id}')" class="px-3 py-1.5 rounded-xl text-[11px] font-bold border ${on ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200'}">${lbl(x)}</button>`;
        }).join('');
        const row = (q) => `<div class="bg-white border border-slate-100 rounded-2xl p-3 shadow-sm">
            <div class="flex items-start justify-between gap-2">
                <div class="min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap">
                        <span class="text-[10px] font-black px-2 py-0.5 rounded-lg bg-indigo-50 text-indigo-600">${esc(skillName(q.skill))}</span>
                        <span class="text-[10px] font-black px-2 py-0.5 rounded-lg bg-slate-100 text-slate-600">${esc(typeName(q.type))}</span>
                        <span class="text-[10px] font-black px-2 py-0.5 rounded-lg bg-emerald-50 text-emerald-600">${q.marks || 0} درجة</span>
                        <span class="text-[10px] font-bold text-slate-400">ص${q.grade}</span>
                    </div>
                    <p dir="auto" class="text-xs font-bold text-slate-800 mt-2 leading-6 whitespace-pre-line text-right">${esc((q.prompt || '').slice(0, 220))}</p>
                    ${(q.options && q.options.length) ? `<p dir="auto" class="text-[11px] text-slate-500 mt-1 text-right">${q.options.map((o, i) => 'abc'[i] + ') ' + esc(o)).join('   ')}</p>` : ''}
                    ${q.answer ? `<p dir="auto" class="text-[11px] text-emerald-700 mt-1 font-bold text-right">الإجابة: ${esc(q.answer)}</p>` : ''}
                </div>
                <div class="flex flex-col gap-1 shrink-0">
                    <button onclick="QB.openForm('${q.id}')" class="w-8 h-8 rounded-xl bg-slate-50 text-slate-600 flex items-center justify-center"><i class="fa-solid fa-pen text-[11px]"></i></button>
                    <button onclick="QB.remove('${q.id}')" class="w-8 h-8 rounded-xl bg-rose-50 text-rose-600 flex items-center justify-center"><i class="fa-solid fa-trash text-[11px]"></i></button>
                </div>
            </div>
        </div>`;
        return `<div class="space-y-3 pb-4">
            <div class="flex items-center justify-between">
                <div>
                    <h2 class="text-lg font-black text-slate-800">بنك الأسئلة</h2>
                    <p class="text-xs text-slate-400">${total} سؤال${total === 1 ? '' : ''} · ${list.length} ظاهر</p>
                </div>
                ${canEdit() ? `<div class="flex items-center gap-2">
                    <button onclick="QB.importFile()" class="bg-slate-100 text-slate-600 px-3 py-2 rounded-xl text-xs font-bold flex items-center gap-2"><i class="fa-solid fa-file-import"></i> استيراد</button>
                    <button onclick="QB.openForm()" class="bg-indigo-600 text-white px-4 py-2 rounded-xl text-xs font-bold shadow-md shadow-indigo-200 flex items-center gap-2"><i class="fa-solid fa-plus"></i> سؤال</button>
                </div>` : ''}
                <input type="file" id="qb-file" accept=".json,application/json" hidden onchange="QB.importPicked(this)">
            </div>

            <div class="bg-white border border-slate-100 rounded-2xl p-3 shadow-sm space-y-2">
                <input value="${esc(state.q)}" oninput="QB.setFilter('q', this.value)" placeholder="دوّر في نص السؤال أو الإجابة" class="${inputCls}">
                <div class="flex gap-1.5 flex-wrap">${GRADES.map((g) => `<button onclick="QB.setFilter('grade','${g}')" class="px-3 py-1.5 rounded-xl text-[11px] font-bold border ${Number(state.grade) === g ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-600 border-slate-200'}">ص${g}</button>`).join('')}</div>
                <div class="flex gap-1.5 flex-wrap">${chips(SKILLS, state.skill, 'QB.setFilterSkill', (x) => x.name)}</div>
                <div class="flex gap-1.5 flex-wrap">${chips(TYPES, state.type, 'QB.setFilterType', (x) => x.name)}</div>
            </div>

            ${canEdit() ? `<button onclick="QB.openBuild()" class="w-full py-3 rounded-xl bg-emerald-600 text-white text-xs font-black flex items-center justify-center gap-2"><i class="fa-solid fa-file-word"></i> تكوين نموذج امتحان</button>` : ''}

            ${list.length ? list.map(row).join('') : `<div class="bg-white border border-dashed border-slate-200 rounded-2xl p-6 text-center text-xs text-slate-400">مفيش أسئلة هنا لسه.${canEdit() ? ' اضغط «سؤال» وابدأ تدخّل.' : ''}</div>`}
        </div>`;
    }

    /* ---------- استيراد ملف أسئلة ---------- */
    function importFile() {
        const f = document.getElementById('qb-file');
        if (f) { try { f.value = ''; } catch (e) { } f.click(); }
    }
    function importData(list) {
        const cur = all();
        const have = {}; cur.forEach(q => { have[String(q.id)] = 1; });
        let added = 0, skipped = 0, bad = 0, touched = false;
        (Array.isArray(list) ? list : []).forEach(raw => {
            if (!raw || typeof raw !== 'object' || !raw.prompt) { bad++; return; }
            const id = String(raw.id || ('q' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)));
            if (have[id]) {
                // السؤال موجود: نكمّل اللي ناقصه (صورة أو خيارات الاستماع) بدل ما نسيبه ناقص
                const ex = cur.filter(x => String(x.id) === id)[0];
                if (ex) {
                    if (raw.img && !ex.img) { ex.img = String(raw.img); ex.imgW = Number(raw.imgW) || 0; ex.imgH = Number(raw.imgH) || 0; touched = true; }
                    if (Array.isArray(raw.options) && ex.type === 'listen') { ex.options = raw.options.map(String); touched = true; }
                }
                skipped++; return;
            }
            have[id] = 1;
            cur.push({
                id: id,
                grade: Number(raw.grade) || 3,
                skill: (raw.skill === 'writing' || raw.skill === 'listening') ? raw.skill : 'reading',
                type: TYPES.some(t => t.id === raw.type) ? raw.type : 'short',
                prompt: String(raw.prompt || ''),
                options: Array.isArray(raw.options) ? raw.options.map(String) : [],
                answer: String(raw.answer == null ? '' : raw.answer),
                marks: Number(raw.marks) || 3,
                variant: String(raw.variant || ''),
                tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
                note: String(raw.note || ''),
                img: raw.img ? String(raw.img) : '',
                imgW: Number(raw.imgW) || 0,
                imgH: Number(raw.imgH) || 0
            });
            added++;
        });
        if (added || touched) save(cur);
        return { added: added, skipped: skipped, bad: bad, total: cur.length };
    }
    function importPicked(inp) {
        const file = inp && inp.files && inp.files[0];
        if (!file) return;
        if (!canEdit()) { alert('استيراد بنك الأسئلة لصاحب السنتر بس.'); return; }
        const r = new FileReader();
        r.onload = () => {
            let data = null;
            try { data = JSON.parse(String(r.result)); } catch (e) { alert('الملف مش JSON صالح.'); return; }
            if (data && !Array.isArray(data) && Array.isArray(data.questions)) data = data.questions;
            if (!Array.isArray(data)) { alert('الملف لازم يكون قايمة أسئلة.'); return; }
            const res = importData(data);
            try { inp.value = ''; } catch (e) { }
            alert('اتضاف ' + res.added + ' سؤال' + (res.skipped ? ' · ' + res.skipped + ' موجود قبل كده' : '') + (res.bad ? ' · ' + res.bad + ' صف مش مفهوم' : '') + '\nالإجمالي في البنك: ' + res.total);
            renderContent();
        };
        r.readAsText(file);
    }

    function setFilter(k, v) {
        if (k === 'grade' && String(state.grade) === String(v)) state.grade = 0; else state[k] = v;
        renderContent();
    }
    function setFilterSkill(v) { state.skill = (state.skill === v) ? '' : v; renderContent(); }
    function setFilterType(v) { state.type = (state.type === v) ? '' : v; renderContent(); }

    /* ---------- فورم السؤال ---------- */
    function openForm(id) {
        if (!canEdit()) { alert('تعديل بنك الأسئلة لصاحب السنتر بس.'); return; }
        const q = id ? all().find((x) => x.id === id) : null;
        state.editId = q ? q.id : null;
        const v = q || { grade: state.grade || 4, skill: 'reading', type: 'mcq', prompt: '', options: ['', '', ''], answer: '', marks: 3, variant: '', tags: [], note: '' };
        const sel = (arr, cur) => arr.map((x) => `<option value="${x.id}" ${String(cur) === String(x.id) ? 'selected' : ''}>${x.name}</option>`).join('');
        openModal(`
            ${modalHead(q ? 'تعديل سؤال' : 'سؤال جديد')}
            <div class="space-y-3">
                <div class="grid grid-cols-2 gap-2">
                    <div><label class="${lblCls}">الصف</label><select id="qf-grade" class="${inputCls}">${GRADES.map((g) => `<option value="${g}" ${Number(v.grade) === g ? 'selected' : ''}>${g}</option>`).join('')}</select></div>
                    <div><label class="${lblCls}">الدرجة</label><input id="qf-marks" type="number" min="0" step="0.5" value="${v.marks || 0}" class="${inputCls}"></div>
                </div>
                <div class="grid grid-cols-2 gap-2">
                    <div><label class="${lblCls}">المهارة</label><select id="qf-skill" class="${inputCls}">${sel(SKILLS, v.skill)}</select></div>
                    <div><label class="${lblCls}">النوع</label><select id="qf-type" class="${inputCls}">${sel(TYPES, v.type)}</select></div>
                </div>
                <div><label class="${lblCls}">نص السؤال</label><textarea id="qf-prompt" rows="3" class="${inputCls}">${esc(v.prompt)}</textarea></div>
                <div><label class="${lblCls}">الاختيارات (a / b / c) — سيبها فاضية لو مش اختيار من متعدد</label>
                    <div class="space-y-1.5">${[0, 1, 2].map((i) => `<input id="qf-opt${i}" value="${esc((v.options || [])[i] || '')}" placeholder="${'abc'[i]})" class="${inputCls}">`).join('')}</div>
                </div>
                <div><label class="${lblCls}">الإجابة</label><input id="qf-answer" value="${esc(v.answer)}" class="${inputCls}"></div>
                <div class="grid grid-cols-2 gap-2">
                    <div><label class="${lblCls}">النموذج (اختياري)</label><select id="qf-variant" class="${inputCls}"><option value="">مشترك</option>${sel(VARIANTS, v.variant)}</select></div>
                    <div><label class="${lblCls}">كلمات مساعدة (بفاصلة)</label><input id="qf-tags" value="${esc((v.tags || []).join(', '))}" class="${inputCls}"></div>
                </div>
                <button onclick="QB.saveForm()" class="${btnPrimary}">حفظ</button>
            </div>`);
    }

    function saveForm() {
        if (!canEdit()) return;
        const g = (id) => { const el = document.getElementById(id); return el ? el.value : ''; };
        const prompt = g('qf-prompt').trim();
        if (!prompt) { alert('اكتب نص السؤال.'); return; }
        const opts = [0, 1, 2].map((i) => g('qf-opt' + i).trim()).filter(Boolean);
        const rec = {
            id: state.editId || uid(),
            grade: Number(g('qf-grade')) || 4,
            skill: g('qf-skill'),
            type: g('qf-type'),
            prompt: prompt,
            options: opts,
            answer: g('qf-answer').trim(),
            marks: Number(g('qf-marks')) || 0,
            variant: g('qf-variant') || '',
            tags: g('qf-tags').split(',').map((s) => s.trim()).filter(Boolean),
            updatedAt: new Date().toISOString()
        };
        const list = all();
        const i = list.findIndex((x) => x.id === rec.id);
        if (i === -1) { rec.createdAt = rec.updatedAt; list.push(rec); } else { rec.createdAt = list[i].createdAt || rec.updatedAt; list[i] = rec; }
        save(list);
        state.editId = null;
        closeModal();
        renderContent();
    }

    function remove(id) {
        if (!canEdit()) return;
        const q = all().find((x) => x.id === id);
        if (!q) return;
        if (!confirm('تحذف السؤال ده من البنك؟')) return;
        save(all().filter((x) => x.id !== id));
        renderContent();
    }

    /* ---------- تكوين نموذج ---------- */
    function openBuild() {
        state.pick = { grade: state.grade || 4, variant: 'a', unit: '', ids: [], items: [] };
        autoPick();
        renderBuild();
    }
    // اختيار يمشي على مجموع درجات مظبوط (subset-sum صغير)
    function pickTo(cands, target) {
        const list = cands.slice(0, 40).filter((q) => Number(q.marks || 0) > 0);
        const memo = {};
        const res = [];
        function dfs(i, rem) {
            if (rem === 0) return true;
            if (i >= list.length || rem < 0) return false;
            const key = i + ':' + rem;
            if (memo[key]) return false;
            if (dfs(i + 1, rem - Number(list[i].marks || 0))) { res.push(list[i]); return true; }
            if (dfs(i + 1, rem)) return true;
            memo[key] = 1;
            return false;
        }
        if (dfs(0, target)) return res;
        const out = [];
        let sum = 0;
        list.forEach((q) => { const m = Number(q.marks || 0); if (sum + m <= target) { out.push(q); sum += m; } });
        return out;
    }
    const SLOTS = [
        { n: 1, kind: 'listen',    section: 'listening', need: 1, per: 4 },
        { n: 2, kind: 'mcq',       section: 'reading',   need: 6, per: 1 },
        { n: 3, kind: 'fill',      section: 'reading',   need: 2, per: 1, pic: true },
        { n: 4, kind: 'reorder',   section: 'reading',   need: 3, per: 1, pic: true },
        { n: 5, kind: 'passage',   section: 'reading',   need: 4, per: 1 },
        { n: 6, kind: 'reorder',   section: 'writing',   need: 2, per: 2, pic: false },
        { n: 7, kind: 'punctuate', section: 'writing',   need: 2, per: 1 },
        { n: 8, kind: 'paragraph', section: 'writing',   need: 1, per: 5 }
    ];
    function kindOf(q) {
        if (!q) return '';
        if (q.type === 'short') return /punctuat/i.test(String(q.prompt || '')) ? 'punctuate' : 'other';
        return q.type;
    }
    function usable(q) {
        if (!String(q.prompt || '').trim()) return false;
        if (q.type === 'paragraph') return true;
        const ans = String(q.answer || '').trim();
        return !!ans && ans.indexOf('غير محدد') === -1;
    }
    // تفكيك القطعة: النص + الأسئلة + إجاباتها
    function passageParts(q) {
        const lines = String(q.prompt || '').split('\n').map((s) => s.trim()).filter(Boolean);
        const story = [], qs = [];
        lines.forEach((l) => {
            if (/^\d+\s*[-.)]/.test(l)) qs.push(l.replace(/^\d+\s*[-.)]\s*/, ''));
            else if (!/^read\s+(and answer|the text and answer)/i.test(l)) story.push(l);
        });
        const answers = String(q.answer || '').split(/\s*\d+\s*-\s*/).map((s) => s.trim()).filter(Boolean);
        return { story: story.join(' '), questions: qs, answers: answers };
    }
    function autoPick() {
        const gs = compose(state.pick.grade, state.pick.variant, state.pick.unit);
        state.pick.groups = gs;
        const flat = [];
        gs.forEach((g) => {
            // في القطعة، القطعة نفسها مش سؤال بدرجة — الدرجات بتتوزّع على الأسئلة اللي تحتها
            g.items.forEach((q, gi) => flat.push(Object.assign({}, q, { marks: (g.kind === 'passage' && gi === 0) ? 0 : g.per, groupN: g.n })));
            (g.open || []).forEach((o, i) => flat.push({ id: 'g' + g.n + '-open' + i, prompt: o.text, answer: o.answer, marks: g.per, skill: g.section, type: 'short', grade: state.pick.grade, tags: [], options: [], synthetic: true, groupN: g.n }));
        });
        state.pick.items = flat;
        state.pick.ids = flat.map((q) => q.id);
    }
    function compose(grade, variant, unit) {
        const g = Number(grade), v = String(variant || 'a').toLowerCase(), vt = ['a', 'b', 'c', 'd'];
        const allQ = all().filter((q) => Number(q.grade) === g && usable(q));
        const inUnit = (q) => !unit || (q.tags || []).indexOf(unit) > -1;
        const used = {};
        const take = (slot, count) => {
            let cands = allQ.filter((q) => kindOf(q) === slot.kind && !used[q.id]);
            if (slot.pic === true) cands = cands.filter((q) => q.img);
            if (slot.pic === false) cands = cands.filter((q) => !q.img);
            if (slot.kind === 'fill') cands = cands.filter((q) => q.img).concat(cands.filter((q) => !q.img));
            let pool = cands.filter(inUnit).filter((q) => !q.variant || String(q.variant).toLowerCase() === v);
            if (!pool.length) pool = cands.filter(inUnit);
            if (!pool.length) pool = cands;
            const out = [];
            const start = vt.indexOf(v) < 0 ? 0 : vt.indexOf(v);
            for (let i = 0; i < count && pool.length; i++) {
                const q = pool[(start + i) % pool.length];
                if (used[q.id]) continue;
                used[q.id] = 1;
                out.push(q);
            }
            return out;
        };
        const groups = [];
        SLOTS.forEach((slot) => {
            const grp = { n: slot.n, kind: slot.kind, section: slot.section, per: slot.per, items: [], open: [], marks: 0 };
            if (slot.kind === 'passage') {
                // نفضّل قطعة فيها أسئلة قد اللي محتاجينه (4)
                let pc = allQ.filter((q) => kindOf(q) === 'passage' && !used[q.id] && inUnit(q));
                if (!pc.length) pc = allQ.filter((q) => kindOf(q) === 'passage' && !used[q.id]);
                const enough = pc.filter((q) => passageParts(q).questions.length >= slot.need);
                const pool = enough.length ? enough : pc;
                if (!pool.length) { groups.push(grp); return; }
                const p = pool[vt.indexOf(v) % pool.length];
                used[p.id] = 1;
                const parts = passageParts(p);
                grp.items.push(p);
                // 2 اختيار a/b/c + 2 مفتوحين (ولو مفيش اختيار متبقّي، بنكمّل من أسئلة القطعة)
                // أسئلة a/b/c عن القطعة نفسها مش موجودة في الكتاب، فبنملا الأربع درجات من أسئلة القطعة نفسها
                const abc = [];
                grp.abc = abc;
                grp.items = grp.items.concat(abc);
                grp.open = parts.questions.slice(0, slot.need).map((t, i) => ({ text: t, answer: parts.answers[i] || '' }));
                grp.story = parts.story;
                grp.marks = (abc.length + grp.open.length) * slot.per;
                groups.push(grp);
                return;
            }
            const got = take(slot, slot.need);
            grp.items = got;
            grp.marks = slot.kind === 'listen' ? 4 : got.length * slot.per;
            groups.push(grp);
        });
        return groups;
    }
    function renderBuild() {
        const p = state.pick;
        const UNIT_LIST = unitList();
        const qs = (p.items || []).slice();
        const total = qs.reduce((s, q) => s + Number(q.marks || 0), 0);
        const bySkill = {};
        qs.forEach((q) => { (bySkill[q.skill] = bySkill[q.skill] || []).push(q); });
        const secHtml = Object.keys(bySkill).map((sk) => {
            const items = bySkill[sk];
            const sum = items.reduce((s, q) => s + Number(q.marks || 0), 0);
            return `<div class="bg-white border border-slate-100 rounded-2xl p-3 shadow-sm">
                <div class="flex items-center justify-between mb-2">
                    <h4 class="text-xs font-black text-slate-800">${esc(skillName(sk))}</h4>
                    <span class="text-[11px] font-black text-emerald-600">${sum} درجة</span>
                </div>
                ${items.map((q, i) => `<div class="flex items-start justify-between gap-2 border-t border-slate-50 py-1.5">
                    <p class="text-[11px] text-slate-700 leading-5 min-w-0">${i + 1}. ${esc((q.prompt || '').slice(0, 120))}</p>
                    <div class="flex items-center gap-1 shrink-0">
                        <span class="text-[10px] font-bold text-slate-400">${q.marks}</span>
                        <button onclick="QB.dropFromModel('${q.id}')" class="w-6 h-6 rounded-lg bg-rose-50 text-rose-500 flex items-center justify-center"><i class="fa-solid fa-xmark text-[10px]"></i></button>
                    </div>
                </div>`).join('')}
            </div>`;
        }).join('');
        const avail = all().filter((q) => Number(q.grade) === Number(p.grade) && p.ids.indexOf(q.id) === -1);
        openModal(`
            ${modalHead('تكوين نموذج')}
            <div class="space-y-3">
                <div class="grid grid-cols-2 gap-2">
                    <div><label class="${lblCls}">الصف</label><select id="qb-grade" onchange="QB.buildGrade(this.value)" class="${inputCls}">${GRADES.map((g) => `<option value="${g}" ${Number(p.grade) === g ? 'selected' : ''}>${g}</option>`).join('')}</select></div>
                    <div><label class="${lblCls}">النموذج</label><select id="qb-variant" onchange="QB.buildVariant(this.value)" class="${inputCls}">${VARIANTS.map((v) => `<option value="${v.id}" ${p.variant === v.id ? 'selected' : ''}>${v.name}</option>`).join('')}</select></div>
                    <div><label class="${lblCls}">الوحدة</label><select id="qb-unit" onchange="QB.buildUnit(this.value)" class="${inputCls}">
                        <option value="">كل الوحدات</option>
                        ${UNIT_LIST.map((u) => `<option value="${u}" ${p.unit === u ? 'selected' : ''}>${u}</option>`).join('')}
                    </select></div>
                </div>
                <div class="bg-slate-50 rounded-xl p-2 text-center text-[11px] font-bold text-slate-600">المجموع: ${total} درجة · ${qs.length} سؤال</div>
                ${secHtml || '<p class="text-xs text-slate-400 text-center">مفيش أسئلة للصف ده لسه.</p>'}
                ${avail.length ? `<div><label class="${lblCls}">أضف سؤال من البنك</label><select id="qb-add" class="${inputCls}" onchange="QB.addToModel(this.value)"><option value="">اختر…</option>${avail.map((q) => `<option value="${q.id}">${esc((q.prompt || '').slice(0, 60))} (${q.marks})</option>`).join('')}</select></div>` : ''}
                <button onclick="QB.download()" class="${btnPrimary}"><i class="fa-solid fa-file-word ml-1"></i> نزّل Word</button>
            </div>`);
    }
    function unitList() {
        const set = {};
        all().forEach((q) => (q.tags || []).forEach((t) => { if (/^unit\d+$/.test(t)) set[t] = 1; }));
        return Object.keys(set).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
    }
    function buildUnit(u) { state.pick.unit = u || ''; autoPick(); renderBuild(); }
    function buildGrade(v) { state.pick.grade = Number(v); autoPick(); renderBuild(); }
    function buildVariant(v) { state.pick.variant = v; autoPick(); renderBuild(); }
    function dropFromModel(id) { state.pick.ids = state.pick.ids.filter((x) => x !== id); renderBuild(); }
    function addToModel(id) { if (id && state.pick.ids.indexOf(id) === -1) state.pick.ids.push(id); renderBuild(); }

    /* ---------- ZIP + DOCX ---------- */
    const CRC_T = (function () {
        const t = new Uint32Array(256);
        for (let i = 0; i < 256; i++) { let c = i; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[i] = c >>> 0; }
        return t;
    })();
    function crc32(u8) { let c = 0xFFFFFFFF; for (let i = 0; i < u8.length; i++) c = CRC_T[(c ^ u8[i]) & 0xFF] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
    function zipStore(files) {
        const enc = new TextEncoder();
        const parts = [], central = [];
        let offset = 0;
        const now = new Date();
        const dtime = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() / 2 | 0)) & 0xFFFF;
        const ddate = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;
        files.forEach((f) => {
            const name = enc.encode(f.name), data = f.data;
            const crc = crc32(data);
            const lh = new Uint8Array(30 + name.length);
            const dv = new DataView(lh.buffer);
            dv.setUint32(0, 0x04034b50, true); dv.setUint16(4, 20, true); dv.setUint16(6, 0, true);
            dv.setUint16(8, 0, true); dv.setUint16(10, dtime, true); dv.setUint16(12, ddate, true);
            dv.setUint32(14, crc, true); dv.setUint32(18, data.length, true); dv.setUint32(22, data.length, true);
            dv.setUint16(26, name.length, true); dv.setUint16(28, 0, true);
            lh.set(name, 30);
            parts.push(lh, data);
            const ch = new Uint8Array(46 + name.length);
            const cv = new DataView(ch.buffer);
            cv.setUint32(0, 0x02014b50, true); cv.setUint16(4, 20, true); cv.setUint16(6, 20, true);
            cv.setUint16(8, 0, true); cv.setUint16(10, 0, true); cv.setUint16(12, dtime, true); cv.setUint16(14, ddate, true);
            cv.setUint32(16, crc, true); cv.setUint32(20, data.length, true); cv.setUint32(24, data.length, true);
            cv.setUint16(28, name.length, true); cv.setUint16(30, 0, true); cv.setUint16(32, 0, true);
            cv.setUint16(34, 0, true); cv.setUint16(36, 0, true); cv.setUint32(38, 0, true); cv.setUint32(42, offset, true);
            ch.set(name, 46);
            central.push(ch);
            offset += lh.length + data.length;
        });
        let cdSize = 0; central.forEach((c) => { cdSize += c.length; });
        const end = new Uint8Array(22); const ev = new DataView(end.buffer);
        ev.setUint32(0, 0x06054b50, true); ev.setUint16(8, files.length, true); ev.setUint16(10, files.length, true);
        ev.setUint32(12, cdSize, true); ev.setUint32(16, offset, true);
        const all = parts.concat(central, [end]);
        let len = 0; all.forEach((p) => { len += p.length; });
        const out = new Uint8Array(len); let o = 0;
        all.forEach((p) => { out.set(p, o); o += p.length; });
        return out;
    }

    const X = (s) => String(s == null ? '' : s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const FONT = 'Calibri';
    const RPR = (o) => `<w:rPr><w:rFonts w:ascii="${o.font || FONT}" w:hAnsi="${o.font || FONT}" w:cs="${o.font || FONT}"/>${o.b ? '<w:b/>' : '<w:b w:val="0"/>'}${o.i ? '<w:i/>' : '<w:i w:val="0"/>'}${o.color ? `<w:color w:val="${o.color}"/>` : ''}${o.u ? '<w:u w:val="single"/>' : '<w:u w:val="none"/>'}<w:sz w:val="${o.sz || 22}"/><w:szCs w:val="${o.sz || 22}"/></w:rPr>`;
    function P(text, o) {
        o = o || {};
        const jc = o.align || 'right';
        const bidi = o.ltr ? '<w:bidi w:val="0"/>' : '<w:bidi/>';
        const tabs = o.tabs ? `<w:tabs>${o.tabs.map((t) => `<w:tab w:val="${t.val || 'left'}" w:pos="${t.pos}"/>`).join('')}</w:tabs>` : '';
        const ind = o.ind ? `<w:ind w:left="${o.ind}"/>` : '';
        const kn = o.keepNext ? '<w:keepNext/>' : '';
        const sp = `<w:spacing w:before="${o.before != null ? o.before : (o.spacing || 0)}" w:after="${o.after != null ? o.after : (o.spacing || 0)}"/>`;
        const run = (t) => `<w:r>${RPR(o)}<w:t xml:space="preserve">${X(t)}</w:t></w:r>`;
        const lineRuns = (ln) => String(ln).split('\t').map((part, k) => (k ? '<w:r><w:tab/></w:r>' : '') + run(part)).join('');
        return `<w:p><w:pPr>${kn}${bidi}${tabs}${sp}${ind}<w:jc w:val="${jc}"/></w:pPr>${String(text).split('\n').map((ln, i) => `${i ? '<w:r><w:br/></w:r>' : ''}${lineRuns(ln)}`).join('')}</w:p>`;
    }
    function TC(text, o) {
        o = o || {};
        const w = o.w || 2000;
        const span = o.span ? `<w:gridSpan w:val="${o.span}"/>` : '';
        const vm = o.vmerge ? `<w:vMerge${o.vmerge === 'restart' ? ' w:val="restart"' : ''}/>` : '';
        return `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/>${span}${vm}<w:vAlign w:val="center"/></w:tcPr>${P(text, { align: o.align || 'center', sz: o.sz || 20, b: o.b, ltr: !!o.ltr })}</w:tc>`;
    }
    function TBL(widths, rows, o) {
        o = o || {};
        const b = o.noBorders ? '' : o.hOnly ? `<w:tblBorders><w:top w:val="none" w:sz="0" w:color="auto"/><w:left w:val="none" w:sz="0" w:color="auto"/><w:bottom w:val="single" w:sz="6" w:color="000000"/><w:right w:val="none" w:sz="0" w:color="auto"/><w:insideH w:val="single" w:sz="6" w:color="000000"/><w:insideV w:val="none" w:sz="0" w:color="auto"/></w:tblBorders>` : `<w:tblBorders><w:top w:val="single" w:sz="6" w:color="000000"/><w:left w:val="single" w:sz="6" w:color="000000"/><w:bottom w:val="single" w:sz="6" w:color="000000"/><w:right w:val="single" w:sz="6" w:color="000000"/><w:insideH w:val="single" w:sz="6" w:color="000000"/><w:insideV w:val="single" w:sz="6" w:color="000000"/></w:tblBorders>`;
        return `<w:tbl><w:tblPr><w:tblW w:w="${widths.reduce((a, x) => a + x, 0)}" w:type="dxa"/>${o.jc ? `<w:jc w:val="${o.jc}"/>` : ''}<w:tblLayout w:type="fixed"/>${b}</w:tblPr><w:tblGrid>${widths.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>${rows.map((r) => `<w:tr>${o.rowHeight ? `<w:trPr><w:trHeight w:val="${o.rowHeight}"/></w:trPr>` : ''}${r.map((c) => TC(c.t, Object.assign({ w: widths[0] }, c))).join('')}</w:tr>`).join('')}</w:tbl>`;
    }

    /* ---------- بناء الملف ---------- */
    const ORD = ['الأول', 'الثاني', 'الثالث', 'الرابع', 'الخامس', 'السادس', 'السابع', 'الثامن', 'التاسع', 'العاشر'];
    const YEAR_EN = { 1: '1st', 2: '2nd', 3: '3rd', 4: '4th', 5: '5th', 6: '6th' };
    const PAGEBREAK = '<w:p><w:pPr><w:spacing w:before="0" w:after="0"/></w:pPr><w:r><w:br w:type="page"/></w:r></w:p>';
    function wordBox(words) {
        const w = 4200;
        const b = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right'].map((k) => `<w:${k} w:val="single" w:sz="8" w:space="0" w:color="000000"/>`).join('') + '</w:tblBorders>';
        return `<w:tbl><w:tblPr><w:tblW w:w="${w}" w:type="dxa"/><w:jc w:val="center"/>${b}</w:tblPr><w:tblGrid><w:gridCol w:w="${w}"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:vAlign w:val="center"/></w:tcPr>${P(words.join('   -   '), { sz: 23, align: 'center', ltr: true, before: 60, after: 60 })}</w:tc></w:tr></w:tbl>`;
    }
    function writeLine(n, keepNext) {
        const k = Math.max(1, n || 1);
        let out = '';
        for (let i = 0; i < k; i++) {
            const kn = (i < k - 1 || keepNext) ? '<w:keepNext/>' : '';
            out += `<w:p><w:pPr><w:pBdr><w:bottom w:val="dotted" w:sz="6" w:space="1" w:color="808080"/><w:between w:val="dotted" w:sz="6" w:space="1" w:color="808080"/></w:pBdr><w:spacing w:before="80" w:after="0" w:line="260" w:lineRule="auto"/><w:ind w:left="432" w:right="216"/>${kn}</w:pPr></w:p>`;
        }
        return out;
    }
    function ansBox(txt) {
        const b = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => `<w:${k} w:val="single" w:sz="4" w:space="0" w:color="808080"/>`).join('') + '</w:tblBorders>';
        const par = `<w:p><w:pPr><w:bidi w:val="0"/><w:spacing w:before="0" w:after="20"/><w:jc w:val="left"/></w:pPr><w:r>${RPR({ b: true, i: true, color: '595959', sz: 20 })}<w:t xml:space="preserve">The Answer   </w:t></w:r><w:r>${RPR({ i: true, color: '262626', sz: 21 })}<w:t xml:space="preserve">${X(txt)}</w:t></w:r></w:p>`;
        return `<w:tbl><w:tblPr><w:tblW w:w="10944" w:type="dxa"/><w:tblLayout w:type="fixed"/>${b}<w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="80" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="80" w:type="dxa"/></w:tblCellMar></w:tblPr><w:tblGrid><w:gridCol w:w="10944"/></w:tblGrid><w:tr><w:tc><w:tcPr><w:tcW w:w="10944" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/><w:vAlign w:val="top"/></w:tcPr>${par}</w:tc></w:tr></w:tbl>`;
    }

    function buildDocx(opts) {
        const groups = (opts.groups || []).filter((g) => g && (g.items.length || (g.open || []).length));
        const grade = opts.grade, variant = opts.variant;
        const vLetter = String(variant || 'a').toUpperCase();
        const vAr = { a: 'أ', b: 'ب', c: 'ج', d: 'د' }[String(variant || 'a').toLowerCase()] || 'أ';
        const SECS = [{ key: 'listening', en: 'Listening' }, { key: 'reading', en: 'Reading' }, { key: 'writing', en: 'Writing' }];
        const sections = SECS.map((sec, i) => {
            const items = groups.filter((g) => g.section === sec.key);
            return { key: sec.key, en: sec.en, letter: String.fromCharCode(65 + i), groups: items, sum: items.reduce((a, g) => a + Number(g.marks || 0), 0) };
        }).filter((sec) => sec.groups.length);
        const total = groups.reduce((a, g) => a + Number(g.marks || 0), 0);

        /* ---- الصور: بتتحط جوه الملف نفسه ---- */
        const imgParts = [];
        function imgRid(q) {
            if (!q.img) return '';
            const b64 = String(q.img).split(',')[1] || '';
            let bin;
            try { bin = atob(b64); } catch (e) { return ''; }
            const u8 = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
            const n = imgParts.length + 1;
            imgParts.push({ name: 'word/media/image' + n + '.jpeg', data: u8, rid: 'rIdImg' + n });
            return 'rIdImg' + n;
        }
        function picP(q, wIn) {
            const rid = imgRid(q);
            if (!rid) return '';
            const iw = Number(q.imgW || 300), ih = Number(q.imgH || 200);
            let cx = Math.round((wIn || 1.3) * 914400), cy = Math.round(cx * ih / iw);
            const maxH = Math.round(1.35 * 914400);
            if (cy > maxH) { cy = maxH; cx = Math.round(cy * iw / ih); }
            const id = rid.replace('rIdImg', '');
            return `<w:p><w:pPr><w:spacing w:before="20" w:after="0"/><w:jc w:val="center"/></w:pPr><w:r><w:drawing><wp:inline distT="0" distB="0" distL="0" distR="0"><wp:extent cx="${cx}" cy="${cy}"/><wp:docPr id="${id}" name="Picture ${id}"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="${id}" name="image${id}.jpeg"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="${rid}"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="${cx}" cy="${cy}"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>`;
        }
        const NOB = '<w:tblBorders>' + ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((k) => `<w:${k} w:val="none" w:sz="0" w:space="0" w:color="auto"/>`).join('') + '</w:tblBorders>';
        function grid(cells) {
            const n = cells.length, w = Math.floor(10944 / n);
            return `<w:tbl><w:tblPr><w:tblW w:w="10944" w:type="dxa"/><w:tblLayout w:type="fixed"/>${NOB}</w:tblPr><w:tblGrid>${cells.map(() => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid><w:tr>${cells.map((c) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:vAlign w:val="top"/></w:tcPr>${c}</w:tc>`).join('')}</w:tr></w:tbl>`;
        }

        let body = '';
        // الهيدر
        body += TBL([4276, 2390, 4276], [
            [{ t: (YEAR_EN[grade] || '4th') + ' Year Primary Examination', align: 'left', ltr: true }, { t: 'توجيه اللغة الإنجليزية' }, { t: 'إدارة ………………………التعليمية' }],
            [{ t: 'First Term  2025 / 2026', align: 'left', ltr: true }, { t: '' }, { t: 'مدرسة ………………………………' }],
            [{ t: 'Time: One hour and a half (1½ h.)', align: 'left', ltr: true }, { t: '' }, { t: 'الصف ' + (GRADE_AR[grade] || grade) + ' الابتدائي (صباحي)' }]
        ]);
        body += P('');
        body += TBL([5472, 5472], [[{ t: 'Model (' + vLetter + ')', align: 'left', b: true, sz: 24, ltr: true }, { t: 'نموذج (' + vAr + ')', b: true, sz: 24 }]]);
        body += P('');
        body += P('امتحان اللغة الإنجليزية ( الفصل الدراسي الأول ) للعام الدراسي ٢٠٢٥/٢٠٢٦ م', { b: true, sz: 22 });

        // جدول الدرجات: صف لكل سؤال
        const rows = [
            [{ t: 'السؤال', b: true, vmerge: 'restart' }, { t: 'الدرجة بالارقام', b: true, vmerge: 'restart' }, { t: 'التوقيع', b: true, span: 2 }],
            [{ t: '', vmerge: 'continue' }, { t: '', vmerge: 'continue' }, { t: 'المصحح', b: true }, { t: 'المراجع', b: true }]
        ];
        for (let i = 0; i < Math.max(7, groups.length); i++) {
            const g = groups[i];
            rows.push([{ t: ORD[i] || String(i + 1) }, { t: g ? String(g.marks || 0) : '' }, { t: '' }, { t: '' }]);
        }
        rows.push([{ t: 'المجموع', b: true }, { t: String(total), b: true }, { t: '' }, { t: '' }]);
        body += TBL([2649, 2217, 2275, 2793], rows);
        body += P('');
        body += TBL([1872], [[{ t: 'الرقم السري', sz: 18 }]]);
        body += TBL([4968, 4968], [
            [{ t: 'اسم المدرسة: …………………………………', align: 'right' }, { t: 'الرقم السري: …………………………………', align: 'right' }],
            [{ t: 'اسم التلميذ: ……………………………………', align: 'right' }, { t: 'الصف ' + (GRADE_AR[grade] || grade) + ' الابتدائي', align: 'right' }],
            [{ t: 'رقم الجلوس : …………………………………', align: 'right' }, { t: 'المادة : لغة انجليزية', align: 'right' }],
            [{ t: 'توقيع الملاحظين: ……………………………', align: 'right' }, { t: 'التاريخ : ……………………………', align: 'right' }],
            [{ t: '……………………………………………………', align: 'right' }, { t: '……………………………………………………', align: 'right' }]
        ]);
        body += P('');

        const HEAD = (n, t, marks) => P(n + '- ' + t + '\t(' + marks + ' marks)', { b: true, sz: 23, align: 'left', ltr: true, keepNext: true, tabs: [{ pos: 10944, val: 'right' }], before: 70, after: 30 });
        const TABS4 = [{ pos: 2736 }, { pos: 5544 }, { pos: 8352 }];

        sections.forEach((sec, si) => {
            if (si === 0) body += PAGEBREAK;
            body += P('(' + sec.letter + ') ' + sec.en + ' (' + sec.sum + ' marks)', { b: true, sz: 28, align: 'center', ltr: true, keepNext: true, before: 110, after: 70 });
            sec.groups.forEach((g) => {
                const n = g.n;
                const k = g.kind;
                if (k === 'listen') {
                    body += HEAD(n, 'Listen and write the missing letter(s):', g.marks);
                    const it = g.items[0];
                    if (it) {
                        const w4 = (it.options || []).map(String).slice(0, 4);
                        body += P(w4.map((o, j) => (j + 1) + '- ' + o).join('\t'), { sz: 24, align: 'left', ltr: true, tabs: TABS4, ind: 432, after: 60, keepNext: true });
                    }
                } else if (k === 'mcq') {
                    body += HEAD(n, 'Choose the correct answer:', g.marks);
                    g.items.forEach((q, i) => {
                        const opts2 = (q.options || []).map(String).filter(Boolean);
                        body += P((i + 1) + '- ' + String(q.prompt || '').replace(/^\s*\d+\s*[-.)]\s*/, '') + '\t' + opts2.map((o, j) => 'abc'[j] + ') ' + o).join('   '), { sz: 22, align: 'left', ltr: true, ind: 288, after: 30, keepNext: true });
                    });
                } else if (k === 'fill') {
                    body += HEAD(n, 'Look and complete:', g.marks);
                    if (g.items.every((q) => q.img)) {
                        body += grid(g.items.map((q, i) => picP(q, 0.68) + P(String(q.prompt || '').replace(/^look and complete:\s*/i, ''), { sz: 21, align: 'center', ltr: true, after: 0, keepNext: true }) + writeLine(1, false)));
                    } else {
                        g.items.forEach((q, i) => {
                            if (q.img) body += picP(q, 1.2);
                            body += P((i + 1) + '- ' + String(q.prompt || '').replace(/^look and complete:\s*/i, ''), { sz: 22, align: 'left', ltr: true, ind: 288, after: 0, keepNext: true });
                            body += writeLine(1, false);
                        });
                    }
                } else if (k === 'reorder') {
                    const pic = g.items.length && g.items[0].img;
                    body += HEAD(n, pic ? 'Look and rearrange:' : 'Rearrange the following words to make correct sentences:', g.marks);
                    const cells = g.items.map((q, i) => {
                        const words = ((q.options || []).map(String).filter(Boolean).join('   ') || String(q.prompt || '').replace(/^.*?:\s*/, '')).replace(/\s*-\s*/g, ' - ').replace(/\s+/g, ' ').trim();
                        return (pic ? picP(q, 0.66) : '') + P((i + 1) + '- ' + words, { sz: 21, align: 'center', ltr: true, after: 0, keepNext: true }) + writeLine(1, false);
                    });
                    body += grid(cells);
                } else if (k === 'passage') {
                    // القطعة وأسئلتها بتنزل مع بعض في صفحة واحدة
                    body += HEAD(n, 'Read the text and answer the following questions:', g.marks);
                    if (g.story) body += P(g.story, { sz: 22, align: 'left', ltr: true, ind: 288, after: 30, keepNext: true });
                    const hasAbc = !!(g.abc && g.abc.length);
                    if (hasAbc) {
                        body += P('a) Choose the correct answer:', { b: true, sz: 22, align: 'left', ltr: true, ind: 288, after: 20, keepNext: true });
                        g.abc.forEach((q, i) => {
                            const opts2 = (q.options || []).map(String).filter(Boolean);
                            body += P('   ' + (i + 1) + '- ' + String(q.prompt || '') + '   ' + opts2.map((o, j) => 'abc'[j] + ') ' + o).join('   '), { sz: 21, align: 'left', ltr: true, ind: 288, after: 20, keepNext: true });
                        });
                    }
                    if (g.open && g.open.length) {
                        body += P((hasAbc ? 'b) ' : '') + 'Answer the following questions:', { b: true, sz: 22, align: 'left', ltr: true, ind: 288, after: 20, keepNext: true });
                        g.open.forEach((o, i) => {
                            body += P((i + 1) + '- ' + o.text, { sz: 22, align: 'left', ltr: true, ind: 288, after: 0, keepNext: true });
                            body += writeLine(1, i < g.open.length - 1);
                        });
                    }
                } else if (k === 'punctuate') {
                    body += HEAD(n, 'Punctuate the following:', g.marks);
                    g.items.forEach((q, i) => {
                        body += P((i + 1) + '- ' + String(q.prompt || '').replace(/^punctuate the following( sentences)?:\s*/i, ''), { sz: 22, align: 'left', ltr: true, ind: 288, after: 0, keepNext: true });
                        body += writeLine(1, false);
                    });
                } else if (k === 'paragraph') {
                    const q = g.items[0];
                    const raw = String((q && q.prompt) || '');
                    let head = raw, words = '';
                    const mi = raw.toLowerCase().indexOf('guiding words');
                    if (mi > -1) {
                        head = raw.slice(0, mi).replace(/[:\s]+$/, ':').trim();
                        words = raw.slice(raw.indexOf(':', mi) + 1).trim();
                    } else {
                        const m = raw.match(/^(.*?)\(([^()]*\s-\s[^()]*)\)\s*$/);
                        if (m) { head = m[1].trim(); words = m[2].trim(); }
                    }
                    body += P(n + '- ' + head + '\t(' + g.marks + ' marks)', { b: true, sz: 23, align: 'left', ltr: true, keepNext: true, tabs: [{ pos: 10944, val: 'right' }], before: 90, after: 40 });
                    if (words) body += P(words, { sz: 22, align: 'center', ltr: true, after: 40, keepNext: true });
                    body += writeLine(5, false);
                }
                body += P('', { sz: 6 });
            });
        });

        // مفتاح الإجابة: صفحة مستقلة في الآخر
        if (opts.withKey !== false) {
            const keyLines = [];
            groups.forEach((g) => {
                const n = g.n;
                if (g.kind === 'paragraph') { keyLines.push(n + '-  (open answer) any 3-4 correct sentences using the guiding words.'); return; }
                const parts = [];
                (g.abc || []).forEach((q, i) => parts.push('a' + (i + 1) + ') ' + String(q.answer || '')));
                (g.open || []).forEach((o, i) => parts.push((i + 1) + ') ' + String(o.answer || '')));
                g.items.forEach((q, i) => {
                    if (g.kind === 'passage') return;
                    const ans = String(q.answer || '').trim();
                    if (!ans) return;
                    parts.push(g.items.length > 1 ? ((i + 1) + ') ' + ans) : ans);
                });
                if (parts.length) keyLines.push(n + '-  ' + parts.join('   '));
            });
            if (keyLines.length) {
                body += PAGEBREAK;
                body += P('Answer Key — Model ' + vLetter, { b: true, sz: 30, align: 'center', ltr: true, before: 120, after: 200 });
                keyLines.forEach((ln) => { body += P(ln, { sz: 22, align: 'left', ltr: true, after: 90 }); });
            }
        }

        const doc = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture"><w:body>${body}<w:sectPr><w:pgSz w:w="12240" w:h="15840"/><w:pgMar w:top="720" w:right="648" w:bottom="648" w:left="648" w:header="288" w:footer="288" w:gutter="0"/><w:cols w:space="720"/><w:docGrid w:linePitch="360"/><w:pgBorders w:offsetFrom="page"><w:top w:val="single" w:sz="8" w:space="24" w:color="000000"/><w:left w:val="single" w:sz="8" w:space="24" w:color="000000"/><w:bottom w:val="single" w:sz="8" w:space="24" w:color="000000"/><w:right w:val="single" w:sz="8" w:space="24" w:color="000000"/></w:pgBorders></w:sectPr></w:body></w:document>`;

        const enc = new TextEncoder();
        const files = [
            { name: '[Content_Types].xml', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Default Extension="jpeg" ContentType="image/jpeg"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>`) },
            { name: '_rels/.rels', data: enc.encode(`<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>`) },
            { name: 'word/document.xml', data: enc.encode(doc) }
        ];
        if (imgParts.length) {
            const rels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` + imgParts.map((im) => `<Relationship Id="${im.rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/${im.name.split('/').pop()}"/>`).join('') + `</Relationships>`;
            files.push({ name: 'word/_rels/document.xml.rels', data: enc.encode(rels) });
            imgParts.forEach((im) => files.push({ name: im.name, data: im.data }));
        }
        return zipStore(files);
    }

    function download() {
        const gs = (state.pick.groups || []).filter((g) => g && (g.items.length || (g.open || []).length));
        if (!gs.length) { alert('مفيش أسئلة في النموذج.'); return; }
        const bytes = buildDocx({ groups: gs, grade: state.pick.grade, variant: state.pick.variant });
        const blob = new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = 'exam-model-' + state.pick.variant + '-grade' + state.pick.grade + '.docx';
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    }

    return { screen, setFilter, setFilterSkill, setFilterType, openForm, saveForm, remove, openBuild, buildGrade, buildVariant, dropFromModel, addToModel, download, buildDocx, all, importFile, importPicked, importData, compose, autoPick, buildUnit };
})();
