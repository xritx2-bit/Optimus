export function performanceController(now = Date.now) {
  const modes = ['quality','balanced','performance','emergency'];
  let mode = 'restore', tier = -1, candidate = -1, since = 0;
  return {
    select(value) {
      if (!['auto','restore',...modes].includes(value)) return false;
      mode = value; tier = value === 'auto' ? Math.max(0,tier) : modes.indexOf(value);
      candidate = -1; since = 0; return true;
    },
    sample(r) {
      if (mode !== 'auto') return;
      if (!r || ![r.cpu,r.ram,r.tps,r.mspt].every(Number.isFinite)) { candidate=-1; since=0; return; }
      const {cpu,ram,tps,mspt}=r;
      const target = cpu>=90 || ram>=92 || tps<15 || mspt>=67 ? 3 :
        cpu>=75 || ram>=85 || tps<18 || mspt>=50 ? 2 :
        cpu>=60 || ram>=70 || tps<19.5 || mspt>=35 ? 1 : 0;
      const next = target>tier ? tier+1 : target<tier ? tier-1 : tier;
      if(next===tier) {candidate=-1;since=0;return;}
      if(candidate!==next){candidate=next;since=now();return;}
      if(now()-since >= (next>tier ? 60000 : 300000)){tier=next;candidate=-1;since=0;}
    },
    state(){return {mode,profile:modes[tier] ?? 'restore'};}
  };
}
