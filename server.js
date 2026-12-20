const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const app = express();
app.use(express.json({limit:'32kb'}));
app.use(express.static(path.join(__dirname,'public')));
const PORT=Number(process.env.PORT||3000), BOT_TOKEN=process.env.BOT_TOKEN||'', ADMIN_TELEGRAM_ID=String(process.env.ADMIN_TELEGRAM_ID||process.env.ADMIN_ID||'');
const DEMO_MODE=String(process.env.DEMO_MODE||'').toLowerCase()==='true';
// Demo mode uses only RAM: no DATA_FILE, no /var/data and no /tmp.
// Normal mode keeps JSON-file storage so it can later be migrated to PostgreSQL.
let DATA_FILE = null;
if (!DEMO_MODE) {
  function canWriteToDirectory(filePath) {
    const dir = path.dirname(filePath);
    const probe = path.join(dir, `.ef-write-test-${process.pid}-${Date.now()}`);
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(probe, 'ok', { flag: 'wx' });
      fs.unlinkSync(probe);
      return true;
    } catch (err) {
      try { if (fs.existsSync(probe)) fs.unlinkSync(probe); } catch {}
      console.error('Storage path is not writable:', filePath, err.code || err.message);
      return false;
    }
  }
  const requestedDataFile = process.env.DATA_FILE || (process.env.NODE_ENV === 'production'
    ? '/tmp/elite-force-roulette/database.json'
    : path.join(__dirname, 'database.json'));
  DATA_FILE = requestedDataFile;
  if (!canWriteToDirectory(DATA_FILE)) {
    DATA_FILE = '/tmp/elite-force-roulette/database.json';
    if (!canWriteToDirectory(DATA_FILE)) throw new Error('No writable database directory found. Enable DEMO_MODE=true for temporary testing or check DATA_FILE permissions.');
    console.warn('Using temporary fallback database path:', DATA_FILE);
  }
  console.log('DATABASE_PATH=' + DATA_FILE);
} else {
  console.warn('DEMO_MODE=true: in-memory data; balances and changes reset on restart.');
}
const CHANNEL_ID=process.env.CHANNEL_ID||'', CHANNEL_URL=process.env.CHANNEL_URL||'';
const defaultPrizes=[
{id:'full6',name:'FULL 6',icon:'🦾',enabled:true,weight:5,stock:10,exchangeCost:1200},
{id:'weapon',name:'Оружие',icon:'🎯',enabled:true,weight:10,stock:20,exchangeCost:700},
{id:'uc60',name:'60 UC',icon:'🪙',enabled:true,weight:12,stock:30,exchangeCost:600},
{id:'butterfly',name:'Бабочка',icon:'🗡️',enabled:true,weight:3,stock:5,exchangeCost:2000},
{id:'helmet',name:'Шлем',icon:'🪖',enabled:true,weight:15,stock:30,exchangeCost:350},
{id:'armor',name:'Броня',icon:'🛡️',enabled:true,weight:15,stock:30,exchangeCost:350},
{id:'backpack',name:'Рюкзак',icon:'🎒',enabled:true,weight:15,stock:30,exchangeCost:300},
{id:'coins',name:'100 монет',icon:'🪙',enabled:true,weight:25,stock:-1,exchangeCost:0}];
const defaultTasks=[{id:'channel',title:'Подписаться на Telegram-канал',description:'Подпишитесь на канал и подтвердите подписку.',reward:100,type:'channel',channelId:CHANNEL_ID,channelUrl:CHANNEL_URL,enabled:true}];
function freshDb(){return {users:{},prizes:defaultPrizes,tasks:defaultTasks,wins:[],settings:{dailyLimit:10,freeSpins:2,paidSpinCost:100,referrerReward:70,invitedReward:35,dailyGift:50,codeTtlHours:24,zeroBalanceInitialized:true}}}
function loadDb() {
  if (DEMO_MODE) return freshDb();
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true });
  if (!fs.existsSync(DATA_FILE)) {
    const initial = freshDb();
    fs.writeFileSync(DATA_FILE, JSON.stringify(initial, null, 2), { flag: 'wx' });
    return initial;
  }
  let old;
  try {
    old = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'));
  } catch (e) {
    // Never silently replace a damaged/unreadable database with an empty one.
    throw new Error(`Cannot read/parse database at ${DATA_FILE}: ${e.message}`);
  }
  const base = freshDb();
  return {
    ...base,
    ...old,
    users: old.users && typeof old.users === 'object' ? old.users : {},
    prizes: Array.isArray(old.prizes) ? old.prizes : defaultPrizes,
    tasks: Array.isArray(old.tasks) ? old.tasks.map(t => t.id === 'channel'
      ? { ...t, channelId: t.channelId || CHANNEL_ID, channelUrl: t.channelUrl || CHANNEL_URL }
      : t) : defaultTasks,
    settings: { ...base.settings, ...(old.settings || {}) }
  };
}
let db = loadDb();
function saveDb() {
  if (DEMO_MODE) return;
  const tmp = `${DATA_FILE}.${process.pid}.tmp`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(db, null, 2), { encoding: 'utf8' });
    fs.renameSync(tmp, DATA_FILE);
  } catch (e) {
    try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch {}
    console.error(`DATABASE_SAVE_FAILED path=${DATA_FILE}:`, e);
    throw new Error(`Не удалось сохранить базу данных (${e.code || e.message}). Проверьте DATA_FILE и права записи.`);
  }
}
const day=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Bishkek',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function validateInitData(raw){if(!BOT_TOKEN||!raw)return null;const p=new URLSearchParams(raw),hash=p.get('hash');if(!hash)return null;p.delete('hash');const check=[...p.entries()].sort(([a],[b])=>a.localeCompare(b)).map(([k,v])=>`${k}=${v}`).join('\n');const secret=crypto.createHmac('sha256','WebAppData').update(BOT_TOKEN).digest();const calc=crypto.createHmac('sha256',secret).update(check).digest('hex');const a=Buffer.from(calc,'hex'),b=Buffer.from(hash,'hex');if(a.length!==b.length||!crypto.timingSafeEqual(a,b))return null;const ts=Number(p.get('auth_date')||0);if(!ts||Date.now()/1000-ts>86400)return null;try{const u=JSON.parse(p.get('user')||'{}');return u.id?u:null}catch{return null}}
function identity(req){const u=validateInitData(req.get('x-telegram-init-data')||'');if(u)return {id:String(u.id),firstName:u.first_name||'Игрок',username:u.username||''};if(DEMO_MODE)return {id:'demo-10001',firstName:'Тестовый игрок',username:'demo'};if(!BOT_TOKEN&&process.env.NODE_ENV!=='production')return {id:'demo-10001',firstName:'Тестовый игрок',username:'demo'};return null}
function ensureUser(i){if(!db.users[i.id])db.users[i.id]={id:i.id,firstName:i.firstName,username:i.username,coins:0,day:day(),spins:0,inventory:[],history:[],completedTasks:[],lastGift:null,referrerId:null};const u=db.users[i.id];if(u.day!==day()){u.day=day();u.spins=0;}u.inventory ||= [];u.completedTasks ||= [];u.history ||= [];u.coins=Number(u.coins)||0;u.firstName=i.firstName||u.firstName;u.username=i.username||u.username;return u}
function auth(req,res,next){const i=identity(req);if(!i)return res.status(401).json({error:'Откройте приложение через Telegram-бота. Проверьте BOT_TOKEN и ссылку Mini App.'});req.identity=i;req.user=ensureUser(i);next()}
const admin=req=>ADMIN_TELEGRAM_ID&&req.identity.id===ADMIN_TELEGRAM_ID;
function choosePrize(){const pool=db.prizes.filter(p=>p.enabled&&(p.stock===-1||p.stock>0)&&Number(p.weight)>0),total=pool.reduce((s,p)=>s+Number(p.weight),0);if(!total)return null;let n=Math.random()*total;for(const p of pool){n-=Number(p.weight);if(n<=0)return p;}return pool.at(-1)}
function makeRedemptionCode(){return 'EF-'+crypto.randomBytes(4).toString('hex').toUpperCase()}
function attachCode(item){const ttl=Math.max(1,Number(db.settings.codeTtlHours)||24);item.code=makeRedemptionCode();item.status='Ожидает проверки';item.expiresAt=new Date(Date.now()+ttl*3600000).toISOString();return item}
function expireCodes(user){for(const item of user.inventory||[]){if(item.code&&item.status==='Ожидает проверки'&&Date.now()>Date.parse(item.expiresAt)){item.status='Срок кода истёк';item.expiredAt=new Date().toISOString();}}}

