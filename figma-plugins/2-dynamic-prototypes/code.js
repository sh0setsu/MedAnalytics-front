// Динамические прототипы: 3 экрана × 3 устройства (смартфон, планшет, компьютер) = 9 экранов
// Экраны: 1 Авторизация · 2 АРМ Врача · 3 Справочник (администратор). Переходы настраиваются автоматически.
const C={pri:'#2563EB',tx:'#111827',mu:'#6B7280',bd:'#E5E7EB',bd2:'#D1D5DB',zb:'#F9FAFB',hd:'#F3F4F6',bg:'#EEF2F7',sf:'#FFFFFF',red:'#DC2626',grn:'#16A34A',sel:'#DBEAFE',tot:'#E5E7EB',doc:'#E6F0FA',nur:'#FFF3CD',adm:'#E6FFE6',ba:'#DBEAFE',fa:'#1D4ED8',bb:'#EDE9FE',fb:'#6D28D9'};
const DOC=[['ЭХО КГ',6.6,4],['ЭХО КГ (ОИТР)',6.9,1],['ЭХО КГ совм. осмотр',6.6,1],['ЭКГ с пробами, ФН',1.2,0],['ВЭМ, тредмил',4.8,0],['ЭЭГ (фс+0.5; гв+0.6)',5.1,0],['УЗИ БЦА',4.8,0],['УЗИ вен н/к (ОИТР)',6.25,0]];
const CAT=[[1,'ЭКГ с пробами, ФН',0,1.2],[2,'ВЭМ, тредмил',0,4.8],[3,'ЭЭГ (фс+0.5; гв+0.6)',1,5.1],[4,'ЭХО КГ',0,6.6],[5,'ЭХО КГ (ОИТР)',0,6.9],[6,'ЭХО КГ совм. осмотр',0,6.6],[7,'УЗИ БЦА',0,4.8],[8,'УЗИ вен н/к (ОИТР)',0,6.25]];
const CATS=['Функциональная диагностика','Нейрофизиология'];
const fmt=n=>String(Math.round(n*100)/100).replace('.',',');
const hex=h=>{const n=parseInt(h.slice(1),16);return{r:(n>>16&255)/255,g:(n>>8&255)/255,b:(n&255)/255}};
const paint=h=>[{type:'SOLID',color:hex(h)}];

function box(p,x,y,w,h,o={}){const n=figma.createFrame();p.appendChild(n);n.x=x;n.y=y;n.resize(w,h);n.fills=o.f?paint(o.f):[];n.clipsContent=!!o.clip;
 if(o.r!=null)n.cornerRadius=o.r;if(o.s){n.strokes=paint(o.s);n.strokeWeight=o.sw||1;n.strokeAlign='INSIDE'}if(o.name)n.name=o.name;return n}
function txt(p,s,x,y,o={}){const n=figma.createText();p.appendChild(n);n.fontName={family:'Inter',style:o.st||'Regular'};n.fontSize=o.fs||14;n.characters=s;n.fills=paint(o.c||C.tx);
 if(o.w){n.resize(o.w,n.height);n.textAutoResize='HEIGHT'}if(o.al)n.textAlignHorizontal=o.al;n.x=x;n.y=y;return n}
function ctr(p,s,x,y,w,h,o={}){const t=txt(p,s,x,y,{...o,w:w,al:'CENTER'});t.y=y+(h-t.height)/2;return t}
function dot(p,x,y,d,c){const e=figma.createEllipse();p.appendChild(e);e.resize(d,d);e.x=x;e.y=y;e.fills=paint(c);return e}
function button(p,label,x,y,w,h,v){const st={pri:{f:C.pri,c:'#FFFFFF'},sec:{f:C.sf,c:C.tx,s:C.bd2},dng:{f:C.sf,c:C.red,s:C.red}}[v||'pri'];
 const b=box(p,x,y,w,h,{f:st.f,s:st.s,r:8,name:'Кнопка: '+label});ctr(b,label,0,0,w,h,{st:'Medium',c:st.c});return b}
