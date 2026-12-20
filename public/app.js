const tg=window.Telegram?.WebApp;
if(tg){tg.ready();tg.expand();}
const $=id=>document.getElementById(id);
let state=null,busy=false,profile=null,spinTimer=null;
const headers=()=>({'Content-Type':'application/json','X-Telegram-Init-Data':tg?.initData||''});
async function api(url,opt={}){const r=await fetch(url,{...opt,headers:{...headers(),...(opt.headers||{})}});const d=await r.json().catch(()=>({}));if(!r.ok)throw Error(d.error||`Ошибка ${r.status}`);return d;}
function toast(s){const e=$('toast');e.textContent=s;e.classList.add('show');setTimeout(()=>e.classList.remove('show'),3000);}
const safe=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
function prizeCard(p,exchange=false){const out=p.stock===0?'Нет в наличии':p.stock===-1?'Без ограничений':`Остаток: ${p.stock}`;return `<article class="item"><span class="bigico">${safe(p.icon)}</span><b>${safe(p.name)}</b><small>${out}</small>${exchange&&p.exchangeCost>0?`<strong>${p.exchangeCost} 🪙</strong><button data-exchange="${safe(p.id)}" ${p.stock===0?'disabled':''}>Обменять</button>`:''}</article>`;}
function render(){
 if(!state)return;const u=state.user;
 $('coins').textContent=Number(u.coins).toLocaleString('ru-RU');$('username').textContent=u.firstName||'Игрок';
 const left=Math.max(0,u.dailyLimit-u.spins);$('attempts').textContent=`Осталось попыток: ${left} из ${u.dailyLimit}`;
 $('spin').textContent=u.spins<u.freeSpins?'⟳ КРУТИТЬ':`⟳ КРУТИТЬ ЗА ${u.paidSpinCost} 🪙`;
 $('hint').textContent=u.spins<u.freeSpins?`Бесплатные попытки: ${u.freeSpins-u.spins} · далее ${u.paidSpinCost} монет`:`Стоимость прокрутки — ${u.paidSpinCost} монет`;
 $('spin').disabled=busy||left===0||(u.spins>=u.freeSpins&&u.coins<u.paidSpinCost);
 $('wins').innerHTML=state.wins.map(w=>`<div class="win"><b>${safe(w.icon)} ${safe(w.player)}</b>${safe(w.prizeName)}</div>`).join('')||'Пока нет выигрышей';
 $('catalog').innerHTML=state.prizes.map(p=>prizeCard(p)).join('');
 $('exchange').innerHTML=state.prizes.map(p=>prizeCard(p,true)).join('');
 $('tasks').innerHTML=state.tasks.map(t=>{const done=(u.completedTasks||[]).includes(t.id);return `<article class="task"><b>${safe(t.title)}</b><p>${safe(t.description)}</p><strong>+${t.reward} 🪙</strong><button data-task="${safe(t.id)}" ${done?'disabled':''}>${done?'Выполнено':'Проверить и получить'}</button></article>`}).join('')||'Пока нет доступных заданий';
 $('task-note').textContent=state.config.channelReady?'Подписка проверяется через Telegram.':'Проверка Telegram-канала пока не настроена администратором.';
 $('admin').classList.toggle('hidden',!state.config.admin);
}
async function refresh(){state=await api('/api/me');render();}
function makeTrack(){
 const pool=state?.prizes||[];if(!pool.length)return '<div class="prize">Нет призов</div>';
 return Array.from({length:80},(_,i)=>{const pr=pool[i%pool.length];return `<div class="prize" data-prize="${safe(pr.id)}"><span class="ico">${safe(pr.icon)}</span><b>${safe(pr.name)}</b></div>`}).join('');
}
async function spin(){
 if(busy||!state)return;busy=true;$('spin').disabled=true;
 const track=$('track'),windowEl=document.querySelector('#view-home .window');
 if(!track||!windowEl){busy=false;toast('Не найден блок рулетки. Обновите страницу.');return;}
 try{
  const result=await api('/api/spin',{method:'POST',body:'{}'});
  track.style.transition='none';track.style.transform='translateX(0)';track.innerHTML=makeTrack();
  const all=[...track.children],pool=state.prizes,idx=pool.findIndex(p=>p.id===result.win.id);
  const targetIndex=56+Math.max(0,idx),target=all[targetIndex];
  if(!target)throw Error('Не удалось подготовить ленту рулетки.');
  const shift=windowEl.clientWidth/2-(target.offsetLeft+target.offsetWidth/2);
  requestAnimationFrame(()=>requestAnimationFrame(()=>{track.style.transition='transform 5.2s cubic-bezier(.08,.78,.12,1)';track.style.transform=`translateX(${shift}px)`;}));
  if(spinTimer)clearTimeout(spinTimer);
  spinTimer=setTimeout(async()=>{target.classList.add('selected');busy=false;await refresh();toast(`Вы выиграли: ${result.win.name}${result.win.code?` · код ${result.win.code}`:''}`);},5500);
 }catch(e){busy=false;await refresh().catch(()=>{});toast(e.message);}
}
async function loadProfile(){
 try{
  profile=await api('/api/profile');const u=profile.user;
  $('profile').innerHTML=`<p><b>${safe(u.firstName)}</b></p><p>Telegram ID: ${safe(u.id)}</p><p>Баланс: <b>${u.coins} 🪙</b></p><p>Приглашено друзей: ${profile.referrals}</p><button id="gift" ${u.lastGift&&Date.now()-u.lastGift<86400000?'disabled':''}>${u.lastGift&&Date.now()-u.lastGift<86400000?'Подарок уже получен':'Получить ежедневный подарок (+50 🪙)'}</button>${profile.referralLink?`<p>Твоя ссылка:</p><input readonly value="${safe(profile.referralLink)}" id="ref-link"><button id="copy-ref">Скопировать ссылку</button>`:'<p class="muted">Для реферальной ссылки добавьте BOT_USERNAME в Render.</p>'}`;
  $('gift').onclick=async()=>{try{const d=await api('/api/daily-gift',{method:'POST',body:'{}'});toast(`Получено ${d.reward} монет`);await refresh();loadProfile();}catch(e){toast(e.message);}};
  if($('copy-ref'))$('copy-ref').onclick=()=>{navigator.clipboard?.writeText(profile.referralLink);toast('Ссылка скопирована');};
  const inventory=u.inventory||[];
  $('inventory').innerHTML=inventory.map(i=>`<article class="inventory-item"><p>${safe(i.icon||'🎁')} <b>${safe(i.prizeName)}</b> — ${safe(i.status)}</p>${i.code?`<p>Код выдачи: <strong>${safe(i.code)}</strong></p><p class="muted">Действует до: ${new Date(i.expiresAt).toLocaleString('ru-RU')}</p>`:''}</article>`).join('')||'Пока нет полученных призов';
  if(state.config.admin)await loadAdmin();
 }catch(e){toast(e.message);}
}
async function loadAdmin(){
 try{
  const d=await api('/api/admin'),c=await api('/api/admin/codes');
  $('admin').innerHTML=`<h3>АДМИН-ПАНЕЛЬ</h3><p>Игроков: ${d.usersCount}</p>
  <h4>Настройки</h4><div class="adminrow"><label>Бесплатные попытки <input id="set-free" type="number" value="${d.settings.freeSpins}"></label><label>Лимит в сутки <input id="set-limit" type="number" value="${d.settings.dailyLimit}"></label><label>Цена прокрутки <input id="set-spin" type="number" value="${d.settings.paidSpinCost}"></label><label>Срок кода, часов <input id="set-ttl" type="number" value="${d.settings.codeTtlHours||24}"></label><label>Подарок <input id="set-gift" type="number" value="${d.settings.dailyGift}"></label><button id="save-settings">Сохранить настройки</button></div>
  <h4>Призы · шанс · остаток · цена обмена</h4>${d.prizes.map(p=>`<div class="adminrow"><b>${safe(p.name)}</b><label>Вес <input type="number" data-field="weight" data-id="${p.id}" value="${p.weight}"></label><label>Остаток <input type="number" data-field="stock" data-id="${p.id}" value="${p.stock}"></label><label>Обмен <input type="number" data-field="exchangeCost" data-id="${p.id}" value="${p.exchangeCost}"></label><button data-save-prize="${p.id}">Сохранить</button></div>`).join('')}
  <h4>Коды на выдачу</h4><p class="muted">Проверьте код и отметьте выдачу либо аннулируйте его. Истёкшие коды нельзя подтвердить.</p>
  ${c.codes.map(i=>`<div class="adminrow"><b>${safe(i.prizeName)} · ${safe(i.userName)} (${safe(i.userId)})</b><p>Код: <strong>${safe(i.code)}</strong></p><p>Статус: ${safe(i.status)} · до ${new Date(i.expiresAt).toLocaleString('ru-RU')}</p>${i.status==='Ожидает проверки'?`<button data-code-status="Выдано" data-user="${safe(i.userId)}" data-item="${safe(i.id)}">Подтвердить выдачу</button><button data-code-status="Аннулирован" data-user="${safe(i.userId)}" data-item="${safe(i.id)}">Аннулировать</button>`:''}</div>`).join('')||'<p>Кодов пока нет.</p>'}
  <h4>Задания</h4>${d.tasks.map(t=>`<div class="adminrow"><b>${safe(t.title)}</b><p>${safe(t.description)} · +${t.reward} монет · ${t.enabled?'активно':'выключено'}</p><button data-task-toggle="${safe(t.id)}" data-enabled="${!t.enabled}">${t.enabled?'Отключить':'Включить'}</button></div>`).join('')}
  <h4>Добавить задание на подписку</h4><input id="new-task-title" placeholder="Название задания"><input id="new-task-desc" placeholder="Описание"><input id="new-task-reward" type="number" placeholder="Награда монетами"><button id="add-task">Добавить задание</button>`;
  $('save-settings').onclick=async()=>{try{await api('/api/admin/settings',{method:'PATCH',body:JSON.stringify({freeSpins:Number($('set-free').value),dailyLimit:Number($('set-limit').value),paidSpinCost:Number($('set-spin').value),codeTtlHours:Number($('set-ttl').value),dailyGift:Number($('set-gift').value)})});toast('Настройки сохранены');await refresh();await loadAdmin();}catch(e){toast(e.message);}};
  $('admin').querySelectorAll('[data-save-prize]').forEach(b=>b.onclick=async()=>{const id=b.dataset.savePrize,body={};$('admin').querySelectorAll(`[data-id="${id}"]`).forEach(x=>body[x.dataset.field]=Number(x.value));try{await api('/api/admin/prizes/'+id,{method:'PATCH',body:JSON.stringify(body)});toast('Приз обновлён');await refresh();await loadAdmin();}catch(e){toast(e.message);}});
  $('admin').querySelectorAll('[data-code-status]').forEach(b=>b.onclick=async()=>{try{await api(`/api/admin/codes/${encodeURIComponent(b.dataset.user)}/${encodeURIComponent(b.dataset.item)}`,{method:'PATCH',body:JSON.stringify({status:b.dataset.codeStatus})});toast('Статус кода обновлён');await loadAdmin();}catch(e){toast(e.message);}});
  $('admin').querySelectorAll('[data-task-toggle]').forEach(b=>b.onclick=async()=>{try{await api('/api/admin/tasks/'+b.dataset.taskToggle,{method:'PATCH',body:JSON.stringify({enabled:b.dataset.enabled==='true'})});toast('Задание обновлено');await refresh();await loadAdmin();}catch(e){toast(e.message);}});
  $('add-task').onclick=async()=>{try{await api('/api/admin/tasks',{method:'POST',body:JSON.stringify({title:$('new-task-title').value,description:$('new-task-desc').value,reward:Number($('new-task-reward').value),type:'channel'})});toast('Задание добавлено');await refresh();await loadAdmin();}catch(e){toast(e.message);}};
 }catch(e){toast(e.message);}
}
$('spin').onclick=spin;
document.querySelectorAll('.nav button').forEach(b=>b.onclick=async()=>{document.querySelectorAll('.nav button').forEach(x=>x.classList.toggle('active',x===b));document.querySelectorAll('[id^="view-"]').forEach(x=>x.classList.add('hidden'));$('view-'+b.dataset.tab).classList.remove('hidden');if(b.dataset.tab==='profile')await loadProfile();});
document.addEventListener('click',async e=>{
 const ex=e.target.closest('[data-exchange]');if(ex){try{const d=await api('/api/exchange/'+ex.dataset.exchange,{method:'POST',body:'{}'});toast(`Обмен выполнен. Код выдачи: ${d.item.code}`);await refresh();}catch(x){toast(x.message);}}
 const task=e.target.closest('[data-task]');if(task){try{const d=await api('/api/tasks/'+task.dataset.task+'/claim',{method:'POST',body:'{}'});toast(`Задание выполнено: +${d.reward} монет`);await refresh();}catch(x){toast(x.message);}}
});
async function init(){
 try{await refresh();
  const startParam=tg?.initDataUnsafe?.start_param;
  if(startParam&&/^\d+$/.test(startParam)){try{await api('/api/referral/activate',{method:'POST',body:JSON.stringify({referrerId:startParam})});await refresh();toast('Реферальный бонус начислен');}catch(e){if(!/закреплён|Некорректный/.test(e.message))toast(e.message);}}
  $('track').innerHTML=makeTrack();
 }catch(e){toast(e.message);}
}
init();
