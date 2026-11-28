'use strict';
/* Ratón y teclado, acciones del jugador, panel de máquina, modales, objetivos y HUD. Dueño: Iván. */
/* ----------------------------- INPUT ------------------------------ */
function hitTest(px, py) {
  const [x, y] = toRoom(px, py);
  const r = S.room;
  // primero máquinas (las de delante primero)
  const order = [...Array(SPOTS.length).keys()].sort((a, b) => SPOTS[b][1] - SPOTS[a][1]);
  for (const i of order) {
    const m = S.machines[r][i]; if (!m) continue;
    const g = mGeom(i, m);
    if (x > g.x + g.w * 0.08 && x < g.x + g.w * 0.92 && y > g.y && y < g.y + g.h) return i;
  }
  for (const i of order) {
    if (S.machines[r][i]) continue;
    const [sx, sy] = SPOTS[i];
    if (Math.abs(x - sx) / 105 + Math.abs(y - sy) / 60 <= 1.1) return i;
  }
  return -1;
}
cv.addEventListener('mousemove', e => { hover = hitTest(e.offsetX, e.offsetY); cv.style.cursor = hover >= 0 || walkerHit(e.offsetX, e.offsetY) || giftHit(e.offsetX, e.offsetY) || guardHit(e.offsetX, e.offsetY) || thiefHit(e.offsetX, e.offsetY) ? 'pointer' : 'default'; });
cv.addEventListener('mouseleave', () => (hover = -1));
cv.addEventListener('click', e => {
  Snd.init();
  if (!pickType && thiefHit(e.offsetX, e.offsetY)) { caughtThief(true); return; }
  if (!pickType && giftHit(e.offsetX, e.offsetY)) { openGift(); return; }
  if (!pickType && guardHit(e.offsetX, e.offsetY)) { openModal('security'); return; }
  const w = walkerHit(e.offsetX, e.offsetY);
  if (w && !pickType) { tapWalker(w); return; }
  const i = hitTest(e.offsetX, e.offsetY);
  if (i < 0) { closePanel(); return; }
  const m = S.machines[S.room][i];
  if (m) { if (pickType) cancelPick(); selected = i; Snd.play('click'); renderPanel(); return; }
  if (pickType) { placeMachine(pickType, i); return; }
  openBuild(i);
});
window.addEventListener('keydown', e => { if (e.key === 'd' && e.ctrlKey && e.shiftKey) debug = !debug; if (e.key === 'Escape') { closeModal(); closePanel(); cancelPick(); }
  if (started && !modalKind && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) stepRoom(e.key === 'ArrowLeft' ? -1 : 1); });

