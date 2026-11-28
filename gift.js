'use strict';
/* Regalo misterioso: cada GIFT_EVERY aparece una cartera perdida, escondida a medias, en el suelo de la sala donde estés.
   Se queda ahí hasta que la abres (aunque cambies de sala o cierres el juego); al abrirla da 1,5–3,5 minutos
   de ingresos (mínimo $50) y empieza la cuenta para la siguiente. Dueño: Iván. */

const GIFT_EVERY = 5 * 60 * 1000; // 5 minutos
const GIFT_MIN = 50;
let giftOpen = null; // animación de apertura { x, y, t }

// Cuánto tapan la cartera las máquinas que quedan delante (0 = nada, 1 = entera). En los huecos vacíos se cuenta
// la máquina más alta que podría ponerse ahí, para que una máquina nueva no la esconda del todo después.
// También cuentan las etiquetas de nivel (van por encima de todo) y los botones y paneles de la pantalla.
const GIFT_BOX = { w: 84, h: 70 };
const GIFT_UI = '#hud button, #hudCoin, #hudGem, #hChips, #hRoom, #goal, #boostLvl, #boostSpeed, #roomPrev, #roomNext';
function giftCover(u, v) {
  const [x, y] = floorPt(u, v), gx0 = x - GIFT_BOX.w / 2, gy0 = y - GIFT_BOX.h, area = GIFT_BOX.w * GIFT_BOX.h;
  const over = (x0, y0, x1, y1) => Math.max(0, Math.min(gx0 + GIFT_BOX.w, x1) - Math.max(gx0, x0)) * Math.max(0, Math.min(y, y1) - Math.max(gy0, y0)) / area;
  let worst = 0;
  SPOTS.forEach(([sx, sy], i) => {
    const m = S.machines[S.room][i] || { type: bldOf(S.room) === 'slot' ? 'lucky' : bldOf(S.room), level: MAX_LEVEL };
    const g = mGeom(i, m);
    if (sy > y) worst = Math.max(worst, over(g.x, g.y, g.x + g.w, g.y + g.h)); // máquina de delante
    worst = Math.max(worst, over(sx - 170, g.y - 62, sx + 170, g.y + 16) * 2); // etiqueta: no debe tocarla
  });
  // botones y paneles del HUD (en coordenadas de pantalla)
  const a = [gx0 * view.s + view.ox, gy0 * view.s + view.oy], b = [(gx0 + GIFT_BOX.w) * view.s + view.ox, y * view.s + view.oy];
  if (a[0] < 0 || a[1] < 0 || b[0] > innerWidth || b[1] > innerHeight) return 1;  // fuera de la pantalla
  for (const e of document.querySelectorAll(GIFT_UI)) {
    if (!e.offsetParent) continue;
    const R = e.getBoundingClientRect();
    if (R.right > a[0] && R.left < b[0] && R.bottom > a[1] && R.top < b[1]) return 1;
  }
  return worst;
}
// sitio del suelo: escondida a medias junto a una máquina (asoma al menos la mitad) o libre si no hay hueco así
function giftSpot() {
  let best = null, bestScore = -1;
  for (let k = 0; k < 220; k++) {
    const u = 0.08 + Math.random() * 0.88, v = 0.12 + Math.random() * 0.84;
    if (u > 0.3 && u < 0.7 && v < 0.2) continue; // mostrador
    if (SPOT_UV.some(([su, sv]) => Math.hypot(u - su, v - sv) < 0.12)) continue; // encima de un hueco
    const c = giftCover(u, v);
    if (c > 0.5) continue;                                       // demasiado tapada: no se podría ver
    const score = c > 0.15 ? 1 + Math.random() : Math.random();   // mejor si asoma tras una máquina
    if (score > bestScore) { bestScore = score; best = [u, v]; }
  }
  return best || [0.49, 0.42];
}

function giftReward() {
  return Math.max(GIFT_MIN, Math.round(totalPS() * (90 + Math.random() * 120)));
}

