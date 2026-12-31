import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';

function source(path, legacyPath) {
  return import(existsSync(new URL(path, import.meta.url)) ? path : legacyPath);
}

if (process.argv[2] === 'tiles') {
  const {tileNeighbours} = await source('./src/world/tiles.js', './src/tiles.js');
  for (const [x,z,r] of [[0,0,0],[-3,2,1],[2,-1,2],[0,0,4]]) {
    test('square '+r,()=>{
      const expected=[];
      for(let i=-r;i<=r;i++)for(let j=-r;j<=r;j++)if(i||j)expected.push((x+i)+'_'+(z+j));
      assert.deepEqual(tileNeighbours(x+'_'+z,r),expected);
      if(r===1)assert.deepEqual(tileNeighbours(x+'_'+z),expected);
    });
  }
}
if (process.argv[2] === 'light') {
  const {daylight}=await source('./src/environment/daylight.js', './src/daylight.js');
  for (const [hour,ref] of [[24,0],[-1,23],[49.25,1.25],[-48.75,23.25],[72,0]]) {
    test('hour '+hour,()=>{
      const weather=Object.freeze({hour,cloud:0.25,rain:0.5,mist:0});
      assert.deepEqual(daylight(weather),daylight({...weather,hour:ref}));
    });
  }
}
if (process.argv[2] === 'audio') {
  const {dopplerRate}=await import('./src/sound/traffic.js');
  for(const [a,b,expected] of [[12,0,355/343],[0,-343,2],[0,-500,2],[0,500,0.5],[-500,0,0.5],[0,0,1]]) {
    test('speed '+a+','+b,()=>{
      const actual=dopplerRate({x:0,z:0},{x:0,z:a},{x:0,z:50,vx:0,vz:b});
      assert.ok(Math.abs(actual-expected)<1e-8);
    });
  }
}
