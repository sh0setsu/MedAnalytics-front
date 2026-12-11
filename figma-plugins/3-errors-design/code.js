// Отчёт 3/3. Сообщения об ошибках пользователя — экраны для смартфона, планшета и компьютера.
// 1 Вход: ошибки у полей · 2 Вход: неверный пароль · 3 Журнал: неверное количество · 4 Форма справочника: ошибки сервера
// 5 Страница «Нет связи с сервером» · 6 Страница «Недостаточно прав (403)».
const C={pri:'#2563EB',tx:'#111827',mu:'#6B7280',bd:'#E5E7EB',bd2:'#D1D5DB',zb:'#F9FAFB',hd:'#F3F4F6',bg:'#EEF2F7',sf:'#FFFFFF',red:'#DC2626',grn:'#16A34A',doc:'#E6F0FA',adm:'#E6FFE6',errb:'#FEE2E2',errf:'#991B1B',tot:'#E5E7EB'};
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
function screen(W,H,bg){const f=figma.createFrame();figma.currentPage.appendChild(f);f.resize(W,H);f.fills=paint(bg);f.clipsContent=true;return f}
const mark=(p,x,y,d,s)=>{dot(p,x,y,d,C.red);ctr(p,s||'!',x,y,d,d,{fs:d-6,st:'Semi Bold',c:'#FFFFFF'})};
// поле с подписью; err — текст ошибки (красная рамка, ореол, иконка «!» + сообщение)
function fld(p,x,y,w,label,val,err,o={}){txt(p,label,x,y,{fs:13,st:'Medium'});
 if(err)box(p,x-3,y+19,w+6,46,{f:C.errb,r:11});
 const b=box(p,x,y+22,w,40,{f:C.sf,s:err?C.red:C.bd2,r:8,name:'Поле: '+label});if(val)txt(b,o.mask?'•'.repeat(val.length):val,12,11,{c:o.mu?C.mu:C.tx});
 if(err){mark(p,x,y+70,14,'!');txt(p,err,x+20,y+69,{fs:12,c:C.red,w:w-20});return 92}return 70}
function alert(p,x,y,w,t){const a=box(p,x,y,w,44,{f:C.errb,s:C.red,r:8,name:'Сообщение об ошибке'});mark(a,10,13,18);txt(a,t,38,13,{fs:13,c:C.errf,w:w-50});return 44}
function header(p,W,role,t,who,ph){const h=ph?56:64,b=box(p,0,0,W,h,{f:C[role],name:'Шапка'});box(b,0,h-1,W,1,{f:C.bd2});
 txt(b,t,ph?16:24,(h-21)/2,{fs:ph?16:17,st:'Semi Bold',w:ph?W-110:W-300});const bw=ph?68:80;
 if(!ph)txt(b,who,W-24-bw-12-220,(h-17)/2,{st:'Medium',w:220,al:'RIGHT'});button(b,'Выход',W-(ph?16:24)-bw,(h-36)/2,bw,36,'sec')}
function tabs(p,W,y,items,a,ph){const b=box(p,0,y,W,44,{f:C.sf});box(b,0,43,W,1,{f:C.bd});let x=ph?8:24;
 items.forEach((s,i)=>{const w=s.length*8+28;txt(b,s,x+14,12,{st:'Medium',c:i==a?C.pri:C.mu});if(i==a)box(b,x,42,w,2,{f:C.pri});x+=w+4})}

