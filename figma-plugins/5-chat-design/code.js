// Отчёт 5/3. Дизайн чата технической поддержки / групповой рассылки — ВСЕ экраны, 3 размера (смартфон, планшет, компьютер).
// Элементы по рекомендациям: поле ввода (многострочное, подсказка), кнопка отправки, пузыри и цвета, аватары и статусы,
// индикатор набора, время, история и поиск, системные сообщения, вложения, быстрые ответы, оценка качества.
// Спринт 5: групповая рассылка. Спринт 6 (помечено на экранах): личные сообщения, офлайн-доставка, файлы.
const C={pri:'#2563EB',tx:'#111827',mu:'#6B7280',bd:'#E5E7EB',bd2:'#D1D5DB',zb:'#F9FAFB',hd:'#F3F4F6',sf:'#FFFFFF',red:'#DC2626',grn:'#16A34A',amb:'#F59E0B',doc:'#E6F0FA',errb:'#FEE2E2',errf:'#991B1B',ba:'#DBEAFE',fa:'#1D4ED8',wb:'#FEF3C7',wf:'#92400E',hl:'#FDE68A'};
const hex=h=>{const n=parseInt(h.slice(1),16);return{r:(n>>16&255)/255,g:(n>>8&255)/255,b:(n&255)/255}};
const paint=h=>[{type:'SOLID',color:hex(h)}];
function box(p,x,y,w,h,o={}){const n=figma.createFrame();p.appendChild(n);n.x=x;n.y=y;n.resize(w,h);n.fills=o.f?paint(o.f):[];n.clipsContent=!!o.clip;
 if(o.r!=null)n.cornerRadius=o.r;if(o.s){n.strokes=paint(o.s);n.strokeWeight=o.sw||1;n.strokeAlign='INSIDE'}if(o.name)n.name=o.name;return n}
function txt(p,s,x,y,o={}){const n=figma.createText();p.appendChild(n);n.fontName={family:'Inter',style:o.st||'Regular'};n.fontSize=o.fs||14;n.characters=s;n.fills=paint(o.c||C.tx);
 if(o.w){n.resize(o.w,n.height);n.textAutoResize='HEIGHT'}if(o.al)n.textAlignHorizontal=o.al;n.x=x;n.y=y;return n}
function ctr(p,s,x,y,w,h,o={}){const t=txt(p,s,x,y,{...o,w:w,al:'CENTER'});t.y=y+(h-t.height)/2;return t}
function dot(p,x,y,d,c){const e=figma.createEllipse();p.appendChild(e);e.resize(d,d);e.x=x;e.y=y;e.fills=paint(c);return e}
function button(p,label,x,y,w,h,v,fs){const st={pri:{f:C.pri,c:'#FFFFFF'},sec:{f:C.sf,c:C.tx,s:C.bd2},dng:{f:C.sf,c:C.red,s:C.red}}[v||'pri'];
 const b=box(p,x,y,w,h,{f:st.f,s:st.s,r:8,name:'Кнопка: '+label});ctr(b,label,0,0,w,h,{fs:fs||14,st:'Medium',c:st.c});return b}
function screen(W,H,bg){const f=figma.createFrame();figma.currentPage.appendChild(f);f.resize(W,H);f.fills=paint(bg);f.clipsContent=true;return f}
function header(p,W,t,who,ph){const h=ph?56:64,b=box(p,0,0,W,h,{f:C.doc,name:'Шапка'});box(b,0,h-1,W,1,{f:C.bd2});
 txt(b,t,ph?16:24,(h-21)/2,{fs:ph?16:17,st:'Semi Bold',w:ph?W-110:W-300});const bw=ph?68:80;
 if(!ph)txt(b,who,W-24-bw-12-220,(h-17)/2,{st:'Medium',w:220,al:'RIGHT'});button(b,'Выход',W-(ph?16:24)-bw,(h-36)/2,bw,36,'sec')}