function field(p,x,y,w,h,s,o={}){const b=box(p,x,y,w,h,{f:C.sf,s:C.bd2,r:8,name:o.name||'Поле'});txt(b,s,12,(h-17)/2,{c:o.c||C.tx,w:w-(o.sel?40:24)});if(o.sel)txt(b,'▾',w-26,(h-17)/2,{c:C.mu});return b}
function badge(p,x,y,c){const l=CATS[c],w=l.length*6.8+22,b=box(p,x,y,w,22,{f:c?C.bb:C.ba,r:11,name:'Бейдж'});ctr(b,l,0,0,w,22,{fs:12,st:'Medium',c:c?C.fb:C.fa});return b}
function screen(W,H,bg){const f=figma.createFrame();figma.currentPage.appendChild(f);f.resize(W,H);f.fills=paint(bg);f.clipsContent=true;return f}
function header(p,W,role,t,who,ph){const h=ph?56:64,b=box(p,0,0,W,h,{f:C[role],name:'Шапка'});box(b,0,h-1,W,1,{f:C.bd2});
 txt(b,t,ph?16:24,(h-21)/2,{fs:ph?16:17,st:'Semi Bold',w:ph?W-110:W-300});
 const bw=ph?68:80;if(!ph)txt(b,who,W-24-bw-12-220,(h-17)/2,{st:'Medium',w:220,al:'RIGHT'});
 return button(b,'Выход',W-(ph?16:24)-bw,(h-36)/2,bw,36,'sec')}
function tabs(p,W,y,items,a,ph){const b=box(p,0,y,W,44,{f:C.sf,name:'Вкладки'});box(b,0,43,W,1,{f:C.bd});let x=ph?8:24;
 items.forEach((s,i)=>{const w=s.length*8+28;txt(b,s,x+14,12,{st:'Medium',c:i==a?C.pri:C.mu});if(i==a)box(b,x,42,w,2,{f:C.pri});x+=w+4})}

function login(W,H,k){const ph=k=='phone',f=screen(W,H,C.bg),cw=Math.min(420,W-32),ch=312,cx=(W-cw)/2,cy=(H-ch)/2,iw=cw-64;
 const c=box(f,cx,cy,cw,ch,{f:C.sf,r:12,name:'Карточка входа'});
 c.effects=[{type:'DROP_SHADOW',color:{r:0,g:0,b:0,a:.1},offset:{x:0,y:2},radius:12,visible:true,blendMode:'NORMAL'}];
 txt(c,'Авторизация в медицинском комплексе',32,32,{fs:20,st:'Semi Bold',w:iw});
 txt(c,'Выберите вашу роль в системе:',32,104,{c:C.mu,w:iw});
 field(c,32,132,iw,40,'Врач (ФД и Нейрофизиология)',{sel:1,name:'Выбор роли'});
 const b=button(c,'Войти в систему',32,188,iw,40,'pri');
 const a=box(c,32,244,iw,36,{name:'Ссылка: Вход для администратора'});ctr(a,'Вход для администратора',0,0,iw,36,{st:'Medium',c:C.pri});
 return{f:f,login:b,admin:a}}

