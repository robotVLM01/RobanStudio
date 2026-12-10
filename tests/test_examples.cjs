const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
global.window={};
window.RobanPython=require('../frontend/python-guard.js');
require('../frontend/python-robot.js');
require('../frontend/core.js');
for(const file of ['student-flow','imported-nod']) test(file+' opens, preserves references and matches its Python export',()=>{
  const base=path.join(__dirname,'../examples',file);
  const project=JSON.parse(fs.readFileSync(base+'.roban.json','utf8'));
  assert.equal(typeof project.name,'string');
  assert.ok(project.name.trim());
  const restored=JSON.parse(JSON.stringify(project));
  const {code,detached}=window.RobanCore.compile(restored);
  assert.equal(detached.length,0);
  assert.equal(code,fs.readFileSync(base+'.py','utf8'));
  if(file==='imported-nod'){
    const expected=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/course-actions/点头.json'),'utf8'));
    assert.deepEqual(restored.actions[0].tracks,expected);
    for(const [servo,frames] of Object.entries(expected)) {
      const match=code.match(new RegExp('\\n        '+servo+': \\[([\\s\\S]*?)\\n        \\],'));
      assert.ok(match,'export includes servo '+servo);
      const framesJson='['+match[1].trim().replace(/,$/,'')+']';
      assert.deepEqual(JSON.parse(framesJson),frames);
    }
  }
});