function tabs(p,W,y,items,a,ph){const b=box(p,0,y,W,44,{f:C.sf,name:'Вкладки'});box(b,0,43,W,1,{f:C.bd});let x=ph?8:24;
 items.forEach((s,i)=>{const w=s.length*8+28;txt(b,s,x+14,12,{st:'Medium',c:i==a?C.pri:C.mu});if(i==a)box(b,x,42,w,2,{f:C.pri});x+=w+4})}
const ini=n=>n.split(' ').map(w=>w[0]).join('').slice(0,2).toUpperCase();
function av(p,x,y,name,d,on){const a=box(p,x,y,d,d,{f:C.ba,r:d/2,name:'Аватар: '+name});ctr(a,ini(name),0,0,d,d,{fs:d>30?12:11,st:'Semi Bold',c:C.fa});
 if(on!=null){const o=dot(p,x+d-10,y+d-10,10,on?C.grn:C.bd2);o.strokes=paint(C.sf);o.strokeWeight=2}return a}

// ---------- данные ----------
const ROLE={doc:'Врач',nur:'Медсестра'};
const U=[['Иванова А.П.','nur',1,'Медсестра'],['Лебедева Е.С.','doc',1,'Врач'],['Орлова М.В.','nur',1,'Медсестра'],['Хотько Н.Г. (вы)','doc',1,'Врач'],['Петров И.А.','doc',0,'Врач'],['Смирнов Д.В.','nur',0,'Медсестра']];
const IN=(n,t,tm,o={})=>({k:'in',n:n,r:ROLE[n=='Орлова М.В.'?'nur':'doc'],t:t,tm:tm,...o}),OUT=(t,tm,o={})=>({k:'out',t:t,tm:tm,...o});
const HIST=[{k:'day',t:'Вчера'},IN('Орлова М.В.','Коллеги, напоминаю: отчёт по отделениям до конца недели.','18:10'),IN('Лебедева Е.С.','Приняла, подготовлю к четвергу.','18:25'),{k:'day',t:'Сегодня'},
 IN('Лебедева Е.С.','Добрый день! На ЭХО КГ завтра свободно окно в 11:00.','09:12'),OUT('Спасибо, записал.','09:14'),IN('Орлова М.В.','Аппарат №2 вернули с профилактики, можно работать.','10:05'),OUT('Отлично, начинаю приём.','10:07')];
const STATES={
 main:{name:'01 Чат — основной экран',msgs:HIST},
 empty:{name:'02 Чат — пустая история',msgs:[]},
 typing:{name:'03 Индикатор набора',msgs:HIST,typing:'Лебедева Е.С.'},
 search:{name:'04 Поиск по истории',search:'аппарат',msgs:[{k:'day',t:'Сегодня'},IN('Лебедева Е.С.','Добрый день! На ЭХО КГ завтра свободно окно в 11:00.','09:12'),IN('Орлова М.В.','Аппарат №2 вернули с профилактики, можно работать.','10:05',{hl:'Аппарат'}),OUT('Аппарат свободен, беру пациента.','10:30',{hl:'Аппарат'})]},
 offline:{name:'05 Системные сообщения / нет связи',conn:'down',banner:1,msgs:HIST.slice(3).concat([{k:'sys',t:'Нет связи с сервером. Переподключаемся…',bad:1},{k:'sys',t:'Связь восстановлена'},{k:'sys',t:'Нет связи с сервером. Переподключаемся…',bad:1}])},
 failed:{name:'06 Ошибка отправки',msgs:HIST.slice(3).concat([{k:'failed',t:'Коллеги, кто свободен на УЗИ БЦА?',tm:'10:31',err:'сервис недоступен'}]),err:''},
 quick:{name:'07 Быстрые ответы',msgs:HIST.slice(3),quick:1},
 attach:{name:'08 Вложения (спринт 6)',msgs:HIST.slice(3).concat([{k:'img',n:'Орлова М.В.',t:'Протокол осмотра',tm:'10:20'},{k:'file',n:'Лебедева Е.С.',t:'protocol-ECHO.pdf · 240 КБ',tm:'10:22'}]),attach:1},
 rating:{name:'09 Оценка качества',msgs:HIST.slice(3),rating:1},
 dialogs:{name:'10 Диалоги (спринт 6)',msgs:HIST.slice(3),side:'dialogs'},
 direct:{name:'11 Личный диалог и офлайн-доставка (спринт 6)',direct:'Лебедева Е.С.',side:'dialogs',msgs:[{k:'day',t:'Сегодня'},{k:'sys',t:'Пока вас не было: 2 новых сообщения'},IN('Лебедева Е.С.','Нужна помощь с протоколом ЭЭГ.','09:40'),IN('Лебедева Е.С.','Зайдите, когда освободитесь.','09:41'),OUT('Хорошо, буду через 10 минут.','10:02')]},
 users:{name:'12 Участники (только смартфон)',msgs:[],phoneOnly:1}
};

