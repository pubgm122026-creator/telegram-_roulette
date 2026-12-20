const tg = window.Telegram?.WebApp;
if (tg) { tg.ready(); tg.expand(); }
const $ = id => document.getElementById(id);
let state = null, busy = false, demoId = "demo-10001";
const headers = () => {
  const h = { "Content-Type": "application/json" };
  if (tg?.initData) h["X-Telegram-Init-Data"] = tg.initData;
  else h["X-Demo-User"] = demoId;
  return h;
};
async function api(url, options={}) {
  const res = await fetch(url, { ...options, headers: { ...headers(), ...(options.headers||{}) } });
  const data = await res.json().catch(()=>({}));
  if (!res.ok) throw new Error(data.error || `Ошибка сервера ${res.status}`);
  return data;
}
function toast(msg) { const el=$("toast"); el.textContent=msg; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2600); }
function card(p) { return `<div class="prize"><span class="ico">${p.icon}</span><b>${p.name}</b></div>`; }
function render() {
  if (!state) return;
  $("coins").textContent = Number(state.user.coins).toLocaleString("ru-RU");
  $("username").textContent = state.user.firstName || "Игрок";
  const left = Math.max(0, state.user.dailyLimit-state.user.spins);
  $("attempts").textContent = `Осталось попыток: ${left} из ${state.user.dailyLimit}`;
  $("spin").textContent = state.user.spins < state.user.freeSpins ? "⟳ КРУТИТЬ" : "⟳ КРУТИТЬ ЗА 100 🪙";
  $("hint").textContent = state.user.spins < state.user.freeSpins ? "Бесплатные попытки · далее 100 монет" : `Стоимость прокрутки — ${state.user.paidSpinCost} монет`;
  $("spin").disabled = busy || left===0 || (state.user.spins>=state.user.freeSpins && state.user.coins<state.user.paidSpinCost);
  $("wins").innerHTML = state.wins.map(w=>`<div class="win"><b>${w.icon} ${w.player}</b>${w.prizeName}</div>`).join("") || "Пока нет выигрышей";
  $("track").innerHTML = Array.from({length:24},(_,i)=>card(state.prizes[i%state.prizes.length])).join("");
}
async function refresh() {
  try { state = await api("/api/me"); render(); }
  catch(e) { toast(e.message); $("attempts").textContent = "Не удалось загрузить данные"; }
}
async function spin() {
  if (busy || !state) return;
  busy = true; $("spin").disabled = true;
  const track=$("track"), windowEl=document.querySelector(".window");
  try {
    // Сервер определяет результат; анимация запускается сразу после ответа, останавливаясь на подтверждённом призе.
    const result = await api("/api/spin", { method:"POST", body:"{}" });
    const pool = state.prizes;
    const idx = Math.max(0, pool.findIndex(p=>p.name===result.win.name));
    const cards = Array.from(track.children), targetIndex=16+idx;
    const target=cards[targetIndex] || cards[16];
    const end=windowEl.clientWidth/2-(target.offsetLeft+target.offsetWidth/2);
    track.style.transition="none"; track.style.transform="translateX(0)";
    requestAnimationFrame(()=>requestAnimationFrame(()=>{track.style.transition="transform 4s cubic-bezier(.08,.78,.12,1)";track.style.transform=`translateX(${end}px)`;}));
    setTimeout(async()=>{ target.classList.add("selected"); busy=false; await refresh(); toast(`Вы выиграли: ${result.win.name}`); },4100);
  } catch(e) { busy=false; await refresh(); toast(e.message); }
}
$("spin").addEventListener("click", spin);
document.querySelectorAll(".nav button").forEach(b=>b.addEventListener("click",()=>{
  document.querySelectorAll(".nav button").forEach(x=>x.classList.remove("active")); b.classList.add("active");
  const tab=b.dataset.tab;
  if(tab==="home") refresh();
  else if(tab==="profile") toast(`Ваш Telegram ID: ${state?.user.id || "загрузка"}`);
  else if(tab==="catalog"||tab==="exchange") toast("Каталог и обменник добавим следующим этапом.");
  else if(tab==="tasks") toast("Раздел заданий добавим следующим этапом.");
}));
refresh();