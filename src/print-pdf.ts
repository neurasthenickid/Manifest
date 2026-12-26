/** Export the preview bitmaps locally, without system fonts or an external service. */
export function printPdf(pages:HTMLCanvasElement[]):ArrayBuffer {
 const encoder=new TextEncoder(),blocks:Uint8Array[]=[],offsets=[0];
 let size=0;
 function add(value:string|Uint8Array){
  const block=typeof value==='string'?encoder.encode(value):value;
  blocks.push(block);size+=block.length;
 }
 function obj(id:number,body:string,stream?:Uint8Array){
  offsets[id]=size;add(id+' 0 obj\n<< '+body);
  if(stream){add(' /Length '+stream.length+' >>\nstream\n');add(stream);add('\nendstream');}
  else add(' >>');
  add('\nendobj\n');
 }
 add('%PDF-1.4\n%\u00ff\u00ff\u00ff\u00ff\n');
 obj(1,'/Type /Catalog /Pages 2 0 R');
 obj(2,'/Type /Pages /Count '+pages.length+' /Kids ['+pages.map((_,i)=>(3+i*3)+' 0 R').join(' ')+']');
 pages.forEach((canvas,i)=>{
  const id=3+i*3;
  obj(id,'/Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im '+(id+1)+' 0 R >> >> /Contents '+(id+2)+' 0 R');
  const data=canvas.toDataURL('image/jpeg',.95);
  if(!data.startsWith('data:image/jpeg;base64,'))throw new Error('JPEG');
  const bytes=Uint8Array.from(atob(data.slice(data.indexOf(',')+1)),v=>v.charCodeAt(0));
  obj(id+1,'/Type /XObject /Subtype /Image /Width '+canvas.width+' /Height '+canvas.height+' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode',bytes);
  obj(id+2,'',encoder.encode('q 595.28 0 0 841.89 0 0 cm /Im Do Q'));
 });
 const xref=size;
 add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
 for(const offset of offsets.slice(1))add(String(offset).padStart(10,'0')+' 00000 n \n');
 add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
 const out=new Uint8Array(size);
 let at=0;for(const b of blocks){out.set(b,at);at+=b.length;}
 return out.buffer;
}