// ---------- компоненты чата ----------
function bubble(log,m,w,ph,y){
 const mine=m.k=='out'||m.k=='failed',bad=m.k=='failed',maxW=Math.min(ph?w*.84:w*.7,520);
 const kind=m.k=='img'?'img':m.k=='file'?'file':'txt',tw=Math.min(maxW-24,Math.max(m.k=='img'?220:60,m.t.length*7.7+4)),bw=Math.max(tw+24,mine?0:(m.n?m.n.length*7.2+60:0),m.k=='img'?244:0,m.k=='file'?270:0);
 const b=box(log,0,0,bw,10,{f:bad?C.errb:mine?C.pri:C.hd,r:16,s:bad?C.red:null,name:'Пузырь'});let ty=8;
 if(!mine){txt(b,m.n,12,ty,{fs:12,st:'Semi Bold',c:C.pri});if(m.r)txt(b,'· '+m.r,12+m.n.length*6.6+6,ty,{fs:12,c:C.mu});ty+=18}
 if(m.k=='img'){const im=box(b,12,ty,220,130,{f:C.bd2,r:8});ctr(im,'Изображение',0,0,220,130,{fs:12,c:C.mu});ty+=138}
 if(m.k=='file'){const fl=box(b,12,ty,bw-24,44,{f:C.sf,s:C.bd2,r:8});box(fl,8,8,28,28,{f:C.ba,r:6});txt(fl,'PDF',10,15,{fs:10,st:'Semi Bold',c:C.fa});txt(fl,m.t,44,13,{fs:12,w:bw-80});ty+=52}
 else{if(m.hl){const i=m.t.indexOf(m.hl);box(b,12+i*7.3-1,ty+1,m.hl.length*7.3+2,18,{f:C.hl,r:2})}
  const t=txt(b,m.t,12,ty,{w:tw,c:bad?C.errf:mine?'#FFFFFF':C.tx});ty+=t.height+2}
 txt(b,m.tm+(m.k=='pending'?' · отправляется…':''),bw-12-100,ty,{fs:11,w:100,al:'RIGHT',c:bad?C.errf:mine?'#DBEAFE':C.mu});ty+=16;
 if(bad){txt(b,'Не отправлено: '+m.err,12,ty+2,{fs:12,c:C.errf});button(b,'Повторить',12,ty+22,92,28,'sec',12);button(b,'Удалить',110,ty+22,76,28,'sec',12);ty+=56}
 b.resize(bw,ty+8);b.x=mine?w-bw:40;b.y=y;
 if(!mine)av(log,0,y+b.height-32,m.n,32);return b.height}
function logContent(log,msgs,w,h,ph,o){let y=0;
 msgs.forEach(m=>{
  if(m.k=='day'){const l=m.t.length*7+24,c=box(log,(w-l)/2,y,l,22,{f:C.hd,r:11});ctr(c,m.t,0,0,l,22,{fs:12,c:C.mu});y+=30}
  else if(m.k=='sys'){const t=txt(log,m.t,0,y,{fs:12,w:w,al:'CENTER',c:m.bad?C.red:C.mu});y+=t.height+10}
  else y+=bubble(log,m,w,ph,y)+10});
 if(o.typing){const d=box(log,40,y,64,34,{f:C.hd,r:16,name:'Печатает'});[0,1,2].forEach(i=>dot(d,18+i*12,13,8,C.mu));av(log,0,y+2,o.typing,32);y+=44}
 const dy=h-y-8;log.children.forEach(n=>{n.y+=dy});
 if(!msgs.length){const e=txt(log,'Сообщений пока нет.',0,h/2-30,{w:w,al:'CENTER',st:'Medium',c:C.mu});txt(log,'Напишите первое — его получат все, кто сейчас в сети.',20,h/2-6,{w:w-40,al:'CENTER',fs:13,c:C.mu})}}

