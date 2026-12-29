"use strict";
const $ = s => document.querySelector(s);
const POS = {1: "Pos 1 · керри", 2: "Pos 2 · мид", 3: "Pos 3 · оффлейн", 4: "Pos 4 · роумер", 5: "Pos 5 · саппорт"};
const MIN_SAMPLE = 8;

// номер очка → уровень героя: на 10-м уровне два очка (способность + талант), на 16, 17, 19, 21–24 очков нет
const PT_LEVEL = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 10, 11, 12, 13, 14, 15, 18, 20, 25];
let DB = null;
const HERO_BY_ID = {};
// источник билда: "pub" — Immortal-пабы (топ лидерборда + Immortal), "pro" — про-матчи
let SRC = (() => { try { const v = localStorage.getItem("src"); return v === "pro" ? "pro" : "pub"; } catch { return "pub"; } })();
const cache = {};

const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c]));
const mmss = t => t == null ? "" : `${Math.floor(t / 60)}:${String(Math.abs(t) % 60).padStart(2, "0")}`;
const mins = t => t == null ? "" : `${Math.round(t / 60)}'`;
const pct = x => `${Math.round(x * 100)}%`;
const k = n => n == null ? "?" : (n >= 0 ? "+" : "−") + (Math.abs(n) / 1000).toFixed(1) + "k";
const ago = ts => {
  const d = Math.floor((Date.now() / 1000 - ts) / 86400);
  return d <= 0 ? "сегодня" : d === 1 ? "вчера" : `${d} дн. назад`;
};

function talentName(key) {
  const raw = DB.talents[key] || key;
  return raw.replace(/\{s:[^}]+\}/g, "?").replace(/\s+/g, " ");
}