/* ----------------------------- ACCIONES ------------------------------ */
function placeMachine(type, i) {
  const r = S.room, c = placeCost(type, r);
  if (S.money < c) { Snd.play('error'); toast('No tienes suficientes monedas', true); return; }
  S.money -= c;
  S.machines[r][i] = { type, level: 1, player: FREE_PLAYER, cycleT: 0, upEnd: 0, upDur: 0 };
  Snd.play('buy');
  const A = rt(r, i); A.bounce = 1; A.flash = 1;
  cancelPick(); closeModal();
  selected = i; renderPanel();
  save();
  if (TYPES[type].cat === 'slot') playTip();
}
function doUpgrade(i) {
  const r = S.room, m = S.machines[r][i];
  if (!m || m.upEnd || m.level >= MAX_LEVEL) return;
  const c = upgradeCost(m, r);
  if (S.money < c) { Snd.play('error'); toast('Necesitas ' + money(c), true); return; }
  S.money -= c;
  m.upDur = upgradeTime(m, r); m.upEnd = Date.now() + m.upDur * 1000;
  Snd.play('click'); renderPanel();
}
function skipUpgrade(i) {
  const m = S.machines[S.room][i]; if (!m || !m.upEnd) return;
  const g = skipGems((m.upEnd - Date.now()) / 1000);
  if (S.gems < g) { Snd.play('error'); toast('Te faltan gemas', true); return; }
  S.gems -= g; m.upEnd = Date.now(); renderPanel();
}
// Clientes limitados: cada contratación ocupa una máquina. Si no te queda ninguno libre de ese tipo,
// tocarlo en el panel contrata uno nuevo (si te llega el dinero) y lo sienta en la máquina.
function setPlayer(i, pid) {
  const m = S.machines[S.room][i];
  if (m.player === pid) return;
  if (playerFree(pid) <= 0 && !hirePlayer(pid)) return;
  m.player = pid; Snd.play('click'); renderPanel(); save();
}
function hirePlayer(pid) {
  const P = PLAYERS[pid], c = hireCost(pid);
  if (S.money < c) { Snd.play('error'); toast(`Contratar a ${P.name} cuesta ${money(c)}`, true); return false; }
  const first = !S.players[pid];
  S.money -= c; S.players[pid] = (S.players[pid] || 0) + 1; Snd.play('buy');
  toast(first ? `🎉 ${P.name} contratado (x${P.mult})` : `🧑 Otro ${P.name} contratado · tienes ${S.players[pid]}`);
  save(); refreshModal(); return true;
}
const buyPlayer = hirePlayer;
function buyLicense(id) {
  const T = TYPES[id];
  if (S.licenses[id]) return;
  const c = licenseCost(id);
  if (S.money < c) { Snd.play('error'); toast('Necesitas ' + money(c), true); return; }
  S.money -= c; S.licenses[id] = true; Snd.play('buy'); toast(`🎰 Licencia de ${T.name} comprada`); save(); refreshModal();
}
function choose(id) {
  closeModal();
  const T = TYPES[id];
  if (!hasBuilding(T.bld)) { toast(`Primero compra ${BUILDINGS[T.bld].name} en el mapa 🗺️`, true); return; }
  if (bldOf(S.room) !== T.bld) goRoom(BUILDINGS[T.bld].rooms[0]);   // cada mesa en su edificio
  if (!started) startGame();
  const free = S.machines[S.room].slice(0, spotsIn(S.room)).findIndex(x => !x);
  if (free < 0) { toast('Esta sala está llena. Prueba en otra sala.', true); return; }
  pickType = id; $('#pickName').textContent = TYPES[id].name; $('#pickHint').classList.remove('hidden');
}
function cancelPick() { pickType = null; $('#pickHint').classList.add('hidden'); }
function unlockRoom(r) {
  if (S.rooms[r]) return;
  if (!S.rooms[r - 1]) { toast('Desbloquea primero la sala anterior', true); return; }
  const c = roomUnlockCost(r);
  if (S.money < c) { Snd.play('error'); toast('Necesitas ' + money(c), true); return; }
  S.money -= c; S.rooms[r] = true; S.gems += 5; Snd.play('level'); toast(`🏛️ ¡${ROOMS[r].name} abierta! +5◆`); save(); refreshModal();
}
function goRoom(r) {
  if (!S.rooms[r] || !hasBuilding(bldOf(r))) return;
  S.room = r; setRoomGeom(r); S.lastRoom = Object.assign({}, S.lastRoom, { [bldOf(r)]: r }); selected = -1; if (thief) { thief = null; S.thiefNext = Date.now() + 60 * 1000; } guardReset(); FX.floats = []; FX.parts = []; WALK = []; closePanel(); cancelPick(); closeModal(); $('#hRoom').textContent = ROOMS[r].name;
  if (!started) startGame();
  Snd.play('click');
  updateRoomArrows();
}