function doctor(W,H,k){const ph=k=='phone',f=screen(W,H,C.zb);
 const lo=header(f,W,'doc',ph?'АРМ Врача':'АРМ Врача — журнал исследований и У.Е.','Врач: Хотько Н.Г.',ph);
 const hh=ph?56:64;tabs(f,W,hh,['Журнал','Итоги месяца'],0,ph);
 const x0=ph?16:Math.max(24,(W-1100)/2),cw=W-2*x0,cy=hh+44+(ph?16:24);
 field(f,x0,cy,ph?160:180,40,'Декабрь',{sel:1,name:'Выбор месяца'});
 if(!ph)txt(f,'Нажмите на день, чтобы внести данные',x0+196,cy+11,{fs:13,c:C.mu});
 const n=Math.floor((cw+8)/80);
 for(let i=0;i<n;i++){const d=i+1,on=d==4,has=d==1||d==3||d==4,c=box(f,x0+i*80,cy+56,72,34,{f:on?C.pri:C.sf,s:on||has?C.pri:C.bd2,r:17,name:'День '+d});ctr(c,'День '+d,0,0,72,34,{fs:13,st:'Medium',c:on?'#FFFFFF':C.tx})}
 const ty=cy+56+34+16;
 if(!ph){const th=40+DOC.length*44+44,t=box(f,x0,ty,cw,th,{f:C.sf,s:C.bd,r:8,clip:true,name:'Таблица журнала'}),qx=cw*.68;
  box(t,0,0,cw,40,{f:C.hd});[['Исследование',16],['Ставка',cw*.5],['Кол-во (№)',qx]].forEach(a=>txt(t,a[0],a[1],11,{fs:13,st:'Semi Bold'}));txt(t,'У.Е.',cw-116,11,{fs:13,st:'Semi Bold',w:100,al:'RIGHT'});
  DOC.forEach((r,i)=>{const y=40+i*44;box(t,0,y,cw,44,{f:i%2?C.zb:C.sf});box(t,0,y+43,cw,1,{f:C.bd});
   txt(t,r[0],16,y+13,{st:'Semi Bold'});txt(t,fmt(r[1])+' у.е.',cw*.5,y+13);
   const q=box(t,qx,y+6,84,32,{f:C.sf,s:C.pri,r:8,name:'Поле: кол-во'});txt(q,String(r[2]),0,7,{w:72,al:'RIGHT'});
   txt(t,fmt(r[1]*r[2]),cw-116,y+13,{w:100,al:'RIGHT'})});
  const y=40+DOC.length*44;box(t,0,y,cw,44,{f:C.tot});txt(t,'Итого за день 4',16,y+13,{st:'Semi Bold'});txt(t,'6',qx+12,y+13,{st:'Semi Bold'});txt(t,'39,9',cw-116,y+13,{st:'Semi Bold',w:100,al:'RIGHT'})}
 else{DOC.slice(0,4).forEach((r,i)=>{const y=ty+i*120,c=box(f,x0,y,cw,112,{f:C.sf,s:C.bd,r:8,name:'Карточка: '+r[0]});
   txt(c,r[0],12,10,{st:'Semi Bold',w:cw-24});
   [['Ставка',36],['Кол-во (№)',62],['У.Е.',88]].forEach(a=>txt(c,a[0],12,a[1]+(a[0]=='Кол-во (№)'?5:0),{fs:12,c:C.mu}));
   txt(c,fmt(r[1])+' у.е.',cw-112,36,{w:100,al:'RIGHT'});
   const q=box(c,cw-12-72,58,72,28,{f:C.sf,s:C.pri,r:8});txt(q,String(r[2]),0,5,{w:60,al:'RIGHT'});
   txt(c,fmt(r[1]*r[2]),cw-112,88,{w:100,al:'RIGHT'})});
  const t=box(f,x0,ty+480,cw,48,{f:C.tot,r:8,name:'Итого за день'});txt(t,'Итого за день 4: 6 · 39,9 У.Е.',12,14,{st:'Semi Bold'})}
 const fy=H-64;box(f,0,fy,W,64,{f:C.sf,name:'Нижняя панель'});box(f,0,fy,W,1,{f:C.bd});
 dot(f,ph?16:24,fy+28,8,C.grn);txt(f,'Все изменения сохранены',ph?32:40,fy+(ph?24:23),{fs:ph?12:14,c:C.mu});
 const bw=ph?W-190-16:240;button(f,ph?'Сохранить журнал':'Сохранить дневной журнал',ph?190:W-24-bw,fy+12,bw,40,'pri');
 return{f:f,logout:lo}}

