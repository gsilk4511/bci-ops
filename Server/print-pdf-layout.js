import PDFDocument from 'pdfkit';

export const printMoney=new Intl.NumberFormat('en-US',{style:'currency',currency:'USD'});
const ink='#182522',green='#315c46',muted='#53645b',ruleColor='#dce4dd',missing='—';
const clean=value=>String(value??'').replace(/\r\n?/g,'\n').replace(/[\x00-\x09\x0b-\x1f\x7f]/g,' ');
export function printPdf(title){
 const doc=new PDFDocument({size:'LETTER',margin:40,bufferPages:true,
  info:{Title:title,Author:'BCI ELITE',CreationDate:new Date(0),ModDate:new Date(0)}});
 const done=new Promise((resolve,reject)=>{
  const chunks=[];doc.on('data',chunk=>chunks.push(chunk));
  doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);
 });
 const left=40,width=532,bottom=744;
 const style=({bold=false,color=ink,size=9}={})=>doc.font(bold?'Helvetica-Bold':'Helvetica').fontSize(size).fillColor(color);
 const measure=(value,w,opt={})=>style(opt).heightOfString(clean(value),{width:w,lineGap:2});
 const at=(value,x,y,w,opt={})=>style(opt).text(clean(value),x,y,{width:w,lineGap:2,align:opt.align||'left'});
 const write=(value,opt={})=>at(value,left,doc.y,width,opt);
 const gap=(n=8)=>{doc.y+=n;};
 const room=n=>{if(doc.y+n>bottom&&doc.y>left+1)doc.addPage();};
 const rule=(y,color=ruleColor,h=.65)=>doc.moveTo(left,y).lineTo(left+width,y).lineWidth(h).strokeColor(color).stroke();
 const heading=(value,firstBlock=13)=>{room(31+firstBlock);gap(13);write(value,{bold:true,color:green,size:10});gap(6);};
 function brand(label,subtitle,{logo,specialty=false}={}){
  let offset=left;
  if(logo){try{doc.image(logo,left,40,{fit:[56,56]});offset+=67;}catch{}}
  style({bold:true,size:22}).text('BCI ',offset,50,{lineBreak:false,continued:true}).fillColor('#297f4a').text('ELITE');
  at('BEVINS CABLE INTEGRATIONS LLC',offset,76,330,{size:8,color:muted});
  if(specialty)at('Structured Cabling Specialist',offset,89,330,{size:8,color:muted});
  doc.y=112;
  write(label,{bold:true,size:21});write(subtitle,{bold:true});
  gap(11);rule(doc.y,'#df7a29',4);gap(17);
 }
 function info(label,client,address,detailsLabel,rows){
  const w1=228,start2=left+w1+24,w2=width-w1-24,lw=76;
  const size={size:9},b={size:9,bold:true},h={size:10,bold:true,color:green};
  const y=doc.y;
  at(label,left,y,w1,h);at(detailsLabel,start2,y,w2,h);
  at(client,left,y+17,w1,b);
  const addressY=y+19+measure(client,w1,b);
  if(address)at(address,left,addressY,w1,size);
  let ry=y+17;
  for(const [key,val] of rows){
   at(key,start2,ry,lw,{...size,color:muted});
   at(val||missing,start2+lw,ry,w2-lw,b);
   ry+=Math.max(measure(key,lw,size),measure(val||missing,w2-lw,b))+5;
  }
  doc.y=Math.max(addressY+(address?measure(address,w1,size):0),ry);
 }
 function table(headers,ratios,rows,{empty='No entries to show',rightFrom=headers.length,metaColor=green}={}){
  const widths=ratios.map(p=>p*width);
  const starts=widths.map((_,i)=>left+widths.slice(0,i).reduce((a,b)=>a+b,0));
  function tableHead(){
   const y=doc.y;doc.rect(left,y,width,23).fill('#f0f4f1');
   headers.forEach((v,i)=>at(v,starts[i]+7,y+6,widths[i]-14,{bold:true,size:8,color:green,align:i>=rightFrom?'right':'left'}));
   rule(y+23,'#bacabe');doc.y=y+23;
  }
  room(53);tableHead();
  if(!rows.length){gap(7);write(empty,{color:muted});gap(6);return;}
  for(const {cells,detail,boldCells=[],emphasis=false} of rows){
   const wrapped=cells.map(x=>x==null||x===''?missing:x);
   const opt=i=>({color:metaColor,bold:emphasis||boldCells.includes(i),align:i>=rightFrom?'right':'left'});
   const metadataH=Math.max(11,...wrapped.map((v,i)=>measure(v,widths[i]-14,opt(i))));
   const notes=(detail||[]).filter(line=>line.text);
   const detailH=notes.reduce((n,line)=>n+measure(line.text,width-14,line),0);
   if(doc.y+metadataH+detailH+15>bottom&&doc.y>left+25){doc.addPage();tableHead();}
   const y=doc.y+6;
   wrapped.forEach((v,i)=>at(v,starts[i]+7,y,widths[i]-14,opt(i)));
   doc.y=y+metadataH+1;
   for(const line of notes)at(line.text,left+7,doc.y,width-14,line);
   gap(6);rule(doc.y);
  }
 }
 function footer(label,description,line){
  room(line?49:34);gap(15);rule(doc.y);gap(7);
  const y=doc.y;
  at(label,left,y,135,{bold:true,color:muted,size:8});
  at(description,left+135,y,width-135,{align:'right',color:muted,size:8});
  if(line){gap(3);write(line,{color:muted,size:8});}
 }
 function finish(){
  const pages=doc.bufferedPageRange();
  for(let i=0;i<pages.count;i++){
   doc.switchToPage(pages.start+i);
   const label='Page '+(i+1)+' of '+pages.count;
   style({size:8,color:muted});
   doc.text(label,left+width-doc.widthOfString(label),761,{lineBreak:false});
  }
  doc.end();return done;
 }
 return {doc,left,width,room,write,at,gap,rule,heading,brand,info,table,footer,finish};
}