function loginCard(f,W,H,ph,build){const cw=Math.min(420,W-32),iw=cw-64,hgt=build.h,c=box(f,(W-cw)/2,Math.max(16,(H-hgt)/2),cw,hgt,{f:C.sf,r:12,name:'Карточка входа'});
 c.effects=[{type:'DROP_SHADOW',color:{r:0,g:0,b:0,a:.1},offset:{x:0,y:2},radius:12,visible:true,blendMode:'NORMAL'}];
 txt(c,'Авторизация в медицинском комплексе',32,32,{fs:20,st:'Semi Bold',w:iw});txt(c,'Введите рабочий email и пароль.',32,104,{c:C.mu,w:iw});
 let y=136;if(build.alert)y+=alert(c,32,y,iw,build.alert)+16;
 y+=fld(c,32,y,iw,'Email',build.email,build.eErr,{mu:0})+14;y+=fld(c,32,y,iw,'Пароль',build.pass,build.pErr,{mask:1})+14;
 button(c,'Войти в систему',32,y,iw,40,'pri')}
function login1(W,H,k){const f=screen(W,H,C.bg);loginCard(f,W,H,k=='phone',{h:430,email:'',pass:'',eErr:'Введите email',pErr:'Введите пароль'});return f}
function login2(W,H,k){const f=screen(W,H,C.bg);loginCard(f,W,H,k=='phone',{h:470,alert:'Неверный email или пароль.',email:'doctor@example.org',pass:'wrongpass1',pErr:'Проверьте пароль, раскладку клавиатуры и Caps Lock'});return f}

function journal(W,H,k){const ph=k=='phone',f=screen(W,H,C.zb),hh=ph?56:64;header(f,W,'doc',ph?'АРМ Врача':'АРМ Врача — журнал исследований и У.Е.','Врач: Хотько Н.Г.',ph);tabs(f,W,hh,['Журнал','Итоги месяца','Чат'],0,ph);
 const x0=ph?16:Math.max(24,(W-1100)/2),cw=W-2*x0,y0=hh+44+(ph?16:24);
 const rows=[['ЭХО КГ','6,6',''],['ЭХО КГ (ОИТР)','6,9','1'],['ЭКГ с пробами, ФН','1,2','0']];
 if(!ph){const t=box(f,x0,y0,cw,40+rows.length*50,{f:C.sf,s:C.bd,r:8,clip:true});box(t,0,0,cw,40,{f:C.hd});[['Исследование',16],['Ставка',cw*.45],['Кол-во (№)',cw*.62]].forEach(a=>txt(t,a[0],a[1],11,{fs:13,st:'Semi Bold'}));
  rows.forEach((r,i)=>{const y=40+i*50;box(t,0,y+49,cw,1,{f:C.bd});txt(t,r[0],16,y+15,{st:'Semi Bold'});txt(t,r[1]+' у.е.',cw*.45,y+15);
   const bad=i==0;if(bad)box(t,cw*.62-3,y+5,90,40,{f:C.errb,r:11});const q=box(t,cw*.62,y+8,84,34,{f:C.sf,s:bad?C.red:C.pri,r:8});txt(q,bad?'-3':r[2],0,8,{w:72,al:'RIGHT'});txt(t,bad?'0':'6,9',cw-116,y+15,{w:100,al:'RIGHT'})});}
 else rows.forEach((r,i)=>{const y=y0+i*128,c=box(f,x0,y,cw,120,{f:C.sf,s:C.bd,r:8});txt(c,r[0],12,10,{st:'Semi Bold'});txt(c,'Ставка',12,38,{fs:12,c:C.mu});txt(c,r[1]+' у.е.',cw-112,36,{w:100,al:'RIGHT'});
  txt(c,'Кол-во (№)',12,70,{fs:12,c:C.mu});const bad=i==0;if(bad)box(c,cw-12-75,60,78,36,{f:C.errb,r:10});const q=box(c,cw-12-72,62,72,30,{f:C.sf,s:bad?C.red:C.pri,r:8});txt(q,bad?'-3':r[2],0,6,{w:60,al:'RIGHT'});if(bad){mark(c,12,98,14);txt(c,'Только целое число от 0 до 100 000',32,98,{fs:12,c:C.red})}});
 const fy=H-(ph?96:64);box(f,0,fy,W,H-fy,{f:C.sf});box(f,0,fy,W,1,{f:C.bd});dot(f,ph?16:24,fy+(ph?16:28),8,'#F59E0B');
 txt(f,'Количество — целое число от 0 до 100 000. Исправьте выделенные поля.',ph?32:40,fy+(ph?10:21),{fs:ph?12:14,c:C.red,w:ph?W-48:W-340});
 const sv=button(f,'Сохранить дневной журнал',ph?16:W-24-240,fy+(ph?44:12),ph?W-32:240,40,'pri');sv.opacity=.45;return f}