function updateGift() {
  if (!S.giftNext) S.giftNext = Date.now() + GIFT_EVERY;
  // si una máquina nueva la tapa del todo, la cartera se mueve sola a otro sitio
  if (giftHere() && (time % 1) < 0.02 && giftCover(S.gift.u, S.gift.v) > 0.6) { [S.gift.u, S.gift.v] = giftSpot(); save(); }
  if (S.gift || Date.now() < S.giftNext || !started) return;
  const [u, v] = giftSpot();
  S.gift = { room: S.room, u, v };
  Snd.play('buy');
  toast('👛 ¡Alguien ha perdido la cartera en ' + ROOMS[S.room].name + '! Búscala');
  save();
}

const giftHere = () => S.gift && S.gift.room === S.room;
const giftPos = () => floorPt(S.gift.u, S.gift.v);

function giftHit(px, py) {
  if (!giftHere()) return false;
  const [x, y] = toRoom(px, py), [gx, gy] = giftPos();
  return Math.abs(x - gx) < 54 && y > gy - 84 && y < gy + 18;
}

function openGift() {
  if (!giftHere()) return;
  const [x, y] = giftPos(), amt = giftReward();
  S.gift = null; S.giftNext = Date.now() + GIFT_EVERY;
  S.stats.gifts++;
  earn(amt);
  giftOpen = { x, y, t: 0 };
  FX.floats.push({ x, y: y - 110, txt: '👛 +' + money(amt), col: '#ffe27a', size: 40, life: 1.8, vy: -55 });
  for (let k = 0; k < 14; k++) FX.parts.push({ x, y: y - 40, vx: (Math.random() - 0.5) * 420, vy: -380 - Math.random() * 260, life: 1.3, rot: Math.random() * 6 });
  Snd.play('level');
  toast('👛 ¡Cartera encontrada! +' + money(amt));
  save();
}

// la cartera (arte de Magnific) con brillo suave; el destello va aparte, por encima de todo
function drawGift() {
  const [x, y] = giftPos(), bob = Math.sin(time * 3) * 3, im = IMG.ui_wallet;
  ctx.save(); ctx.translate(x, y);
  ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(0, 0, 34, 10, 0, 0, 7); ctx.fill();
  const glow = 0.25 + 0.2 * Math.sin(time * 2.4);
  const gr = ctx.createRadialGradient(0, -40, 4, 0, -40, 75); gr.addColorStop(0, `rgba(255,220,110,${glow})`); gr.addColorStop(1, 'rgba(255,200,60,0)');
  ctx.fillStyle = gr; ctx.beginPath(); ctx.arc(0, -40, 75, 0, 7); ctx.fill();
  if (im) { const w = 96, h = im.height * w / im.width; ctx.drawImage(im, -w / 2, -h + 10 + bob, w, h); }
  ctx.restore();
}

// destello cada 3 s, dibujado por encima de todo: delata la cartera aunque una máquina la tape
function drawGiftSparkle() {
  if (!giftHere()) return;
  const ph = (time % 3) / 3;
  if (ph >= 0.25) return;
  const [x, y] = giftPos(), a = 1 - ph / 0.25, r = 12 + 26 * (ph / 0.25);
  ctx.save(); ctx.globalAlpha = a; ctx.fillStyle = '#fff6c0';
  ctx.beginPath(); for (let k = 0; k < 8; k++) { const an = k * Math.PI / 4 + time, rad = k % 2 ? r * 0.25 : r; ctx.lineTo(x + 18 + Math.cos(an) * rad, y - 54 + Math.sin(an) * rad); } ctx.closePath(); ctx.fill();
  ctx.restore();
}

// anillo dorado al abrirla
function drawGiftOpen(dt) {
  if (!giftOpen) return;
  giftOpen.t += dt;
  const p = giftOpen.t / 0.7;
  if (p >= 1) { giftOpen = null; return; }
  ctx.save(); ctx.globalAlpha = 1 - p; ctx.strokeStyle = '#ffe27a'; ctx.lineWidth = 8 * (1 - p) + 1;
  ctx.beginPath(); ctx.ellipse(giftOpen.x, giftOpen.y - 20, 30 + 120 * p, 18 + 70 * p, 0, 0, 7); ctx.stroke(); ctx.restore();
}
