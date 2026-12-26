import fs from 'node:fs';
import crypto from 'node:crypto';
import {Bridge,unpack} from '../bridge.mjs';
const raw=fs.readFileSync('bridge-v1.bin'),model=JSON.parse(fs.readFileSync('bridge-v1.json'));
const hash=x=>crypto.createHash('sha256').update(x).digest('hex');
if(hash(raw)!==model.index)throw Error('Rebuild bridge weights first');
const index=new Bridge(raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length),8594);
const output=new Uint8Array(raw.length*2);let end=0;
function write(v){
 if(v<0)throw Error('Non-monotonic postings');
 while(v>=128){output[end++]=(v&127)|128;v>>>=7}
 output[end++]=v
}
write(index.keys.length);write(index.posts.length);
let last=0;
for(let i=0;i<index.keys.length;i++){
 write(index.keys[i]-last);last=index.keys[i];
 write(index.offset[i+1]-index.offset[i]);
 let prev=0;
 for(let j=index.offset[i];j<index.offset[i+1];j++){
  write(index.posts[j]-prev);prev=index.posts[j]
 }
}
const bytes=output.slice(0,end);
if(hash(Buffer.from(unpack(bytes,8594)))!==model.index)throw Error('Round trip failed');
model.shards=[];
for(let i=0;i<end;i+=850000){
 const chunk=bytes.slice(i,i+850000),path='bridge-part-'+model.shards.length+'.bin';
 fs.writeFileSync(path,chunk);model.shards.push({path,sha:hash(chunk)})
}
fs.writeFileSync('bridge-v1.json',JSON.stringify(model,null,2));
console.log(end,model.shards.length)