function mainPane(card,mx,mw,ch,ph,st){
 let y=0;const S=STATES[st],dm=S.direct;
 const hd=box(card,mx,0,mw,60,{name:'Шапка чата'});box(hd,0,59,mw,1,{f:C.bd});
 if(dm){av(hd,16,10,dm,40,1)}
 txt(hd,dm||'Общий чат',dm?64:16,dm?10:11,{fs:15,st:'Semi Bold',w:mw-260});
 txt(hd,dm?'в сети':ph?'4 в сети':'4 в сети · рассылка всем online',dm?64:16,dm?32:33,{fs:12,c:C.mu,w:mw-260});
 let bx=mw-16;const bt=(l,w)=>{bx-=w;button(hd,l,bx,12,w,36,'sec',13);bx-=8};
 bt('Поиск',72);if(ph)bt('Участники',104);
 if(!ph){const down=S.conn=='down';bx-=8;const cl=down?'Нет связи':'Подключено',lw=cl.length*6.6;txt(hd,cl,bx-lw,22,{fs:12,c:C.mu});dot(hd,bx-lw-14,26,8,down?C.red:C.grn)}
 y=60;
 if(S.search){const sb=box(card,mx,y,mw,52,{f:C.zb,name:'Поиск по истории'});box(sb,0,51,mw,1,{f:C.bd});
  const f=box(sb,16,6,mw-200,40,{f:C.sf,s:C.pri,r:8});txt(f,S.search,12,11);txt(sb,'Найдено: 2',mw-170,17,{fs:13,c:C.mu});button(sb,'Закрыть',mw-84,8,72,36,'sec',13);y+=52}
 if(S.banner){const bn=box(card,mx+16,y+8,mw-32,40,{f:C.wb,s:C.amb,r:8,name:'Баннер: нет связи'});dot(bn,12,11,18,C.amb);ctr(bn,'!',12,11,18,18,{fs:12,st:'Semi Bold',c:'#FFFFFF'});
  txt(bn,'Нет связи с сервером. Сообщения уйдут после восстановления.',40,11,{fs:13,c:C.wf,w:mw-100});y+=56}
 // нижняя часть: сверху вниз считаем от низа
 let by=ch;by-=22;const meta=by;by-=56;const comp=by;let pv=0;
 if(S.attach){by-=92;pv=by}
 by-=S.quick?196:44
 const qy=by;by-=24;const ty=by;
 const log=box(card,mx+16,y,mw-32,Math.max(80,ty-y),{clip:true,name:'История сообщений'});
 logContent(log,S.msgs,mw-32,log.height,ph,{typing:S.typing});
 if(S.typing)txt(card,S.typing+' печатает…',mx+16,ty+4,{fs:12,c:C.mu});
 if(S.quick){const pn=box(card,mx+16,qy,mw-32,188,{f:C.sf,s:C.bd2,r:12,name:'Быстрые ответы'});txt(pn,'Быстрые ответы',16,12,{fs:13,st:'Semi Bold'});
  ['Здравствуйте! Чем могу помочь?','Принято, спасибо','Уточните, пожалуйста, подробности','Проблема решена. Хорошего дня!'].forEach((t,i)=>{box(pn,8,36+i*36,mw-48,34,{f:i==1?C.ba:null,r:8});txt(pn,t,16,44+i*36,{fs:13})})}
 else{let cx=mx+16;['Здравствуйте!','Принято, спасибо','Уточните, пожалуйста','Проблема решена'].forEach(t=>{const w=t.length*7+28;if(cx+w>mx+mw-8)return;const c=box(card,cx,qy+4,w,34,{f:C.sf,s:C.bd2,r:17,name:'Быстрый ответ'});ctr(c,t,0,0,w,34,{fs:13,st:'Medium'});cx+=w+8})}
 if(S.attach){const pr=box(card,mx+16,pv+4,mw-32,84,{f:C.zb,s:C.bd,r:8,name:'Предпросмотр вложений'});
  const t1=box(pr,10,10,64,64,{f:C.bd2,r:8});ctr(t1,'IMG',0,0,64,64,{fs:11,c:C.mu});dot(pr,60,4,18,C.red);ctr(pr,'×',60,4,18,18,{fs:12,c:'#FFFFFF'});
  const t2=box(pr,90,10,170,64,{f:C.sf,s:C.bd2,r:8});box(t2,8,18,28,28,{f:C.ba,r:6});txt(t2,'PDF',10,26,{fs:10,st:'Semi Bold',c:C.fa});txt(t2,'protocol-ECHO.pdf',44,14,{fs:12,w:120});txt(t2,'240 КБ',44,34,{fs:11,c:C.mu});
  txt(pr,'Перетащите файлы сюда или нажмите 📎',280,29,{fs:12,c:C.mu,w:mw-340})}
 const ta=box(card,mx+16,comp+6,mw-16-16-52-8-(S.attach||1?44:0),44,{f:C.sf,s:S.err?C.red:C.bd2,r:8,name:'Поле ввода'});
 txt(ta,'Введите сообщение…',12,13,{c:C.mu});
 const pc=box(card,mx+16+ta.width+8,comp+6,40,44,{f:C.sf,s:C.bd2,r:8,name:'Вложить файл'});ctr(pc,'📎',0,0,40,44,{fs:16});
 const sd=box(card,mx+mw-16-52,comp+6,52,44,{f:C.pri,r:8,name:'Отправить'});ctr(sd,'➤',0,0,52,44,{fs:18,c:'#FFFFFF'});
 txt(card,'Enter — отправить · Shift+Enter — новая строка',mx+16,meta+2,{fs:11,c:C.mu});txt(card,'0/2000',mx+mw-76,meta+2,{fs:11,c:C.mu,w:60,al:'RIGHT'})}

