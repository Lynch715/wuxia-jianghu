// 隔离运行当前真实脚本；只用虚构状态，不访问玩家存档、不请求模型、不启动浏览器。
const fs=require('fs'),vm=require('vm'),assert=require('node:assert/strict'),path=require('path');
const html=fs.readFileSync(path.join(__dirname,'../index.html'),'utf8');
const source=[...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(x=>x[1]).join('\n').split('/* ================= 界面事件 ================= */')[0];
let passed=0;const failed=[];
function env(){
  const elements=new Map(),storage=new Map();
  const element=()=>({classList:{toggle(){},add(){},remove(){}},style:{},addEventListener(){},querySelectorAll:()=>[],querySelector:()=>element(),appendChild(){},remove(){},scrollIntoView(){},focus(){},innerHTML:'',textContent:'',value:''});
  const math=Object.create(Math);math.random=()=>0.47;
  const c=vm.createContext({console,Math:math,AbortController,TextDecoder,setTimeout:()=>0,clearTimeout(){},
    window:{addEventListener(){}},document:{getElementById:id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);},querySelectorAll:()=>[],addEventListener(){},createElement:element},
    localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    fetch(){throw new Error('回归测试禁止外部请求');}
  });
  vm.runInContext(source,c);
  const run=s=>vm.runInContext(s,c),val=s=>JSON.parse(JSON.stringify(run(s)));
  run(`saveGame=()=>{};S=newStateShell();S.runId='npc-dialogue-regression';S.freedom='mid';S.turn=20;
    S.player={name:'李昭',gender:'男',age:25,lifespan:78,hp:100,money:1000,attributes:{武功:50,谈吐:50,才学:50,颖悟:50},侠名:0,恶名:0,faction:'散人',backgroundType:'普通百姓',status:[],arts:[],items:{武器:[],秘籍:[],医药:[],毒药:[],杂书:[],其他:[]},skills:{},personality:[]};
    S.date=dateStr();S.scene={location:'客栈',unresolved:[],present:['沈月'],uAge:{}};worldState();
    const npc=normNpc({name:'沈月',gender:'女',age:24,identity:'镖师',relation:'伴侣',personality:['寡言','要强'],好感度:85,爱恋值:80,武功:55,谈吐:60,alive:true});S.npcs=[npc];
    convo={npc,msgs:[],favorTotal:0,gains:[],secretRevealed:false};`);
  return {run,val,storage};
}
function test(name,fn){
  try{fn(env());passed++;console.log('✓ '+name);}catch(e){failed.push({name,message:e.message});console.error('✗ '+name+'\n  '+e.message);}
}
function oldCup({run}){
  run(`const cup='客栈茶杯磕破了边，店家收了三文赔钱，此事已了结。';
    npc.past=['甲子年正月：第2回 '+cup];npc.memory=['甲子年二月：第3回 '+cup];npc.notes=cup;
    S.facts=[{turn:2,text:cup}];S.ledger=['第2回 '+cup];S.quests=[{title:'赔偿茶杯',status:'完成',desc:cup}];
    S.scene.unresolved=[cup];S.volumes=[{from:1,to:3,text:cup}];S.history=[{turn:2,action:'赔偿茶杯',summary:cup}];S.recent=[{action:'赔偿茶杯',narrative:cup}];`);
}

