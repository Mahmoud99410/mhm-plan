// MHM Plan — professional tools UI: quotes, project/client/payments, price templates, site tools,
// design variants, site photos, paint library, technician mode, AI settings, 3D video tour, AR room scan
(function (root) {
  'use strict';
  const A = () => root.AppCtx;
  const t = k => root.t(k);
  const G = () => root.Geom;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (q, el) => (el || document).querySelector(q), $$ = (q, el) => [...(el || document).querySelectorAll(q)];
  const num = v => { const x = parseFloat(String(v).replace(',', '.')); return isFinite(x) ? x : 0; };
  const fmt = (v, d) => G().fmtNum(v, d == null ? 2 : d);
  const money = v => fmt(v, 2) + ' ' + (A().S.currency || 'JOD');
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------- data defaults ----------
  function biz() { const S = A().S; S.biz = S.biz || {}; ['name', 'owner', 'phone', 'phone2', 'email', 'address', 'logo', 'stamp', 'terms', 'footer', 'bank'].forEach(k => { if (S.biz[k] == null) S.biz[k] = ''; }); if (S.biz.vat == null) S.biz.vat = 16; if (!S.biz.quoteNo) S.biz.quoteNo = 1; return S.biz; }
  const fill = (obj, def) => { Object.keys(def).forEach(k => { if (!(k in obj) || obj[k] == null) obj[k] = def[k]; }); return obj; };
  function proj() { // fills defaults IN PLACE, so references kept by open sheets stay valid
    const P = A().P;
    P.client = fill(P.client || {}, { name: '', phone: '', address: '', notes: '' });
    P.status = P.status || 'quote'; P.payments = P.payments || [];
    P.quote = fill(P.quote || {}, { off: {}, price: {}, custom: [], discount: 0, discType: '%', vatOn: false, vat: biz().vat, validity: 15, duration: '', payment: '', notes: '', show: {}, no: 0, date: '' });
    fill(P.quote.show, { zero: false, plan: true, images: true, rooms: true, photos: false, signature: true, bank: false, terms: true });
    return P;
  }
  const save = () => A().saveProject();
  const saveS = () => A().LS.set('settings', A().S);

  // ---------- quote rows & totals ----------
  const lineId = l => l.section + '|' + l.key + '|' + (l.note || '');
  function quoteRows() {
    const P = proj(), q = P.quote, res = A().Q.compute(P);
    const rows = res.lines.filter(l => l.unit !== 'money' || l.cost).map(l => {
      const id = lineId(l), price = q.price[id] != null ? q.price[id] : (l.unit === 'money' ? l.cost : l.price);
      const qty = l.unit === 'money' ? 1 : l.qty;
      return { id, sec: l.section, desc: t(l.key) + (l.note ? ' (' + l.note + ')' : ''), qty, unit: l.unit === 'money' ? t('lumpSum') : t('u_' + l.unit), price, total: qty * price, on: !q.off[id] };
    });
    q.custom.forEach(c => rows.push({ id: 'c|' + c.id, sec: 'custom', custom: c, desc: c.desc, qty: num(c.qty), unit: c.unit, price: num(c.price), total: num(c.qty) * num(c.price), on: c.on !== false }));
    return rows;
  }
  function totals(rows) {
    const q = proj().quote, sub = rows.filter(r => r.on).reduce((s, r) => s + r.total, 0);
    const disc = q.discType === '%' ? sub * num(q.discount) / 100 : num(q.discount);
    const after = Math.max(0, sub - disc), vat = q.vatOn ? after * num(q.vat) / 100 : 0;
    return { sub, disc, after, vat, total: after + vat };
  }

  // ---------- generic helpers ----------
  async function output(build, name) {
    const fmtx = A().S.outFmt || 'pdf';
    A().toast('⏳ ' + t('generating'));
    try { const blob = await build(fmtx); A().saveOrShare(blob, name + '.' + fmtx, fmtx === 'html' ? 'text/html' : 'application/pdf'); }
    catch (e) { console.error(e); A().toast('Error: ' + (e.message || e)); }
  }
  const fmtSeg = () => `<div class="seg fmtseg">${[['pdf', '📄 PDF'], ['html', '🌐 HTML']].map(([k, lb]) => `<button data-fmt="${k}" class="${(A().S.outFmt || 'pdf') === k ? 'on' : ''}">${lb}</button>`).join('')}</div>`;
  const fld = (label, attrs, val, type) => `<label class="fld"><span>${label}</span><input ${attrs} ${type ? `type="${type}"` : ''} value="${esc(val)}"></label>`;
  const area = (label, attrs, val, rows) => `<label class="fld"><span>${label}</span><textarea ${attrs} rows="${rows || 2}">${esc(val)}</textarea></label>`;
  const ck = (label, attrs, on) => `<label class="sw"><input type="checkbox" ${attrs} ${on ? 'checked' : ''}><span>${label}</span></label>`;

  // =====================================================================
  // 🏢 business profile
  function bizSheet() {
    const b = biz();
    A().sheet('🏢 ' + t('bizT'), `<p class="muted small">${t('bizIntro')}</p>
      <div class="g2">${fld(t('bizName'), 'data-bz="name"', b.name)}${fld(t('bizOwner'), 'data-bz="owner"', b.owner)}${fld(t('phone'), 'data-bz="phone" inputmode="tel"', b.phone)}${fld(t('phone') + ' 2', 'data-bz="phone2" inputmode="tel"', b.phone2)}${fld(t('email'), 'data-bz="email" inputmode="email"', b.email)}${fld(t('address'), 'data-bz="address"', b.address)}${fld(t('vatPct'), 'data-bz="vat" inputmode="decimal"', b.vat)}${fld(t('nextQuoteNo'), 'data-bz="quoteNo" inputmode="numeric"', b.quoteNo)}</div>
      ${area(t('bankInfo'), 'data-bz="bank"', b.bank)}${area(t('defTerms'), 'data-bz="terms"', b.terms || t('termsSample'), 4)}${fld(t('footerText'), 'data-bz="footer"', b.footer)}
      <div class="row"><div class="imgpick"><span class="muted small">${t('logo')}</span>${b.logo ? `<img src="${b.logo}">` : ''}<button class="tb" data-bzimg="logo">📷</button>${b.logo ? '<button class="tb danger" data-bzx="logo">✕</button>' : ''}</div>
        <div class="imgpick"><span class="muted small">${t('stampSig')}</span>${b.stamp ? `<img src="${b.stamp}">` : ''}<button class="tb" data-bzimg="stamp">📷</button>${b.stamp ? '<button class="tb danger" data-bzx="stamp">✕</button>' : ''}</div></div>
      <div class="row end"><button class="btn pri" data-close>✓ ${t('save')}</button></div>`, (bd, close) => {
      $$('[data-bz]', bd).forEach(i => i.oninput = () => { const k = i.dataset.bz; b[k] = ['vat', 'quoteNo'].includes(k) ? num(i.value) : i.value; saveS(); });
      $$('[data-bzimg]', bd).forEach(x => x.onclick = () => A().pickPhoto('gallery').then(c => { b[x.dataset.bzimg] = pngThumb(c, 400); saveS(); close(); bizSheet(); }).catch(() => {}));
      $$('[data-bzx]', bd).forEach(x => x.onclick = () => { b[x.dataset.bzx] = ''; saveS(); close(); bizSheet(); });
    }, { wide: true });
  }
  function pngThumb(canvas, max) { const s = Math.min(1, max / Math.max(canvas.width, canvas.height)), c = document.createElement('canvas'); c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return c.toDataURL('image/png'); }

  // =====================================================================
  // 📋 project, client, status, payments, technician lock
  const STATUS = ['quote', 'agreed', 'progress', 'done', 'cancelled'];
  function projectSheet() {
    const P = proj(), rows = quoteRows(), tot = totals(rows);
    const contract = P.contract != null && P.contract !== '' ? num(P.contract) : tot.total;
    const paid = P.payments.reduce((s, p) => s + num(p.amount), 0);
    A().sheet('📋 ' + t('projClient'), `
      <div class="g2">${fld(t('clientName'), 'data-cl="name"', P.client.name)}${fld(t('phone'), 'data-cl="phone" inputmode="tel"', P.client.phone)}</div>
      ${fld(t('address'), 'data-cl="address"', P.client.address)}${area(t('notes'), 'data-cl="notes"', P.client.notes)}
      <h4>${t('projStatus')}</h4><div class="seg wrapseg">${STATUS.map(s => `<button data-st="${s}" class="${P.status === s ? 'on' : ''}">${t('st_' + s)}</button>`).join('')}</div>
      <h4>💰 ${t('payments')}</h4>
      <div class="g2">${fld(t('contractAmt') + ' (' + A().S.currency + ')', 'id="pjC" inputmode="decimal" placeholder="' + fmt(tot.total) + '"', P.contract == null ? '' : P.contract)}</div>
      <div class="stats"><div><span>${t('contractAmt')}</span><b>${money(contract)}</b></div><div><span>${t('paidAmt')}</span><b class="ok">${money(paid)}</b></div><div><span>${t('remainAmt')}</span><b class="${contract - paid > 0.005 ? 'bad' : 'ok'}">${money(contract - paid)}</b></div></div>
      ${P.payments.map(p => `<div class="op"><b>${money(num(p.amount))}</b><span class="muted">${esc(p.date)} ${esc(p.note || '')}</span><span class="grow"></span><button class="tb danger" data-pdel="${p.id}">🗑</button></div>`).join('')}
      <div class="row payrow">${fld(t('amount'), 'id="pyA" inputmode="decimal"', '')}${fld(t('date'), 'id="pyD" type="date"', today())}${fld(t('notes'), 'id="pyN"', '')}<button class="btn pri" id="pyAdd">＋</button></div>
      <h4>🔒 ${t('techMode')}</h4><p class="muted small">${t('techModeHint')}</p>
      ${ck('<b>' + t('lockProject') + '</b>', 'id="pjLock"', P.locked)}
      <div class="row"><button class="btn" id="pjTech">📤 ${t('sendToTech')}</button><button class="btn" id="pjStmt">🧾 ${t('payStatement')}</button></div>`, (bd, close) => {
      $$('[data-cl]', bd).forEach(i => i.oninput = () => { P.client[i.dataset.cl] = i.value; save(); });
      $$('[data-st]', bd).forEach(x => x.onclick = () => { P.status = x.dataset.st; save(); close(); projectSheet(); });
      $('#pjC', bd).onchange = e => { P.contract = e.target.value.trim() === '' ? null : num(e.target.value); save(); close(); projectSheet(); };
      $('#pyAdd', bd).onclick = () => { const a = num($('#pyA', bd).value); if (!(a > 0)) return A().toast(t('invalid')); P.payments.push({ id: A().uid(), amount: a, date: $('#pyD', bd).value || today(), note: $('#pyN', bd).value }); save(); close(); projectSheet(); };
      $$('[data-pdel]', bd).forEach(x => x.onclick = () => { if (!confirm(t('delete') + '?')) return; P.payments = P.payments.filter(p => p.id !== x.dataset.pdel); save(); close(); projectSheet(); });
      $('#pjLock', bd).onchange = e => { P.locked = e.target.checked; save(); A().renderAll(); after(); };
      $('#pjTech', bd).onclick = () => { const c = A().clone(P); c.locked = true; const blob = new Blob([JSON.stringify(c)], { type: 'application/json' }); A().saveOrShare(blob, (P.name || 'project') + ' - ' + t('forTech') + '.json', 'application/json'); };
      $('#pjStmt', bd).onclick = () => output(f => root.Report.buildStatement(P, { S: A().S, t, biz: biz(), contract, paid, format: f }), (P.name || 'project') + ' - ' + t('payStatement'));
    }, { wide: true });
  }

  // =====================================================================
  // 🧾 price quote
  function quoteSheet() {
    const P = proj(), q = P.quote;
    if (!A().P.rooms.length) { A().toast(t('noRooms')); return; }
    A().sheet('🧾 ' + t('quoteT'), '<div id="qtB"></div>', (bd, close) => {
      const draw = () => {
        const rows = quoteRows(), tot = totals(rows), secs = [...new Set(rows.map(r => r.sec))];
        $('#qtB', bd).innerHTML = `
          ${!biz().name ? `<div class="warnbox">${t('bizMissing')} <button class="tb" data-a="bizSheet">🏢 ${t('bizT')}</button></div>` : ''}
          <div class="g2">${fld(t('clientName'), 'data-cl="name"', P.client.name)}${fld(t('phone'), 'data-cl="phone" inputmode="tel"', P.client.phone)}</div>${fld(t('address'), 'data-cl="address"', P.client.address)}
          <h4>${t('quoteItems')}</h4><p class="muted small">${t('quoteItemsHint')}</p>
          <div class="qtable">${secs.map(sc => `<div class="qsec">${sc === 'custom' ? t('customItems') : t(sc)}</div>` + rows.filter(r => r.sec === sc).map(r => `<div class="qrow ${r.on ? '' : 'off'}">
            <input type="checkbox" data-qon="${esc(r.id)}" ${r.on ? 'checked' : ''}>
            ${r.custom ? `<input class="qdesc" data-cu="${r.custom.id}|desc" value="${esc(r.desc)}" placeholder="${t('itemDesc')}">` : `<span class="qdesc">${esc(r.desc)}</span>`}
            ${r.custom ? `<input class="qn" data-cu="${r.custom.id}|qty" inputmode="decimal" value="${esc(r.custom.qty)}"><input class="qu" data-cu="${r.custom.id}|unit" value="${esc(r.unit)}">` : `<span class="qn">${fmt(r.qty)}</span><span class="qu">${esc(r.unit)}</span>`}
            <input class="qp" ${r.custom ? `data-cu="${r.custom.id}|price"` : `data-qp="${esc(r.id)}"`} inputmode="decimal" value="${r.custom ? esc(r.custom.price) : fmt(r.price)}">
            <b class="qt" data-qt="${esc(r.id)}">${fmt(r.total)}</b>${r.custom ? `<button class="tb danger" data-cudel="${r.custom.id}">✕</button>` : ''}</div>`).join('')).join('')}</div>
          <div class="row"><button class="tb pri" id="qtAdd">＋ ${t('addItem')}</button><button class="tb" id="qtReset">↺ ${t('resetPrices')}</button></div>
          <div class="g2">${fld(t('discount'), 'id="qtDisc" inputmode="decimal"', q.discount)}<label class="fld"><span>&nbsp;</span><div class="seg">${[['%', '%'], ['amt', A().S.currency]].map(([k, lb]) => `<button data-dt="${k}" class="${q.discType === k ? 'on' : ''}">${lb}</button>`).join('')}</div></label></div>
          ${ck(t('addVat'), 'id="qtVat"', q.vatOn)}${q.vatOn ? fld(t('vatPct'), 'id="qtVatP" inputmode="decimal"', q.vat) : ''}
          <div class="totbox" id="qtTot">${totHtml(tot)}</div>
          <div class="g2">${fld(t('validityDays'), 'data-qq="validity" inputmode="numeric"', q.validity)}${fld(t('duration'), 'data-qq="duration" placeholder="' + t('durationPh') + '"', q.duration)}</div>
          ${area(t('paymentTerms'), 'data-qq="payment" placeholder="' + t('paymentPh') + '"', q.payment)}${area(t('notes'), 'data-qq="notes"', q.notes)}
          <h4>${t('quoteInclude')}</h4><div class="chips">${['zero', 'rooms', 'plan', 'images', 'photos', 'terms', 'bank', 'signature'].map(k => `<button class="chip ${q.show[k] ? 'on' : ''}" data-qs="${k}">${q.show[k] ? '✓' : '✕'} ${t('qs_' + k)}</button>`).join('')}</div>
          <h4>💾 ${t('fileFormat')}</h4>${fmtSeg()}
          <div class="row end"><button class="btn pri big" id="qtMake">🧾 ${t('makeQuote')}</button></div>`;
        bind();
      };
      const refreshTot = () => { const rows = quoteRows(); rows.forEach(r => { const el = $(`[data-qt="${CSS.escape(r.id)}"]`, bd); if (el) el.textContent = fmt(r.total); }); $('#qtTot', bd).innerHTML = totHtml(totals(rows)); };
      const bind = () => {
        $$('[data-cl]', bd).forEach(i => i.oninput = () => { P.client[i.dataset.cl] = i.value; save(); });
        $$('[data-qon]', bd).forEach(i => i.onchange = () => { const id = i.dataset.qon; if (id.startsWith('c|')) { const c = q.custom.find(x => 'c|' + x.id === id); c.on = i.checked; } else if (i.checked) delete q.off[id]; else q.off[id] = true; i.closest('.qrow').classList.toggle('off', !i.checked); save(); refreshTot(); });
        $$('[data-qp]', bd).forEach(i => i.oninput = () => { q.price[i.dataset.qp] = num(i.value); save(); refreshTot(); });
        $$('[data-cu]', bd).forEach(i => i.oninput = () => { const [id, k] = i.dataset.cu.split('|'), c = q.custom.find(x => x.id === id); c[k] = i.value; save(); refreshTot(); });
        $$('[data-cudel]', bd).forEach(x => x.onclick = () => { q.custom = q.custom.filter(c => c.id !== x.dataset.cudel); save(); draw(); });
        $('#qtAdd', bd).onclick = () => { q.custom.push({ id: A().uid(), desc: '', qty: 1, unit: t('u_pc'), price: 0, on: true }); save(); draw(); };
        $('#qtReset', bd).onclick = () => { q.price = {}; save(); draw(); };
        $('#qtDisc', bd).oninput = e => { q.discount = num(e.target.value); save(); refreshTot(); };
        $$('[data-dt]', bd).forEach(x => x.onclick = () => { q.discType = x.dataset.dt; save(); draw(); });
        $('#qtVat', bd).onchange = e => { q.vatOn = e.target.checked; save(); draw(); };
        const vp = $('#qtVatP', bd); if (vp) vp.oninput = e => { q.vat = num(e.target.value); save(); refreshTot(); };
        $$('[data-qq]', bd).forEach(i => i.oninput = () => { q[i.dataset.qq] = i.dataset.qq === 'validity' ? num(i.value) : i.value; save(); });
        $$('[data-qs]', bd).forEach(x => x.onclick = () => { q.show[x.dataset.qs] = !q.show[x.dataset.qs]; save(); draw(); });
        $('#qtMake', bd).onclick = () => {
          const b = biz(); if (!q.no) { q.no = b.quoteNo || 1; b.quoteNo = q.no + 1; saveS(); } q.date = today(); save();
          const rows = quoteRows().filter(r => r.on && (q.show.zero || r.total)), tot = totals(quoteRows());
          output(f => root.Report.buildQuote(P, { S: A().S, t, biz: b, rows, tot, format: f, typeLabel: A().typeLabel }), t('quoteT') + ' ' + q.no + ' - ' + (P.client.name || P.name || ''));
        };
      };
      draw();
    }, { wide: true });
  }
  const totHtml = tot => `<div><span>${t('subtotal')}</span><b>${money(tot.sub)}</b></div>${tot.disc ? `<div><span>${t('discount')}</span><b>− ${money(tot.disc)}</b></div>` : ''}${tot.vat ? `<div><span>${t('vat')}</span><b>${money(tot.vat)}</b></div>` : ''}<div class="grand"><span>${t('grandTotal')}</span><b>${money(tot.total)}</b></div>`;

  // =====================================================================
  // 💲 price templates (quantities tab)
  function templatesBox() {
    const S = A().S, list = S.priceTemplates || [];
    return `<div class="box" id="ptBox"><h4>💲 ${t('priceTemplates')}</h4><p class="muted small">${t('priceTplHint')}</p>
      ${list.map(x => `<div class="op"><b>${esc(x.name)}</b><span class="muted small">${new Date(x.date).toLocaleDateString()}</span><span class="grow"></span><button class="tb pri" data-a="tplApply" data-id="${x.id}">✓ ${t('apply')}</button><button class="tb" data-a="tplUpdate" data-id="${x.id}">⟳</button><button class="tb danger" data-a="tplDel" data-id="${x.id}">🗑</button></div>`).join('') || '<p class="muted small">—</p>'}
      <div class="row"><button class="tb pri" data-a="tplSave">＋ ${t('saveTemplate')}</button></div></div>`;
  }
  const strip = c => { const x = A().clone(c); Object.keys(x).forEach(k => { if (x[k] && x[k].sel) x[k].sel = {}; }); return x; };

  // =====================================================================
  // ⧉ copy ceiling / lighting / colours to other rooms
  function copySheet(r) {
    const P = A().P, others = P.rooms.filter(x => x.id !== r.id);
    if (!others.length) { A().toast(t('noOtherRooms')); return; }
    const what = { ceiling: true, tablos: true, spots: true, hidden: true, profile: true, colors: false, floor: false };
    const pick = new Set(others.map(x => x.id));
    A().sheet('⧉ ' + t('copyDesign'), '<div id="cpB"></div>', (bd, close) => {
      const draw = () => {
        $('#cpB', bd).innerHTML = `<p class="muted small">${t('copyDesignHint')}</p><h4>${t('copyWhat')}</h4>
          <div class="chips">${Object.keys(what).map(k => `<button class="chip ${what[k] ? 'on' : ''}" data-cw="${k}">${what[k] ? '✓' : '✕'} ${t('cw_' + k)}</button>`).join('')}</div>
          <h4>${t('toRooms')}</h4><div class="chips">${others.map(x => `<button class="chip ${pick.has(x.id) ? 'on' : ''}" data-cr="${x.id}">${pick.has(x.id) ? '✓' : '✕'} ${esc(x.name)}</button>`).join('')}</div>
          <div class="row end"><button class="btn pri" id="cpGo">⧉ ${t('apply')}</button></div>`;
        $$('[data-cw]', bd).forEach(x => x.onclick = () => { what[x.dataset.cw] = !what[x.dataset.cw]; draw(); });
        $$('[data-cr]', bd).forEach(x => x.onclick = () => { const id = x.dataset.cr; pick.has(id) ? pick.delete(id) : pick.add(id); draw(); });
        $('#cpGo', bd).onclick = () => {
          const c0 = G().centroid(r.corners), cl = A().clone;
          A().commit(() => {
            for (const id of pick) {
              const d = P.rooms.find(x => x.id === id); A().ensureRoom(d); const c1 = G().centroid(d.corners);
              if (what.ceiling) d.ceiling = cl(r.ceiling);
              if (what.tablos) d.ceilItems = (r.ceilItems || []).map(it => Object.assign(cl(it), { id: A().uid(), x: G().r2(c1.x + it.x - c0.x), y: G().r2(c1.y + it.y - c0.y) })).filter(it => G().pointInPoly({ x: it.x, y: it.y }, d.corners));
              if (what.spots) d.lights.spots = Object.assign(cl(r.lights.spots), { skipCorners: [] });
              if (what.hidden) d.lights.strip = cl(r.lights.strip);
              if (what.profile) d.lights.profile = cl(r.lights.profile);
              if (what.colors) { d.wallColor = r.wallColor; d.paintCode = r.paintCode; d.ceilColor = r.ceilColor; }
              if (what.floor) { d.floor = cl(r.floor); d.floorTile = r.floorTile; }
            }
          });
          close(); A().toast('✓ ' + pick.size + ' ' + t('roomsWord'));
        };
      };
      draw();
    });
  }

  // =====================================================================
  // 🛠 site tools: boards cut plan / metal frame / circuits
  function toolsSheet(r, tab0) {
    let tab = tab0 || 'boards', sugB = null, sugT = null;
    r.pro = Object.assign({ L: 240, W: 120, dir: 0, stagger: true, fromEnd: false, customL: 0, waste: 5, system: 'omega', mainGap: 120, furGap: 40, hangGap: 120, bar: 300, screwsPerBoard: 25, spotW: 7, hiddenWm: 14.4, profWm: 10, driverW: 100, maxSpots: 12, tRot: 0, tOffU: 0, tOffV: 0, grout: 0.3 }, r.pro || {});
    const o = r.pro, P = A().P, W = G().walls(r), gq = (P.calc && P.calc.gypsum) || {};
    if (o.cchBar == null) o.cchBar = (gq.cch && gq.cch.bar) || 300; if (o.trackBar == null) o.trackBar = (gq.track && gq.track.bar) || 300; if (o.hangNearWall == null) o.hangNearWall = true; if (o.alignJoints == null) o.alignJoints = true; if (o.omegaW == null) o.omegaW = 5; if (!o.omegaDir) o.omegaDir = 'para'; if (o.showOmega == null) o.showOmega = true;
    A().sheet('🛠 ' + t('siteTools') + ' — ' + r.name, '<div id="tlB"></div>', (bd) => {
      const draw = () => {
        const Pro = root.Pro, b = Pro.boards(r, o), m = Pro.metal(r, Object.assign({}, o, { boards: b.total, boardPlan: b })), e = Pro.electric(r, o);
        const tl = Pro.tiles(r, { L: r.floor ? r.floor.L : 60, W: r.floor ? r.floor.W : 60, grout: o.grout, rot: o.tRot, offU: o.tOffU, offV: o.tOffV });
        const inp = (k, label, extra) => fld(label, `data-po="${k}" inputmode="decimal" ${extra || ''}`, o[k]);
        let body = '';
        if (tab === 'boards') {
          const rows = {}; b.pieces.forEach(p => { (rows[p.row] = rows[p.row] || []).push(p); });
          body = `<div class="g2"><label class="fld"><span>${t('boardSize')}</span><select data-po="size">${[240, 250, 260, 270, 280, 300].concat(o.customL > 0 ? [o.customL] : []).map(L => `<option value="${L}x120" ${o.L === L ? 'selected' : ''}>${L}×120</option>`).join('')}</select></label>
            ${inp('customL', t('customBoardL'), 'placeholder="200"')}
            <label class="fld"><span>${t('boardTypeRoom')}</span><select data-po="boardType">${['', 'regular', 'moisture', 'fire'].map(k => `<option value="${k}" ${(o.boardType || '') === k ? 'selected' : ''}>${k ? t('bt_' + k) : t('btDefault')}</option>`).join('')}</select></label>
            <label class="fld"><span>${t('boardDir')}</span><select data-po="dir"><option value="0" ${!o.dir ? 'selected' : ''}>${t('alongWall')} ${W[0].code}</option><option value="1" ${o.dir ? 'selected' : ''}>${t('alongWall')} ${W[1].code}</option></select></label>
            <label class="fld"><span>${t('startFrom')}</span><select data-po="fromEnd"><option value="0" ${!o.fromEnd ? 'selected' : ''}>${t('startSideA')}</option><option value="1" ${o.fromEnd ? 'selected' : ''}>${t('startSideB')}</option></select></label>${inp('waste', t('wastePct'))}</div>
            ${ck(t('staggerJoints'), 'data-po="stagger"', o.stagger)}
            ${ck('<b>▦ ' + t('fewJoints') + '</b>', 'data-po="fewJoints"', o.fewJoints)}
            ${ck('🧷 ' + t('showOmegaUnder'), 'data-po="showOmega"', o.showOmega !== false)}${o.showOmega !== false ? `<div class="legend"><span><i style="background:#db2777"></i>${t('lgJointOmega')}</span><span><i style="background:#0d9488"></i>${t('mtOmega')}</span></div>` : ''}<p class="muted small">${t('fewJointsHint')}</p>
            <div class="row"><button class="tb pri" id="optB">✨ ${o.fewJoints ? t('suggestFewJoints') : t('suggestBest')}</button></div><div id="sugB">${sugB ? sugBHtml(sugB) : ''}</div>
            <div class="stats"><div><span>${t('fullBoards')}</span><b>${b.full}</b></div><div><span>${t('cutBoards')}</span><b>${b.cutSheets}</b></div><div><span>${t('stripBoards')}</span><b>${b.stripSheets + b.underSheets}</b></div><div><span>${t('totalBoards')}</span><b class="ok">${b.total}</b></div><div><span>${t('wastePct')}</span><b>${fmt(b.wastePct, 0)}%</b></div><div><span>${t('jointsLen')}</span><b>${fmt(b.seamLen / 100, 1)} m</b></div><div><span>${t('jointsN')}</span><b>${b.pieces.length} ${t('piecesW')}</b></div>${b.tiny ? `<div><span>${t('narrowPieces')}</span><b class="bad">${b.tiny}</b></div>` : ''}</div>
            ${b.tiny ? `<p class="warnbox">⚠ ${t('narrowHint')}</p>` : ''}
            <canvas id="tlC"></canvas>
            <h4>${t('rowPlan')}</h4><table class="res"><tbody>${Object.keys(rows).map(k => `<tr><td><b>${t('rowW')} ${k}</b></td><td class="small">${rows[k].map(p => p.full ? `<b>${o.L}</b>` : `<span class="cutp">${t('cutW')} ${Math.round(p.len)}${Math.round(p.wid) < o.W - 0.5 ? '×' + Math.round(p.wid) : ''}</span>`).join(' + ')}</td></tr>`).join('')}</tbody></table>
            ${b.strips.length ? `<p class="calcinfo">${t('stripsInfo')}: ${b.strips.map(s2 => Math.round(s2.len) + '×' + Math.round(s2.h)).join(' · ')} cm</p>` : ''}`;
        }
        if (tab === 'metal') {
          const C = m.cch, Tk = m.track, cm = v => fmt(v, 0) + ' cm', bars = n => `<b>${n}</b> ${t('barsW')}`;
          const pieceRow = (l, i, bar) => `<tr><td>#${i + 1}</td><td class="num">${cm(l.len)}</td><td>${l.full ? `<span class="pill full">${l.full > 1 ? l.full + ' × ' : ''}${fmt(bar, 0)}</span>` : ''}${l.rem > 1 ? `${l.full ? ' + ' : ''}<span class="pill ${l.full ? 'ext' : 'cut'}">${fmt(l.rem, 0)}</span> <small class="muted">${t('fromBar')} ${t('offcutBar')}${l.bin}</small>` : ''}</td></tr>`;
          body = `<div class="seg">${['omega', 'twoLevel'].map(k => `<button data-sys="${k}" class="${o.system === k ? 'on' : ''}">${t('sys_' + k)}</button>`).join('')}</div><p class="muted small">${t('sysHint_' + o.system)}</p>
            <div class="mcard"><h4>📏 ${t('fullBarsT')}</h4><div class="g3x">${inp('bar', t('omegaBarL'))}${inp('cchBar', t('cchBarL'))}${inp('trackBar', t('trackBarL'))}</div></div>
            <div class="mcard omegacard"><h4>🧷 ${t('omegaJointT')}</h4>
              ${ck('<b>' + t('alignJoints') + '</b>', 'data-po="alignJoints"', o.alignJoints !== false)}
              <div class="seg">${['para', 'perp'].map(k => `<button data-odir="${k}" class="${(o.omegaDir || 'para') === k ? 'on' : ''}">${t('od_' + k)}</button>`).join('')}</div>
              <div class="g2">${inp('omegaW', t('omegaW'))}<div class="fld"><span>${t('bearingEach')}</span><b class="bigval">${fmt(m.align.bearing, 1)} cm</b></div></div>
              <div class="jointfig"><svg viewBox="0 0 220 70"><rect x="10" y="40" width="98" height="12" fill="#cbd5e1" stroke="#475569"/><rect x="112" y="40" width="98" height="12" fill="#fde68a" stroke="#b45309"/><path d="M84 52 h52 v10 h-6 v-6 h-40 v6 h-6z" fill="#0d9488"/><line x1="110" y1="20" x2="110" y2="66" stroke="#db2777" stroke-dasharray="4 3" stroke-width="1.5"/><text x="60" y="34" font-size="10" text-anchor="middle" fill="#334155">1</text><text x="160" y="34" font-size="10" text-anchor="middle" fill="#92400e">2</text><text x="110" y="14" font-size="9" text-anchor="middle" fill="#db2777">${t('jointW')}</text><text x="110" y="70" font-size="8" text-anchor="middle" fill="#0d9488">${fmt(m.align.omegaW, 1)} cm</text></svg></div>
              ${m.align.on ? `<p class="${m.align.onOmega === m.align.joints.length ? 'okbox' : 'warnbox'}">${m.align.onOmega === m.align.joints.length ? '✓' : '⚠'} ${t('jointsOnOmega').replace('{n}', m.align.joints.length).replace('{w}', fmt(m.align.bearing, 1))}${m.align.joints.length ? '<br><small>' + t('jointsAt') + ': ' + m.align.fromWall.map(j => fmt(j, 0)).slice(0, 14).join(' · ') + ' cm' + '</small>' : ''}<br><small>${t('omegaSpacing')}: ${fmt(m.align.minGap, 0)}–${fmt(m.align.maxGap, 0)} cm (${t('maxW')} ${fmt(m.o.furGap, 0)})</small></p>` : `<p class="muted small">${t('alignOffHint')}</p>`}
              ${m.align.bearing < 2 ? `<p class="warnbox">⚠ ${t('bearingLow')}</p>` : ''}</div>
            <div class="mcard"><h4>↔ ${t('spacingsT')}</h4><div class="g2">${inp('furGap', t('omegaGap'))}${o.system === 'twoLevel' ? inp('mainGap', t('mainGap')) : ''}${inp('hangGap', t('hangGap'))}${inp('hangL', t('hangerLen') + (C.hung ? ' (' + t('autoFromDrop') + ')' : ''), 'placeholder="' + fmt(C.hangL, 0) + '"')}${inp('screwsPerBoard', t('screwsPerBoard'))}</div>
              ${ck('<b>' + t('hangNearWall') + '</b>', 'data-po="hangNearWall"', o.hangNearWall !== false)}<p class="muted small">${t(o.hangNearWall !== false ? 'hangNearWallOn' : 'hangNearWallOff')}</p></div>
            ${m.warn.length ? `<div class="warnbox">⚠ ${m.warn.map(w => w.k === 'furGapBoard' ? t('wFurBoard') : t('wLimit_' + w.k) + ' (' + w.lo + '–' + w.hi + ' cm) — ' + t('usedValue') + ' ' + m.o[w.k]).join('<br>')}</div>` : ''}
            ${C.hung ? `<p class="calcinfo">🏗 ${t('slabH')} ${cm(r.slabH)} − ${t('hungGap')} ${cm(r.ceiling.hung.gap)} = ${t('netH')} <b>${cm(r.height)}</b></p>` : `<p class="muted small">🏗 ${t('hungNoneHint')}</p>`}
            <canvas id="tlC"></canvas>
            <div class="legend"><span><i style="background:${m.two ? '#64748b' : '#0d9488'}"></i>${t('mtOmega')}</span>${m.two ? `<span><i style="background:#2563eb"></i>${t('mtMain')}</span>` : ''}<span><i style="background:#db2777"></i>${t('lgJointOmega')}</span><span><i style="background:#f97316"></i>${t('lgExt')}</span><span><i class="dotc" style="background:#111827"></i>${t('lgJoint')}</span><span><i class="dotc" style="background:#dc2626"></i>${t('mtHangers')}</span><span><i style="background:#7c3aed"></i>${t('lgCch')}</span></div>
            <h4>🧾 ${t('orderT')}</h4>
            <table class="res order"><thead><tr><th>${t('item')}</th><th>${t('neededLen')}</th><th>${t('fullBarsN')}</th></tr></thead><tbody>
              ${m.two ? `<tr><td>${t('mtMain')}<br><small class="muted">${cm(m.o.bar)} · ${m.mains.length} ${t('linesW')}</small></td><td class="num">${fmt(m.mains.reduce((a, l) => a + l.len, 0) / 100, 1)} m</td><td class="num">${bars(m.lines.find(l => l.key === 'mtMain').bars)}</td></tr>` : ''}
              <tr><td>${t('mtOmega')}<br><small class="muted">${cm(m.o.bar)} · ${m.fur.length} ${t('linesW')}</small></td><td class="num">${fmt(m.fur.reduce((a, l) => a + l.len, 0) / 100, 1)} m</td><td class="num">${bars(m.lines.find(l => l.key === 'mtOmega').bars)}</td></tr>
              <tr><td>${t('cchForHangers')}<br><small class="muted">${C.hangers} × ${cm(C.hangL)}</small></td><td class="num">${fmt(C.hangers * C.hangL / 100, 1)} m</td><td class="num">${bars(C.hBars)}</td></tr>
              <tr><td>${t('cchForWalls')}<br><small class="muted">${t('cchPerim')}</small></td><td class="num">${fmt(C.perim / 100, 1)} m</td><td class="num">${bars(C.wallBars)}</td></tr>
              <tr class="sum"><td>🔩 ${t('cchTotal')}<br><small class="muted">${cm(C.bar)}</small></td><td></td><td class="num">${bars(C.total)}</td></tr>
              ${Tk.len ? `<tr><td>${t('trackT')}<br><small class="muted">${cm(Tk.bar)} · ${Tk.n} ${t('curvesW')}</small></td><td class="num">${fmt(Tk.len / 100, 1)} m</td><td class="num">${bars(Tk.bars)}</td></tr>` : ''}
              ${m.cove.len ? `<tr class="sum2"><td>💡 ${t('coveT')}<br><small class="muted">${m.cove.items.map(it => t('cove_' + it.kind) + ' ' + fmt(it.len / 100, 1) + ' m · ' + fmt(it.width, 0) + ' cm').join(' + ')}</small></td><td class="num">${fmt(m.cove.len / 100, 1)} m</td><td class="num">${bars(m.cove.boards)} ${t('gypsumW')}<br>${bars(m.cove.trackBars)} ${t('trackW')} · ${bars(m.cove.studBars)} ${t('studW')}</td></tr>` : ''}
              <tr><td>${t('mtHangers')}</td><td></td><td class="num"><b>${C.hangers}</b></td></tr>
              ${m.lines.filter(l => ['mtScrews', 'mtAnchors', 'mtStuds'].includes(l.key) && l.count).map(l => `<tr><td>${t(l.key)}</td><td></td><td class="num"><b>${l.count}</b></td></tr>`).join('')}
            </tbody></table>
            <div class="mcard cch"><h4>✂ ${t('cchCutT')}</h4>
              <div class="cutbar">${Array.from({ length: C.perBar }, () => `<span style="flex:${C.hangL}">${fmt(C.hangL, 0)}</span>`).join('')}${C.left > 0.5 ? `<span class="left" style="flex:${C.left}">${fmt(C.left, 0)}</span>` : ''}</div>
              <p>${t('cchFromBar').replace('{bar}', fmt(C.bar, 0)).replace('{n}', C.perBar).replace('{l}', fmt(C.hangL, 0))}${C.left > 0.5 ? ' · ' + t('remain') + ' ' + cm(C.left) : ''}</p>
              <p>⟂ ${C.hangers} ${t('mtHangers')} ÷ ${C.perBar} = <b>${C.hBars} ${t('barsW')}</b>${C.hBars && C.lastN < C.perBar ? ` <small class="muted">(${t('lastBar')}: ${C.lastN} ${t('piecesW')}, ${t('remain')} ${cm(C.lastLeft)})</small>` : ''}</p>
              <h4>▭ ${t('cchForWalls')}</h4><table class="res"><tbody>${C.walls.map(w => `<tr><td><b>${w.code}</b></td><td class="num">${cm(w.len)}</td><td>${w.full ? `<span class="pill full">${w.full > 1 ? w.full + ' × ' : ''}${fmt(C.bar, 0)}</span>` : ''}${w.rem > 1 ? `${w.full ? ' + ' : ''}<span class="pill cut">${fmt(w.rem, 0)}</span>` : ''}</td></tr>`).join('')}${C.steps ? `<tr><td>${t('designSteps')}</td><td class="num">${cm(C.steps)}</td><td></td></tr>` : ''}</tbody></table>
              <p class="muted small">${t('cchWallNote').replace('{n}', C.wallBars)}</p></div>
            <details class="mcard"><summary><b>✂ ${t('cutPlan')} — ${t('mtOmega')}</b> <small class="muted">(${m.fur.filter(l => l.full && l.rem > 1).length} ${t('splicedW')})</small></summary>
              <table class="res"><tbody>${m.fur.map((l, i) => pieceRow(l, i, m.o.bar)).join('')}</tbody></table>
              ${m.bins.omega.length ? `<p class="calcinfo">${m.bins.omega.map((bn, i) => `${t('offcutBar')}${i + 1}: ${bn.items.map(x => fmt(x.r, 0)).join(' + ')} (${t('remain')} ${fmt(bn.left, 0)})`).join(' · ')}</p>` : ''}</details>
            ${m.two ? `<details class="mcard"><summary><b>✂ ${t('cutPlan')} — ${t('mtMain')}</b></summary><table class="res"><tbody>${m.mains.map((l, i) => pieceRow(l, i, m.o.bar)).join('')}</tbody></table></details>` : ''}`;
        }
        if (tab === 'tiles') {
          const fl = r.floor || { L: 60, W: 60 };
          body = `<p class="muted small">${t('tilesOptHint')} — ${fmt(fl.L, 0)}×${fmt(fl.W, 0)} cm</p><div class="g2">${inp('grout', t('groutW'))}</div>
            <div class="row"><button class="tb pri" id="optT">✨ ${t('suggestBest')}</button></div><div id="sugT">${sugT ? sugTHtml(sugT) : ''}</div>
            <div class="stats"><div><span>${t('fullTiles')}</span><b>${tl.full}</b></div><div><span>${t('cutTiles')}</span><b>${tl.cuts}</b></div><div><span>${t('tilesNeeded')}</span><b class="ok">${tl.need}</b></div><div><span>${t('slivers')}</span><b class="${tl.slivers ? 'bad' : 'ok'}">${tl.slivers}</b></div></div>
            <canvas id="tlC"></canvas><p class="muted small">${t('tilesLegend')}</p>`;
        }
        if (tab === 'elec') body = `<div class="g2">${inp('spotW', t('spotW'))}${inp('hiddenWm', t('hiddenWm'))}${inp('profWm', t('profWm'))}${inp('driverW', t('driverW'))}${inp('maxSpots', t('maxSpots'))}</div>
            <canvas id="tlC"></canvas><p class="muted small">${t('elecLegend')}${e.sw.drawn ? '' : ' · ' + t('swAuto')}</p>
            <table class="res"><thead><tr><th>${t('circuit')}</th><th>${t('load')}</th><th>${t('details')}</th></tr></thead><tbody>${e.circuits.map(c => `<tr><td>${t(c.key)}${c.n ? ' ' + c.n : ''}</td><td class="num">${fmt(c.watts, 0)} W</td><td class="small">${c.chain ? c.items + ' ' + t('spotsWord') + ' · ' + t('cableLen') + ' ≈ ' + fmt(c.cable / 100 * 1.15, 1) + ' m · ' + esc(c.codes) : fmt(c.meters, 1) + ' m · ' + t('driversN') + ': <b>' + c.drivers + ' × ' + o.driverW + 'W</b>'}</td></tr>`).join('')}</tbody></table>
            <div class="stats"><div><span>${t('totalLoad')}</span><b>${fmt(e.watts, 0)} W</b></div><div><span>${t('current')}</span><b>${fmt(e.amps, 2)} A</b></div><div><span>${t('driversN')}</span><b>${e.drivers}</b></div></div>`;
        if (tab === 'wire') {
          const wr = Pro.wiring(r, o), mmList = Object.keys(wr.wireByMm).sort((a, b) => a - b);
          body = `<p class="muted small">${t('wiringHint')}</p><canvas id="tlC"></canvas>
            <table class="res"><thead><tr><th>${t('circuit')}</th><th>${t('load')}</th><th>${t('wireSize')}</th><th>${t('breakerA')}</th><th>${t('cableLen')}</th></tr></thead><tbody>${wr.circuits.map(c => `<tr><td>${t(c.key)}${c.n ? ' ' + c.n : ''}${c.kind ? ' — ' + t('el_' + c.kind) : ''}${c.sub ? ' — ' + t(c.sub) : ''}<br><small class="muted">${esc(c.items.join(', '))}</small></td><td class="num">${fmt(c.load, 0)} W</td><td class="num"><b>${c.mm2} mm²</b></td><td class="num">${c.breaker} A</td><td class="num">${fmt(c.route / 100, 1)} m</td></tr>`).join('')}</tbody></table>
            <div class="stats"><div><span>${t('totalLoad')}</span><b>${fmt(wr.load, 0)} W</b></div>${mmList.map(mm => `<div><span>${t('wireW')} ${mm} mm²</span><b>${fmt(wr.wireByMm[mm] / 100, 0)} m</b></div>`).join('')}<div><span>${t('conduitM')}</span><b>${fmt(wr.conduit / 100, 0)} m</b></div></div>
            <p class="calcinfo">${t('wireCoresHint')}</p>`;
        }
        const pk = { boards: 'tBoards', metal: 'tMetal', elec: 'tElec', tiles: 'tTiles', wire: 'tWire' }[tab];
        $('#tlB', bd).innerHTML = `<div class="seg wrapseg">${['boards', 'metal', 'tiles', 'elec', 'wire'].map(k => `<button data-tt="${k}" class="${tab === k ? 'on' : ''}">${t('tt_' + k)}</button>`).join('')}</div>${body}
          <div class="row">${ck(t('inReport'), `data-inrep="${pk}"`, P.pdf && P.pdf[pk])}<span class="grow"></span><button class="tb" id="tlShop">📐 ${t('ceilShopT')}</button><button class="tb pri" id="tlExp">📤 ${t('exportT')}</button></div>`;
        const c = $('#tlC', bd), w = Math.min(900, bd.clientWidth || 380) || 380, h = Math.round(w * 0.75), dpr = 2;
        c.width = w * dpr; c.height = h * dpr; c.style.width = '100%'; const ctx = c.getContext('2d'); ctx.scale(dpr, dpr);
        const fn = { boards: Pro.drawBoards, metal: Pro.drawMetal, elec: Pro.drawElectric, tiles: Pro.drawTiles, wire: Pro.drawWiring }[tab], res = { boards: b, metal: m, elec: e, tiles: tl, wire: tab === 'wire' ? Pro.wiring(r, o) : null }[tab];
        fn(ctx, w, h, r, res, w < 500 ? 0.8 : 1, tab === 'boards' && o.showOmega !== false ? m : undefined);
        $$('[data-tt]', bd).forEach(x => x.onclick = () => { tab = x.dataset.tt; draw(); });
        $$('[data-sys]', bd).forEach(x => x.onclick = () => { o.system = x.dataset.sys; save(); draw(); });
        $$('[data-odir]', bd).forEach(x => x.onclick = () => { o.omegaDir = x.dataset.odir; save(); draw(); });
        $$('[data-po]', bd).forEach(i => i.onchange = () => { const k = i.dataset.po; if (['size', 'dir', 'fromEnd', 'customL'].includes(k)) { o.shiftA = 0; o.shiftB = 0; } if (k === 'size') { const [L, Wd] = i.value.split('x').map(Number); o.L = L; o.W = Wd; } else if (k === 'stagger') o.stagger = i.checked; else if (k === 'fewJoints') o.fewJoints = i.checked; else if (k === 'fromEnd') o.fromEnd = i.value === '1'; else if (k === 'boardType') o.boardType = i.value; else if (k === 'customL') { o.customL = num(i.value); if (o.customL >= 60 && o.customL <= 360) o.L = o.customL; else if (o.customL) { A().toast('⚠ ' + t('customLRange')); o.customL = 0; } } else if (i.type === 'checkbox') o[k] = i.checked; else o[k] = i.value === '' ? null : num(i.value); save(); draw(); });
        $$('[data-inrep]', bd).forEach(i => i.onchange = () => { P.pdf[i.dataset.inrep] = i.checked; save(); });
        const ob = $('#optB', bd); if (ob) ob.onclick = () => { sugB = Pro.optimizeBoards(r, o); draw(); };
        const ot = $('#optT', bd); if (ot) ot.onclick = () => { const fl = r.floor || { L: 60, W: 60 }; sugT = Pro.optimizeTiles(r, { L: fl.L, W: fl.W, grout: o.grout }); draw(); };
        $$('[data-useb]', bd).forEach(x => x.onclick = () => { const sg = sugB[+x.dataset.useb]; Object.assign(o, { L: sg.L, W: o.W || 120, dir: sg.dir, stagger: sg.stagger, fromEnd: sg.fromEnd, shiftA: sg.shiftA || 0, shiftB: sg.shiftB || 0 }); save(); A().toast('✓'); draw(); });
        $$('[data-uset]', bd).forEach(x => x.onclick = () => { const sg = sugT[+x.dataset.uset]; Object.assign(o, { tRot: sg.rot, tOffU: sg.offU, tOffV: sg.offV }); save(); A().toast('✓'); draw(); });
        $('#tlShop', bd).onclick = () => root.V32.exportDialog({ name: (P.name ? P.name + ' - ' : '') + r.name + ' - ' + t('ceilShopT'), formats: ['pdf', 'png', 'html'],
          build: async fk => root.Report.output(root.Report.ceilingShop(r, t, P), fk, r.name, root.I18n.lang === 'ar') });
        $('#tlExp', bd).onclick = () => root.V32.exportDialog({
          name: (P.name ? P.name + ' - ' : '') + r.name + ' - ' + t('tt_' + tab), formats: ['pdf', 'png', 'html'], extra: { key: 'drawOnly', label: t('drawingOnly') },
          build: async (fk, x) => {
            if (fk === 'png' && x.drawOnly) { const big = document.createElement('canvas'); big.width = 2000; big.height = 1500; fn(big.getContext('2d'), 2000, 1500, r, res, 2, tab === 'boards' && o.showOmega !== false ? m : undefined); return new Promise(rs => big.toBlob(rs, 'image/png')); }
            const rtl = root.I18n.lang === 'ar', doc = new root.Report.Doc(rtl, r.name + ' — ' + t('tt_' + tab), (A().S.biz && A().S.biz.name) || 'MHM Plan');
            root.Report.proPages(doc, r, { tBoards: tab === 'boards', tMetal: tab === 'metal', tElec: tab === 'elec', tTiles: tab === 'tiles', tWire: tab === 'wire' }, t);
            if (doc.pages.length > 1) doc.pages.shift(); doc.finish(t);
            return root.Report.output(doc, fk, r.name, rtl);
          } });
      };
      const sugBHtml = list => `<table class="res sug"><thead><tr><th></th><th>${t('boardSize')}</th><th>${t('boardDir')}</th><th>${t('totalBoards')}</th><th>${t('wastePct')}</th><th></th></tr></thead><tbody>${list.map((x, i) => `<tr class="${i ? '' : 'best'}"><td>${i ? '' : '⭐'}</td><td>${x.L}×120</td><td class="small">${W[x.dir].code} · ${x.stagger ? t('staggerShort') : t('straightShort')} · ${x.fromEnd ? t('startSideB') : t('startSideA')}${x.shiftA || x.shiftB ? ' · ' + t('balancedEdges') : ''}</td><td class="num"><b>${x.sheets}</b></td><td class="num">${fmt(x.waste, 0)}%${x.tiny ? ` <small class="bad">${x.tiny} ${t('slivers')}</small>` : ''}<br><small class="muted">${t('jointsLen')} ${fmt(x.seam / 100, 1)} m</small></td><td><button class="tb pri" data-useb="${i}">${t('apply')}</button></td></tr>`).join('')}</tbody></table>`;
      const sugTHtml = list => `<table class="res sug"><tbody>${list.slice(0, 4).map((x, i) => `<tr class="${i ? '' : 'best'}"><td>${i ? '' : '⭐'}</td><td class="small">${t('tStart_' + x.k)}${x.rot ? ' · ⟳90°' : ''}</td><td class="num"><b>${x.need}</b> ${t('tilesW')}</td><td class="num">${x.slivers ? `<span class="bad">${x.slivers} ${t('slivers')}</span>` : '✓'}</td><td><button class="tb pri" data-uset="${i}">${t('apply')}</button></td></tr>`).join('')}</tbody></table>`;
      draw();
    }, { wide: true });
  }

  // =====================================================================
  // 🎨 variants, 📸 site photos, 🖌 paint library (room page sections)
  const VAR_KEYS = ['wallColor', 'paintCode', 'ceilColor', 'ceiling', 'ceilItems', 'lights', 'ledLines', 'floor', 'floorTile', 'cladding', 'furniture'];
  function roomSections(r) {
    const S = A().S, paints = (S.library.paints = S.library.paints || []);
    r.variants = r.variants || []; r.photos = r.photos || [];
    return `
    <details class="box" data-sec="paints"><summary><b>🖌 ${t('myPaints')}</b> ${r.paintCode ? '· ' + esc(r.paintCode) : ''}</summary>
      <p class="muted small">${t('myPaintsHint')}</p>
      <div class="paintgrid">${paints.map(p => `<div class="paintc"><span class="sw2" style="background:${esc(p.color)}"></span><b>${esc(p.brand)} ${esc(p.code)}</b><small>${esc(p.name)}</small><div class="row nomg"><button class="tb" data-a="paintWall" data-id="${p.id}">🧱</button><button class="tb" data-a="paintCeil" data-id="${p.id}">⬜</button><button class="tb danger" data-a="paintDel" data-id="${p.id}">✕</button></div></div>`).join('') || '<p class="muted small">—</p>'}</div>
      <div class="g2">${fld(t('brand'), 'id="pnB" placeholder="National / Jotun / Sipes…"', '')}${fld(t('code'), 'id="pnC" placeholder="1234"', '')}${fld(t('colorName'), 'id="pnN"', '')}<label class="fld"><span>${t('color')}</span><input type="color" id="pnK" value="${esc(r.wallColor || '#f5f0e6')}"></label></div>
      <div class="row"><button class="tb" data-a="paintPhoto">📷 ${t('colorFromPhoto')}</button><button class="tb pri" data-a="paintAdd">＋ ${t('add')}</button></div>
    </details>
    <details class="box" data-sec="variants"><summary><b>🎭 ${t('variants')}</b> ${r.variants.length ? '· ' + r.variants.length : ''}</summary>
      <p class="muted small">${t('variantsHint')}</p>
      ${r.variants.map(v => `<div class="op"><b>${esc(v.name)}</b><span class="grow"></span><button class="tb pri" data-a="varApply" data-id="${v.id}">✓ ${t('apply')}</button><button class="tb" data-a="varUpdate" data-id="${v.id}">⟳</button><button class="tb danger" data-a="varDel" data-id="${v.id}">🗑</button></div>`).join('')}
      <div class="row"><button class="tb pri" data-a="varSave">＋ ${t('saveVariant')}</button>${r.variants.length ? `<button class="tb" data-a="varCompare">⚖ ${t('compare')}</button>` : ''}</div>
    </details>
    <details class="box" data-sec="photos"><summary><b>📸 ${t('sitePhotos')}</b> ${r.photos.length ? '· ' + r.photos.length : ''}</summary>
      <div class="photogrid">${r.photos.map(p => `<div class="photoc"><img src="${p.src}" data-a="photoView" data-id="${p.id}"><span class="tag ${p.tag}">${t('ph_' + p.tag)}</span><small>${esc(p.cap || '')}</small><button class="tb danger" data-a="photoDel" data-id="${p.id}">✕</button></div>`).join('') || '<p class="muted small">—</p>'}</div>
      <div class="row"><button class="tb pri" data-a="photoAdd" data-src="camera">📷 ${t('takePhoto')}</button><button class="tb" data-a="photoAdd" data-src="gallery">🖼 ${t('fromGallery')}</button></div>
    </details>`;
  }
  function photoAdd(r, src) {
    A().pickPhoto(src).then(c => {
      const s = Math.min(1, 900 / Math.max(c.width, c.height)), k = document.createElement('canvas'); k.width = Math.round(c.width * s); k.height = Math.round(c.height * s); k.getContext('2d').drawImage(c, 0, 0, k.width, k.height);
      const img = k.toDataURL('image/jpeg', 0.72);
      A().sheet('📸 ' + t('sitePhotos'), `<img class="snapprev" src="${img}"><div class="seg">${['before', 'after', 'site'].map((g, i) => `<button data-tg="${g}" class="${i === 2 ? 'on' : ''}">${t('ph_' + g)}</button>`).join('')}</div>${fld(t('caption'), 'id="phC"', '')}<div class="row end"><button class="btn pri" id="phOk">${t('save')}</button></div>`, (bd, close) => {
        let tag = 'site'; $$('[data-tg]', bd).forEach(x => x.onclick = () => { tag = x.dataset.tg; $$('[data-tg]', bd).forEach(y => y.classList.toggle('on', y === x)); });
        $('#phOk', bd).onclick = () => { close(); A().commit(() => { r.photos = r.photos || []; r.photos.push({ id: A().uid(), src: img, tag, cap: $('#phC', bd).value, date: today() }); }); };
      });
    }).catch(() => {});
  }
  async function compareVariants(r) {
    const V = root.View3D; if (!V || !V.renderViews) return;
    A().toast('⏳ ' + t('generating'));
    await new Promise(x => setTimeout(x, 30));
    const cards = [];
    const list = [{ name: t('currentDesign'), data: null }].concat(r.variants);
    for (const v of list) {
      const rr = Object.assign(A().clone(r), v.data ? A().clone(v.data) : {});
      const [a, b] = V.renderViews([rr], { walls: true, windows: true, doors: true, furniture: true, lights: true, lib: A().S.library, calc: A().P.calc }, 640, 460, [{ kind: 'in', wall: 0 }, { kind: 'ceil' }]);
      cards.push(`<div class="varcard"><b>${esc(v.name)}</b><img src="${a}"><img src="${b}"></div>`);
    }
    A().sheet('⚖ ' + t('compare') + ' — ' + r.name, `<div class="vargrid">${cards.join('')}</div>`, null, { wide: true });
  }

  // =====================================================================
  // 🤖 AI settings + helper
  const AI_MODELS = [['claude-sonnet-5-5', 'Claude Sonnet 5.5 — ' + 'balanced'], ['claude-opus-5-5', 'Claude Opus 5.5 — best'], ['claude-haiku-5-5', 'Claude Haiku 5.5 — fast']];
  function aiSheet() {
    const S = A().S;
    A().sheet('🤖 ' + t('aiT'), `<p class="muted small">${t('aiIntro')}</p>
      <label class="fld"><span>${t('apiKey')}</span><input id="aiK" type="password" autocomplete="off" value="${esc(S.apiKey || '')}" placeholder="sk-ant-…"></label>
      <label class="fld"><span>${t('aiModel')}</span><select id="aiM">${AI_MODELS.map(([k, lb]) => `<option value="${k}" ${(S.aiModel || 'claude-sonnet-5-5') === k ? 'selected' : ''}>${lb}</option>`).join('')}</select></label>
      <div class="row"><button class="btn pri" id="aiSave">✓ ${t('save')}</button><button class="btn" id="aiTest">🔌 ${t('aiTest')}</button><button class="btn danger" id="aiDel">✕</button></div><div id="aiRes"></div>
      <h4>${t('aiUses')}</h4><ul class="small">${['aiUse1', 'aiUse2', 'aiUse3', 'aiUse4'].map(k => `<li>${t(k)}</li>`).join('')}</ul>
      <p class="muted small">${t('aiKeyHow')}</p>`, (bd, close) => {
      $('#aiSave', bd).onclick = () => { S.apiKey = $('#aiK', bd).value.trim(); S.aiModel = $('#aiM', bd).value; saveS(); close(); A().toast('✓'); };
      $('#aiDel', bd).onclick = () => { S.apiKey = ''; saveS(); close(); A().toast('✓'); };
      $('#aiTest', bd).onclick = async () => {
        S.apiKey = $('#aiK', bd).value.trim(); S.aiModel = $('#aiM', bd).value; saveS();
        $('#aiRes', bd).innerHTML = `<p class="muted">⏳</p>`;
        try { const txt = await ai([{ type: 'text', text: 'Reply with the single word: OK' }], 20); $('#aiRes', bd).innerHTML = `<p class="ok">✓ ${t('aiWorksOk')} (${esc(txt.trim().slice(0, 20))})</p>`; }
        catch (e) { $('#aiRes', bd).innerHTML = `<p class="bad">✕ ${esc(e.message || e)}</p>`; }
      };
    });
  }
  async function ai(content, maxTokens) {
    const S = A().S; if (!S.apiKey) throw new Error(t('aiNoKey'));
    const resp = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-api-key': S.apiKey, 'anthropic-version': '2023-06-01', 'anthropic-dangerous-direct-browser-access': 'true' },
      body: JSON.stringify({ model: S.aiModel || 'claude-sonnet-5-5', max_tokens: maxTokens || 2000, messages: [{ role: 'user', content }] }),
    });
    const j = await resp.json(); if (!resp.ok) throw new Error((j.error && j.error.message) || ('HTTP ' + resp.status));
    return (j.content || []).map(c => c.text || '').join('');
  }
  const imgPart = canvas => { const s = Math.min(1, 1400 / Math.max(canvas.width, canvas.height)), c = document.createElement('canvas'); c.width = Math.round(canvas.width * s); c.height = Math.round(canvas.height * s); c.getContext('2d').drawImage(canvas, 0, 0, c.width, c.height); return { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] } }; };
  // gypsum ceiling design from a photo: outline + inner cut-outs, normalised to the design's own box
  async function aiGypsum(canvas) {
    const txt = await ai([imgPart(canvas), { type: 'text', text: 'This image shows a gypsum-board ceiling design (photo or drawing). Find the main dropped gypsum shape seen from below. Return ONLY JSON: {"outer":[[x,y],...],"holes":[[[x,y],...]],"aspect":w_over_h} — outer = outline of the gypsum piece, holes = cut-outs inside it (recesses), coordinates normalised 0..1 of the shape bounding box (x right, y down), 8 to 60 points per ring, follow curves.' }], 3000);
    const m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('no JSON'); const j = JSON.parse(m[0]);
    if (!j.outer || j.outer.length < 3) throw new Error('no shape');
    const fix = ring => { let q = ring.map(([x, y]) => [+(x - 0.5).toFixed(4), +(0.5 - y).toFixed(4)]); const a = q.reduce((s, p, i) => { const n = q[(i + 1) % q.length]; return s + p[0] * n[1] - n[0] * p[1]; }, 0); return a < 0 ? q.reverse() : q; };
    return { pts: fix(j.outer), hp: (j.holes || []).filter(h => h.length >= 3).map(fix), ar: num(j.aspect) || 1.5 };
  }

  // furniture design from a hand-drawn sketch on paper (dimensions written by hand)
  async function aiCarp(canvas) {
    const kinds = root.Carp.KINDS.join(', ');
    const txt = await ai([imgPart(canvas), { type: 'text', text: `This is a hand-drawn furniture design on paper (Arabic or English handwriting, sizes usually in cm). Read it and return ONLY JSON:
{"kind": one of [${kinds}], "name": short name in the language written, "W": width cm, "H": height cm, "D": depth cm (guess 60 for wardrobes, 45 for dressers if missing),
 "doorType": "hinged"|"sliding"|"none", "plinth": cm or 0,
 "sections": [ {"w": width cm or 0 for auto, "shelves": n, "drawers": n, "drawerH": cm, "hang": true if hanging rod, "door": "hinged"|"glass"|"none", "doors": 1|2} ... from left to right ],
 "mirror": true/false, "notes": "anything else written"}
Use the numbers written on the drawing; if a total width is written use it; count shelves, drawers and doors from the drawing.` }], 2500);
    const m = txt.match(/\{[\s\S]*\}/); if (!m) throw new Error('no JSON'); const j = JSON.parse(m[0]);
    const C = root.Carp, kind = C.KINDS.includes(j.kind) ? j.kind : 'wardrobe', d = C.defaults(kind);
    ['W', 'H', 'D', 'plinth'].forEach(k => { if (num(j[k]) > 0 || (k === 'plinth' && j[k] === 0)) d[k] = num(j[k]); });
    if (['hinged', 'sliding', 'none'].includes(j.doorType)) d.doorType = j.doorType;
    if (Array.isArray(j.sections) && j.sections.length && d.sections) d.sections = j.sections.slice(0, 12).map(sc => ({ w: num(sc.w), shelves: Math.max(0, Math.round(num(sc.shelves))), drawers: Math.max(0, Math.round(num(sc.drawers))), drawerH: num(sc.drawerH) || 18, hang: !!sc.hang, door: ['hinged', 'glass', 'none'].includes(sc.door) ? sc.door : (d.doorType === 'none' ? 'none' : 'hinged'), doors: Math.min(4, Math.max(1, Math.round(num(sc.doors) || 1))) }));
    if (j.mirror != null && 'mirror' in d) d.mirror = !!j.mirror;
    d.name = j.name || ''; d.notes = (j.notes || '') + '\n' + t('fromSketchNote');
    return d;
  }
  function sketchToDesign(after) {
    const C = A();
    if (!C.S.apiKey) { C.sheet('📝 ' + t('fromSketch'), `<p>${t('sketchNeedsAI')}</p><div class="row"><button class="btn pri" data-a="aiSheet">🤖 ${t('aiEnable')}</button></div>`); return; }
    C.pickPhoto('camera').then(async c => {
      C.toast('🤖 ' + t('aiWorking'));
      try { const d = await aiCarp(c); d.id = C.uid(); d.sketch = C.thumb(c, 400); after(d); }
      catch (e) { C.toast('🤖 ' + (e.message || e)); }
    }).catch(() => {});
  }

  // =====================================================================
  // 🔒 technician tap: what is here and how far from the walls
  function techTap(w, view) {
    const C = A(), P = C.P, r = P.rooms.find(x => G().pointInPoly(w, x.corners)); if (!r) return;
    const segD = (p, a, b) => { const dx = b.x - a.x, dy = b.y - a.y, L2 = dx * dx + dy * dy || 1, k = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / L2)); return Math.hypot(p.x - a.x - k * dx, p.y - a.y - k * dy); };
    const W = G().walls(r), n = r.corners.length;
    const fromW = p => W.map((x, i) => ({ code: x.code, d: segD(p, r.corners[i], r.corners[(i + 1) % n]) })).sort((a, b) => a.d - b.d).slice(0, 2);
    const sp = root.Lights.allSpots(r); let hit = null, best = 30 / view.scale;
    for (const p of sp) { const d = G().dist(p, w); if (d < best) { best = d; hit = p; } }
    const p = hit || w; const near = hit ? Math.min(...sp.filter(q => q !== hit).map(q => G().dist(q, hit))) : null;
    C.sheet((hit ? '💡 ' + hit.code + (hit.corner ? ' (' + hit.corner + ')' : '') : '📍 ' + t('pointHere')) + ' — ' + r.name,
      `<div class="stats">${fromW(p).map(x => `<div><span>${t('fromWallX')} ${x.code}</span><b>${fmt(x.d, 1)} cm</b></div>`).join('')}${near != null && isFinite(near) ? `<div><span>${t('nearestSpot')}</span><b>${fmt(near, 1)} cm</b></div>` : ''}${hit ? `<div><span>${t('heightFloor')}</span><b>${fmt(hit.h || root.Ceil.heightAt(r, hit), 1)} cm</b></div>` : ''}</div>
       ${hit ? `<p class="calcinfo">${t('color')}: ${esc(r.lights.spots.color)} · Ø ${fmt(r.lights.spots.size, 0)} cm</p>` : ''}<p class="muted small">🔒 ${t('lockedMsg')}</p>`);
  }

  // =====================================================================
  // 🎬 3D video tour
  async function tour() {
    const V = root.View3D, C = A(); if (!V || !V.recordTour) return;
    if (!window.MediaRecorder) { C.toast(t('noVideo')); return; }
    C.toast('🎬 ' + t('recording'));
    try { const blob = await V.recordTour({ seconds: 14 }); const ext = blob.type.includes('mp4') ? 'mp4' : 'webm'; C.saveOrShare(blob, (C.P.name || 'tour') + '-3D-' + C.stamp() + '.' + ext, blob.type); }
    catch (e) { C.toast('Error: ' + (e.message || e)); }
  }

  // =====================================================================
  // 📡 AR room scan (ARCore on Android)
  async function arScan() {
    const C = A(), cap = root.Capacitor, plug = cap && cap.Plugins && cap.Plugins.ArScan;
    if (!C.isNative || !plug) { C.sheet('📡 ' + t('arScan'), `<p>${t('arOnlyPhone')}</p>`); return; }
    try {
      const res = await plug.scan({ lang: root.I18n.lang });
      const pts = (res && res.points) || [];
      if (pts.length < 3) { C.toast(t('arTooFew')); return; }
      // ARCore metres (x right, z towards the user) → plan cm (y up)
      let corners = pts.map(p => ({ x: G().r2(p.x * 100), y: G().r2(-p.z * 100) }));
      const mx = Math.min(...corners.map(p => p.x)), my = Math.min(...corners.map(p => p.y)); corners = corners.map(p => ({ x: G().r2(p.x - mx), y: G().r2(p.y - my) }));
      if (G().signedArea(corners) < 0) corners.reverse();
      C.go('plan'); C.newRoomFromCorners(corners);
      if (res.height) setTimeout(() => { const h = document.querySelector('#rfH, [data-rfh]'); if (h) h.value = Math.round(res.height * 100); }, 200);
    } catch (e) { if (!/cancel/i.test(String(e.message || e))) C.toast(t('arFail') + ': ' + (e.message || e)); }
  }

  // =====================================================================
  // injected UI after each render
  function after() {
    const C = A(); if (!C) return; const P = C.P;
    let bar = document.getElementById('lockBar');
    if (P && P.locked) { if (!bar) { bar = document.createElement('div'); bar.id = 'lockBar'; document.body.appendChild(bar); } bar.innerHTML = `🔒 ${t('techModeOn')} <button class="tb" data-a="unlock">${t('unlock')}</button>`; }
    else if (bar) bar.remove();
    const tab = C.tab;
    if (tab === 'rooms' && C.roomView) {
      const r = C.room(C.roomView), pg = document.getElementById('page-rooms'); if (!r || !pg || pg.querySelector('#proRoomBar')) return;
      const head = pg.querySelector('.row'); if (head) head.insertAdjacentHTML('afterend', `<div class="row" id="proRoomBar"><button class="tb" data-a="undoR" ${C.canUndo() ? '' : 'disabled'}>↶</button><button class="tb" data-a="redoR" ${C.canRedo() ? '' : 'disabled'}>↷</button><span class="grow"></span><button class="tb pri" data-a="siteTools">🛠 ${t('siteTools')}</button><button class="tb" data-a="copyDesign">⧉ ${t('copyDesign')}</button></div>`);
      pg.insertAdjacentHTML('beforeend', roomSections(r));
    }
    if (tab === 'report') { const pg = document.getElementById('page-report'); if (pg && !pg.querySelector('#proRep')) {
      const st = P.status || 'quote', q = proj().quote;
      pg.insertAdjacentHTML('afterbegin', `<div class="box" id="proRep"><div class="row"><button class="btn pri" data-a="quote">🧾 ${t('quoteT')}</button><button class="btn" data-a="projSheet">📋 ${t('projClient')}</button><button class="btn" data-a="bizSheet">🏢 ${t('bizT')}</button></div>
        <p class="muted small">${t('projStatus')}: <b>${t('st_' + st)}</b>${P.client && P.client.name ? ' · ' + esc(P.client.name) : ''}${q.no ? ' · ' + t('quoteT') + ' #' + q.no : ''}</p></div>`);
      const box = pg.querySelector('.box:not(#proRep)'); const anchor = box && box.querySelector('h4:nth-of-type(3)');
      const o = P.pdf, c2 = (k, label) => `<label class="sw"><input type="checkbox" data-pdf="${k}" ${o[k] !== false && o[k] ? 'checked' : ''}><span>${label}</span></label>`;
      const extra = `<h4>🛠 ${t('siteTools')}</h4>${c2('tBoards', t('tt_boards'))}${c2('tMetal', t('tt_metal'))}${c2('tTiles', t('tt_tiles'))}${c2('tElec', t('tt_elec'))}${c2('tWire', t('tt_wire'))}${c2('photos', t('sitePhotos'))}${c2('variants', t('variants'))}`;
      if (anchor) anchor.insertAdjacentHTML('beforebegin', extra); else if (box) box.insertAdjacentHTML('beforeend', extra);
    } }
    if (tab === 'qty') { const pg = document.getElementById('page-qty'); if (pg && !pg.querySelector('#ptBox')) pg.insertAdjacentHTML('afterbegin', templatesBox()); }
  }

  // =====================================================================
  function action(act, el) {
    const C = A(), P = C.P, r = C.roomView && C.room(C.roomView), S = C.S;
    switch (act) {
      case 'bizSheet': bizSheet(); break;
      case 'aiSheet': aiSheet(); break;
      case 'quote': quoteSheet(); break;
      case 'projSheet': projectSheet(); break;
      case 'unlock': if (confirm(t('unlockQ'))) { P.locked = false; save(); C.renderAll(); after(); } break;
      case 'undoR': C.undo(); break;
      case 'redoR': C.redo(); break;
      case 'siteTools': if (r) toolsSheet(r); break;
      case 'copyDesign': if (r) copySheet(r); break;
      case 'tplSave': { const name = prompt(t('templateName'), t('priceTemplates') + ' ' + ((S.priceTemplates || []).length + 1)); if (!name) break; S.priceTemplates = S.priceTemplates || []; S.priceTemplates.push({ id: C.uid(), name, date: Date.now(), calc: strip(P.calc) }); saveS(); C.renderAll(); C.toast('✓ ' + name); break; }
      case 'tplApply': { const x = (S.priceTemplates || []).find(z => z.id === el.dataset.id); if (!x) break; C.commit(() => { const keep = P.calc; P.calc = Object.assign(C.clone(x.calc)); Object.keys(keep).forEach(k => { if (keep[k] && keep[k].sel && P.calc[k]) P.calc[k].sel = keep[k].sel; }); }); C.toast('✓ ' + x.name); break; }
      case 'tplUpdate': { const x = (S.priceTemplates || []).find(z => z.id === el.dataset.id); if (!x || !confirm(t('tplUpdateQ'))) break; x.calc = strip(P.calc); x.date = Date.now(); saveS(); C.renderAll(); C.toast('✓'); break; }
      case 'tplDel': if (confirm(t('delete') + '?')) { S.priceTemplates = (S.priceTemplates || []).filter(z => z.id !== el.dataset.id); saveS(); C.renderAll(); } break;
      case 'paintAdd': { const b = $('#pnB').value.trim(), code = $('#pnC').value.trim(); if (!b && !code) { C.toast(t('invalid')); break; } S.library.paints.push({ id: C.uid(), brand: b, code, name: $('#pnN').value.trim(), color: $('#pnK').value }); saveS(); C.renderAll(); break; }
      case 'paintPhoto': C.pickPhoto('camera').then(c => { $('#pnK').value = C.avgColor(c); C.toast('📷 ✓'); }).catch(() => {}); break;
      case 'paintDel': S.library.paints = S.library.paints.filter(p => p.id !== el.dataset.id); saveS(); C.renderAll(); break;
      case 'paintWall': case 'paintCeil': { const p = S.library.paints.find(x => x.id === el.dataset.id); if (!p || !r) break; C.commit(() => { if (act === 'paintWall') { r.wallColor = p.color; r.paintCode = [p.brand, p.code, p.name].filter(Boolean).join(' '); } else { r.ceilColor = p.color; r.ceilCode = [p.brand, p.code, p.name].filter(Boolean).join(' '); } }); break; }
      case 'varSave': { if (!r) break; const name = prompt(t('variantName'), t('variant') + ' ' + ((r.variants || []).length + 1)); if (!name) break; const data = {}; VAR_KEYS.forEach(k => { data[k] = C.clone(r[k] == null ? null : r[k]); }); C.commit(() => { r.variants = r.variants || []; r.variants.push({ id: C.uid(), name, data }); }); break; }
      case 'varUpdate': { const v = r && r.variants.find(x => x.id === el.dataset.id); if (!v || !confirm(t('tplUpdateQ'))) break; C.commit(() => { VAR_KEYS.forEach(k => { v.data[k] = C.clone(r[k] == null ? null : r[k]); }); }); break; }
      case 'varApply': { const v = r && r.variants.find(x => x.id === el.dataset.id); if (!v) break; C.commit(() => { VAR_KEYS.forEach(k => { if (v.data[k] !== undefined && v.data[k] !== null) r[k] = C.clone(v.data[k]); }); }); C.toast('✓ ' + v.name); break; }
      case 'varDel': if (r && confirm(t('delete') + '?')) C.commit(() => { r.variants = r.variants.filter(x => x.id !== el.dataset.id); }); break;
      case 'varCompare': if (r) compareVariants(r); break;
      case 'photoAdd': if (r) photoAdd(r, el.dataset.src); break;
      case 'photoDel': if (r && confirm(t('delete') + '?')) C.commit(() => { r.photos = r.photos.filter(x => x.id !== el.dataset.id); }); break;
      case 'photoView': { const p = r && r.photos.find(x => x.id === el.dataset.id); if (p) fetch(p.src).then(x => x.blob()).then(bl => C.saveOrShare(bl, r.name + '-' + p.tag + '-' + (p.date || '') + '.jpg', 'image/jpeg')); break; }
      case 'tour': tour(); break;
      case 'arScan': arScan(); break;
      default: return false;
    }
    return true;
  }

  // pages re-render on their own (not only through renderAll): re-inject after any change
  let pend = 0;
  const watch = () => ['page-rooms', 'page-report', 'page-qty'].forEach(id => { const el = document.getElementById(id); if (el) new MutationObserver(() => { cancelAnimationFrame(pend); pend = requestAnimationFrame(() => { try { after(); } catch (e) { console.error(e); } }); }).observe(el, { childList: true }); });
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
  root.ProUI = { sketchToDesign, aiCarp, action, after, techTap, aiGypsum, ai, quoteRows, totals, biz, proj };
})(window);