function sidePane(card,sw,ch,mode,full,sel){
 const sd=box(card,0,0,sw,ch,{f:C.zb,name:mode=='users'?'Участники':'Диалоги'});box(sd,sw-1,0,1,ch,{f:C.bd});
 txt(sd,mode=='users'?'Участники':'Диалоги',16,16,{fs:14,st:'Semi Bold'});
 if(full)button(sd,'Закрыть',sw-88,10,72,32,'sec',13);
 if(mode=='users'){U.slice().sort((a,b)=>b[2]-a[2]).forEach((u,i)=>{const y=52+i*56,row=box(sd,8,y,sw-16,52,{});av(row,8,10,u[0],32,u[2]);txt(row,u[0],52,6,{fs:14,st:'Medium',c:u[2]?C.tx:C.mu});txt(row,u[3],52,26,{fs:12,c:C.mu});txt(row,u[2]?'в сети':'не в сети',sw-16-84,18,{fs:12,c:C.mu,w:76,al:'RIGHT'})})}
 else{const f=box(sd,12,48,sw-24,36,{f:C.sf,s:C.bd2,r:8});txt(f,'Поиск по диалогам',10,9,{fs:13,c:C.mu});
  [['Общий чат · рассылка',null,'Лебедева: Аппарат №2 вернули…','10:05',0,1],['Лебедева Е.С.','Лебедева Е.С.','Зайдите, когда освободитесь.','09:41',2,0],['Орлова М.В.','Орлова М.В.','Принято.','Вчера',0,0],['Петров И.А.','Петров И.А.','Спасибо!','Пн',0,0]].forEach((d,i)=>{
   const y=96+i*64,row=box(sd,8,y,sw-16,60,{r:8,f:i==sel?C.ba:null});
   if(d[1])av(row,8,10,d[1],36,i<2);else{const g=box(row,8,10,36,36,{f:C.pri,r:18});ctr(g,'#',0,0,36,36,{fs:16,st:'Semi Bold',c:'#FFFFFF'})}
   txt(row,d[0],54,8,{fs:14,st:'Semi Bold',w:sw-16-54-52});txt(row,d[2],54,30,{fs:12,c:C.mu,w:sw-16-54-12});txt(row,d[3],sw-16-52,9,{fs:11,c:C.mu,w:44,al:'RIGHT'});
   if(d[4]){dot(row,sw-16-30,30,20,C.pri);ctr(row,String(d[4]),sw-16-30,30,20,20,{fs:11,st:'Semi Bold',c:'#FFFFFF'})}})}}

