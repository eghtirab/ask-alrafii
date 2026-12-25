// Chapter-based, verified source edition. Text is stored once and quotes are
// contiguous, nonoverlapping ranges. Never use a partial or mixed-version index.
import {sha256} from './corpus.mjs';
const arabic=s=>Array.from(s.normalize('NFKC')).filter(c=>c>='ء'&&c<='ي'&&c!=='ـ').length;
export function applyFullCorpus(meta,shards){
 if(meta.version!==4||!Number.isInteger(meta.documents)||meta.documents<1||meta.files.length!==shards.length)throw Error('Invalid full library manifest');
 const chunks=[],chapters=new Map();let active=0,letters=0;
 for(let si=0;si<shards.length;si++){
  const shard=shards[si],f=meta.files[si];if(shard.length!==f.chapters)throw Error('Missing chapter');
  const before=chunks.length;
  for(const c of shard){
   if(chapters.has(c.key)||c.first_id!==chunks.length||typeof c.text!=='string'||/[\u202a-\u202e\u2066-\u2069]/.test(c.text))throw Error('Invalid chapter '+c.key);
   const src=meta.sources[c.key.split(':')[0]];if(!src)throw Error('Invalid source');
   let pos=0,covered=0;
   for(const row of c.ranges){
    const [start,end,kind,boundary]=row;
    if(!Number.isInteger(start)||!Number.isInteger(end)||start<pos||end<=start||end>c.text.length||!['prose','heading','poetry','quoted'].includes(kind)||!['paragraph','paragraphs','sentence'].includes(boundary))throw Error('Invalid excerpt range');
    if(arabic(c.text.slice(pos,start)))throw Error('Uncovered Arabic source text');
    const text=c.text.slice(start,end);covered+=arabic(text);pos=end;
    const excluded=!!c.external_author||kind==='heading';if(!excluded)active++;
    chunks.push({id:chunks.length,text,book:c.book,chapter:c.chapter,chapterKey:c.key,kind,boundary,excluded,externalAuthor:c.external_author,source:{name:src.name,url:src.url,path:c.path,start,end,edition:src.edition}});
   }
   if(arabic(c.text.slice(pos))||covered!==arabic(c.text))throw Error('Incomplete chapter');
   letters+=covered;chapters.set(c.key,{book:c.book,title:c.chapter,text:c.text,externalAuthor:c.external_author,url:src.url});
  }
  if(chunks.length-before!==f.passages)throw Error('Missing passages');
 }
 if(chunks.length!==meta.documents||active!==meta.searchable||chapters.size!==meta.chapters||letters!==meta.arabic_letters)throw Error('Corpus count mismatch');
 return {chunks,chapters,dim:64,vec:new Int8Array(chunks.length*64),para:{},documents:active,archived:chunks.length-active,letters};
}
export async function loadFullCorpus(readText){
 const raw=await readText('./full-corpus/index.json'),meta=JSON.parse(raw);
 const shards=await Promise.all(meta.files.map(async f=>{
  if(!/^chapters-\d{2}\.json$/.test(f.path))throw Error('Invalid shard name');
  const raw=await readText('./full-corpus/'+f.path),digest=await sha256(raw);
  if(digest&&digest!==f.sha256)throw Error('Corpus checksum mismatch');
  return JSON.parse(raw);
 }));
 return {...applyFullCorpus(meta,shards),manifestSha:await sha256(raw)};
}