async function telegram(method,params){if(!BOT_TOKEN)throw Error('BOT_TOKEN не настроен');const r=await fetch(`https://api.telegram.org/bot${BOT_TOKEN}/${method}`,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(params)});const d=await r.json();if(!d.ok)throw Error(d.description||'Telegram API error');return d.result}
app.get('/health',(_,r)=>r.json({ok:true,service:'elite-force-roulette',mode:DEMO_MODE?'demo':'normal',storage:DEMO_MODE?'memory':'file'}));
app.get('/api/me',auth,(req,res)=>{expireCodes(req.user);saveDb();const u=req.user;res.json({user:{id:u.id,firstName:u.firstName,username:u.username,coins:u.coins,spins:u.spins,dailyLimit:db.settings.dailyLimit,freeSpins:db.settings.freeSpins,paidSpinCost:db.settings.paidSpinCost,lastGift:u.lastGift,completedTasks:u.completedTasks,dailyGift:db.settings.dailyGift},prizes:db.prizes.filter(p=>p.enabled).map(({id,name,icon,stock,exchangeCost})=>({id,name,icon,stock,exchangeCost})),wins:db.wins.slice(0,12).map(w=>({...w,player:w.userId===u.id?'Вы':'Игрок***'})),tasks:db.tasks.filter(t=>t.enabled),channelUrl:CHANNEL_URL,config:{channelReady:!!BOT_TOKEN,admin:admin(req)}})});
app.post('/api/spin',auth,(req,res)=>{const u=req.user,s=db.settings;if(u.spins>=s.dailyLimit)return res.status(400).json({error:'Дневной лимит прокруток исчерпан.'});const cost=u.spins<s.freeSpins?0:s.paidSpinCost;if(u.coins<cost)return res.status(400).json({error:'Недостаточно монет.'});const p=choosePrize();if(!p)return res.status(503).json({error:'Нет доступных призов.'});u.coins-=cost;u.spins++;if(p.stock>0)p.stock--;const w={id:crypto.randomUUID(),userId:u.id,prizeId:p.id,prizeName:p.name,icon:p.icon,createdAt:new Date().toISOString()};u.inventory.unshift(p.id==='coins'?{...w,status:'Начислено'}:attachCode({...w}));u.history.unshift(w);db.wins.unshift(w);db.wins=db.wins.slice(0,100);if(p.id==='coins')u.coins+=100;saveDb();res.json({win:{id:p.id,name:p.name,icon:p.icon,code:u.inventory[0]?.code||null},coins:u.coins,spins:u.spins,dailyLimit:s.dailyLimit,cost})});
app.get('/api/inventory',auth,(req,res)=>{expireCodes(req.user);saveDb();res.json({inventory:req.user.inventory})});
app.post('/api/exchange/:id',auth,(req,res)=>{const p=db.prizes.find(x=>x.id===req.params.id&&x.enabled);if(!p)return res.status(404).json({error:'Приз не найден'});if(p.exchangeCost<=0)return res.status(400).json({error:'Этот приз нельзя обменять'});if(p.stock===0)return res.status(400).json({error:'Приз закончился'});if(req.user.coins<p.exchangeCost)return res.status(400).json({error:'Недостаточно монет'});req.user.coins-=p.exchangeCost;if(p.stock>0)p.stock--;const item=attachCode({id:crypto.randomUUID(),prizeId:p.id,prizeName:p.name,icon:p.icon,createdAt:new Date().toISOString(),source:'exchange'});req.user.inventory.unshift(item);saveDb();res.json({ok:true,coins:req.user.coins,item})});
app.post('/api/daily-gift',auth,(req,res)=>{const u=req.user,now=Date.now();if(u.lastGift&&now-u.lastGift<86400000)return res.status(400).json({error:'Подарок можно получить раз в 24 часа.'});u.coins+=db.settings.dailyGift;u.lastGift=now;saveDb();res.json({ok:true,coins:u.coins,reward:db.settings.dailyGift})});
app.post('/api/tasks/:id/claim',auth,async(req,res)=>{const t=db.tasks.find(x=>x.id===req.params.id&&x.enabled);if(!t)return res.status(404).json({error:'Задание не найдено'});if(req.user.completedTasks.includes(t.id))return res.status(400).json({error:'Задание уже выполнено'});if(t.type==='channel'&&!DEMO_MODE){const targetChat=t.channelId||CHANNEL_ID;if(!targetChat||!BOT_TOKEN)return res.status(503).json({error:'Для этого задания администратор должен добавить ID канала и настроить BOT_TOKEN.'});try{const m=await telegram('getChatMember',{chat_id:targetChat,user_id:Number(req.user.id)});if(['left','kicked'].includes(m.status))return res.status(400).json({error:'Подписка не найдена. Подпишитесь и повторите проверку.'});}catch(e){return res.status(400).json({error:`Не удалось проверить подписку: ${e.message}. Добавьте бота администратором канала.`})}}req.user.completedTasks.push(t.id);req.user.coins+=Number(t.reward)||0;saveDb();res.json({ok:true,reward:t.reward,coins:req.user.coins})});
app.post('/api/referral/activate',auth,(req,res)=>{const rid=String(req.body.referrerId||'');if(!rid||rid===req.user.id)return res.status(400).json({error:'Некорректный пригласительный код'});if(req.user.referrerId)return res.status(400).json({error:'Реферал уже закреплён'});const ref=db.users[rid];if(!ref)return res.status(404).json({error:'Пригласивший пользователь ещё не зарегистрирован'});req.user.referrerId=rid;ref.coins+=Number(db.settings.referrerReward);req.user.coins+=Number(db.settings.invitedReward);saveDb();res.json({ok:true,coins:req.user.coins})});
app.get('/api/profile',auth,(req,res)=>res.json({user:req.user,referralLink:process.env.BOT_USERNAME?`https://t.me/${process.env.BOT_USERNAME}?startapp=${req.user.id}`:null,referrals:Object.values(db.users).filter(x=>x.referrerId===req.user.id).length}));
app.get('/api/admin',auth,(req,res)=>{if(!admin(req))return res.status(403).json({error:'Доступ запрещён'});res.json({prizes:db.prizes,tasks:db.tasks,settings:db.settings,usersCount:Object.keys(db.users).length,botUsername:process.env.BOT_USERNAME||'',adminId:ADMIN_TELEGRAM_ID,recentWins:db.wins.slice(0,50)})});
app.get('/api/admin/codes',auth,(req,res)=>{if(!admin(req))return res.status(403).json({error:'Доступ запрещён'});for(const u of Object.values(db.users))expireCodes(u);saveDb();const q=String(req.query.q||'').trim().toLowerCase();const codes=Object.values(db.users).flatMap(u=>(u.inventory||[]).filter(i=>i.code).map(i=>({...i,userId:u.id,userName:u.firstName||'Игрок',username:u.username||''}))).filter(i=>!q||[i.code,i.userId,i.userName,i.username,i.prizeName,i.status].some(v=>String(v||'').toLowerCase().includes(q))).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));res.json({codes})});
app.get('/api/admin/users',auth,(req,res)=>{if(!admin(req))return res.status(403).json({error:'Доступ запрещён'});const q=String(req.query.q||'').trim().toLowerCase();const users=Object.values(db.users).filter(u=>!q||[u.id,u.firstName,u.username].some(v=>String(v||'').toLowerCase().includes(q))).slice(0,100).map(u=>({id:u.id,firstName:u.firstName,username:u.username,coins:u.coins,referrals:Object.values(db.users).filter(x=>x.referrerId===u.id).length,referralLink:process.env.BOT_USERNAME?`https://t.me/${process.env.BOT_USERNAME}?startapp=${u.id}`:null}));res.json({users})});
app.patch('/api/admin/codes/:userId/:itemId',auth,(req,res)=>{if(!admin(req))return res.status(403).json({error:'Доступ запрещён'});const u=db.users[req.params.userId],item=u?.inventory?.find(i=>i.id===req.params.itemId);if(!item||!item.code)return res.status(404).json({error:'Код не найден'});const status=String(req.body.status||'');if(!['Выдано','Аннулирован'].includes(status))return res.status(400).json({error:'Недопустимый статус'});if(item.status!=='Ожидает проверки')return res.status(400).json({error:'Этот код уже обработан или истёк'});if(Date.now()>Date.parse(item.expiresAt)){item.status='Срок кода истёк';saveDb();return res.status(400).json({error:'Срок действия кода истёк'});}item.status=status;item.processedAt=new Date().toISOString();item.processedBy=req.identity.id;saveDb();res.json({ok:true,item})});

