import type {PrintDay,PrintSection} from './day-print';
import {currentLocale,displayDate,t} from './i18n';

type Ctx=CanvasRenderingContext2D;
export type Cover='am'|'line'|'off';
const W=595.28,H=841.89,end=776;
const font=(size:number,bold=false)=> (bold?'bold ':'')+size+'px Arial, sans-serif';
const heading=font(14.2,true),small=font(9.4,true),regular=font(11.3,true);
function line(c:Ctx,x:number,y:number,u:number,v:number,width=.55){
 c.lineWidth=width;c.beginPath();c.moveTo(x,y);c.lineTo(u,v);c.stroke();
}
// A filled path keeps the mark monochrome even when the host uses an emoji font.
function star(c:Ctx,x:number,y:number){
 c.save();c.fillStyle='#000';c.beginPath();
 for(let i=0;i<10;i++){
  const angle=i*Math.PI/5,r=i%2?2.45:5.7;
  const u=x+Math.sin(angle)*r,v=y-Math.cos(angle)*r;
  if(i)c.lineTo(u,v);else c.moveTo(u,v);
 }
 c.closePath();c.fill();c.restore();
}
function areaBreak(c:Ctx,x:number,y:number,width:number,ordinal:number,count:number){
 const left=x+18,right=x+width,span=right-left;
 // Equal horizontal steps independent of row heights. Keep both line ends
 // inside the column even if an unusually dense page has over 25 areas.
 const step=count===1?0:Math.min(span/count,(span-12)/(count-1));
 const center=(left+right)/2+(ordinal-(count-1)/2)*step;
 c.save();
 c.strokeStyle='#525252';
 line(c,left,y,center-4.6,y,.45);
 line(c,center+4.6,y,right,y,.45);
 c.strokeStyle='#1f1f1f';
 for(const dx of [-1.6,1.6])line(c,center+dx-1.1,y+2.1,center+dx+1.1,y-2.1,.74);
 c.restore();
}
function circle(c:Ctx,x:number,y:number,r:number){
 c.beginPath();c.arc(x,y,r,0,Math.PI*2);c.stroke();
}
function icon(c:Ctx,type:string,x:number,y:number){
 c.save();c.translate(x+8,y-5);c.lineWidth=1;c.lineCap='round';
 const l=(a:number,b:number,d:number,e:number)=>line(c,a,b,d,e,1.1);
 if(type==='clock'){circle(c,0,0,7);l(0,-4,0,0);l(0,0,3,2);}
 else if(type==='morning'){circle(c,0,0,4);for(let i=0;i<8;i++){c.rotate(Math.PI/4);l(0,6,0,8);}}
 else if(type==='evening'){c.beginPath();c.arc(0,0,7,.2,4.52);c.quadraticCurveTo(-2,2,7,1.4);c.stroke();}
 else if(type==='workout'){l(-8,0,8,0);for(const d of [-1,1]){l(4*d,-6,4*d,6);l(6*d,-4,6*d,4);}}
 else if(type==='habit'){for(const b of [-5,0,5]){l(-2,b,7,b);circle(c,-6,b,.8);}}
 else if(type==='notes'){c.rotate(-Math.PI/4);c.strokeRect(-5,-2,13,4);l(-5,-2,-9,0);l(-9,0,-5,2);l(5,-2,5,2);}
 else {c.strokeRect(-7,-7,14,14);l(-4,0,-1,3);l(-1,3,4,-3);}
 c.restore();
}
export function wrap(text:string,width:number,measure:(s:string)=>number){
 const lines:string[]=[];let current='';
 for(const word of text.trim().split(/\s+/)){
  const next=current?current+' '+word:word;
  if(measure(next)<=width){current=next;continue;}
  if(current)lines.push(current);
  current='';
  for(const char of word){
   if(current&&measure(current+char)>width){lines.push(current);current='';}
   current+=char;
  }
 }
 return [...lines,current];
}
function banner(c:Ctx,day:PrintDay,mode:Cover,img?:HTMLImageElement){
 const wide=mode!=='off';
 c.save();
 if(wide){
  c.beginPath();c.roundRect(36,30,523,115,5);c.clip();
  if(mode==='am'&&img){
   const ratio=Math.max(440/img.naturalWidth,115/img.naturalHeight);
   const w=img.naturalWidth*ratio,h=img.naturalHeight*ratio;
   c.drawImage(img,339-w/2,87.5-h/2,w,h);
   const scale=c.canvas.width/W;
   const pixels=c.getImageData(0,0,c.canvas.width,Math.ceil(146*scale)),d=pixels.data;
   for(let i=0;i<d.length;i+=4){
    const gray=26+.89*(.299*d[i]+.587*d[i+1]+.114*d[i+2]);
    d[i]=d[i+1]=d[i+2]=gray;
   }
   c.putImageData(pixels,0,0);
   const fade=c.createLinearGradient(36,0,310,0);
   fade.addColorStop(0,'#eee');fade.addColorStop(.52,'#eee');fade.addColorStop(1,'rgba(238,238,238,0)');
   c.fillStyle=fade;c.fillRect(36,30,523,115);
  }else{
   c.strokeStyle='#555';circle(c,439,73,23);
   for(let j=0;j<2;j++)for(let x=215;x<560;x+=2){
    const ridge=(a:number)=>105+21*j+13*Math.cos(a/37+j)+6*Math.sin(a/14)+3*Math.cos(a/6);
    line(c,x,ridge(x),x+2,ridge(x+2),1);
   }
   for(const x of [308,321,463,485,498,514,535]){
    const top=70+x%28;line(c,x,top,x,145,1);
    for(let b=5;b<139-top;b+=5)for(const d of [-1,1])line(c,x,top+b,x+d*b*.27,top+b+7);
   }
  }
 }
 c.restore();c.fillStyle='#000';const x=wide?49:36,y=wide?78:45;
 c.font=font(10.6,true);c.fillText(displayDate(day.date,{weekday:'long'}).toLocaleUpperCase(currentLocale()),x,y,161);
 c.font='bold 20px Georgia, serif';
 c.fillText(displayDate(day.date,{day:'numeric',month:'long',year:'numeric'}).replace(/\s\u0433\.$/,''),x,y+28,wide?164:500);
}
type Draw=(ctx:Ctx)=>void;
// Measure first. Only allocate high-resolution bitmaps for the selected layout.
function plan(ctx:Ctx,day:PrintDay,wide:boolean,compact:boolean){
 const pages:Draw[][]=[[]];
 let bottom=0;
 function column(sections:PrintSection[],x:number,width:number,step:number){
  let index=0,y=wide?169:101;
  const pitch=compact?16.8:step;
  function next(){
   if(++index>=12)throw new Error(t('print.error'));
   pages[index]??=[];y=101;
  }
  function text(value:string,a:number,b:number,f:string,align:CanvasTextAlign='left',color='#000'){
   pages[index].push(c=>{c.font=f;c.fillStyle=color;c.textAlign=align;c.fillText(value,a,b);c.textAlign='left';});
  }
  function split(value:string,w:number,f:string){
   ctx.font=f;return wrap(value,w,s=>ctx.measureText(s).width);
  }
  for(const section of sections){
   const {name,subtitle,icon:key}=section;
   const title=split(name,width-24,heading);
   ctx.font=heading;const available=width-30-ctx.measureText(name).width;
   ctx.font=small;const separate=subtitle&&ctx.measureText(subtitle).width>available;
   const sub=subtitle&&separate?split(subtitle,width,small):[];
   // The draw callbacks run after pagination, when the final count is known.
   let dividers={count:0};
   function head(){
    dividers={count:0};
    const at=y;pages[index].push(c=>icon(c,key,x,at));
    for(const s of title){text(s,x+23,y,heading);y+=16;}
    y-=16;
    if(subtitle&&!separate)text(subtitle,x+width,y,small,'right','#111');
    for(const s of sub){y+=12;text(s,x,y,small);}
    const rule=y+7;pages[index].push(c=>line(c,x,rule,x+width,rule));
    y+=compact?23:26;
   }
   const headHeight=26+16*(title.length-1)+12*sub.length;
   if(headHeight>620)throw new Error(t('print.error'));
   // Align area names where possible. In dense mode reclaim space on unmarked rows.
   const alignStars=!compact&&section.rows.some(row=>row.featured);
   let first=true,previousArea:string|undefined;
   for(const row of section.rows){
    const gutter=row.featured||alignStars?15:0;
    const offset=row.time?78:18;
    const dose=key==='workout'?/^(.+?)\s+(\d+\s*[xX×\u0445]\s*\d+(?:\s*(?:s|sec|\u0441))?|\d+\s*(?:min|\u043c\u0438\u043d))$/u.exec(row.title):null;
    const label=dose?.[1]??row.title;
    const detail=dose?.[2]??row.detail;
    const detailFont=small;
    const details=detail?split(detail,width*.26,detailFont):[];
    ctx.font=detailFont;
    const right=details.length?Math.max(...details.map(s=>ctx.measureText(s).width))+8:0;
    const parts=split(label,width-offset-right-gutter,regular);
    const times=row.time?split(row.time,73,font(10.2,true)):[];
    const count=Math.max(parts.length,details.length,times.length);
    const height=(count-1)*13;
    const changed=previousArea!==undefined&&row.areaId!==undefined&&previousArea!==row.areaId;
    previousArea=row.areaId;
    if(first){
     if(y+headHeight+Math.min(height,660-headHeight)>end)next();
     head();first=false;
    }else if(y>end||(y+height>end&&height+headHeight<=660)){next();head();}
    else if(changed){
     const boundary=y-(pitch+8)/2,group=dividers,ordinal=group.count++;
     pages[index].push(c=>areaBreak(c,x,boundary,width,ordinal,group.count));
    }
    for(let i=0;i<count;i++){
     if(y>end){next();head();}
     const b=y;
     if(!i&&row.featured)pages[index].push(c=>star(c,x+width-6,b-4));
     if(!i&&row.checked!==undefined)pages[index].push(c=>{
      c.lineWidth=1;c.beginPath();c.roundRect(x+1,b-9,10,10,1.5);c.stroke();
      if(row.checked){line(c,x+3,b-4,x+5,b-2,1.2);line(c,x+5,b-2,x+10,b-8,1.2);}
     });
     if(times[i])text(times[i],x,y,font(10.2,true));
     if(parts[i])text(parts[i],x+offset,y,regular);
     if(details[i])text(details[i],x+width-gutter,y,detailFont,'right','#111');
     if(i===count-1&&row.time)pages[index].push(c=>line(c,x,b+6,x+width,b+6,.3));
     bottom=Math.max(bottom,y);y+=i===count-1?pitch:13;
    }
   }
   y+=compact?7:10;
  }
 }
 column(day.left,36,271,19.5);column(day.right,333,226,18.3);
 return {pages,bottom};
}
export function renderPrint(day:PrintDay,create:()=>HTMLCanvasElement,mode:Cover,img?:HTMLImageElement){
 const first=create(),ctx=first.getContext('2d')!;
 let wide=mode!=='off',layout=plan(ctx,day,wide,false);
 if(layout.pages.length>1){
  layout=plan(ctx,day,wide,true);
  if(wide&&layout.pages.length>1){
   const plain=plan(ctx,day,false,true);
   if(plain.pages.length<layout.pages.length){layout=plain;wide=false;}
  }
 }
 const {pages,bottom}=layout;
 const noteY=Math.max(bottom+27,wide?169:101);
 const notes=pages.length===1&&noteY+55<=end;
 const canvases=pages.map((commands,i)=>{
  const canvas=i?create():first;
  const scale=pages.length<=2?300/72:2;
  canvas.width=Math.round(W*scale);canvas.height=Math.round(H*scale);
  const c=canvas.getContext('2d')!;c.scale(canvas.width/W,canvas.height/H);
  c.fillStyle='#fff';c.fillRect(0,0,W,H);c.strokeStyle='#000';
  banner(c,day,!i&&wide?mode:'off',img);
  for(const draw of commands)draw(c);
  if(commands.length)line(c,320,!i&&wide?156:87,320,notes?noteY-16:784,.4);
  if(notes){
   icon(c,'notes',36,noteY);c.fillStyle='#000';c.font=heading;c.fillText(t('print.notes'),59,noteY);
   line(c,36,noteY+7,559,noteY+7);
   for(let b=noteY+33;b<=end;b+=22)line(c,36,b,559,b,.4);
  }
  line(c,36,791,559,791);c.fillStyle='#111';c.font=font(8,true);c.fillText('M A N I F E S T',36,805);
  if(pages.length>1)c.fillText(String(i+1)+' / '+pages.length,288,805);
  return canvas;
 });
 return {canvases,notes,wide};
}
