import test from 'node:test';
import assert from 'node:assert/strict';
import { panelMonitor, TELEMETRY_CACHE_MS } from '../panel.mjs';
import { telemetryDisplay } from '../telemetry.mjs';
const env = {PANEL_URL:'https://panel.example.test', PANEL_SERVER_ID:'survival', PANEL_API_KEY:'test'};
const limits = {limits:{cpu:200,memory:4096,disk:8192}};
const resources = {resources:{cpu_absolute:100,memory_bytes:1073741824,disk_bytes:2147483648,uptime:180000}};
const success = data => ({ok:true,json:async()=>({attributes:data})});
test('Survival target only; last good sample survives DNS and HTTP failures; backoff and recovery', async()=>{
  let time=1000000, fail, calls=[], warnings=[];
  const p=panelMonitor(env,async(url)=>{
    calls.push(url);
    assert.ok(url.startsWith('https://panel.example.test/api/client/servers/survival'));
    if(fail==='DNS') throw Object.assign(new Error('DNS'),{cause:{code:'EAI_AGAIN'}});
    if(fail) return {ok:false,status:502};
    return success(url.endsWith('/resources')?resources:limits);
  },()=>time,{log(){},warn(...args){warnings.push(args)}});
  await p.poll();
  assert.equal(p.read().cpu,50);
  assert.equal(p.read().ram,25);
  const original=p.read();
  time+=30000;fail='DNS';await p.poll();
  assert.equal(p.read(),null);
  assert.deepEqual(p.cached(),original);
  const count=calls.length;
  time+=1000;await p.poll();assert.equal(calls.length,count);
  time+=29000;await p.poll();assert.equal(warnings.length,1);
  time+=60000;fail='HTTP';await p.poll();
  assert.equal(warnings.length,2);
  assert.equal(p.read(),null);
  time+=120000;fail=null;await p.poll();
  assert.equal(p.read().at,time);
  time+=TELEMETRY_CACHE_MS+1;
  assert.equal(p.cached(),null);
});
test('overlapping requests skipped and Retry-After respected',async()=>{
  let time=0, calls=0, finish;
  const pending=new Promise(resolve=>finish=resolve);
  const p=panelMonitor(env,async()=>{
    calls++;await pending;
    return {ok:false,status:429,headers:{get:()=> '180'}};
  },()=>time,{log(){},warn(){}});
  const first=p.poll(); await p.poll();assert.equal(calls,1);
  finish();await first;time=179999;await p.poll();assert.equal(calls,1);
  time=180000;await p.poll();assert.equal(calls,2);
});
test('optional metrics absent from a fresh sample are display-only, dated, bounded and reset on reconnect',()=>{
  let time=1000;
  const d=telemetryDisplay(()=>time);
  d.accept({at:time,ping:0,chunks:500,entities:0});
  time+=30000;
  const live={at:time,players:8,tps:20,mspt:30};
  const panel={at:1000,containerCpu:100,cpuQuota:200,cpu:50};
  const shown=d.read(live,panel);
  assert.equal(shown.ping,0);assert.equal(shown.chunks,500);assert.equal(shown.entities,0);
  assert.equal(shown.cpu,50);assert.equal(shown.staleMetrics.containerCpu,1000);
  assert.equal(live.cpu,undefined);assert.equal(live.ping,undefined);
  assert.equal(d.read({...live,cpu:5,containerCpu:10},panel).cpu,5);
  assert.equal(d.read(null,panel),null);
  time+=TELEMETRY_CACHE_MS;
  assert.deepEqual(d.read(live,panel),{...live,staleMetrics:{}});
  time=2000;d.reset();assert.equal(d.read(live,null).chunks,undefined);
});

import { dashboard } from '../cards.mjs';
test('dashboard labels cached values and missing Paper fields without false red alert',()=>{
  const r={at:1000000,players:8,capacity:100,tps:20,mspt:30,containerCpu:200,cpuQuota:200,cpu:100,staleMetrics:{containerCpu:900000}};
  const result=dashboard(r,'Online',{warn:75,red:90});
  assert.equal(result.title,'Survival vitals');
  assert.equal(result.color,0xffbb58);
  assert.match(result.fields.find(f=>f.name==='Container CPU').value,/cached/);
  assert.equal(result.fields.find(f=>f.name==='Mean ping').value,'Not reported');
});