function admin(W,H,k){const ph=k=='phone',f=screen(W,H,C.zb);
 const lo=header(f,W,'adm','Справочник услуг: нормативы У.Е.','Администратор',ph);
 const hh=ph?56:64;tabs(f,W,hh,['Справочник','Сотрудники','Журнал действий'],0,ph);
 const x0=ph?16:Math.max(24,(W-1100)/2),cw=W-2*x0,cy=hh+44+(ph?16:24);
 if(!ph){field(f,x0,cy,220,40,'Поиск по названию',{c:C.mu,name:'Поиск'});field(f,x0+232,cy,220,40,'Все категории',{sel:1,name:'Фильтр категории'});
  button(f,'Добавить исследование',x0+cw-420,cy,196,40,'pri');button(f,'Изменить',x0+cw-212,cy,100,40,'sec');button(f,'Удалить',x0+cw-100,cy,100,40,'dng');
  const ty=cy+56,t=box(f,x0,ty,cw,40+CAT.length*44,{f:C.sf,s:C.bd,r:8,clip:true,name:'Таблица справочника'});
  box(t,0,0,cw,40,{f:C.hd});[['ID',16],['Наименование исследования',76],['Категория',cw*.5]].forEach(a=>txt(t,a[0],a[1],11,{fs:13,st:'Semi Bold'}));txt(t,'Коэффициент У.Е.',cw-196,11,{fs:13,st:'Semi Bold',w:180,al:'RIGHT'});
  CAT.forEach((r,i)=>{const y=40+i*44;box(t,0,y,cw,44,{f:i==3?C.sel:i%2?C.zb:C.sf});box(t,0,y+43,cw,1,{f:C.bd});
   txt(t,String(r[0]),16,y+13);txt(t,r[1],76,y+13,{st:'Semi Bold'});badge(t,cw*.5,y+11,r[2]);txt(t,fmt(r[3]),cw-196,y+13,{w:180,al:'RIGHT'})})}
 else{field(f,x0,cy,cw,40,'Поиск по названию',{c:C.mu,name:'Поиск'});field(f,x0,cy+48,cw,40,'Все категории',{sel:1,name:'Фильтр категории'});
  button(f,'Добавить исследование',x0,cy+96,cw,40,'pri');const hw=(cw-8)/2;button(f,'Изменить',x0,cy+144,hw,40,'sec');button(f,'Удалить',x0+hw+8,cy+144,hw,40,'dng');
  CAT.slice(0,5).forEach((r,i)=>{const c=box(f,x0,cy+200+i*96,cw,88,{f:i==3?C.sel:C.sf,s:C.bd,r:8,name:'Карточка: '+r[1]});
   txt(c,r[1],12,10,{st:'Semi Bold',w:cw-60});txt(c,'ID '+r[0],cw-52,11,{fs:12,c:C.mu,w:40,al:'RIGHT'});badge(c,12,38,r[2]);
   txt(c,'Коэффициент У.Е.',12,64,{fs:12,c:C.mu});txt(c,fmt(r[3]),cw-112,64,{st:'Semi Bold',w:100,al:'RIGHT'})})}
 return{f:f,logout:lo}}

async function link(n,dest){const r=[{trigger:{type:'ON_CLICK'},actions:[{type:'NODE',destinationId:dest.id,navigation:'NAVIGATE',transition:{type:'DISSOLVE',easing:{type:'EASE_OUT'},duration:0.25},preserveScrollPosition:false}]}];
 if(n.setReactionsAsync)await n.setReactionsAsync(r);else n.reactions=r}

(async()=>{
 await Promise.all(['Regular','Medium','Semi Bold'].map(s=>figma.loadFontAsync({family:'Inter',style:s})));
 const devs=[['Смартфон',390,844,'phone'],['Планшет',1024,768,'tablet'],['Компьютер',1440,900,'desktop']],all=[],starts=[];let y=100;
 for(const d of devs){const W=d[1],H=d[2],k=d[3],L=login(W,H,k),D=doctor(W,H,k),A=admin(W,H,k);
  [[L.f,'1 Авторизация'],[D.f,'2 АРМ Врача'],[A.f,'3 Справочник (админ)']].forEach((s,i)=>{const f=s[0];f.name=d[0]+' / '+s[1];f.x=i*(W+100);f.y=y;all.push(f);
   const t=figma.createText();figma.currentPage.appendChild(t);t.fontName={family:'Inter',style:'Semi Bold'};t.fontSize=16;t.characters=f.name+'  ('+W+'×'+H+')';t.x=f.x;t.y=y-30});
  await link(L.login,D.f);await link(L.admin,A.f);await link(D.logout,L.f);await link(A.logout,L.f);
  starts.push({nodeId:L.f.id,name:d[0]+': вход'});y+=H+160}
 try{if(figma.currentPage.setFlowStartingPointsAsync)await figma.currentPage.setFlowStartingPointsAsync(starts);else figma.currentPage.flowStartingPoints=starts}catch(e){}
 figma.viewport.scrollAndZoomIntoView(all);
 figma.closePlugin('Готово: 9 экранов с переходами. Нажмите ▶ (Present) для просмотра.');
})();