app.patch('/api/admin/prizes/:id',auth,(req,res)=>{if(!admin(req))return res.status(403).json({error:'Доступ запрещён'});const p=db.prizes.find(x=>x.id===req.params.id);if(!p)return res.status(404).json({error:'Приз не найден'});for(const k of ['enabled','weight','stock','exchangeCost','name','icon'])if(req.body[k]!==undefined)p[k]=req.body[k];saveDb();res.json({ok:true,prize:p})});
app.patch('/api/admin/settings',auth,(req,res)=>{if(!admin(req))return res.status(403).json({error:'Доступ запрещён'});for(const k of ['dailyLimit','freeSpins','paidSpinCost','referrerReward','invitedReward','dailyGift','codeTtlHours'])if(Number.isFinite(Number(req.body[k])))db.settings[k]=Number(req.body[k]);saveDb();res.json({ok:true,settings:db.settings})});
app.post('/api/admin/tasks',auth,(req,res)=>{if(!admin(req))return res.status(403).json({error:'Доступ запрещён'});const {title,description,reward,type,channelId,channelUrl}=req.body;if(!title||type!=='channel'||!channelId||!channelUrl)return res.status(400).json({error:'Укажите название, ссылку на канал и ID/@username канала'});const safeUrl=String(channelUrl).trim();if(!/^https:\/\/(t\.me|telegram\.me)\//i.test(safeUrl))return res.status(400).json({error:'Ссылка на канал должна начинаться с https://t.me/'});const t={id:crypto.randomUUID(),title:String(title).slice(0,100),description:String(description||''),reward:Math.max(0,Number(reward)||0),type:'channel',channelId:String(channelId).trim(),channelUrl:safeUrl,enabled:true};db.tasks.push(t);saveDb();res.json({task:t})});
app.patch('/api/admin/tasks/:id',auth,(req,res)=>{if(!admin(req))return res.status(403).json({error:'Доступ запрещён'});const t=db.tasks.find(x=>x.id===req.params.id);if(!t)return res.status(404).json({error:'Задание не найдено'});for(const k of ['title','description','reward','enabled','channelId','channelUrl'])if(req.body[k]!==undefined)t[k]=req.body[k];saveDb();res.json({task:t})});
app.get('*',(_,res)=>res.sendFile(path.join(__dirname,'public','index.html')));
app.use((err, req, res, next) => {
  console.error('REQUEST_FAILED', req.method, req.originalUrl, err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера. Проверьте Render Logs.' });
});
app.listen(PORT,()=>console.log(`Elite Force Roulette listening on ${PORT} (${DEMO_MODE?'DEMO / in-memory':'normal mode'})`));