function formErr(W,H,k){const ph=k=='phone',f=screen(W,H,'#8C95A3');const w=Math.min(480,W),h=ph?560:540,m=box(f,(W-w)/2,ph?H-h:(H-h)/2,w,h,{f:C.sf,r:ph?16:12,name:'Окно: Новая услуга'}),iw=w-48;
 txt(m,'Новая услуга',24,24,{fs:20,st:'Semi Bold'});let y=64;y+=alert(m,24,y,iw,'Код услуги уже существует')+14;
 y+=fld(m,24,y,iw,'Код','ECHO','',{})+10;y+=fld(m,24,y,iw,'Название','','не должно быть пустым')+10;y+=fld(m,24,y,iw,'Коэффициент У.Е.','0','должно быть не меньше 0.01')+10;
 button(m,'Отмена',24,h-64,(iw-8)/2,40,'sec');button(m,'Добавить',24+(iw+8)/2,h-64,(iw-8)/2,40,'pri');return f}

function errPage(code,title,text,primary){return(W,H,k)=>{const ph=k=='phone',f=screen(W,H,C.zb),hh=ph?56:64;header(f,W,'doc',ph?'АРМ Врача':'АРМ Врача — журнал исследований и У.Е.','Врач: Хотько Н.Г.',ph);tabs(f,W,hh,['Журнал','Итоги месяца','Чат'],0,ph);
 const cy=(H+hh+44)/2-130,w=Math.min(420,W-32),x=(W-w)/2;ctr(f,code,x,cy,w,56,{fs:48,st:'Semi Bold',c:C.red});
 ctr(f,title,x,cy+72,w,28,{fs:20,st:'Semi Bold'});ctr(f,text,x+8,cy+110,w-16,64,{fs:14,c:C.mu});
 button(f,primary,W/2-(ph?140:130),cy+190,128,40,'pri');button(f,'На главную',W/2+(ph?-4:6),cy+190,128,40,'sec');return f}}

const SCREENS=[['1 Вход: ошибки у полей',login1],['2 Вход: неверный пароль',login2],['3 Журнал: неверное количество',journal],['4 Форма: ошибки сервера по полям',formErr],
 ['5 Ошибка: нет связи с сервером',errPage('!','Нет связи с сервером','Проверьте подключение к сети и адрес сервера. Введённые данные не потеряны — повторите попытку.','Повторить')],
 ['6 Ошибка 403: недостаточно прав',errPage('403','Недостаточно прав','У вашей роли нет доступа к этому разделу. Обратитесь к администратору.','Повторить')]];
(async()=>{
 await Promise.all(['Regular','Medium','Semi Bold'].map(s=>figma.loadFontAsync({family:'Inter',style:s})));
 const devs=[['Смартфон',390,844,'phone'],['Планшет',1024,768,'tablet'],['Компьютер',1440,900,'desktop']],all=[];let y=100;
 for(const d of devs){SCREENS.forEach((s,i)=>{const f=s[1](d[1],d[2],d[3]);f.name=d[0]+' / '+s[0];f.x=i*(d[1]+80);f.y=y;all.push(f);
   const t=figma.createText();figma.currentPage.appendChild(t);t.fontName={family:'Inter',style:'Semi Bold'};t.fontSize=16;t.characters=f.name;t.x=f.x;t.y=y-30});y+=d[2]+160}
 figma.viewport.scrollAndZoomIntoView(all.slice(0,6));
 figma.closePlugin('Готово: '+all.length+' экранов с сообщениями об ошибках.');
})();
