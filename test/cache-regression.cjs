// 不读玩家存档、不调用外部模型：校验缓存前缀、资料完整性和两家平台的真实 usage 格式。
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('path');
const {pickBody}=require('./mock');
const current=path.join(__dirname,'../index.html');
function env(file=current){
 const html=fs.readFileSync(file,'utf8'),src=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(m=>m[1]).join('\n').split('/* ================= 界面事件 ================= */')[0];
 const storage=new Map();let sent;let seed=12345;const math=Object.create(Math);math.random=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296;};
 const c=vm.createContext({console,Math:math,TextDecoder,AbortController,Number,fixture:pickBody('现在请生成一位主角并开局'),worldFixture:pickBody('请为这个武侠世界铸造当世格局'),localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},document:{getElementById:()=>({addEventListener(){}}),addEventListener(){}},window:{addEventListener(){}},setTimeout:()=>0,clearTimeout(){},fetch:async(url,opt)=>{
 sent={url,...JSON.parse(opt.body)};
 const data='data: '+JSON.stringify({choices:[{delta:{content:'{"reply":"原样剧情"}'},finish_reason:'stop'}]})+'\n\ndata: '+JSON.stringify({choices:[],usage:{prompt_tokens:1000,completion_tokens:25,prompt_tokens_details:{cached_tokens:800}}})+'\n\ndata: [DONE]\n\n';
 let done=false;return {ok:true,body:{getReader:()=>({read:async()=>done?{done:true}:(done=true,{done:false,value:new TextEncoder().encode(data)})})}};
 }});
 vm.runInContext(src,c);const run=s=>vm.runInContext(s,c),val=s=>JSON.parse(JSON.stringify(run(s)));
 run(`S=newStateShell(); S.player=Object.assign({},fixture.player,{hp:100,lifespan:78}); S.npcs=fixture.npcs.map(normNpc); S.quests=fixture.quests; S.scene=fixture.scene; S.world=Object.assign(worldState(),worldFixture);S.freedom='mid';S.history=[];S.recent=[];S.ledger=[];S.facts=[];S.volumes=[];for(let i=0;i<60;i++)S.npcs.push(normNpc({name:'旧识'+i,gender:i%2?'女':'男',age:30,identity:'镖局旧识',relation:'故交',secret:'昔日曾随镖队走过黑风口',notes:'与主角相识于洛阳'}));ensureRoster(S);convo={npc:S.npcs[0],msgs:[]};`);
 return {run,val,storage,get sent(){return sent;}};
}
const prefix=(a,b)=>{let i=0;while(i<a.length&&a[i]===b[i])i++;return i;};
function pair(e,change,dialogue=false){
 const prompt=dialogue?`convoPrompt(S.npcs[0],'聊聊近况',10,null)`:`turnPrompt('继续练功',{fate:10,check:null,months:1})`;
 const a=e.run(prompt);e.run(change);const b=e.run(prompt);return {a,b,common:prefix(a,b)};
}
(async()=>{
const e=env();
const world=pair(e,`S.world.ranking[0]['武功']+=1;S.world.factions[0].power+=1;`);
assert(world.common>world.b.indexOf('【人物名册'));
assert(world.common>world.b.indexOf('【已成定局的旧事'));
const facts=pair(e,`S.facts.push({turn:1,text:'掌门已答应收徒'});`);
assert(facts.common>facts.b.indexOf('【人物名册'));
assert(facts.b.includes('掌门已答应收徒'));
const talk=pair(e,`S.facts.push({turn:2,text:'旧案已经了结'});`,true);
assert(talk.common>talk.b.indexOf('【人物名册'));
const live=pair(e,`S.npcs[0].alive=false;S.npcs[0].secretKnown=true;S.npcs[0].relation='恩师';`);
assert(live.b.includes('〔已故〕岳师伯'));assert(live.b.includes('秘密（主角已知）'));assert(live.b.includes('与主角：恩师'));
for(const u of [
 {prompt_tokens:1000,completion_tokens:50,prompt_cache_hit_tokens:700},
 {prompt_tokens:1000,completion_tokens:50,prompt_tokens_details:{cached_tokens:700}},
 {input_tokens:1000,output_tokens:50,input_tokens_details:{cached_tokens:700}}
]){e.run(`statsUsage('turn',${JSON.stringify(u)})`);}
assert.equal(e.val('statsLoad().turn.hit'),2100);assert.equal(e.val('statsLoad().turn.cachePrompt'),3000);
e.run(`statsUsage('turn',{prompt_tokens:1000,completion_tokens:50})`);
assert.equal(e.val('statsLoad().turn.cachePrompt'),3000);assert.equal(e.val('statsLoad().turn.prompt'),4000);
e.storage.set('wuxia_llmstats',JSON.stringify({turn:{calls:4,prompt:4000,hit:2000,out:80}}));
e.run(`statsUsage('turn',{prompt_tokens:1000,completion_tokens:50,prompt_tokens_details:{cached_tokens:700}})`);
assert.equal(e.val('statsLoad().turn.cachePrompt'),5000);assert.equal(e.val('statsLoad().turn.hit'),2700);
e.run(`cfg={base:'https://dashscope.aliyuncs.com/compatible-mode/v1',model:'qwen3.8-flash',key:'qa-dummy',think:false}`);
assert.equal(await e.run(`callLLM('请输出JSON',null,{noSystem:true,kind:'convo'})`),'{"reply":"原样剧情"}');
assert.equal(e.sent.stream_options.include_usage,true);assert.equal(e.sent.enable_thinking,false);assert.equal(e.sent.max_tokens,7000);assert.equal(e.sent.temperature,0.85);assert.equal(e.val('statsLoad().convo.hit'),800);
e.run(`cfg={base:'https://api.deepseek.com',model:'deepseek-v4-flash',key:'qa-dummy',think:false}`);
await e.run(`callLLM('请输出JSON',null,{noSystem:true})`);assert.equal(e.sent.stream_options.include_usage,true);assert.equal(e.sent.thinking.type,'disabled');
e.run(`cfg={base:'https://custom.invalid/v1',model:'custom-model',key:'qa-dummy',think:false}`);
await e.run(`callLLM('请输出JSON',null,{noSystem:true})`);assert.equal(e.sent.stream_options,undefined);
console.log('通过：榜单/旧事变化保留名册前缀；人物变化及时生效；usage 跨平台解析及旧统计迁移；流式剧情和生成参数保留。');
if(process.argv[2]){
 const old=env(process.argv[2]);const oldWorld=pair(old,`S.world.ranking[0]['武功']+=1;S.world.factions[0].power+=1;`);
 const oldFacts=pair(old,`S.facts.push({turn:1,text:'掌门已答应收徒'});`);
 // 重排前后段落集合相同，保留所有内容（忽略段落顺序）。
 const sections=t=>t.split(/(?=【主角身世】|【前尘卷录（|【要紧旧事（|【已成定局的旧事（|【江湖格局】|【人物名册（)/).map(x=>x.trim()).sort();
 // 直接用相同初态验证修改前后资料一字不少。
 assert.deepEqual(sections(env().run('stableBlocks()')),sections(env(process.argv[2]).run('stableBlocks()')));
 console.log(JSON.stringify({unit:'公共前缀字符数（非实际平台命中 token）',rankingChange:{before:oldWorld.common,after:world.common},factAppend:{before:oldFacts.common,after:facts.common}},null,2));
}
})().catch(e=>{console.error(e);process.exitCode=1;});
