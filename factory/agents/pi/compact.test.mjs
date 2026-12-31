import test from 'node:test';
import assert from 'node:assert/strict';
import { compact } from './compact.mjs';

test('normal requests pass through intact',()=>{
  const request={messages:[{role:'user',content:'Task'}]};
  assert.equal(compact(request),request);
});

test('keeps the task, paired tool messages and the end of large test results',()=>{
  const messages=[{role:'system',content:'Rules'},{role:'user',content:'Task'}];
  for(let i=0;i<12;i++){
    const id=String(i);
    messages.push({role:'assistant',tool_calls:[{id,function:{name:'read',arguments:'{"path":"map.js"}'}}]},
      {role:'tool',tool_call_id:id,content:'x'.repeat(30000)+'END '+id});
  }
  const result=compact({messages});
  assert.deepEqual(result.messages.slice(0,2),messages.slice(0,2));
  assert.match(result.messages[2].content,/map.js/);
  assert.ok(Buffer.byteLength(JSON.stringify(result))<52000);
  assert.match(result.messages.at(-1).content,/END 11$/);
  for(let i=3;i<result.messages.length;i+=2){
    assert.equal(result.messages[i].tool_calls[0].id,result.messages[i+1].tool_call_id);
  }
});