// Flechas a los lados: sala anterior / siguiente. La siguiente cerrada muestra su precio y abre el modal de salas.
// Solo se pasa entre las salas del mismo edificio (MundiSlot tiene 5; los demás, una).
const bldRooms = (r = S.room) => BUILDINGS[bldOf(r)].rooms;
function updateRoomArrows() {
  const r = S.room, P = $('#roomPrev'), N = $('#roomNext'), list = bldRooms(), first = list[0], lastR = list[list.length - 1];
  const giftIn = k => !!(S.gift && S.gift.room === k);
  P.classList.toggle('hidden', r === first);
  if (r > first) {
    P.querySelector('.ra-name').textContent = ROOMS[r - 1].name;
    P.querySelector('.ra-gift').classList.toggle('hidden', !giftIn(r - 1));
  }
  N.classList.toggle('hidden', r === lastR);
  if (r < lastR) {
    const open = S.rooms[r + 1];
    N.classList.toggle('locked', !open);
    N.querySelector('.ra-name').textContent = open ? ROOMS[r + 1].name : '🔒 ' + money(roomUnlockCost(r + 1));
    N.querySelector('.ra-gift').classList.toggle('hidden', !giftIn(r + 1));
  }
}
function stepRoom(d) {
  const t = S.room + d, list = bldRooms();
  if (!list.includes(t)) return;
  if (!S.rooms[t]) { openModal('rooms'); return; }
  goRoom(t);
  cv.animate([{ opacity: 0.15, transform: `translateX(${d * 60}px)` }, { opacity: 1, transform: 'none' }], { duration: 320, easing: 'ease-out' });
}
$('#roomPrev').onclick = () => stepRoom(-1);
$('#roomNext').onclick = () => stepRoom(1);

