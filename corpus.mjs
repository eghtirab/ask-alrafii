// Verified source overlays; the archive is never silently substituted for a missing correction.
export async function sha256(text){
 if(!globalThis.crypto?.subtle)return null;
 const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
 return Array.from(new Uint8Array(hash),x=>x.toString(16).padStart(2,'0')).join('');
}
export function applyCorrections(data,meta,shards){
 if(meta.version!==2||meta.first_id!==0||meta.last_id!==data.chunks.length-1||meta.reviewed!==data.chunks.length||data.chunks.length!==14399)throw Error('Correction version mismatch');
 const sources=new Map(meta.books.map(b=>[b.source.title,b.source])),seen=new Set();let corrected=0,excluded=0;
 for(const rows of shards)for(const row of rows){
  const {id}=row,c=data.chunks[id],source=sources.get(row.original_book);
  if(!Number.isInteger(id)||id<meta.first_id||id>meta.last_id||seen.has(id)||c?.book!==row.original_book||!source)throw Error('Invalid correction row '+id);
  seen.add(id);
  if(row.excluded){data.chunks[id]={...c,text:'',themes:[],excluded:true};excluded++;continue}
  if(typeof row.text!=='string'||!row.text.trim()||typeof row.chapter!=='string'||row.end-row.start!==[...row.text].length||/[\u202a-\u202e\u2066-\u2069]/.test(row.text)||!sources.has(row.book)||sources.get(row.book).url!==source.url)throw Error('Invalid transcription '+id);
  data.chunks[id]={...c,text:row.text,book:row.book,chapter:row.chapter,themes:[],source:{name:source.publisher,url:source.url,chapter:row.path,start:row.start,end:row.end,alignment:row.alignment}};corrected++;
 }
 if(seen.size!==meta.reviewed||corrected!==meta.corrected||excluded!==meta.excluded||seen.size!==meta.last_id-meta.first_id+1)throw Error('Incomplete correction set');
 return {corrected,excluded,documents:data.chunks.length-excluded};
}
export async function loadCorrections(data,readText){
 const text=await readText('./corrections/index.json'),meta=JSON.parse(text);
 if(!Array.isArray(meta.files)||meta.files.length<9||meta.files.length>40)throw Error('Missing correction shards');
 const shards=await Promise.all(meta.files.map(async f=>{
  if(!/^(ward|wahy[123]|masakin|qamar|ahzan|raya|sahab)-\d{2}\.json$/.test(f.path))throw Error('Invalid correction path');
  const raw=await readText('./corrections/'+f.path),digest=await sha256(raw);
  if(digest&&digest!==f.sha256)throw Error('Correction checksum mismatch');
  const rows=JSON.parse(raw);if(rows.length!==f.count)throw Error('Missing correction rows');return rows;
 }));
 return {...applyCorrections(data,meta,shards),manifestSha:await sha256(text)};
}
