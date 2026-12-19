import {test} from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {readFileSync} from 'node:fs'
import {runAI,aiStatus,countCloud} from '../backend/agent.mjs'
const env={MARK_AI_URL:'https://example.org/v1/chat/completions',MARK_AI_KEY:'test-token',MARK_AI_MODEL:'test'}
const one={answers:['和妈妈一起看晚霞'],consent:true}
const ok=()=>true
const reply=obj=>Response.json({choices:[{message:{content:JSON.stringify(obj)}}]})

test('No consent, malformed payloads, disabled service and exhausted quota send nothing',async()=>{
 let calls=0
 const send=()=>{calls++}
 for(const request of [{...one,consent:false},{...one,pass:'test'},{...one,image:'file'},{...one,answers:['第一问','第二问']},{...one,answers:[' ']},{...one,answers:['x'.repeat(121)]}]){
   assert.equal((await runAI(request,env,ok,send))[0],400)
 }
 assert.equal((await runAI(one,{},ok,send))[0],503)
 assert.equal((await runAI(one,env,()=>false,send))[0],429)
 assert.equal(calls,0)
 assert.deepEqual(aiStatus(env),{local:false,available:true,provider:'example.org',model:'test'})
 assert.equal(aiStatus({...env,MARK_AI_URL:'http://example.org'}).available,false)
})
test('Follow-ups carry only the answers. Provider failures and HTML are never echoed',async()=>{
 let msg
 const response=await runAI(one,env,ok,(url,opts)=>{
  msg={url,opts}
  return reply({question:'晚霞让你想起了什么？',future:'十年后你还记得吗？',focus:'晚霞',scene:'sunset'})
 })
 assert.equal(msg.url,env.MARK_AI_URL)
 assert.equal(msg.opts.headers.Authorization,'Bearer test-token')
 assert.ok(msg.opts.body.includes(one.answers[0])&&!msg.opts.body.includes(env.MARK_AI_KEY))
 assert.equal(response[0],200)
 assert.equal(response[1].question,'晚霞让你想起了什么？')
 assert.match(response[1].opening,/晚霞/)
 for(const send of [()=>reply({question:'<img>'}),()=>{throw Error('sensitive')},()=>new Response('sensitive',{status:403})]){
   const r=await runAI(one,env,ok,send)
   assert.equal(r[0],503);assert.ok(!JSON.stringify(r).includes('sensitive'))
 }
})
test('Model can select a scene but cannot insert fictional events into the letter',async()=>{
 const answers=one.answers
 const [status,v]=await runAI({answers,consent:true},env,ok,()=>reply({question:'当时有什么感受？',future:'给十年后的你留句话好吗？',focus:'下雨',letter:'编造的对白',scene:'sunset'}))
 assert.equal(status,200);assert.equal(v.scene,'sunset')
 assert.doesNotMatch(v.opening,/下雨|编造/)
 assert.equal(v.letter,undefined)
})
test('Cloud quota stores one count, respects a daily ceiling and resets on day change',async()=>{
 const db=new DatabaseSync(':memory:')
 db.exec(readFileSync(new URL('../cloud/0001_ai.sql',import.meta.url),'utf8'))
 const DB={prepare:q=>({bind:(...args)=>({run:()=>({meta:db.prepare(q).run(...args)})})})}
 const cfg={DB,MARK_AI_LIMIT:2}
 assert.equal(await countCloud(cfg),true);assert.equal(await countCloud(cfg),true);assert.equal(await countCloud(cfg),false)
 db.exec('UPDATE agent_usage SET day=day-1')
 assert.equal(await countCloud(cfg),true)
 assert.equal(db.prepare('SELECT SUM(total) AS n FROM agent_usage').get().n,1)
 db.close()
})