// ---------- поиск
const aliasCache = {};
function aliases(h) {
  if (aliasCache[h.id]) return aliasCache[h.id];
  const words = h.name.toLowerCase().split(/[\s\-']+/).filter(Boolean);
  const ru = (typeof RU_NAMES !== "undefined" && RU_NAMES[h.short]) || "";
  const ruWords = ru.split(/\s+/).filter(Boolean);
  // русские названия из нескольких слов тоже ищутся целиком: «шадоу финд»
  const ruPhrases = [];
  for (let i = 0; i < ruWords.length - 1; i++) ruPhrases.push(ruWords[i] + " " + ruWords[i + 1]);
  return aliasCache[h.id] = [h.name.toLowerCase(), h.short, h.short.replace(/_/g, " "),
    words.map(w => w[0]).join(""), ...words, ...ruWords, ...ruPhrases];
}
function filterHeroes(q) {
  q = q.trim().toLowerCase().replace(/ё/g, "е");
  if (!q) return DB.heroes;
  // вариант запроса, если его набрали на русской раскладке вместо английской: «шщ» → «io»
  const qs = [q];
  if (/[а-я]/.test(q) && typeof fromRuLayout === "function") qs.push(fromRuLayout(q));
  const exact = [], starts = [], incl = [];
  for (const h of DB.heroes) {
    const al = aliases(h);
    if (qs.some(x => al.some(a => a === x))) exact.push(h);
    else if (qs.some(x => al.some(a => a.startsWith(x)))) starts.push(h);
    else if (qs.some(x => x.length > 2 && al.some(a => a.includes(x)))) incl.push(h);
  }
  return [...exact, ...starts, ...incl];
}
function renderGrid() {
  const list = filterHeroes($("#q").value);
  $("#grid").innerHTML = list.map((h, i) => {
    const has = Object.keys(h.positions).length;
    return `<div class="hero ${has ? "" : "nodata"} ${i === 0 && $("#q").value ? "sel" : ""}" data-id="${h.id}" title="${esc(h.name)}">
      <img loading="lazy" src="${h.img}" alt=""><div class="n">${esc(h.name)}</div></div>`;
  }).join("") || `<div class="empty-msg">Героев не нашлось</div>`;
  const pl = filterPlayers($("#q").value).slice(0, 12);
  $("#found").innerHTML = pl.length ? `<h2>Про-игроки</h2><div class="pgrid">${pl.map(playerCard).join("")}</div>` : "";
  $("#found").hidden = !pl.length;
}

// ---------- карточка героя
async function loadHero(id) {
  if (!cache[id]) {
    const r = await fetch(`data/heroes/${id}.json?v=${DB.meta.updated}`);
    cache[id] = r.ok ? await r.json() : {id, positions: {}};
  }
  return cache[id];
}
function bestPos(h) {
  const e = Object.entries(SRC === "pub" && h.pubs && Object.keys(h.pubs).length ? h.pubs : h.positions);
  return e.length ? +e.sort((a, b) => b[1] - a[1])[0][0] : 1;
}
function itemTile(key, extra = "", cls = "it", tip = "") {
  const it = DB.items[key] || {name: key};
  return `<div class="${cls}" data-tip="${esc(tip || it.name)}">${it.img ? `<img loading="lazy" src="${it.img}" alt="">` : ""}${extra}</div>`;
}

async function showHero(id, pos) {
  const hero = DB.heroes.find(h => h.id === id);
  if (!hero) return;
  const data = await loadHero(id);
  pos = pos && data.positions[pos] ? pos : bestPos(hero);
  const raw = data.positions[pos];
  const pubOk = raw && raw.pub && raw.pub.games;
  const proOk = raw && raw.games;
  // выбранный источник; если в нём нет данных на этой позиции — показываем другой
  const src_ = NEXT_SRC || SRC;
  NEXT_SRC = null;
  const usePub = pubOk && (src_ === "pub" || !proOk);
  const d = raw && (usePub ? {...raw.pub, immWr: raw.immWr, immGames: raw.immGames} : raw);
  history.replaceState(history.state, "", `#h${id}-${pos}`);
  setView("card");
  const card = $("#card");

  const tabs = [1, 2, 3, 4, 5].map(p => {
    const n = hero.positions[p] || 0, pb = (hero.pubs || {})[p] || 0;
    const has = n || pb >= 10;
    const cnt = SRC === "pub" ? pb : n;
    return `<button class="tab ${p === pos ? "on" : ""} ${has ? "" : "empty"}" ${has ? `data-pos="${p}"` : "disabled"}>${POS[p]} <small>${cnt}</small></button>`;
  }).join("");
  const pubN = pubOk ? raw.pub.games : 0, proN = proOk ? raw.games : 0;
  const srcSw = `<div class="src">Билд по:
    <button class="sbtn ${usePub ? "on" : ""}" data-src="pub" ${pubN ? "" : "disabled"}>Immortal-пабы <small>${pubN}</small></button>
    <button class="sbtn ${!usePub ? "on" : ""}" data-src="pro" ${proN ? "" : "disabled"}>Про-игроки <small>${proN}</small></button></div>`;

  if (!d) {
    card.innerHTML = head(hero, null) + srcSw + `<div class="tabs">${tabs}</div><div class="empty-msg">Нет игр на этой позиции.</div>`;
    return bind(hero);
  }

  const skills = skillRow(d);
  const talents = talentRows(d);
  const nm = key => esc((DB.items[key] || {}).name || key);
  const icon = key => (DB.items[key] || {}).img ? `<img loading="lazy" src="${DB.items[key].img}" alt="">` : "";
  const bar = x => `<div class="pbar"><i style="width:${Math.round(x * 100)}%"></i></div>`;
  const start = d.start.map(s => `<div class="ic" data-tip="${nm(s.key)} — берут в ${pct(s.share)} игр">
      <div class="pic">${icon(s.key)}${s.count > 1 ? `<span class="cnt">×${s.count}</span>` : ""}</div>
      <div class="nm">${nm(s.key)}</div>${bar(s.share)}<div class="sub">${pct(s.share)} игр</div></div>`).join("");
  const vrow = its => its.map(i => `<div class="vi" data-tip="${nm(i.key)}${i.count > 1 ? " ×" + i.count : ""}">${icon(i.key)}${i.count > 1 ? `<span class="cnt">×${i.count}</span>` : ""}<div class="vn">${nm(i.key)}</div></div>`).join("");
  const setCard = (title, its, meta, players, cls = "", v = null) => `<div class="variant ${cls}">
      <div class="vt">${title}</div>
      <div class="vsub">До горна</div>
      <div class="vitems">${vrow(its)}</div>
      ${v && v.after && v.after.length ? `<div class="vsub after" data-tip="Самый частый вариант у этого закупа: в ${v.afterGames} из ${v.games} игр. Обычно приносит курьер, пока герой идёт в лайн">Докупают в первую минуту после горна <small>${v.afterGames} из ${v.games}</small></div>
      <div class="vitems">${vrow(v.after)}</div>` : ""}
      <div class="vm">${meta}</div>${players && players.length ? `<div class="vp">Брали: ${players.map(esc).join(", ")}</div>` : ""}</div>`;
  const cost = its => its.reduce((s, i) => s + ((DB.items[i.key] || {}).cost || 0) * i.count, 0);
  const sets = (d.startSets || []);
  const biased = !SHOW_ITEM_WR;
  const wrTxt = (w, pre = ", винрейт ") => biased || w == null ? "" : pre + pct(w);
  const setMeta = v => `<b>${v.games}</b> из ${d.games} игр (${pct(v.share)})${v.wr == null || !SHOW_ITEM_WR ? "" : ` · винрейт <b>${pct(v.wr)}</b>`} · ${v.cost} из 600 золота`;
  const variants = sets.slice(0, 2).map((v, i) => setCard(i ? "Ситуативный" : "Основной закуп", v.items, setMeta(v), v.players, i ? "" : "main", v)).join("");
  const core = d.core.map((c, i) => `<div class="ic core" data-tip="${nm(c.key)}: обычно покупают на ${mmss(c.time)}, берут в ${pct(c.share)} игр, дошедших до этой минуты${wrTxt(c.wr, ", винрейт с ним ")}">
      <div class="pic">${icon(c.key)}<span class="step">${i + 1}</span></div>
      <div class="nm">${nm(c.key)}</div><div class="when">~${Math.round(c.time / 60)} мин</div>${bar(c.share)}<div class="sub">${pct(c.share)} игр${c.wr != null && SHOW_ITEM_WR ? ` · <span class="${c.wr >= .53 ? "g" : c.wr <= .47 ? "r" : ""}">вр ${pct(c.wr)}</span>` : ""}</div>
      ${c.alt ? `<div class="alt" data-tip="Вместо ${nm(c.key)} в этом месте берут ${nm(c.alt.key)}: ${pct(c.alt.share)} игр, ~${mmss(c.alt.time)}${wrTxt(c.alt.wr)}. Вместе их почти не покупают — выбирай по игре">
        <span>или</span><div class="pic">${icon(c.alt.key)}</div><div class="nm">${nm(c.alt.key)}</div><div class="sub">${pct(c.alt.share)} игр</div></div>` : ""}</div>`).join("");
  const sit = d.situational.map(c => `<div class="ic" data-tip="${nm(c.key)}: ~${mmss(c.time)}, берут в ${pct(c.share)} игр${wrTxt(c.wr)} (${c.n} игр)">
      <div class="pic">${icon(c.key)}</div><div class="nm">${nm(c.key)}</div>${bar(c.share)}<div class="sub">${pct(c.share)} игр · ~${Math.round(c.time / 60)} мин${c.wr != null && SHOW_ITEM_WR ? ` · <span class="${c.wr >= .53 ? "g" : c.wr <= .47 ? "r" : ""}">вр ${pct(c.wr)}</span>` : ""}</div></div>`).join("");

  // краткая сводка: только иконки, без цифр — как в постах «смотрим билд»
  const qi = (key, n = 1) => `<span class="qi" data-tip="${nm(key)}">${icon(key)}${n > 1 ? `<b>×${n}</b>` : ""}</span>`;
  const main = sets[0];
  const qStart = main ? main.items.map(i => qi(i.key, i.count)).join("") +
    (main.after && main.after.length ? `<span class="qsep" data-tip="докупают в первую минуту после горна">+</span>` + main.after.map(i => qi(i.key, i.count)).join("") : "")
    : d.start.slice(0, 6).map(i => qi(i.key, i.count)).join("");
  const qCore = d.core.map(c => c.alt
    ? `<span class="qor">${qi(c.key)}<small>или</small>${qi(c.alt.key)}</span>` : qi(c.key)).join(`<span class="qarr">›</span>`);
  const qSit = d.situational.slice(0, 7).map(c => qi(c.key)).join("");
  const bear = d.bear;  // Lone Druid: билд медведя отдельно (по итоговому инвентарю медведя)
  const qBear = bear ? bear.core.map(c => qi(c.key)).join(`<span class="qarr">›</span>`) : "";
  const qBearSit = bear ? bear.situational.slice(0, 5).map(c => qi(c.key)).join("") : "";
  // дерево талантов как в игре: 25 сверху, 10 снизу; первый талант уровня — справа
  const qTal = (d.talents || []).some(t => t.sample) ? `<div class="ttree">${[...d.talents].reverse().map(t => {
    const [R, L] = t.options;
    const best = t.sample ? (R && L ? (R.pick >= L.pick ? R : L) : R || L) : null;
    const cell = o => !o ? "<span></span>" : `<span class="tt ${o === best ? "on" : ""}" data-tip="${t.sample ? `берут в ${pct(o.pick)} игр` : "нет данных"}">${esc(talentName(o.name))}${t.sample ? `<small>${pct(o.pick)}</small>` : ""}</span>`;
    return `${cell(L)}<b class="tlv">${t.level}</b>${cell(R)}`;
  }).join("")}</div>` : "";
  const quick = `<div class="quick"><div class="qrows">
    ${qStart ? `<div class="qrow"><span class="ql">Старт</span><div class="qis">${qStart}</div></div>` : ""}
    ${qCore ? `<div class="qrow"><span class="ql">Билд</span><div class="qis">${qCore}</div></div>` : ""}
    ${qSit ? `<div class="qrow"><span class="ql">Иногда берут</span><div class="qis">${qSit}</div></div>` : ""}
    ${qBear ? `<div class="qrow"><span class="ql">Медведь</span><div class="qis">${qBear}</div></div>` : ""}
    ${qBearSit ? `<div class="qrow"><span class="ql">Медведю иногда</span><div class="qis">${qBearSit}</div></div>` : ""}
    ${skills ? `<div class="qrow"><span class="ql">Прокачка</span><div class="skills qsk">${skills}</div></div>` : ""}
    </div>${qTal ? `<div class="qtal"><span class="ql">Таланты</span>${qTal}</div>` : ""}
  </div>
  <button class="morebtn">${DETAIL ? "Скрыть подробности ▴" : "Подробнее: проценты, варианты закупа, игры ▾"}</button>`;

  const th = DB.meta.thresholds;
  // на свежем патче про-игр может ещё не быть — тогда показываем Immortal-пабы
  const list = usePub ? (raw.pubs || []) : (raw.pro || []);
  const games = list.map(g => gameCard(g)).join("");

  card.innerHTML = head(hero, d, usePub) + srcSw + `<div class="tabs">${tabs}</div>
    ${d.games < MIN_SAMPLE ? `<div class="warn">Мало ${usePub ? "паб" : "про"}-игр на этой позиции (${d.games}). Статистика может быть случайной${!usePub && pubN >= MIN_SAMPLE ? ` — переключись на «Immortal-пабы» (${pubN} игр)` : ""}.</div>` : ""}
    ${quick}
    <div class="detail" ${DETAIL ? "" : "hidden"}>
    <h2>Прокачка по уровням</h2><div class="skills">${skills || '<span class="stats">Нет данных</span>'}</div>
    <h2>Таланты</h2><div class="talents">${talents}</div>
    <h2>Стартовый закуп — готовые варианты</h2>
    <div class="variants">${variants || '<span class="stats">Нет данных</span>'}</div>
    <div class="subh">Как часто берут каждый предмет на старте</div>
    <div class="items">${start || '<span class="stats">—</span>'}</div>
    <h2>Основной билд — по порядку покупки</h2><div class="items">${core || '<span class="stats">—</span>'}</div>
    <h2>Ситуативные предметы — по популярности</h2><div class="items">${sit || '<span class="stats">—</span>'}</div>
    ${bear ? `<h2>Медведь — по порядку покупки</h2>
      <div class="legend">По итоговому инвентарю медведя в ${bear.games} играх: что в нём лежало к концу игры. Предметы героя выше посчитаны по тем же играм, без вещей медведя.</div>
      <div class="items">${bear.core.map(c => `<div class="ic core" data-tip="${nm(c.key)}: обычно покупают на ${mmss(c.time)}, у медведя в ${pct(c.share)} игр"><div class="pic">${icon(c.key)}</div><div class="nm">${nm(c.key)}</div><div class="when">~${Math.round(c.time / 60)} мин</div>${bar(c.share)}<div class="sub">${pct(c.share)} игр</div></div>`).join("") || '<span class="stats">—</span>'}</div>
      ${bear.situational.length ? `<div class="subh">Медведю иногда берут</div><div class="items">${bear.situational.map(c => `<div class="ic" data-tip="${nm(c.key)}: ~${mmss(c.time)}, у медведя в ${pct(c.share)} игр"><div class="pic">${icon(c.key)}</div><div class="nm">${nm(c.key)}</div>${bar(c.share)}<div class="sub">${pct(c.share)} игр · ~${Math.round(c.time / 60)} мин</div></div>`).join("")}</div>` : ""}` : ""}
    ${SHOW_ITEM_WR ? `<div class="legend">«вр» — винрейт с предметом или талантом. Считается только по играм, отобранным без оглядки на исход (вся история топ-игроков лидерборда и про-матчи), и показывается, если таких игр от 15. Доля предмета — среди игр, которые дожили до времени его покупки.</div>` : ""}
    <h2>${usePub ? "Игры Immortal-пабов" : "Про-игры"}</h2>
    <div class="legend"><i></i> — предмет не из стандартного билда, под игрой написано почему · порог «игра шла очень хорошо»: ${k(th.stompAdv)} к ${th.stompMinute}-й минуте</div>
    <div class="pro">${games || `<div class="stats">${usePub ? "Пабов на этой позиции пока нет." : "Про-игр на этой позиции нет."}</div>`}</div>
    </div>`;
  bind(hero);
  // контрпики — сбоку (на узком экране — под карточкой), чтобы не мешать основному билду
  const cmain = document.createElement("div");
  cmain.className = "cmain";
  while (card.firstChild) cmain.appendChild(card.firstChild);
  const side = document.createElement("aside");
  side.className = "cside";
  card.append(cmain, side);
  card.classList.add("withside");
  counterPanel(id, d).then(html => { if (html) side.innerHTML = html; else side.remove(); });
  card.querySelector(".morebtn").onclick = () => {
    DETAIL = !DETAIL;
    try { localStorage.setItem("detail", DETAIL ? "1" : ""); } catch {}
    card.querySelector(".detail").hidden = !DETAIL;
    card.querySelector(".morebtn").textContent = DETAIL ? "Скрыть подробности ▴" : "Подробнее: проценты, варианты закупа, игры ▾";
  };
  window.scrollTo(0, 0);
}
function head(hero, d, imm) {
  return `<div class="head"><button class="back">← Герои</button><img src="${hero.img}" alt="">
    <div><h1>${esc(hero.name)}</h1>${d ? `<div class="stats">${d.immWr != null && d.immGames ? `винрейт в Immortal <b class="${d.immWr >= .52 ? "g" : d.immWr <= .48 ? "r" : ""}">${pct(d.immWr)}</b> (${d.immGames.toLocaleString("ru-RU")} игр на этой позиции) · ` : ""}билд по <b>${d.games.toLocaleString("ru-RU")}</b> ${imm ? "Immortal-пабам" : "про-играм"}${d.wr != null ? ` · винрейт в них <b>${pct(d.wr)}</b>` : ""}${d.gpm ? ` · GPM <b>${d.gpm}</b>` : ""}</div>` : ""}</div></div>`;
}
function bind(hero) {
  $("#card").querySelectorAll(".tab[data-pos]").forEach(b => b.onclick = () => showHero(hero.id, +b.dataset.pos));
  $("#card").querySelectorAll(".sbtn").forEach(b => b.onclick = () => {
    SRC = b.dataset.src;
    try { localStorage.setItem("src", SRC); } catch {}
    const m = location.hash.match(/^#h(\d+)-(\d)$/);
    showHero(hero.id, m ? +m[2] : null);
  });
  $("#card .back").onclick = goGrid;
}

// Навигация через историю браузера: «назад» (в т.ч. кнопка мыши 4) возвращает на предыдущую страницу
function openHero(id) {
  go(`#h${id}`);
}
function go(hash) {
  history.pushState({app: 1}, "", hash || location.pathname + location.search);
  route();
}
// все внутренние ссылки (#...) и карточки игроков — через историю
document.addEventListener("click", e => {
  const a = e.target.closest("a[href^='#']");
  const card = e.target.closest(".pcard");
  if (a) { e.preventDefault(); return go(a.getAttribute("href") === "#" ? "" : a.getAttribute("href")); }
  if (card) go(`#p${card.dataset.player}`);
});
function goGrid() {
  if (history.state && history.state.app) history.back();
  else { history.replaceState(null, "", location.pathname + location.search); route(); }
  $("#q").focus();
  $("#q").select();
}

function route() {
  const h = location.hash;
  const mm = $("#more"); if (mm) mm.hidden = true;
  let m;
  if ((m = h.match(/^#h(\d+)(?:-(\d))?$/))) return showHero(+m[1], m[2] ? +m[2] : null);
  if ((m = h.match(/^#p(\d+)(?:-h(\d+))?$/))) return showPlayer(+m[1], m[2] ? +m[2] : null);
  if ((m = h.match(/^#players(?:-(\d))?$/))) return showPlayers(m[1] ? +m[1] : 0);
  if ((m = h.match(/^#meta(?:-(\d))?$/))) return showMeta(m[1] ? +m[1] : 0);
  if (h === "#draft") return showDraft();
  setView("heroes");
  renderGrid();
}


// ---------- прокачка и таланты (общие для героя и игрока)
// Каждое очко подписано уровнем героя, на котором его получили (на 10-м два очка, на 16–17 нет).
// Таланты — узкие метки на том месте, где их реально взяли, без своего номера в строке.
// cmp — прокачка для сравнения: отличающиеся очки подсвечиваются.
function skillRow(d, cmp) {
  const cells = [];
  d.skills.slice(0, PT_LEVEL.length).forEach((s, i) => {
    const lv = PT_LEVEL[i];
    if (s.startsWith("special_bonus")) return;  // таланты показываются деревом рядом
    const a = DB.abilities[s] || {name: s};
    const other = cmp && cmp[i] && cmp[i] !== s ? cmp[i] : null;
    const otherName = other ? (other.startsWith("special_bonus") ? "талант" : (DB.abilities[other] || {name: other}).name) : "";
    cells.push(`<div class="sk ${other ? "diff" : ""}" data-tip="${esc(a.name)} — ${lv} уровень${lv === 10 ? " (на 10-м дают 2 очка)" : ""}${other ? "\nОбычно на этом месте: " + esc(otherName) : ""}">${a.img ? `<img loading="lazy" src="${a.img}" alt="">` : ""}${lv}</div>`);
  });
  return cells.join("");
}
function talentRows(d) {
  return [...d.talents].reverse().map(t => {
    const [R, L] = t.options; // в игре первый талант уровня — справа
    const opt = o => !o ? "<div></div>" : `<div class="topt ${t.sample && o.pick >= .5 ? "pick" : ""}">
      <span class="pc" data-tip="${t.sample ? `берут в ${pct(o.pick)} игр` : ""}${o.wr != null && SHOW_ITEM_WR ? ` · винрейт ${pct(o.wr)}` : ""}">${t.sample ? pct(o.pick) : "–"}${o.wr != null && SHOW_ITEM_WR ? `<small class="twr ${o.wr >= .53 ? "g" : o.wr <= .47 ? "r" : ""}">вр ${pct(o.wr)}</small>` : ""}</span>${esc(talentName(o.name))}
      <div class="bar" style="width:${o.pick * 100}%"></div></div>`;
    return `<div class="trow">${opt(L)}<div class="lv" ${t.fromPro ? 'data-tip="По этому уровню у STRATZ нет полных данных — показаны про-матчи"' : ""}>${t.level}${t.fromPro ? "*" : ""}</div>${opt(R)}</div>`;
  }).join("");
}

// ---------- карточка матча (общая для героя и игрока)
function heroIcon(id, cls = "hi") {
  const h = HERO_BY_ID[id];
  return h ? `<img class="${cls}" loading="lazy" src="${h.img}" alt="" data-tip="${esc(h.name)}">` : "";
}
function gameCard(g, opts = {}) {
  let badge = "";
  if (g.flag === "stomp") badge = `<span class="badge stomp" data-tip="Перевес команды до ${k(g.maxAdv)} или GPM сильно выше обычного. Билд мог быть «жадным» — повторять только при таком же ходе игры">Игра шла очень хорошо · ${k(g.maxAdv)}</span>`;
  if (g.flag === "hard") badge = `<span class="badge hard" data-tip="Команда отставала до ${k(g.minAdv)}. Билд мог быть оборонительным">Тяжёлая игра · ${k(g.minAdv)}</span>`;
  const tile = i => itemTile(i.key, `<span class="gt">${mmss(i.time)}</span>`, "gi" + (i.odd ? " odd" : ""),
    `${(DB.items[i.key] || {}).name} — куплен на ${mmss(i.time)}, перевес команды ${k(i.adv)}${i.odd ? " · НЕ из стандартного билда" : ""}${i.why ? "\nПочему: " + i.why : ""}`);
  const phases = [["Лайн", "0–10 мин", 0, 600], ["Мидгейм", "10–25 мин", 600, 1500], ["Лейт", "25+ мин", 1500, 1e9]]
    .map(([name, range, a, b]) => {
      const list = g.items.filter(i => i.time >= a && i.time < b);
      return list.length ? `<div class="phase"><div class="ph">${name} <small>${range}</small></div><div class="gitems">${list.map(tile).join("")}</div></div>` : "";
    }).join("");
  const whys = g.items.filter(i => i.odd && i.why).map(i => `<div class="why"><b>${esc((DB.items[i.key] || {}).name || i.key)}</b> <span class="t">на ${mmss(i.time)}</span> — ${esc(i.why)}</div>`).join("");
  const chip = (label, val, tip) => `<span class="chip" ${tip ? `data-tip="${tip}"` : ""}>${label ? `<i>${label}</i>` : ""}${val}</span>`;
  const h = HERO_BY_ID[g.hero];
  const who = opts.showHero && h
    ? `<a class="ghero" href="#h${h.id}${g.pos ? "-" + g.pos : ""}">${heroIcon(h.id, "hb")}<span>${esc(h.name)}${g.pos ? ` <small>pos ${g.pos}</small>` : ""}</span></a>`
    : `<span class="pl">${esc(g.player)}</span>`;
  return `<div class="game"><div class="ghead">
    ${who}${g.src === "pub" ? `<span class="pub" data-tip="Рейтинговая игра Immortal${g.rank ? ", ранг " + g.rank : ""}">паб Immortal</span>` : ""}
    <span class="res ${g.win ? "w" : "l"}">${g.win ? "Победа" : "Поражение"}</span>
    ${g.oldPatch ? `<span class="oldp" data-tip="Матч сыгран на прошлом патче — билд может быть неактуален, нестандартные предметы не подсвечиваются">${esc(DB.meta.prevPatch || "прошлый патч")}</span>` : ""}
    ${badge}
    <span class="links"><a href="https://www.opendota.com/matches/${g.match}" target="_blank" rel="noopener">OpenDota</a>
    <a href="https://stratz.com/matches/${g.match}" target="_blank" rel="noopener">STRATZ</a></span>
  </div>
  <div class="chips">
    ${chip("K / D / A", `<b class="kk">${g.k}</b> / <b class="dd">${g.d}</b> / <b>${g.a}</b>`, "Убийства / смерти / помощь")}
    ${chip("GPM", `<b>${g.gpm}</b>`, "Золото в минуту")}
    ${chip("Длительность", `<b>${mmss(g.dur)}</b>`)}
    ${chip("", `${esc(g.league || "")} · ${ago(g.date)}`)}
  </div>
  <div class="gbody"><div class="phases">${phases}</div>
    ${g.enemies && g.enemies.length ? `<div class="teams">
      <div class="team"><span>С кем</span><div>${(g.allies || []).map(id => heroIcon(id)).join("")}</div></div>
      <div class="team vs"><span>Против</span><div>${g.enemies.map(id => heroIcon(id)).join("")}</div></div></div>` : ""}
  </div>${whys ? `<div class="whys">${whys}</div>` : ""}</div>`;
}

// ---------- про-игроки
let PLAYERS = null;
const pcache = {};
async function loadPlayers() {
  if (!PLAYERS) {
    const r = await fetch(`data/players.json?v=${DB.meta.updated}`);
    PLAYERS = r.ok ? await r.json() : [];
  }
  return PLAYERS;
}
function filterPlayers(q) {
  q = q.trim().toLowerCase();
  if (!q || !PLAYERS) return [];
  const qs = [q];
  if (/[а-я]/.test(q) && typeof fromRuLayout === "function") qs.push(fromRuLayout(q));
  const starts = [], incl = [];
  for (const p of PLAYERS) {
    const n = (p.name || "").toLowerCase(), t = (p.team || "").toLowerCase();
    if (qs.some(x => n.startsWith(x))) starts.push(p);
    else if (qs.some(x => x.length > 1 && (n.includes(x) || t.includes(x)))) incl.push(p);
  }
  return [...starts, ...incl];
}
const wr = (w, n) => n ? Math.round(w / n * 100) + "%" : "–";
function playerCard(p) {
  const hs = p.heroes.slice(0, 6).map(h => `<a class="phero" href="#p${p.id}-h${h.id}" data-tip="${esc((HERO_BY_ID[h.id] || {}).name || "")}: ${h.games} игр, винрейт ${wr(h.wins, h.games)}">
      ${heroIcon(h.id, "pi")}<span>${h.games} · <b class="${h.wins / h.games >= .5 ? "g" : "r"}">${wr(h.wins, h.games)}</b></span></a>`).join("");
  return `<div class="pcard" data-player="${p.id}">
    <div class="ptop"><div><div class="pname">${esc(p.name)}</div><div class="pteam">${esc(p.team || "без команды")}</div></div>
      <div class="ppos">${p.pos ? "Pos " + p.pos : ""}</div></div>
    <div class="pstat"><b>${p.games}</b> игр${p.curGames != null && p.curGames < p.games ? ` (${p.curGames} на ${esc(DB.meta.patch)})` : ""} · винрейт <b class="${p.wins / p.games >= .5 ? "g" : "r"}">${wr(p.wins, p.games)}</b> · ${ago(p.last)}</div>
    <div class="pheroes">${hs}</div></div>`;
}
// ---------- герои в про-матчах (вкладка «Про-игроки» → «Герои»)
let PRO_META = null;
let PRO_VIEW = (() => { try { return localStorage.getItem("proview") || "players"; } catch { return "players"; } })();
let PRO_SORT = "contest";
let NEXT_SRC = null;  // карточка героя, открытая из про-таблицы, сразу показывает про-билд
// 95% доверительный интервал Вильсона для доли побед
function wilsonCI(w, n) {
  if (!n) return [0, 1];
  const z = 1.96, p = w / n, d = 1 + z * z / n;
  const c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d;
  return [Math.max(0, c - h), Math.min(1, c + h)];
}
async function showProHeroes(pos) {
  if (!PRO_META) {
    try { const r = await fetch(`data/pro_meta.json?v=${DB.meta.updated}`); PRO_META = r.ok ? await r.json() : null; } catch { PRO_META = null; }
  }
  const pm = PRO_META;
  if (!pm || !pm.matches) return `<div class="empty-msg">Данных по про-матчам пока нет</div>`;
  const N = pm.matches, NB = pm.pbMatches || 1;
  const q = $("#q").value.trim();
  const allow = q ? new Set(filterHeroes(q).map(h => h.id)) : null;
  let rows = Object.entries(pm.heroes).map(([id, h]) => {
    id = +id;
    const [g, w] = pos ? ((h.pos || {})[pos] || [0, 0]) : [h.g, h.w];
    const contest = h.g / N + h.b / NB;
    return {id, name: (HERO_BY_ID[id] || {name: "?"}).name, g, w, b: h.b, pick: g / N, ban: h.b / NB, contest, wr: g ? w / g : 0, ci: wilsonCI(w, g)};
  }).filter(r => HERO_BY_ID[r.id] && (pos ? r.g > 0 : r.g + r.b > 0) && (!allow || allow.has(r.id)));
  // тир по контесту — по месту среди всех героев (верхние 10% — S, следующие 15% — A, 25% — B, 25% — C, остальные — D)
  const byC = [...rows].sort((a, b) => b.contest - a.contest);
  byC.forEach((r, i) => { const q_ = i / byC.length; r.tierC = q_ < .10 ? "S" : q_ < .25 ? "A" : q_ < .50 ? "B" : q_ < .75 ? "C" : "D"; });
  // тир по винрейту — с поправкой на выборку (к винрейту добавляется 50 «средних» игр), меньше 15 игр — без тира
  const PRIOR = 50;
  rows.forEach(r => {
    r.wrAdj = (r.w + PRIOR * 0.5) / (r.g + PRIOR);
    const pw = (r.wrAdj - 0.5) * 100;
    r.tierW = r.g < 15 ? "?" : pw >= 3 ? "S" : pw >= 1.5 ? "A" : pw >= 0 ? "B" : pw >= -1.5 ? "C" : "D";
  });
  const sorters = {contest: (a, b) => b.contest - a.contest, tierW: (a, b) => (a.tierW === "?") - (b.tierW === "?") || b.wrAdj - a.wrAdj,
    name: (a, b) => a.name.localeCompare(b.name, "ru"), pick: (a, b) => b.g - a.g, ban: (a, b) => b.b - a.b,
    wr: (a, b) => (a.g < 15) - (b.g < 15) || b.wr - a.wr || b.g - a.g, games: (a, b) => b.g - a.g};
  rows.sort(sorters[PRO_SORT] || sorters.contest);
  const th = (k, label, tip) => `<span class="msort ${PRO_SORT === k ? "on" : ""}" data-psort="${k}" data-tip="${tip}">${label}${PRO_SORT === k ? " ▾" : ""}</span>`;
  const p1 = x => (x * 100).toFixed(0) + "%";
  return `<div class="stats">Патч ${esc(pm.patch)} · ${N.toLocaleString("ru-RU")} про-матчей, баны известны в ${NB.toLocaleString("ru-RU")}${pos ? ` · пики и винрейт — только на позиции «${POS[pos]}», контест и баны — по герою в целом` : ""}</div>
    <div class="mtable prot">
      <div class="mrow mhead">${th("contest", "Тир К", "Тир по контесту — как часто героя пикают или банят: что про считают сильным")}${th("tierW", "Тир В", "Тир по винрейту с поправкой на выборку; меньше 15 игр — «?»")}${th("name", "Герой", "Сортировать по имени")}${th("contest", "Контест", "Пики + баны: в какой доле матчей герой был выбран или забанен")}${th("pick", "Пики", "Сколько раз героя взяли")}${th("ban", "Баны", "Сколько раз героя забанили")}${th("wr", "Винрейт · 95% ДИ", "Процент побед и 95% доверительный интервал: настоящий винрейт с вероятностью 95% лежит в этом промежутке")}</div>
      ${rows.map(r => {
        const [lo, hi] = r.ci, wide = r.g < 15;
        const cls = r.g >= 15 && lo > .5 ? "g" : r.g >= 15 && hi < .5 ? "r" : "";
        return `<a class="mrow" href="#h${r.id}${pos ? "-" + pos : ""}" data-prohero="1">
          <span class="tier t${r.tierC}">${r.tierC}</span>
          <span class="tier t${r.tierW === "?" ? "Q" : r.tierW}" data-tip="${r.g} игр, винрейт с поправкой на выборку ${(r.wrAdj * 100).toFixed(1)}%">${r.tierW}</span>
          <span class="mhero">${heroIcon(r.id, "hc")}${esc(r.name)}</span>
          <span class="mpk">${p1(r.contest)}<i class="pkbar"><i style="width:${Math.min(100, Math.round(r.contest * 100))}%"></i></i></span>
          <span class="mg">${r.g}</span>
          <span class="mg">${r.b}</span>
          <span class="mwr ci" data-tip="${r.w} побед из ${r.g}; 95% ДИ ${p1(lo)}–${p1(hi)}${wide ? " — игр мало, интервал широкий" : ""}"><b class="${cls}">${r.g ? p1(r.wr) : "—"}</b>
            ${r.g ? `<i class="cibar"><i class="cimid"></i><i class="cirng" style="left:${(lo * 100).toFixed(0)}%;width:${((hi - lo) * 100).toFixed(0)}%"></i><i class="cipt" style="left:${(r.wr * 100).toFixed(0)}%"></i></i><small>${p1(lo)}–${p1(hi)}</small>` : ""}</span></a>`;
      }).join("") || '<div class="empty-msg">Нет героев</div>'}
    </div>
    <div class="legend">Нажми на заголовок столбца, чтобы отсортировать. Тир по контесту — по месту среди героев: верхние 10% — S, следующие 15% — A, 25% — B, 25% — C, остальные — D. Винрейт зелёный, если весь интервал выше 50%, красный — если ниже. Полоска — 95% доверительный интервал, линия посередине — 50%. Нажми на героя — откроется его билд по про-играм.</div>`;
}

async function showPlayers(pos) {
  await loadPlayers();
  setView("players");
  const tabs = [0, 1, 2, 3, 4, 5].map(p => {
    const n = p ? PLAYERS.filter(x => x.pos === p).length : PLAYERS.length;
    return `<button class="tab ${p === (pos || 0) ? "on" : ""}" data-ppos="${p}">${p ? POS[p] : "Все"}${PRO_VIEW === "players" ? ` <small>${n}</small>` : ""}</button>`;
  }).join("");
  const q = $("#q").value.trim();
  let list = q ? filterPlayers(q) : PLAYERS;
  if (pos) list = list.filter(x => x.pos === pos);
  const sw = `<div class="src">Показать:
    <button class="sbtn ${PRO_VIEW === "players" ? "on" : ""}" data-pview="players">Игроки</button>
    <button class="sbtn ${PRO_VIEW === "heroes" ? "on" : ""}" data-pview="heroes">Герои в про-матчах</button></div>`;
  const body = PRO_VIEW === "heroes" ? await showProHeroes(pos)
    : `<div class="legend">Про-игроки из матчей за последние 30 дн. (включая прошлый патч). Нажми на игрока — история матчей, на героя — матчи только на нём.</div>
    <div class="pgrid">${list.map(playerCard).join("") || '<div class="empty-msg">Никого не нашлось</div>'}</div>`;
  $("#players").innerHTML = `${sw}<div class="tabs">${tabs}</div>${body}`;
  $("#players").querySelectorAll("[data-pview]").forEach(b => b.onclick = () => {
    PRO_VIEW = b.dataset.pview;
    try { localStorage.setItem("proview", PRO_VIEW); } catch {}
    showPlayers(pos);
  });
  $("#players").querySelectorAll("[data-psort]").forEach(b => b.onclick = e => { e.preventDefault(); PRO_SORT = b.dataset.psort; showPlayers(pos); });
  $("#players").querySelectorAll("[data-prohero]").forEach(a => a.addEventListener("click", () => { NEXT_SRC = "pro"; }, true));
  $("#players").querySelectorAll("[data-ppos]").forEach(b => b.onclick = () => {
    const p = +b.dataset.ppos;
    history.replaceState(history.state, "", p ? `#players-${p}` : "#players");
    showPlayers(p);
  });
}
async function showPlayer(id, heroId) {
  if (!pcache[id]) {
    const r = await fetch(`data/players/${id}.json?v=${DB.meta.updated}`);
    pcache[id] = r.ok ? await r.json() : null;
  }
  const p = pcache[id];
  setView("card");
  const card = $("#card");
  if (!p) { card.innerHTML = `<div class="empty-msg">Игрок не найден</div>`; return; }
  const list = heroId ? p.matches.filter(m => m.hero === heroId) : p.matches;
  const chips = [`<a class="hchip ${heroId ? "" : "on"}" href="#p${p.id}">Все герои <small>${p.games}</small></a>`]
    .concat(p.heroes.map(h => `<a class="hchip ${h.id === heroId ? "on" : ""}" href="#p${p.id}-h${h.id}">${heroIcon(h.id, "hc")}${esc((HERO_BY_ID[h.id] || {}).name || "")} <small>${h.games} · ${wr(h.wins, h.games)}</small></a>`)).join("");
  const posInfo = Object.entries(p.posCount || {}).sort((a, b) => b[1] - a[1]).map(([k2, v]) => `pos ${k2}: ${v}`).join(", ");
  const build = heroId && p.builds ? p.builds[heroId] : null;
  let buildHtml = "";
  if (build) {
    const hero = HERO_BY_ID[heroId] || {name: ""};
    const general = await loadHero(heroId);
    const gp = general.positions && general.positions[build.pos];
    const nm = key => esc((DB.items[key] || {}).name || key);
    const icon = key => (DB.items[key] || {}).img ? `<img loading="lazy" src="${DB.items[key].img}" alt="">` : "";
    const itemCard = (i, extra = "") => `<div class="ic" data-tip="${nm(i.key)}: ${pct(i.share)} его игр${i.time != null ? ", ~" + mmss(i.time) : ""}, винрейт ${pct(i.wr)}${extra}">
      <div class="pic">${icon(i.key)}</div><div class="nm">${nm(i.key)}</div>${i.time != null ? `<div class="when">~${Math.round(i.time / 60)} мин</div>` : ""}
      <div class="pbar"><i style="width:${Math.round(i.share * 100)}%"></i></div><div class="sub">${pct(i.share)} игр</div></div>`;
    const sig = build.signature.map(i => `<div class="sigrow">${icon(i.key)}<div><b>${nm(i.key)}</b>
      <div class="stats">у него в <b>${pct(i.share)}</b> игр (${i.n}) · у остальных на pos ${build.pos} — <b>${pct(i.general)}</b> · винрейт с ним <b class="${i.wr >= .5 ? "g" : "r"}">${pct(i.wr)}</b>${i.time != null ? " · ~" + mmss(i.time) : ""}</div></div></div>`).join("");
    const st = build.start;
    const vrow = its => its.map(i => `<div class="vi" data-tip="${nm(i.key)}${i.count > 1 ? " ×" + i.count : ""}">${icon(i.key)}${i.count > 1 ? `<span class="cnt">×${i.count}</span>` : ""}<div class="vn">${nm(i.key)}</div></div>`).join("");
    const heroWr = gp ? gp.wr : null;
    buildHtml = `<div class="pbuild">
      <h2>${esc(p.name)} на ${esc(hero.name)}${build.pos ? " · pos " + build.pos : ""}</h2>
      <div class="stats"><b>${build.games}</b> игр · винрейт <b class="${build.wins / build.games >= .5 ? "g" : "r"}">${wr(build.wins, build.games)}</b>${heroWr != null ? ` · у всех про на этой позиции ${pct(heroWr)}` : ""}
        · <a href="#h${heroId}${build.pos ? "-" + build.pos : ""}">общий билд героя →</a></div>
      ${build.oldPatch ? `<div class="warn">На ${esc(DB.meta.patch)} он этого героя ещё не играл — билд по матчам патча ${esc(build.prevPatch || "")}, может быть неактуален.</div>` : ""}
      ${build.games < 3 ? `<div class="warn">Всего ${build.games} ${build.games === 1 ? "игра" : "игры"} — это скорее конкретные матчи, чем привычки игрока.</div>` : ""}
      ${sig ? `<h2>Особенности игрока</h2><div class="legend">Предметы, которые он берёт заметно чаще остальных про-игроков на этом герое и позиции</div><div class="sigs">${sig}</div>` : ""}
      <h2>Прокачка</h2>${gp && gp.skills.length ? `<div class="legend"><i class="dl"></i> — очко не так, как у большинства про-игроков (наведи, чтобы увидеть как обычно)</div>` : ""}
      <div class="skills">${skillRow(build, gp ? gp.skills : null)}</div>
      <h2>Таланты</h2><div class="talents">${talentRows(build)}</div>
      ${st ? `<h2>Стартовый закуп</h2><div class="variants"><div class="variant main"><div class="vsub">До горна</div><div class="vitems">${vrow(st.items)}</div>
        ${st.after.length ? `<div class="vsub after">Докупает в первую минуту <small>${st.afterGames} из ${st.games}</small></div><div class="vitems">${vrow(st.after)}</div>` : ""}
        <div class="vm"><b>${st.games}</b> из ${build.games} игр · ${st.cost} из 600 золота</div></div></div>` : ""}
      <h2>Что покупает — по порядку</h2><div class="items">${build.core.map(i => itemCard(i)).join("") || '<span class="stats">—</span>'}</div>
      ${build.situational.length ? `<h2>Иногда</h2><div class="items">${build.situational.map(i => itemCard(i)).join("")}</div>` : ""}
    </div>`;
  }
  card.innerHTML = `<div class="head"><button class="back">← Назад</button>
    <div><h1>${esc(p.name)}</h1><div class="stats">${esc(p.team || "без команды")} · <b>${p.games}</b> игр · винрейт <b>${wr(p.wins, p.games)}</b>${posInfo ? " · " + posInfo : ""}</div></div></div>
    <h2>Герои</h2><div class="hchips">${chips}</div>
    ${buildHtml}
    <h2>${heroId ? `Матчи на ${esc((HERO_BY_ID[heroId] || {}).name || "")}` : "Все матчи"} — от новых к старым <small class="stats">(${list.length})</small></h2>
    <div class="legend"><i></i> — предмет не из стандартного билда героя на этой позиции</div>
    <div class="pro">${list.map(g => gameCard(g, {showHero: true})).join("") || '<div class="empty-msg">Нет матчей</div>'}</div>`;
  card.querySelector(".back").onclick = goGrid;
  window.scrollTo(0, 0);
}
function setView(v) {
  $("#metaview").hidden = v !== "meta";
  $("#grid").hidden = v !== "heroes";
  $("#found").hidden = v !== "heroes" || !$("#found").innerHTML;
  $("#players").hidden = v !== "players";
  $("#card").hidden = v !== "card";
  $("#card").classList.remove("withside");  // боковая колонка только у карточки героя — её добавляет showHero
  $("#draftview").hidden = v !== "draft";
  const tab = v === "meta" ? "meta" : v === "draft" ? "draft" : v === "players" || /^#p\d/.test(location.hash) ? "players" : "heroes";
  document.querySelectorAll(".nav [data-nav]").forEach(a => a.classList.toggle("on", a.dataset.nav === tab));
}


// ---------- мета: винрейт и популярность героев на текущем патче
let META = null;
let META_SORT = "power";
let META_PERIOD = null;
let META_GAMES = "all";  // "all" — все игры Immortal (STRATZ), "solo" — только матчи, где все 10 в соло
let SOLO = null;
let META_STAGE = 0;  // 0 — все пики, 1 — первая стадия (вслепую), 2 — вторая, 3 — ласт-пик
// расширенный режим (для себя): «Только соло» в Мете. Включается в меню «⋯»
let ADV = (() => { try { return !!localStorage.getItem("adv"); } catch { return false; } })();
let META_SHOW_RARE = false;
const MIN_TIER_GAMES = 150;
const SHOW_ITEM_WR = false;
let DETAIL = (() => { try { return !!localStorage.getItem("detail"); } catch { return false; } })();
// Нижняя граница доверительного интервала Уилсона: винрейт с поправкой на число игр.
// 3 победы из 3 игр не должны стоять выше 60% на сотне игр.
function wilson(w, n, z = 1.64) {
  if (!n) return 0;
  const p = w / n, d = 1 + z * z / n;
  return (p + z * z / (2 * n) - z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / d;
}
async function showMeta(pos) {
  if (!META) {
    const r = await fetch(`data/meta.json?v=${DB.meta.updated}`);
    META = r.ok ? await r.json() : {heroes: [], matches: 0};
  }
  if (!ADV) META_GAMES = "all";
  const ladderMode = META_GAMES === "solo" || META_STAGE > 0;  // эти срезы есть только в играх топ-игроков лидерборда
  if (ladderMode && !SOLO) {
    const r = await fetch(`data/solo.json?v=${DB.meta.updated}`);
    SOLO = r.ok ? await r.json() : {matches: 0, solo: 0, heroes: {}};
  }
  const soloMode = META_GAMES === "solo";
  setView("meta");
  // Период: «8 дней» или «весь текущий патч» (название патча подставляется само, после нового патча — переключится)
  const days = META.dayList || [];
  const hasDaily = days.length && META.heroes.some(h => h.d && h.d.all);
  const patchAgeDays = (Date.now() / 1000 - (META.patchDay || 0)) / 86400;
  if (!META_PERIOD) META_PERIOD = patchAgeDays < 8 ? "patch" : "8d";
  let use = days.map(() => true);
  if (hasDaily) {
    use = META_PERIOD === "patch" ? days.map(d => d >= META.patchDay) : days.map((d, i) => i >= days.length - 8);
  }
  const sum = arr => (arr || []).reduce((acc, x, i) => use[i] ? [acc[0] + x[0], acc[1] + x[1]] : acc, [0, 0]);
  let total = META.matches || 1;
  if (hasDaily) total = Math.max(1, Math.round(META.heroes.reduce((t, h) => t + sum((h.d || {}).all)[0], 0) / 10));
  if (ladderMode) total = Math.max(1, (soloMode ? SOLO.solo : SOLO.matches) || 1);
  // ключ среза в solo.json: a / 1..5 — позиции, s1..s3 — стадия пика, s1p3 — стадия + позиция
  const lkey = META_STAGE ? `s${META_STAGE}${pos ? "p" + pos : ""}` : (pos ? String(pos) : "a");
  const rows = META.heroes.map(h => {
    let games, wins, delta = null, allGames = 0;
    if (ladderMode) {
      const sh = (SOLO.heroes || {})[h.id] || {solo: {}, all: {}};
      [games, wins] = (soloMode ? sh.solo : sh.all)[lkey] || [0, 0];
      if (soloMode) {
        const [ga, wa] = sh.all[lkey] || [0, 0];
        allGames = ga;
        if (games && ga) delta = (wins / games - wa / ga) * 100;
      }
    } else if (hasDaily) [games, wins] = sum((h.d || {})[pos ? String(pos) : "all"]);
    else ({games, wins} = pos ? (h.pos[pos] || {games: 0, wins: 0}) : h);
    return {id: h.id, name: (HERO_BY_ID[h.id] || {name: "?"}).name, games, wins, wr: games ? wins / games : 0, pick: games / total, delta, allGames};
  }).filter(r => r.games > 0);
  // в выборке лидерборда игр на порядок меньше — порог скрытия ниже, иначе пропадут почти все
  const minShow = ladderMode ? 40 : MIN_TIER_GAMES;
  const rareCount = rows.filter(r => r.games < minShow).length;
  if (!META_SHOW_RARE) for (let i = rows.length - 1; i >= 0; i--) if (rows[i].games < minShow) rows.splice(i, 1);
  const usedDays = days.filter((d, i) => use[i]);
  const fmtDay = ts => new Date(ts * 1000).toLocaleDateString("ru-RU", {day: "numeric", month: "short"});
  const periodInfo = hasDaily && usedDays.length ? `${fmtDay(usedDays[0])} — ${fmtDay(usedDays[usedDays.length - 1])}` : "";
  const mixed = hasDaily && !ladderMode && META_PERIOD === "8d" && usedDays.some(d => d < META.patchDay);
  // Сила = винрейт с поправкой на выборку × насколько герой в мете (см. подсказку у буквы тира)
  const PRIOR = ladderMode ? 100 : 300;
  const byGames = [...rows].sort((a, b) => b.games - a.games);
  const ref = (byGames[Math.min(19, byGames.length - 1)] || {pick: 0.01}).pick || 0.01;
  rows.forEach(r => {
    r.wrAdj = (r.wins + PRIOR * 0.5) / (r.games + PRIOR);
    r.metaMul = Math.sqrt(Math.min(1, r.pick / ref));
    r.power = (r.wrAdj - 0.5) * 100 * r.metaMul;
    r.few = r.games < minShow;
    r.tier = r.few ? "?" : r.power >= 3 ? "S" : r.power >= 1.5 ? "A" : r.power >= 0 ? "B" : r.power >= -1.5 ? "C" : "D";
  });
  const sorters = {power: (a, b) => (a.few - b.few) || b.power - a.power, wr: (a, b) => b.wr - a.wr || b.games - a.games,
    pick: (a, b) => b.games - a.games, games: (a, b) => b.games - a.games, name: (a, b) => a.name.localeCompare(b.name, "ru")};
  if (!sorters[META_SORT]) META_SORT = "power";
  rows.sort(sorters[META_SORT]);
  const maxPick = Math.max(...rows.map(r => r.pick), 0.01);
  const tabs = [0, 1, 2, 3, 4, 5].map(p => `<button class="tab ${p === (pos || 0) ? "on" : ""}" data-mpos="${p}">${p ? POS[p] : "Все позиции"}</button>`).join("");
  const th = (k2, label, tip) => `<span class="msort ${META_SORT === k2 ? "on" : ""}" data-msort="${k2}" data-tip="${tip}">${label}${META_SORT === k2 ? " ▾" : ""}</span>`;
  const stageBtn = (st, label, tip) => `<button class="sbtn ${META_STAGE === st ? "on" : ""}" data-mstage="${st}" data-tip="${tip}">${label}</button>`;
  const fresh = DB.meta.freshPatch;
  const ladderInfo = ladderMode ? `${(soloMode ? SOLO.solo : SOLO.matches || 0).toLocaleString("ru-RU")} ${soloMode ? "соло-матчей" : "матчей"} топ-1500 лидерборда, патч ${esc(DB.meta.patch)}` : "";
  $("#metaview").innerHTML = `<h1 class="mh">Мета ${ladderMode ? "топ-игроков лидерборда" : META_PERIOD === "8d" && hasDaily ? "за 8 дней" : "патча " + esc(META.patch || DB.meta.patch)}</h1>
    <div class="stats">${ladderMode ? ladderInfo : `источник: ${esc(META.source || "про-матчи и Immortal-пабы")}${fresh ? " · патч свежий, цифры ещё могут сдвигаться" : ""}${hasDaily ? "" : ` · ${META.matches.toLocaleString("ru-RU")} матчей`}`}</div>
    <div class="src">Стадия пика:
      ${stageBtn(0, "Любая", "Все пики")}
      ${stageBtn(1, "1-я (вслепую)", "Первые 2 героя команды: обе команды пикают одновременно, врагов ещё не видно")}
      ${stageBtn(2, "2-я", "3-й и 4-й герой команды")}
      ${stageBtn(3, "Ласт-пик", "5-й герой команды — уже видно почти весь драфт")}
    </div>
    ${META_STAGE ? `<div class="legend">Стадии пика есть только в играх топ-1500 лидерборда — выборка меньше, чем во всех Immortal-играх.</div>` : ""}
    ${ADV ? `<div class="src">Игры:
      <button class="sbtn ${!soloMode ? "on" : ""}" data-mgames="all">Все</button>
      <button class="sbtn ${soloMode ? "on" : ""}" data-mgames="solo" data-tip="Только матчи, где все 10 игроков играли без пати (матчи топ-игроков лидерборда)">Только соло</button></div>
      ${soloMode ? `<div class="legend">Справа от винрейта — разница с теми же матчами топ-игроков, включая пати. Плюс — герой в соло-играх выигрывает чаще.</div>` : ""}` : ""}
    ${hasDaily && !ladderMode ? `<div class="src">Период:
      <button class="sbtn ${META_PERIOD === "8d" ? "on" : ""}" data-mper="8d">Последние 8 дней</button>
      <button class="sbtn ${META_PERIOD === "patch" ? "on" : ""}" data-mper="patch">Патч ${esc(META.patch || DB.meta.patch)}</button>
      <span class="stats">${periodInfo} · ${total.toLocaleString("ru-RU")} матчей Immortal</span></div>
      ${mixed ? `<div class="legend">В эти 8 дней попадают и игры прошлого патча — для свежего патча точнее «Патч ${esc(META.patch || DB.meta.patch)}».</div>` : ""}` : ""}
    <div class="tabs">${tabs}</div>
    <div class="mtable">
      <div class="mrow mhead">${th("power", "Тир", "Сортировать по тиру: учитывает и винрейт, и то, насколько герой в мете")}${th("name", "Герой", "Сортировать по имени")}${th("wr", "Винрейт", "Сортировать по проценту побед")}${th("pick", "Популярность", "Сортировать по тому, как часто героя берут")}${th("games", "Игр", "Сортировать по числу игр")}</div>
      ${rows.map(r => {
        const few = r.few;
        const wrCls = r.wr >= .53 ? "g" : r.wr <= .47 ? "r" : "";
        return `<a class="mrow ${few ? "few" : ""}" href="#h${r.id}${pos ? "-" + pos : ""}" ${few ? 'data-tip="Мало игр — винрейт может быть случайным"' : ""}>
          <span class="tier t${few ? "Q" : r.tier}" data-tip="${few ? `Мало игр (${r.games}) — тир не присваиваем, винрейт может быть случайным\n` : ""}Сила ${r.power >= 0 ? "+" : ""}${r.power.toFixed(1)}: винрейт с поправкой на выборку ${(r.wrAdj * 100).toFixed(1)}%, множитель меты ×${r.metaMul.toFixed(2)}">${r.tier}</span>
          <span class="mhero">${heroIcon(r.id, "hc")}${esc(r.name)}</span>
          <span class="mwr" ${r.delta != null ? `data-tip="В соло-матчах ${(r.wr * 100).toFixed(1)}%, во всех матчах этого набора ${(r.wr * 100 - r.delta).toFixed(1)}% (${r.allGames} игр)"` : ""}><b class="${wrCls}">${(r.wr * 100).toFixed(1)}%</b>${r.delta != null ? `<i class="${r.delta >= 0 ? "up" : "dn"}">${r.delta >= 0 ? "+" : "−"}${Math.abs(r.delta).toFixed(1)}</i>` : ""}<i class="wbar"><i style="width:${Math.round(r.wr * 100)}%"></i></i></span>
          <span class="mpk">${(r.pick * 100).toFixed(1)}%<i class="pkbar"><i style="width:${Math.round(r.pick / maxPick * 100)}%"></i></i></span>
          <span class="mg">${r.games}</span></a>`;
      }).join("") || '<div class="empty-msg">Пока нет игр</div>'}
    </div>
    <div class="legend">Нажми на заголовок столбца, чтобы отсортировать. Тир: S — сильный мета-герой, A — сильный, B — нормальный, C — слабее среднего, D — проигрывает. Наведи на букву, чтобы увидеть расчёт.
      ${rareCount ? `Скрыто героев с малым числом игр (меньше ${minShow}): ${rareCount} — их винрейт слишком случайный. <button class="linkbtn" data-rare="1">${META_SHOW_RARE ? "Скрыть" : "Показать"}</button>` : ""} Нажми на героя, чтобы открыть его билд${pos ? " на этой позиции" : ""}.</div>`;
  const mv = $("#metaview");
  mv.querySelectorAll("[data-mpos]").forEach(b => b.onclick = () => {
    const p = +b.dataset.mpos;
    history.replaceState(history.state, "", p ? `#meta-${p}` : "#meta");
    showMeta(p);
  });
  mv.querySelectorAll("[data-msort]").forEach(b => b.onclick = e => { e.preventDefault(); META_SORT = b.dataset.msort; showMeta(pos); });
  mv.querySelectorAll("[data-mper]").forEach(b => b.onclick = () => { META_PERIOD = b.dataset.mper; showMeta(pos); });
  mv.querySelectorAll("[data-mstage]").forEach(b => b.onclick = () => { META_STAGE = +b.dataset.mstage; showMeta(pos); });
  mv.querySelectorAll("[data-rare]").forEach(a => a.onclick = e => { e.preventDefault(); e.stopPropagation(); META_SHOW_RARE = !META_SHOW_RARE; showMeta(pos); });
  mv.querySelectorAll("[data-mgames]").forEach(b => b.onclick = () => { META_GAMES = b.dataset.mgames; showMeta(pos); });
}

// ---------- контрпики и синергия (по играм топ-1500 лидерборда: все исходы подряд)
let CNT = null;
async function loadCounters() {
  if (!CNT) {
    try {
      const r = await fetch(`data/counters.json?v=${DB.meta.updated}`);
      CNT = r.ok ? await r.json() : {base: {}, v: {}, w: {}, matches: 0};
    } catch { CNT = {base: {}, v: {}, w: {}, matches: 0}; }
  }
  return CNT;
}
const CNT_MIN = 15, CNT_K = 40;
// насколько герой a выигрывает против b (или вместе с b) сверх ожидаемого по их общим винрейтам, с поправкой на выборку
function pairDelta(a, b, kind) {
  const gw = ((CNT[kind] || {})[a] || {})[b];
  if (!gw || gw[0] < CNT_MIN) return null;
  const wr = id => { const x = CNT.base[id]; return x && x[0] ? x[1] / x[0] : 0.5; };
  const exp = kind === "v" ? wr(a) - (wr(b) - 0.5) : wr(a) + (wr(b) - 0.5);
  const adj = (gw[1] + CNT_K * exp) / (gw[0] + CNT_K);
  return {d: (adj - exp) * 100, g: gw[0], wr: gw[1] / gw[0]};
}
function pairList(a, kind) {
  return Object.keys((CNT[kind] || {})[a] || {}).map(b => ({id: +b, ...(pairDelta(a, b, kind) || {})}))
    .filter(x => x.d != null && HERO_BY_ID[x.id]);
}
function chipList(list, kind) {
  return list.map(x => `<a class="cchip" href="#h${x.id}" data-tip="${esc(HERO_BY_ID[x.id].name)}: ${x.g} игр ${kind === "v" ? "против" : "вместе"}, винрейт ${pct(x.wr)}">${heroIcon(x.id, "cc")}<span class="${x.d >= 0 ? "g" : "r"}">${x.d >= 0 ? "+" : "−"}${Math.abs(x.d).toFixed(1)}</span></a>`).join("");
}
function vsItemsHtml(list) {
  if (!list || !list.length) return "";
  const nm = key => esc((DB.items[key] || {}).name || key);
  const icon = key => (DB.items[key] || {}).img ? `<img loading="lazy" src="${DB.items[key].img}" alt="">` : "";
  return `<h3>Если у врагов</h3><div class="vsi">${list.map(x => `<div class="vsrow" data-tip="${esc((HERO_BY_ID[x.enemy] || {}).name || "")} у врагов: ${nm(x.item)} берут в ${pct(x.share)} игр, без него — в ${pct(x.base)} (${x.n} игр против)">
      <span class="vhw">${heroIcon(x.enemy, "vh")}</span><span class="varr">→</span><span class="vit">${icon(x.item)}</span><span class="vsh">${pct(x.share)}<small>обычно ${pct(x.base)}</small></span></div>`).join("")}</div>`;
}
async function counterPanel(id, d) {
  await loadCounters();
  const hints = vsItemsHtml(d && d.vsItems);
  if (!CNT.matches) return hints;
  const vs = pairList(id, "v").sort((a, b) => b.d - a.d);
  const wi = pairList(id, "w").sort((a, b) => b.d - a.d);
  if (!vs.length) return hints;
  const good = vs.filter(x => x.d > 0).slice(0, 6), bad = vs.filter(x => x.d < 0).slice(-6).reverse(), syn = wi.filter(x => x.d > 0).slice(0, 6);
  return `${good.length ? `<h3>Хорош против</h3><div class="cl">${chipList(good, "v")}</div>` : ""}
    ${bad.length ? `<h3>Сложно против</h3><div class="cl">${chipList(bad, "v")}</div>` : ""}
    ${syn.length ? `<h3>Хорошо вместе с</h3><div class="cl">${chipList(syn, "w")}</div>` : ""}
    ${hints}
    <div class="legend">Число у героя — на сколько процентов винрейт героя в таких играх выше (или ниже) ожидаемого. По ${CNT.matches.toLocaleString("ru-RU")} играм топ-1500 лидерборда, пары от ${CNT_MIN} игр.</div>`;
}

// ---------- мой драфт (эксперимент): союзники + враги → кого взять на свою позицию
const DRAFT = {ally: [], enemy: [], pos: 5, side: "enemy"};
try { Object.assign(DRAFT, JSON.parse(localStorage.getItem("draft") || "{}")); } catch {}
function saveDraft() { try { localStorage.setItem("draft", JSON.stringify(DRAFT)); } catch {} }
async function showDraft() {
  await loadCounters();
  if (!META) { const r = await fetch(`data/meta.json?v=${DB.meta.updated}`); META = r.ok ? await r.json() : {heroes: []}; }
  setView("draft");
  const taken = new Set([...DRAFT.ally, ...DRAFT.enemy]);
  // мета на позиции: игры текущего патча
  const days = META.dayList || [];
  const posStat = h => {
    const arr = (h.d || {})[String(DRAFT.pos)];
    if (arr && days.length) return arr.reduce((acc, x, i) => days[i] >= META.patchDay ? [acc[0] + x[0], acc[1] + x[1]] : acc, [0, 0]);
    const p = (h.pos || {})[DRAFT.pos]; return p ? [p.games, p.wins] : [0, 0];
  };
  const cand = META.heroes.map(h => {
    const [g, w] = posStat(h);
    if (g < MIN_TIER_GAMES || taken.has(h.id)) return null;
    const base = ((w + 150) / (g + 300) - 0.5) * 100;
    const parts = [];
    DRAFT.enemy.forEach(e => { const x = pairDelta(h.id, e, "v"); if (x) parts.push({id: e, d: x.d, k: "против"}); });
    DRAFT.ally.forEach(a => { const x = pairDelta(h.id, a, "w"); if (x) parts.push({id: a, d: x.d, k: "с"}); });
    const score = base + parts.reduce((s, x) => s + x.d, 0);
    return {id: h.id, g, base, parts, score};
  }).filter(Boolean).sort((a, b) => b.score - a.score).slice(0, 15);
  const slot = (side, n) => {
    const ids = DRAFT[side];
    return Array.from({length: n}, (_, i) => ids[i] ? `<span class="dslot full" data-rm="${side}:${ids[i]}" data-tip="Убрать">${heroIcon(ids[i], "dh")}</span>` : `<span class="dslot"></span>`).join("");
  };
  const q = ($("#dq") || {}).value || "";
  const pool = filterHeroes(q).filter(h => !taken.has(h.id));
  $("#draftview").innerHTML = `<h1 class="mh">Мой драфт <small class="beta">эксперимент</small></h1>
    <div class="legend">Выбери союзников и врагов — сайт предложит героев на твою позицию: мета на позиции + насколько герой хорош против этих врагов и вместе с этими союзниками (по играм топ-1500 лидерборда).</div>
    <div class="drow"><span class="ql">Моя позиция</span><div class="tabs">${[1, 2, 3, 4, 5].map(p => `<button class="tab ${DRAFT.pos === p ? "on" : ""}" data-dpos="${p}">${POS[p]}</button>`).join("")}</div></div>
    <div class="drow"><button class="sbtn ${DRAFT.side === "ally" ? "on" : ""}" data-dside="ally">Союзники</button><div class="dslots">${slot("ally", 4)}</div></div>
    <div class="drow"><button class="sbtn ${DRAFT.side === "enemy" ? "on" : ""}" data-dside="enemy">Враги</button><div class="dslots">${slot("enemy", 5)}</div>
      <button class="linkbtn" data-dclear>очистить</button></div>
    <div class="dgrid">
      <div><input id="dq" type="search" placeholder="Найти героя и добавить в «${DRAFT.side === "ally" ? "союзники" : "враги"}»" value="${esc(q)}" autocomplete="off">
        <div class="dpool">${pool.map(h => `<span class="dpick" data-add="${h.id}">${heroIcon(h.id, "dh")}</span>`).join("")}</div></div>
      <div class="dsug"><h3>Кого взять — ${POS[DRAFT.pos]}</h3>
        ${cand.map(c => `<a class="dsrow" href="#h${c.id}-${DRAFT.pos}">${heroIcon(c.id, "hc")}<b>${esc(HERO_BY_ID[c.id].name)}</b>
          <span class="dsc ${c.score >= 0 ? "g" : "r"}" data-tip="мета на позиции ${c.base >= 0 ? "+" : ""}${c.base.toFixed(1)}">${c.score >= 0 ? "+" : "−"}${Math.abs(c.score).toFixed(1)}</span>
          <span class="dparts">${c.parts.filter(x => Math.abs(x.d) >= 0.5).sort((a, b) => Math.abs(b.d) - Math.abs(a.d)).slice(0, 4).map(x => `<i class="${x.d >= 0 ? "g" : "r"}" data-tip="${x.k} ${esc(HERO_BY_ID[x.id].name)}">${heroIcon(x.id, "cc")}${x.d >= 0 ? "+" : "−"}${Math.abs(x.d).toFixed(1)}</i>`).join("")}</span></a>`).join("") || '<div class="stats">Нет данных по позиции</div>'}
      </div>
    </div>`;
  const v = $("#draftview");
  v.querySelectorAll("[data-dpos]").forEach(b => b.onclick = () => { DRAFT.pos = +b.dataset.dpos; saveDraft(); showDraft(); });
  v.querySelectorAll("[data-dside]").forEach(b => b.onclick = () => { DRAFT.side = b.dataset.dside; saveDraft(); showDraft(); });
  v.querySelectorAll("[data-rm]").forEach(b => b.onclick = () => { const [s, id] = b.dataset.rm.split(":"); DRAFT[s] = DRAFT[s].filter(x => x !== +id); saveDraft(); showDraft(); });
  v.querySelector("[data-dclear]").onclick = () => { DRAFT.ally = []; DRAFT.enemy = []; saveDraft(); showDraft(); };
  v.querySelectorAll("[data-add]").forEach(b => b.onclick = () => {
    const lim = DRAFT.side === "ally" ? 4 : 5;
    if (DRAFT[DRAFT.side].length < lim) DRAFT[DRAFT.side].push(+b.dataset.add);
    saveDraft(); $("#dq").value = ""; showDraft();
  });
  const dq = $("#dq");
  dq.oninput = () => { const pos_ = dq.selectionStart; showDraft().then(() => { $("#dq").focus(); $("#dq").setSelectionRange(pos_, pos_); }); };
  dq.onkeydown = e => { if (e.key === "Enter") { const f = v.querySelector("[data-add]"); if (f) f.click(); } };
}

// ---------- подсказки
document.addEventListener("mouseover", e => {
  const el = e.target.closest("[data-tip]");
  const tip = $("#tip");
  if (!el) return tip.hidden = true;
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
});
document.addEventListener("mousemove", e => {
  const tip = $("#tip");
  if (tip.hidden) return;
  const x = Math.min(e.clientX + 14, innerWidth - tip.offsetWidth - 8);
  tip.style.left = x + "px";
  tip.style.top = (e.clientY + 16) + "px";
});

// подсказки по нажатию (телефон)
document.addEventListener("click", e => {
  const el = e.target.closest("[data-tip]");
  if (!el || !matchMedia("(hover: none)").matches) return;
  const tip = $("#tip"), r = el.getBoundingClientRect();
  tip.textContent = el.dataset.tip;
  tip.hidden = false;
  tip.style.left = Math.max(8, Math.min(r.left, innerWidth - tip.offsetWidth - 8)) + "px";
  tip.style.top = (r.bottom + 6) + "px";
  clearTimeout(window.__tipT);
  window.__tipT = setTimeout(() => tip.hidden = true, 3000);
});

// ---------- старт
(async () => {
  DB = await (await fetch("data/index.json", {cache: "no-cache"})).json();
  DB.heroes.forEach(h => HERO_BY_ID[h.id] = h);
  const m = DB.meta;
  if (m.freshPatch) {
    const d = Math.max(0, Math.floor((Date.now() / 1000 - m.patchDate) / 86400));
    const banner = document.createElement("div");
    banner.className = "patchbar";
    banner.innerHTML = `<b>Новый патч ${esc(m.patch)}</b> вышел ${d === 0 ? "сегодня" : d === 1 ? "вчера" : d + " дн. назад"}.
      Показываю только игры на нём: ${m.proMatches} про-матчей и ${m.pubMatches} Immortal-пабов. Пока данных мало, билды могут быть случайными — с каждым днём точнее.
      Недельная статистика Divine/Immortal включится через неделю после патча.`;
    document.querySelector("main").prepend(banner);
  }
  const ageH = (Date.now() / 1000 - m.updated) / 3600;
  const ageTxt = ageH < 1 ? "меньше часа назад" : ageH < 48 ? `${Math.floor(ageH)} ч назад` : `${Math.floor(ageH / 24)} дн. назад`;
  $("#meta").innerHTML = `Патч ${esc(m.patch)} · ${m.matches} про-матчей за ${m.days} дн.${m.stratz ? " + Immortal (STRATZ)" : ""}<br>
    <span class="${ageH > 24 ? "stale" : ""}" data-tip="${new Date(m.updated * 1000).toLocaleString("ru-RU")}${ageH > 24 ? " — данные не обновлялись больше суток" : ""}">обновлено ${ageTxt}</span>`;
  // меню «⋯»: про-игроки и расширенный режим
  const menu = $("#more");
  $("#morebtn").onclick = e => { e.stopPropagation(); menu.hidden = !menu.hidden; };
  document.addEventListener("click", e => { if (!e.target.closest("#more")) menu.hidden = true; });
  $("#advchk").checked = ADV;
  $("#advchk").onchange = () => {
    ADV = $("#advchk").checked;
    try { localStorage.setItem("adv", ADV ? "1" : ""); } catch {}
    if (!$("#metaview").hidden) showMeta(+(location.hash.match(/-(\d)$/) || [0, 0])[1]);
  };
  loadPlayers().then(() => { if (!$("#grid").hidden) renderGrid(); });
  $("#q").addEventListener("input", () => {
    if (!$("#players").hidden) return showPlayers(+(location.hash.match(/-(\d)$/) || [0, 0])[1]);
    if ($("#grid").hidden) history.replaceState(null, "", location.pathname + location.search);
    route();
  });
  $("#q").addEventListener("keydown", e => {
    if (e.key === "Enter") {
      const q = $("#q").value;
      const h = filterHeroes(q).find(h => Object.keys(h.positions).length) || filterHeroes(q)[0];
      const p = filterPlayers(q)[0];
      if (!$("#players").hidden && p) go(`#p${p.id}`);
      else if (h && q.trim()) openHero(h.id);
      else if (p) go(`#p${p.id}`);
    }
  });
  $("#grid").addEventListener("click", e => {
    const el = e.target.closest(".hero");
    if (el) openHero(+el.dataset.id);
  });
  document.addEventListener("keydown", e => {
    if (e.key === "Escape" && !$("#card").hidden) goGrid();
    else if (e.key === "/" && document.activeElement !== $("#q")) { e.preventDefault(); $("#q").focus(); $("#q").select(); }
  });
  window.addEventListener("popstate", route);
  route();
})();
