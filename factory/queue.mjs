import fs from 'node:fs';
import { selectBuildings, isShop } from './map/src/zones/buildings.js';
import { tileKey } from './map/src/world/tiles.js';
const queue=[];
for(const file of fs.readdirSync('public/tiles').filter(x=>x.endsWith('.json'))) {
  const key=file.slice(0,-5);
  const {buildings}=JSON.parse(fs.readFileSync('public/tiles/'+file));
  const eligible=selectBuildings(buildings).filter(b=>tileKey(b.x,b.z)===key && Math.min(b.width,b.depth)>=5);
  const shop=eligible.find(b=>b.use==='shop');
  const house=eligible.find(b=>['house','residential','yes'].includes(b.use) && !isShop(b) && (b.width*b.depth<=260 || b.roof==='flat'));
  const b=shop||house;
  if(b)queue.push({key,kind:shop?'shop':'house',x:b.x,z:b.z,name:b.name,width:b.width,depth:b.depth});
}
const distance=b=>Math.hypot(b.x,b.z);
queue.sort((a,b)=>distance(a)-distance(b));
fs.writeFileSync('../queue.json',JSON.stringify(queue,null,2));
console.log(queue.length,queue.slice(0,2));