test('多层重复的小事不进入普通闲聊和亲近的检索',e=>{
  oldCup(e);
  for(const line of ['今晚月色真好','过来抱抱我','陪我坐一会儿']){
    assert.deepEqual(e.val(`selectTalkContext(npc,${JSON.stringify(line)},[]).items`),[]);
    assert.doesNotMatch(e.run(`convoPrompt(npc,${JSON.stringify(line)},10,null)`),/茶杯|三文赔钱/);
  }
});
test('明确放下茶杯再亲近，不检索被拒绝话题',e=>{
  oldCup(e);e.run(`convo.msgs=[{role:'me',text:'说说茶杯吧'},{role:'them',text:cup}];`);
  const focus=e.val(`talkFocus('不要再提那只茶杯了，过来抱抱我',convo.msgs)`);
  assert.equal(focus.reset,true);assert.equal(focus.close,true);assert.doesNotMatch(focus.query,/茶杯/);
  assert.deepEqual(e.val(`selectTalkContext(npc,'不要再提那只茶杯了，过来抱抱我',convo.msgs).items`),[]);
  const prompt=e.run(`convoPrompt(npc,'不要再提那只茶杯了，过来抱抱我',10,null)`);
  assert.match(prompt,/玩家已要求放下前一话题/);assert.match(prompt,/当前是相伴或亲近/);
});
test('玩家主动再问茶杯仍能取回已了结事实',e=>{
  oldCup(e);const items=e.val(`selectTalkContext(npc,'那只茶杯最后怎么赔的？',[]).items`);
  assert(items.length>0);assert.match(items.join('\n'),/三文赔钱/);assert.match(items.join('\n'),/已了结/);
  assert(items.length<=2,'相同小事不应在多个记忆层中反复注入');
});
test('后来呢承接前一句具体话题，但亲近和换题不继承',e=>{
  oldCup(e);e.run(`convo.msgs=[{role:'me',text:'茶杯磕破后怎样了？'},{role:'them',text:'店家过来查看了茶杯。'}];`);
  assert.match(e.run(`talkFocus('后来呢？',convo.msgs).query`),/茶杯/);
  assert.match(e.val(`selectTalkContext(npc,'后来呢？',convo.msgs).items`).join('\n'),/三文赔钱/);
  assert.doesNotMatch(e.run(`talkFocus('过来抱抱我',convo.msgs).query`),/茶杯/);
  assert.doesNotMatch(e.run(`talkFocus('换个话题，今晚月色真好',convo.msgs).query`),/茶杯/);
});
test('换题亲近后的代词追问不把已拒绝旧案召回',({run,val})=>{
  run(`npc.memory=['失镖案查明只是掌柜弄错账目，早已结案。'];
    convo.msgs=[{role:'me',text:'今天不谈失镖案了，抱抱我。'},{role:'them',text:'她靠近了一步，却又红了脸。'}];`);
  const focus=val(`talkFocus('为什么？',convo.msgs)`);
  assert.doesNotMatch(focus.query,/失镖案/);assert.match(focus.query,/红了脸/);assert.equal(focus.close,true);
  assert.deepEqual(val(`selectTalkContext(npc,'为什么？',convo.msgs).items`),[]);
  const returned=val(`talkFocus('失镖案后来呢？',convo.msgs)`);
  assert.equal(returned.close,false);assert.match(val(`selectTalkContext(npc,'失镖案后来呢？',convo.msgs).items`).join('\n'),/早已结案/);
  run(`convo.msgs[1].text='「好。」';`);
  assert.doesNotMatch(run(`talkFocus('为什么？',convo.msgs).query`),/失镖案/);
});
test('否定亲近不会抢走玩家明确要继续的正题',({run,val})=>{
  run(`npc.memory=['失镖案查明只是掌柜弄错账目，早已结案。'];
    convo.msgs=[{role:'me',text:'过来抱抱我'},{role:'them',text:'她依偎在你身边。'}];`);
  for(const line of ['先别抱抱我，继续说失镖案。','不要亲我，继续说失镖案。','先别抱抱我继续说失镖案。']){
    const focus=val(`talkFocus(${JSON.stringify(line)},convo.msgs)`);
    assert.equal(focus.close,false);assert.match(focus.text,/继续说失镖案/);assert.doesNotMatch(focus.text,/抱抱我|亲我/);
    assert.match(val(`selectTalkContext(npc,${JSON.stringify(line)},convo.msgs).items`).join('\n'),/早已结案/);
    assert.doesNotMatch(run(`convoPrompt(npc,${JSON.stringify(line)},10,null)`),/【本次话题】当前是相伴或亲近/);
  }
});
test('相关片段检索不会把同段无关小事顺便带入',({run,val})=>{
  run(`npc.memory=['店家追究破茶杯，最终收了赔钱。沈月答应今晚一起赏月。'];`);
  const text=val(`selectTalkContext(npc,'今晚一起赏月吧',[]).items`).join('\n');
  assert.match(text,/赏月/);assert.doesNotMatch(text,/茶杯|赔钱/);
});
test('检索与话题切换不删除或改写原记忆',e=>{
  oldCup(e);const before=e.run('JSON.stringify({npc,history:S.history,recent:S.recent,facts:S.facts,ledger:S.ledger,quests:S.quests,volumes:S.volumes,scene:S.scene})');
  e.run(`selectTalkContext(npc,'抱抱我',[]);selectTalkContext(npc,'茶杯后来如何',[]);talkFocus('不要再说茶杯',[]);`);
  assert.equal(e.run('JSON.stringify({npc,history:S.history,recent:S.recent,facts:S.facts,ledger:S.ledger,quests:S.quests,volumes:S.volumes,scene:S.scene})'),before);
});
test('数字变化代表不同事实，相关检索不能按相似度误删',({run,val})=>{
  run(`npc.memory=['镖局约定这次运送二十箱药材，总酬金100两，交货后当面付清。','镖局约定这次运送二十箱药材，总酬金200两，交货后当面付清。'];`);
  const text=val(`selectTalkContext(npc,'镖局总酬金是多少？',[]).items`).join('\n');
  assert.match(text,/100两/);assert.match(text,/200两/);
  run(`npc.memory=['镖局约定这次运送二十箱药材，交货后当面验收并付清酬金。','镖局约定这次运送三十箱药材，交货后当面验收并付清酬金。'];`);
  const counts=val(`selectTalkContext(npc,'镖局约定运送多少药材？',[]).items`).join('\n');
  assert.match(counts,/二十箱/);assert.match(counts,/三十箱/);
});
test('跨过去记忆、日期和回合去重，不重复记同一件事',({run,val})=>{
  run(`npc.past=['甲子年正月：第2回 茶杯已经赔偿了三文钱。'];npc.memory=[];
    pushMemory(npc,'甲子年二月：第8回合 茶杯已经赔偿了三文钱！');`);
  assert.deepEqual(val('npc.memory'),[]);assert.equal(run('npc.past.length'),1);
});
test('记忆去重保留金额和数量的新变化',({run,val})=>{
  run(`npc.memory=[];npc.past=[];pushMemory(npc,'甲子年正月：第2回 镖局交付货物20箱，支付酬金100两。');
    pushMemory(npc,'甲子年二月：第8回 镖局交付货物20箱，支付酬金200两。');
    pushMemory(npc,'甲子年三月：第9回 镖局交付货物30箱，支付酬金200两。');`);
  assert.equal(val('npc.memory').length,3);
});
test('旧NPC保留混合性格，亲疏和心情不重造人格',({run,val})=>{
  const before=val('npcVoice(npc)');assert.match(before.speech,/短句|留白/);assert.match(before.speech,/棱角/);
  run(`npc['好感度']=0;npc['爱恋值']=0;npc.mood='愤怒';`);assert.deepEqual(val('npcVoice(npc)'),before);
  run(`npc['好感度']=100;npc['爱恋值']=100;npc.mood='欢喜';`);assert.deepEqual(val('npcVoice(npc)'),before);
  assert.deepEqual(val('npc.personality'),['寡言','要强']);assert.equal(run('npc.voice'),null);
});
test('不同性格与身份有不同画像，不靠随机选择',({run,val})=>{
  const quiet=val('npcVoice(npc)');const outgoing=val(`npcVoice({identity:'镖师',personality:['豪爽','多疑']})`);
  assert.notDeepEqual(quiet,outgoing);assert.match(outgoing.speech,/痛快|直说/);assert.match(outgoing.speech,/先听清|余地/);
  assert.notDeepEqual(val(`npcVoice({identity:'郎中',personality:[]})`),val(`npcVoice({identity:'掌门',personality:[]})`));
  run(`Math.random=()=>{throw new Error('画像不应掷骰')};`);assert.deepEqual(val('npcVoice(npc)'),quiet);
});
test('新NPC专属voice保存并优先使用，缺项沿既有性格补齐',({run,val})=>{
  run(`const fresh=normNpcRaw({name:'陆青',identity:'书生',personality:['沉稳'],voice:{speech:'  说话简短，偶尔用账目作比方  ',values:'重承诺，惜人情',closeness:'亲近时把关心藏在具体安排里'}});`);
  assert.deepEqual(val('npcVoice(fresh)'),{speech:'说话简短，偶尔用账目作比方',values:'重承诺，惜人情',closeness:'亲近时把关心藏在具体安排里'});
  run(`fresh.voice={speech:'用词简短'};`);assert.equal(run('npcVoice(fresh).speech'),'用词简短');assert.match(run('npcVoice(fresh).values'),/落得实/);
});
test('畸形voice不污染模型资料，文本长度受控',({run,val})=>{
  assert.equal(run(`normNpcVoice(['坏字段'])`),null);
  assert.equal(run(`normNpcVoice('坏字段')`),null);
  const voice=val(`normNpcVoice({speech:['数组'],values:'  守信  ',closeness:'话'.repeat(300),unexpected:'忽略'})`);
  assert.deepEqual(Object.keys(voice),['values','closeness']);assert.equal(voice.values,'守信');assert(voice.closeness.length<=70);
});
test('人物voice经过存档序列化和迁移后保留',({run,val})=>{
  run(`npc.voice={speech:'句子短，重实话',values:'看重守信与自尊',closeness:'少说多做，亲近仍有棱角'};const originalVoice=JSON.stringify(npcVoice(npc));
    const saved=JSON.stringify(S);S=migrate(JSON.parse(saved));`);
  assert.equal(run('JSON.stringify(npcVoice(S.npcs[0]))'),run('originalVoice'));
  assert.deepEqual(val('S.npcs[0].personality'),['寡言','要强']);assert.equal(run('S.player.money'),1000);assert.equal(run('S.turn'),20);
});
test('当前一句不同时重复出现在历史和本次输入，原消息不变',({run})=>{
  run(`convo.msgs=[{role:'me',text:'先坐下吧'},{role:'them',text:'她坐在窗边。'},{role:'me',text:'今晚陪我看看庭中的月亮吧'}];const before=JSON.stringify(convo.msgs);`);
  const prompt=run(`convoPrompt(npc,'今晚陪我看看庭中的月亮吧',10,null)`);
  assert.equal(prompt.split('今晚陪我看看庭中的月亮吧').length-1,1);assert.equal(run('JSON.stringify(convo.msgs)'),run('before'));
});
test('赠礼场景也只保留一次当前输入',({run})=>{
  run(`convo.msgs=[{role:'me',text:'（赠送【新茶】）送你这包新茶'}];`);
  const prompt=run(`convoPrompt(npc,'送你这包新茶',10,{name:'新茶',desc:'今春的新茶'})`);
  assert.equal(prompt.split('送你这包新茶').length-1,1);assert.match(prompt,/今春的新茶/);
});
test('所有自由度和文风的面谈允许自然收住，不强制任务线索',({run,val})=>{
  const styles=val('Object.keys(WRITING_STYLES)'),freedoms=val('Object.keys(FREEDOM)');
  for(const freedom of freedoms)for(const style of styles){
    run(`S.freedom=${JSON.stringify(freedom)};S.style=${JSON.stringify(style)};startStyle=null;`);
    const prompt=run(`convoPrompt(npc,'今晚陪我坐一会儿',10,null)`),system=run('dialogueSystem()');
    assert.doesNotMatch(prompt,/末尾留一个邀约或一条线索|主角没开口的，也可以主动帮/);
    assert.match(prompt,/不要求句末邀约/);assert.match(prompt,/此人的表达习惯/);
    assert.match(system,/相伴、闲聊、亲近/);assert.match(system,/不强制引出任务/);
    assert.doesNotMatch(system,/范例一|下面是文风范例|欲知后事如何/);
    assert(system.includes(run('curStyle().label')));
  }
});
test('长段近似复读被拦截，真正新反应可正常提交',({run})=>{
  run(`const repeated='（她把手里的茶盏轻轻放回桌上，转过头来认真望着你）「那个茶杯不过磕破了一个小角，店家已经收下赔钱。你不必总是挂在心上，我们明日还要上路，到时候记得带齐行囊和盘缠。」';
    convo.msgs=[{role:'them',text:repeated},{role:'me',text:'过来陪我坐一会儿'}];`);
  assert.throws(()=>run(`validateConvo({reply:repeated,attempt:null},npc,10)`),/几乎相同|复述/);
  assert.throws(()=>run(`validateConvo({reply:repeated.replace('轻轻','慢慢'),attempt:null},npc,10)`),/几乎相同|复述/);
  assert.doesNotThrow(()=>run(`validateConvo({reply:'（她挪近些，肩膀轻轻碰到你的肩头）「坐着便坐着。」话虽短，她却将一半披风分给了你。',attempt:null},npc,10)`));
});
test('合理短句允许重复，玩家要求复述时长段也允许',({run})=>{
  run(`convo.msgs=[{role:'them',text:'「好，我陪你。」'},{role:'me',text:'你真的愿意？'}];`);
  assert.doesNotThrow(()=>run(`validateConvo({reply:'「好，我陪你。」',attempt:null},npc,10)`));
  run(`const repeated='镖局已经将药材全部验收，二十口木箱没有缺件，酬金在门房交付，签收凭据由总镖头收妥，明日晨起只需带着空车回去，这一趟差事便算交代清楚。';convo.msgs=[{role:'them',text:repeated},{role:'me',text:'请把刚才的话再说一遍'}];`);
  assert.doesNotThrow(()=>run(`validateConvo({reply:repeated,attempt:null},npc,10)`));
});
test('再说一次、再讲一次与重说也视为明确要求复述',({run})=>{
  run(`const repeated='镖局已经将药材全部验收，二十口木箱没有缺件，酬金在门房交付，签收凭据由总镖头收妥，明日晨起只需带着空车回去，这一趟差事便算交代清楚。';`);
  for(const line of ['请再说一次','请再讲一次','请把刚才的话重说']){
    run(`convo.msgs=[{role:'them',text:repeated},{role:'me',text:${JSON.stringify(line)}}];`);
    assert.doesNotThrow(()=>run(`validateConvo({reply:repeated,attempt:null},npc,10)`));
  }
});
test('个性与复读处理不绕过原有判定和利益结算约束',({run})=>{
  run(`S.freedom='strict';`);
  assert.throws(()=>run(`validateConvo({reply:'我答应借钱给你。',attempt:{type:'说服',attr:'谈吐',need:99,success:true},effects:{money:100}},npc,10)`),/对不上/);
  const rejected=run(`validateConvo({reply:'这回还不能借钱。',attempt:{type:'说服',attr:'谈吐',need:99,success:false},effects:{money:100},revealSecret:true},npc,10)`);
  assert.equal(rejected.attempt.success,false);assert.equal(rejected.effects,null);assert.equal(rejected.revealSecret,false);
});
test('长谈归档保留收尾和已结算结果，不重复发放收益',({run})=>{
  run(`logChapter=()=>{};checkAchievements=()=>{};renderPanel=()=>{};renderOptions=()=>{};let aftermathCall=null;runTurn=(...args)=>{aftermathCall=args;};
    S.player.money=1250;convo.msgs=Array.from({length:28},(_,i)=>({role:i%2?'them':'me',text:'第'+i+'句：'+('远行时的见闻。'.repeat(20))}));
    convo.msgs.push({role:'me',text:'先把旧事放下，今晚安心歇息吧'},{role:'them',text:'她在你身边坐下，终于说起明日想去看河边的花。'});
    convo.summary='相伴歇息，约定明日看花';convo.gains=['收到二百五十两银子'];endConvo();`);
  const recent=run('S.recent[S.recent.length-1].narrative');
  assert.match(recent,/前段略/);assert.match(recent,/河边的花/);assert.match(recent,/收到二百五十两银子/);assert.doesNotMatch(recent,/第0句/);
  assert.equal(run('S.player.money'),1250);assert.equal(run('convo'),null);assert.equal(run('S.stats.talks'),1);
  assert.equal(run('aftermathCall[1].months'),0);assert.equal(run('aftermathCall[1].convo.gains[0]'),'收到二百五十两银子');
});

console.log(`\n${passed} 项通过，${failed.length} 项失败（全为隔离规则回归，未调用真实模型）。`);
if(failed.length)process.exitCode=1;