/* ----------------------------- UI: PANEL ------------------------------ */
function closePanel() { selected = -1; $('#panel').classList.add('hidden'); resize(); }
let panelSig = '';
function renderPanel() {
  const r = S.room, i = selected, m = S.machines[r][i];
  if (!m) { closePanel(); return; }
  const T = TYPES[m.type], P = PLAYERS[m.player];
  const tier = tierOf(m.level);
  const upg = m.upEnd && m.upEnd > Date.now();
  const maxed = m.level >= MAX_LEVEL;
  const cost = upgradeCost(m, r), dur = upgradeTime(m, r);
  const next = incomePS(m, r, m.level + 1), cur = incomePS(m, r);
  const nextMs = MILESTONES.find(x => x > m.level);
  if ($('#panel').classList.contains('hidden')) { $('#panel').classList.remove('hidden'); resize(); }
  const here = S.machines[r].map((x, k) => (x ? k : -1)).filter(k => k >= 0), pos = here.indexOf(i);
  $('#panelBody').innerHTML = `
    ${here.length > 1 ? `<div class="p-nav"><button class="p-arr" id="pPrev" title="Máquina anterior">‹</button><span>${pos + 1} / ${here.length}</span><button class="p-arr" id="pNext" title="Máquina siguiente">›</button></div>` : ''}
    <div class="p-head">
      <img src="${A(`assets/${T.sprite}_${spriteTier(T, tier)}.webp`)}" style="${T.hue ? `filter:hue-rotate(${T.hue}deg) drop-shadow(0 4px 6px #0008)` : ''}">
      <div><div class="p-name">${T.name}</div><div class="p-lvl">NIVEL ${m.level}${maxed ? ' (MAX)' : ''}</div>
      <div style="font-size:12px;color:var(--muted);font-weight:800;margin-top:4px">${T.cat === 'slot' ? 'Máquina' : 'Juego de mesa'} · ${ROOMS[r].name}</div></div>
    </div>
    <div class="stat"><span>Ingresos</span><b>${money(cur)}/s</b></div>
    ${maxed ? '' : `<div class="stat"><span>Siguiente nivel</span><span class="up">${money(next)}/s (+${money(next - cur)})</span></div>`}
    <div class="stat"><span>Cliente</span><span>${P.name} <b>x${P.mult}</b></span></div>
    ${T.cat === 'slot' ? '<div class="p-actions"><button class="btn btn-gold" id="bPlay"><span>🎰 Jugar en esta máquina</span><span style="font-size:12px">o doble clic</span></button></div>' : ''}
    <div class="sec-ttl">MEJORA</div>
    ${upg ? `
      <div class="stat"><span>Mejorando a Nv ${m.level + 1}…</span><b id="upLeft">${fmtTime((m.upEnd - Date.now()) / 1000)}</b></div>
      <div class="bar"><i id="upBar" style="width:${(100 * (1 - (m.upEnd - Date.now()) / (m.upDur * 1000))).toFixed(1)}%"></i></div>
      <div class="p-actions"><button class="btn btn-pink" id="bSkip"><span>Acelerar</span><span id="skipCost">${skipGems((m.upEnd - Date.now()) / 1000)} ◆</span></button></div>`
    : maxed ? '<div class="stat"><span>¡Nivel máximo alcanzado!</span></div>' : `
      <div class="p-actions"><button class="btn btn-green" id="bUp" ${S.money < cost ? 'disabled' : ''}><span>Mejorar a Nv ${m.level + 1}</span><span>${money(cost)} · ⏱${fmtTime(dur)}</span></button></div>`}
    <div class="sec-ttl">HITOS (x2 ingresos)</div>
    <div class="milestones">${MILESTONES.map(x => `<span class="ms ${m.level >= x ? 'done' : ''}">Nv ${x}</span>`).join('')}</div>
    ${nextMs ? `<div style="font-size:12px;color:var(--muted);font-weight:800;margin-top:6px">Próximo hito: Nv ${nextMs} → ingresos x2 y +${2 + r}◆. </div>` : ''}
    ${nextVisualLevel(m.level) ? `<div class="stat"><span>✨ Mejora visual en Nv ${nextVisualLevel(m.level)}</span><img src="${A(`assets/${T.sprite}_${Math.min(tierOf(m.level) + 1, 4)}.webp`)}" style="height:46px"></div>` : '<div class="stat"><span>✨ Aspecto máximo conseguido</span></div>'}
    <div class="sec-ttl">ELIGE CLIENTE</div>
    <div class="pl-grid" id="plGrid"></div>
  `;
  const grid = $('#plGrid');
  for (const [pid, PP] of Object.entries(PLAYERS)) {
    const free = playerFree(pid), here = m.player === pid, can = here || free > 0;
    const d = document.createElement('div');
    d.className = 'pl-card' + (here ? ' sel' : '') + (can ? '' : ' locked');
    d.appendChild(portrait(pid, 90));
    const info = pid === FREE_PLAYER ? 'x1 · ∞' : here ? `x${PP.mult} · aquí` : free > 0 ? `x${PP.mult} · ${free} libre${free > 1 ? 's' : ''}` : money(hireCost(pid));
    d.insertAdjacentHTML('beforeend', `<div>${PP.name}</div><div class="m">${info}</div>${can ? '' : '<span class="lock">💰</span>'}`);
    d.onclick = () => setPlayer(i, pid);
    grid.appendChild(d);
  }
  const bUp = $('#bUp'); if (bUp) bUp.onclick = () => doUpgrade(i);
  const bSkip = $('#bSkip'); if (bSkip) bSkip.onclick = () => skipUpgrade(i);
  const bPlay = $('#bPlay'); if (bPlay) bPlay.onclick = () => enterSlot(i);
  const go = d => { selected = here[(pos + d + here.length) % here.length]; Snd.play('click'); renderPanel(); };
  const pP = $('#pPrev'); if (pP) pP.onclick = () => go(-1);
  const pN = $('#pNext'); if (pN) pN.onclick = () => go(1);
  panelSig = sigOf(m);
}
const sigOf = m => `${m.level}|${!!(m.upEnd && m.upEnd > Date.now())}|${m.player}`;
function updatePanelLive() {
  if (selected < 0) return;
  const m = S.machines[S.room][selected]; if (!m) return;
  if (sigOf(m) !== panelSig) { renderPanel(); return; }
  const bUp = $('#bUp'); if (bUp) bUp.disabled = S.money < upgradeCost(m, S.room);
  if (m.upEnd) {
    const left = (m.upEnd - Date.now()) / 1000;
    const a = $('#upLeft'), b = $('#upBar'), c = $('#skipCost');
    if (a) a.textContent = fmtTime(Math.max(0, left));
    if (b) b.style.width = (100 * (1 - left / m.upDur)).toFixed(1) + '%';
    if (c) c.textContent = skipGems(left) + ' ◆';
  }
}

/* ----------------------------- UI: MODALES ------------------------------ */
let modalKind = null, modalTab = null, buildSpot = -1;
function openModal(kind, tab) {
  Snd.init(); Snd.play('click');
  modalKind = kind; modalTab = tab || (kind === 'shop' ? 'slot' : null);
  $('#modal').classList.remove('hidden');
  refreshModal();
}
function closeModal() { $('#modal').classList.add('hidden'); modalKind = null; buildSpot = -1; }
function openBuild(i) { buildSpot = i; openModal('build'); }

function refreshModal() {
  if (!modalKind) return;
  const tabs = $('#modalTabs'), body = $('#modalBody');
  tabs.innerHTML = ''; body.innerHTML = '';
  if (modalKind === 'shop') {
    $('#modalTitle').textContent = 'ELEGIR / COMPRAR';
    [['slot', '🎰 Máquinas'], ['table', '🃏 Juegos'], ['players', '🧑 Jugadores']].forEach(([k, l]) => {
      const b = document.createElement('button'); b.className = 'tab' + (modalTab === k ? ' on' : ''); b.textContent = l;
      b.onclick = () => { modalTab = k; Snd.play('click'); refreshModal(); }; tabs.appendChild(b);
    });
    const cards = document.createElement('div'); cards.className = 'cards'; body.appendChild(cards);
    if (modalTab === 'players') {
      for (const [pid, P] of Object.entries(PLAYERS)) {
        const own = playerOwned(pid), used = playerUsed(pid), cost = hireCost(pid);
        const c = document.createElement('div'); c.className = 'card' + (own > 0 ? ' owned' : ' locked');
        const im = document.createElement('div'); im.className = 'img'; im.appendChild(portrait(pid, 130)); c.appendChild(im);
        c.insertAdjacentHTML('beforeend', `
          ${own > 0 ? `<span class="tag">${pid === FREE_PLAYER ? 'GRATIS' : 'TIENES ' + own}</span>` : ''}
          <h3>${P.name}</h3>
          <span class="wealth" style="background:${P.wc};color:#12062a">${P.wealth}</span>
          <div class="d">${P.desc}</div>
          <div class="kv"><span>Multiplicador</span><b>x${P.mult}</b></div>
          <div class="kv"><span>En tus máquinas</span><b>${pid === FREE_PLAYER ? used + ' (ilimitados)' : used + ' de ' + own}</b></div>`);
        const b = document.createElement('button');
        if (pid === FREE_PLAYER) { b.className = 'btn btn-dark'; b.textContent = 'Siempre disponible'; b.disabled = true; }
        else { b.className = 'btn btn-gold'; b.textContent = (own ? 'Contratar otro · ' : 'Contratar · ') + money(cost); b.disabled = S.money < cost; b.onclick = () => hirePlayer(pid); }
        c.appendChild(b); cards.appendChild(c);
      }
    } else {
      for (const [id, T] of Object.entries(TYPES)) {
        if (T.cat !== modalTab) continue;
        const isT = T.cat === 'table', own = isT ? hasBuilding(T.bld) : S.licenses[id];
        const c = document.createElement('div'); c.className = 'card' + (own ? ' owned' : ' locked');
        c.innerHTML = `
          ${own ? `<span class="tag">${isT ? BUILDINGS[T.bld].name.toUpperCase() : 'LICENCIA'}</span>` : ''}
          <div class="img"><img src="${A(`assets/${T.sprite}_1.webp`)}" style="${T.hue ? `filter:hue-rotate(${T.hue}deg) drop-shadow(0 4px 8px #000a)` : ''}"></div>
          <h3>${T.name}</h3><div class="d">${T.desc}</div>
          <div class="kv"><span>Ingreso base</span><b>${money(T.base)}/s</b></div>
          <div class="kv"><span>${isT ? 'Se juega en' : 'Colocar (sala actual)'}</span><b>${isT ? BUILDINGS[T.bld].name : money(placeCost(id, S.room))}</b></div>`;
        const b = document.createElement('button');
        if (isT && !own) { b.className = 'btn btn-dark'; b.textContent = `🔒 Compra ${BUILDINGS[T.bld].name} · ${money(buildingCost(T.bld))}`; b.onclick = () => openBuilding(T.bld); }
        else if (own) { b.className = 'btn btn-green'; b.textContent = 'Elegir y colocar'; b.onclick = () => choose(id); }
        else { b.className = 'btn btn-gold'; b.textContent = 'Licencia ' + money(licenseCost(id)); b.disabled = S.money < licenseCost(id); b.onclick = () => buyLicense(id); }
        c.appendChild(b); cards.appendChild(c);
      }
    }
  } else if (modalKind === 'build') {
    $('#modalTitle').textContent = 'COLOCAR EN ' + ROOMS[S.room].name.toUpperCase();
    const cards = document.createElement('div'); cards.className = 'cards'; body.appendChild(cards);
    for (const [id, T] of Object.entries(TYPES)) {
      if (T.bld !== bldOf(S.room)) continue;
      const own = T.cat === 'table' || S.licenses[id], c = placeCost(id, S.room);
      const d = document.createElement('div'); d.className = 'card' + (own ? '' : ' locked');
      d.innerHTML = `<div class="img"><img src="${A(`assets/${T.sprite}_0.webp`)}" style="${T.hue ? `filter:hue-rotate(${T.hue}deg)` : ''}"></div>
        <h3>${T.name}</h3><div class="kv"><span>Ingreso Nv1</span><b>${money(T.base * ROOMS[S.room].inc)}/s</b></div>`;
      const b = document.createElement('button');
      if (own) { b.className = 'btn btn-green'; b.textContent = 'Colocar ' + money(c); b.disabled = S.money < c; b.onclick = () => placeMachine(id, buildSpot); }
      else { b.className = 'btn btn-dark'; b.textContent = '🔒 Licencia ' + money(licenseCost(id)); b.onclick = () => { modalKind = 'shop'; modalTab = T.cat; refreshModal(); }; }
      d.appendChild(b); cards.appendChild(d);
    }
  } else if (modalKind === 'rooms') {
    $('#modalTitle').textContent = 'SALAS · ' + BUILDINGS[bldOf(S.room)].name.toUpperCase();
    const cards = document.createElement('div'); cards.className = 'cards'; body.appendChild(cards);
    const mapBtn = document.createElement('button'); mapBtn.className = 'btn btn-blue'; mapBtn.style.margin = '0 0 12px'; mapBtn.textContent = '🗺️ Ir al mapa de edificios';
    mapBtn.onclick = () => { closeModal(); showMap(); }; body.insertBefore(mapBtn, cards);
    ROOMS.forEach((R, r) => {
      if (R.bld !== bldOf(S.room)) return;
      const own = S.rooms[r];
      const c = document.createElement('div'); c.className = 'card room-card' + (own ? ' owned' : ' locked') + (S.room === r ? ' cur' : '');
      c.innerHTML = `${own ? `<span class="tag">${S.room === r ? 'AQUÍ ESTÁS' : 'ABIERTA'}</span>` : ''}
        <div class="img"><img src="${A('assets/' + R.img)}"></div>
        <h3>${r + 1}. ${R.name}</h3><div class="d">${R.desc}</div>
        <div class="kv"><span>Ingresos</span><b>x${R.inc}</b></div>
        <div class="kv"><span>Coste de mejoras</span><b style="color:#ff7a85">x${fmt(R.cost)}</b></div>
        <div class="kv"><span>Tiempo de mejoras</span><b style="color:#ff7a85">x${R.time}</b></div>
        <div class="kv"><span>Máquinas</span><b>${countRoom(r)}/${spotsIn(r)}</b></div>`;
      const b = document.createElement('button');
      if (own) { b.className = 'btn btn-blue'; b.textContent = S.room === r ? 'Jugar aquí' : 'Ir a la sala'; b.onclick = () => goRoom(r); }
      else { b.className = 'btn btn-gold'; b.textContent = 'Abrir ' + money(roomUnlockCost(r)); b.disabled = S.money < roomUnlockCost(r) || !S.rooms[r - 1]; b.onclick = () => unlockRoom(r); }
      c.appendChild(b); cards.appendChild(c);
    });
  } else if (modalKind === 'sound') {
    $('#modalTitle').textContent = 'SONIDO';
    body.innerHTML = `
      <div class="snd-row"><label>🎵 Música</label><input type="range" id="sMus" min="0" max="1" step="0.05" value="${S.sound.music}"><output id="oMus">${Math.round(S.sound.music * 100)}%</output></div>
      <div class="snd-row"><label>🔔 Efectos</label><input type="range" id="sSfx" min="0" max="1" step="0.05" value="${S.sound.sfx}"><output id="oSfx">${Math.round(S.sound.sfx * 100)}%</output></div>
      <div class="snd-row"><label>🔇 Silencio</label><button class="btn ${S.sound.muted ? 'btn-red' : 'btn-green'}" id="sMute">${S.sound.muted ? 'ACTIVADO' : 'DESACTIVADO'}</button></div>
      <div class="center" style="margin-top:24px"><button class="btn btn-dark btn-sm" id="sReset">Borrar partida</button></div>`;
    $('#sMus').oninput = e => { S.sound.music = +e.target.value; $('#oMus').textContent = Math.round(S.sound.music * 100) + '%'; Snd.apply(); };
    $('#sSfx').oninput = e => { S.sound.sfx = +e.target.value; $('#oSfx').textContent = Math.round(S.sound.sfx * 100) + '%'; Snd.apply(); };
    $('#sSfx').onchange = () => Snd.play('coin');
    $('#sMute').onclick = () => { S.sound.muted = !S.sound.muted; Snd.apply(); refreshModal(); save(); };
    $('#sReset').onclick = e => {
      if (!e.target.dataset.armed) { e.target.dataset.armed = '1'; e.target.textContent = '⚠️ ¿Seguro? Pulsa otra vez para borrar'; e.target.className = 'btn btn-red btn-sm'; return; }
      try { localStorage.removeItem(SAVE_KEY); } catch (err) {}
      S = freshState(); giveTestBonus(); RT.clear(); WALK = []; closeModal(); closePanel(); goRoom(0); save(); showMap();
    };
  } else if (modalKind === 'prestige') {
    $('#modalTitle').textContent = '👑 VENDER EL CASINO';
    const g = chipsToGain(), chips = S.chips || 0, after = 1 + CHIP_BONUS * (chips + g);
    body.innerHTML = `
      <div class="prest">
        <div class="prest-col">
          <div class="stat"><span>Fichas de prestigio</span><b>${fmt(chips)}</b></div>
          <div class="stat"><span>Bonus actual</span><b>x${prestigeMult().toFixed(1)} ingresos</b></div>
          <div class="stat"><span>Ganado en esta partida</span><b>${money(S.runEarned || 0)}</b></div>
          <div class="stat"><span>Siguiente ficha al ganar</span><b>${money(nextChipAt())}</b></div>
          <div class="stat"><span>Veces vendido</span><b>${S.prestiges || 0}</b></div>
          <div class="stat"><span>Dificultad</span><b>${diffName()} · precios x${fmt(diff().price)}</b></div>
        </div>
        <div class="prest-col center">
          <div style="font-weight:800">Si vendes ahora recibes</div>
          <div class="offline-amt">+${fmt(g)} 👑</div>
          <div style="font-weight:800">Bonus tras vender: <b style="color:var(--green)">x${after.toFixed(1)}</b> en todas las máquinas</div>
          <div style="font-weight:800;margin-top:6px">Dificultad tras vender: <b style="color:#ff7a85">${diffName(difficulty() + 1)}</b> · precios x${fmt(diff(difficulty() + 1).price)} y suben más rápido</div>
          <button class="btn btn-gold" id="bPrest" style="margin-top:14px;width:100%" ${g < 1 ? 'disabled' : ''}>${g < 1 ? 'Gana ' + money(1e6) + ' para vender' : Date.now() < prestigeArmUntil ? '⚠️ ¿Seguro? Pulsa otra vez' : 'Vender por ' + fmt(g) + ' fichas'}</button>
        </div>
      </div>
      <div class="prest-info">
        <div><b style="color:#ff7a85">Se pierde:</b> dinero, máquinas, salas, licencias y jugadores desbloqueados.</div>
        <div><b style="color:#ff7a85">Sube la dificultad:</b> cada venta dobla todos los precios y hace que suban más deprisa al ampliar el casino.</div>
        <div><b style="color:var(--green)">Se conserva:</b> fichas 👑 (cada una +${CHIP_BONUS * 100}% ingresos para siempre), gemas ◆, objetivos y ajustes.</div>
        <div style="color:var(--muted)">Consejo: vende cuando tu progreso se frene; volverás mucho más rápido hasta donde estabas.</div>
      </div>`;
    $('#bPrest').onclick = doPrestige;
  } else if (modalKind === 'security') {
    renderSecurity(tabs, body);
  } else if (modalKind === 'building') {
    renderBuilding(tabs, body);
  } else if (modalKind === 'missions') {
    renderMissions(tabs, body);
  } else if (modalKind === 'offline') {
    $('#modalTitle').textContent = '¡BIENVENIDO DE NUEVO!';
    const { amt, secs } = offlineData;
    body.innerHTML = `<div class="center" style="font-weight:800">Mientras no estabas (${fmtTime(secs)}) tu casino ganó:</div>
      <div class="offline-amt">${money(amt)}</div>
      <div class="center" style="display:flex;gap:10px;justify-content:center">
        <button class="btn btn-green" id="oCol">Recoger</button>
        <button class="btn btn-pink" id="oX2" ${S.gems < 5 ? 'disabled' : ''}>x2 por 5 ◆</button></div>`;
    $('#oCol').onclick = () => { earn(amt); Snd.play('win'); closeModal(); };
    $('#oX2').onclick = () => { if (S.gems < 5) return; S.gems -= 5; earn(amt * 2); Snd.play('win'); closeModal(); };
  }
}
$('#modalClose').onclick = closeModal;
$('#modal').addEventListener('click', e => { if (e.target.id === 'modal' && modalKind !== 'offline') closeModal(); });
$$('[data-open]').forEach(b => (b.onclick = () => openModal(b.dataset.open)));
$('#panelClose').onclick = closePanel;
$('#pickCancel').onclick = cancelPick;

function updateGoal() {
  const G = GOALS[S.goal];
  if (!G) { $('#goalTxt').textContent = '¡Eres el rey del casino! 👑'; $('#goalBtn').classList.add('hidden'); return; }
  $('#goalTxt').textContent = G.t;
  const ok = G.ok();
  $('#goalBtn').classList.toggle('hidden', !ok);
  $('#goalGems').textContent = '+' + G.g + '◆';
}
$('#goalBtn').onclick = () => { const G = GOALS[S.goal]; if (!G || !G.ok()) return; S.gems += G.g; S.goal++; Snd.play('win'); updateGoal(); save(); };

/* ----------------------------- TOASTS / HUD ------------------------------ */
function toast(msg, bad) {
  const d = document.createElement('div'); d.className = 'toast' + (bad ? ' bad' : ''); d.textContent = msg;
  $('#toasts').appendChild(d); setTimeout(() => d.remove(), 2600);
}
function updateHUD() {
  $('#hMoney').textContent = money(S.money);
  $('#hIncome').textContent = '+' + money(totalPS()) + ' /s';
  $('#hGems').textContent = S.gems;
  $('#hChips').textContent = `${S.chips || 0} · x${prestigeMult().toFixed(1)}`;
  const g = chipsToGain();
  $('#btnPrestige').classList.toggle('ready', g >= 1);
  $('#prestigeBadge').textContent = g >= 1 ? '+' + fmt(g) : '';
  const pend = missionsPending();
  $('#missionsBadge').textContent = pend ? pend : '';
  $('#btnMissions').classList.toggle('ready', pend > 0);
  updateRoomArrows();
}