function ratingModal(f,W,H,ph){box(f,0,0,W,H,{f:'#111827'}).opacity=.55;
 const w=Math.min(440,W-32),h=330,m=box(f,(W-w)/2,ph?H-h:(H-h)/2,w,h,{f:C.sf,r:ph?16:12,name:'Оценка качества'});
 txt(m,'Оцените качество поддержки',24,24,{fs:20,st:'Semi Bold',w:w-48});txt(m,'Чат завершён. Ваша оценка поможет улучшить работу.',24,56,{fs:13,c:C.mu,w:w-48});
 for(let i=0;i<5;i++)txt(m,'★',24+i*52,92,{fs:40,c:i<4?C.amb:C.bd2});
 const t=box(m,24,150,w-48,84,{f:C.sf,s:C.bd2,r:8});txt(t,'Комментарий (необязательно)',12,12,{fs:13,c:C.mu});
 button(m,'Пропустить',24,h-64,(w-56)/2,40,'sec');button(m,'Отправить оценку',32+(w-56)/2,h-64,(w-56)/2,40,'pri')}

function chatScreen(W,H,k,st){const ph=k=='phone',S=STATES[st],f=screen(W,H,C.zb),hh=ph?56:64;
 header(f,W,ph?'АРМ Врача':'АРМ Врача — журнал исследований и У.Е.','Врач: Хотько Н.Г.',ph);tabs(f,W,hh,['Журнал','Итоги месяца','Чат'],2,ph);
 const x0=ph?8:Math.max(24,(W-1100)/2),cw=W-2*x0,cy=hh+44+(ph?8:24),ch=H-cy-(ph?8:16);
 const card=box(f,x0,cy,cw,ch,{f:C.sf,s:C.bd,r:12,clip:true,name:'Чат'}),sw=k=='tablet'?240:280;
 const mode=S.side||'users';
 const sel=S.direct?1:0;
 if(ph&&st=='users')sidePane(card,cw,ch,'users',1);
 else if(ph&&st=='dialogs')sidePane(card,cw,ch,'dialogs',1,0);
 else{if(!ph)sidePane(card,sw,ch,mode,0,sel);mainPane(card,ph?0:sw,ph?cw:cw-sw,ch,ph,st)}
 if(S.rating)ratingModal(f,W,H,ph);return f}

(async()=>{
 await Promise.all(['Regular','Medium','Semi Bold'].map(s=>figma.loadFontAsync({family:'Inter',style:s})));
 const devs=[['Смартфон',390,844,'phone'],['Планшет',1024,768,'tablet'],['Компьютер',1440,900,'desktop']],all=[];let y=100;
 const keys=Object.keys(STATES);
 for(const d of devs){const sts=keys.filter(s=>d[3]=='phone'||!STATES[s].phoneOnly);
  sts.forEach((s,i)=>{const f=chatScreen(d[1],d[2],d[3],s);f.name=d[0]+' / '+STATES[s].name;f.x=i*(d[1]+80);f.y=y;all.push(f);
   const t=figma.createText();figma.currentPage.appendChild(t);t.fontName={family:'Inter',style:'Semi Bold'};t.fontSize=16;t.characters=f.name;t.x=f.x;t.y=y-30});
  y+=d[2]+160}
 figma.viewport.scrollAndZoomIntoView(all.slice(0,6));
 figma.closePlugin('Готово: экраны чата ('+all.length+' шт.) для смартфона, планшета и компьютера.');
})();
