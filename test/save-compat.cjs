// 比较发布前后的迁移结果和存储协议；全部使用虚构存档，不读取浏览器数据。
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),cp=require('child_process'),path=require('path');
const {pickBody}=require('./mock');
const next=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const before=process.argv[2]?fs.readFileSync(process.argv[2],'utf8'):cp.execFileSync('git',['show','HEAD:index.html'],{encoding:'utf8',maxBuffer:5e6});
const fixed=1793433600000;
function env(html,config){
 let seed=12345;const math=Object.create(Math);math.random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
 class Clock extends Date{constructor(...args){super(...(args.length?args:[fixed]));}static now(){return fixed;}}
 const storage=new Map(config?[['wuxia_cfg',JSON.stringify(config)]]:[]);
 const c=vm.createContext({console,Math:math,Date:Clock,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},document:{getElementById:()=>({addEventListener(){}}),addEventListener(){}},window:{addEventListener(){}},setTimeout:()=>0,clearTimeout(){},fixture:pickBody('现在请生成一位主角并开局')});
 const script=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n').split('/* ================= 界面事件 ================= */')[0];
 vm.runInContext(script,c);return {run:s=>vm.runInContext(s,c),storage};
}
const seed=env(before).run(`(()=>{const d=newStateShell();d.runId='compat-fixture';d.player=Object.assign({},fixture.player,{hp:87,money:12345,lifespan:78});d.npcs=fixture.npcs;d.turn=26;d.months=18;d.quests=fixture.quests;d.scene=fixture.scene;d.history=[{turn:25,action:'查明旧案',summary:'旧案已有结果'}];d.chapters=['<section class="chapter">旧章</section>'];d.ledger=['第25回·旧案已结'];d.facts=[{turn:25,text:'恩师传功'}];return JSON.stringify(d)})()`);
for(let version=1;version<=11;version++){
 const data=JSON.parse(seed);data.v=version;
 const old=env(before),fresh=env(next);
 const expr=`S=JSON.parse(${JSON.stringify(JSON.stringify(data))});S=migrate(S);JSON.stringify(S)`;
 const expected=JSON.parse(old.run(expr)),actual=JSON.parse(fresh.run(expr));assert.deepEqual(actual,expected,`v${version} 迁移结果改变`);
 assert.equal(actual.player.money,12345);assert.equal(actual.player.hp,87);assert.equal(actual.turn,26);assert.deepEqual(actual.chapters,data.chapters);assert.deepEqual(actual.history,data.history);
 console.log(`✓ v${version} 旧存档迁移与发布前一致，进度、金钱、气血与章节保留`);
}
for(const cfg of [{base:'https://api.deepseek.com',model:'deepseek-v4-flash',key:'qa-dummy',think:true,fontSize:18},{base:'https://custom.invalid/v1',model:'my-model',key:'qa-dummy',think:false,fontSize:20}]){
 const c=env(next,cfg);assert.deepEqual(JSON.parse(c.run('JSON.stringify(cfg)')),cfg);assert.equal(c.storage.get('wuxia_cfg'),JSON.stringify(cfg));
}
const saveSection=h=>h.slice(h.indexOf('/* ================= 存档 ================= */'),h.includes("let settingsKeyOrigin=")?h.indexOf("let settingsKeyOrigin="):h.indexOf('function saveCfgFromFields(){'));
assert.equal(saveSection(next),saveSection(before),'主存档及三个存档位的读写代码发生变化');
for(const name of ['LS_CFG','LS_SAVE','LS_HALL','LS_SLOT','IDB_NAME','SAVE_DB']){
 const re=new RegExp(name+"='([^']+)'");assert.equal(next.match(re)[1],before.match(re)[1],name+' 存储名称变化');
}
console.log('✓ 主存档、三个存档位与章节库的读写协议不变；原 DeepSeek/自定义接口配置不被改写');
