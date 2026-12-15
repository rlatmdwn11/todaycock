'use strict';

window.TodayCockSchedule = (() => {
  const gradeScore = {S:5,A:4,B:3,C:2,D:1};

  const shuffle = (arr) => {
    const copy = [...arr];
    for(let i=copy.length-1;i>0;i--){
      const j=Math.floor(Math.random()*(i+1));
      [copy[i],copy[j]]=[copy[j],copy[i]];
    }
    return copy;
  };

  const pairKey = (a,b) => [a.id,b.id].sort().join('|');

  function validPair(a,b,matchType){
    if(matchType==='women') return a.gender==='여' && b.gender==='여';
    if(matchType==='men') return a.gender==='남' && b.gender==='남';
    if(matchType==='mixed') return a.gender!==b.gender;
    return true;
  }

  function chooseBestPair(pool, used, games, partners, matchType, settings){
    const candidates=[];
    for(let i=0;i<pool.length;i++){
      for(let j=i+1;j<pool.length;j++){
        const a=pool[i],b=pool[j];
        if(used.has(a.id)||used.has(b.id)) continue;
        if(!validPair(a,b,matchType)) continue;
        const balance=Math.abs((gradeScore[a.grade]||0)-(gradeScore[b.grade]||0));
        let score=Math.random();
        if(settings?.balanceGames!==false)score+=(games[a.id]||0)+(games[b.id]||0);
        if(settings?.minimizePartners!==false)score+=(partners[pairKey(a,b)]||0)*5;
        if(settings?.balanceGrade!==false)score+=balance*.25;
        candidates.push({pair:[a,b],score});
      }
    }
    candidates.sort((x,y)=>x.score-y.score);
    return candidates[0]?.pair||null;
  }

  // Partner-grade targets use eligible partners, excluding self and
  // compositions that cannot form two disjoint legal pairs.
  function gradeTargets(players,settings){
    const result=new Map();
    for(const p of players){
      const weights={};
      for(const q of players){
        if(p.id===q.id||!validPair(p,q,settings.matchType))continue;
        const rest=players.filter(x=>x.id!==p.id&&x.id!==q.id);
        const possible=rest.some(x=>rest.some(y=>x.id!==y.id&&x.grade===p.grade&&y.grade===q.grade&&validPair(x,y,settings.matchType)));
        if(possible)weights[q.grade]=(weights[q.grade]||0)+1;
      }
      const sum=Object.values(weights).reduce((a,b)=>a+b,0);
      result.set(p.id,Object.fromEntries(Object.entries(weights).map(([g,n])=>[g,n/sum])));
    }
    return result;
  }

  function createInternal(players, settings, randomMode){
    const games={},partners={},opponents={},encounters={},partnerGrades={};
    players.forEach(p=>{games[p.id]=0;partnerGrades[p.id]={};});
    const schedule=[]; let made=0;
    const targets=!randomMode&&settings.balanceGrade!==false?gradeTargets(players,settings):null;
    const target=settings.targetGames || settings.courts*settings.rounds;
    const byId=new Map(players.map(p=>[p.id,p]));
    const fixed=(settings.partialPairs||[])
      .filter(x=>x.a&&x.b&&x.a!==x.b&&Number(x.count)>0&&byId.has(x.a)&&byId.has(x.b))
      .map(x=>({a:x.a,b:x.b,target:Number(x.count),used:0}));

    const pkey=(a,b)=>[a.id,b.id].sort().join('|');
    const okey=(a,b)=>[a.id,b.id].sort().join('|');
    const comboKey=(a,b)=>[a.grade,b.grade].sort((x,y)=>(gradeScore[y]||0)-(gradeScore[x]||0)).join('');
    const strength=pair=>(gradeScore[pair[0].grade]||0)+(gradeScore[pair[1].grade]||0);

    function allPairs(used){
      const out=[];
      for(let i=0;i<players.length;i++)for(let j=i+1;j<players.length;j++){
        const a=players[i],b=players[j];
        if(used.has(a.id)||used.has(b.id)||!validPair(a,b,settings.matchType))continue;
        out.push([a,b]);
      }
      return out;
    }
    function forcedRuleFor(pair){
      const a=pair[0].id,b=pair[1].id;
      return fixed.find(x=>x.used<x.target&&((x.a===a&&x.b===b)||(x.a===b&&x.b===a)))||null;
    }
    function hasPendingForcedPlayer(p){
      return fixed.some(x=>x.used<x.target&&(x.a===p.id||x.b===p.id));
    }
    function pairHistoryScore(pair){
      if(randomMode)return Math.random();
      const [a,b]=pair;
      let score=Math.random()*.03;
      if(settings.balanceGames!==false)score+=((games[a.id]||0)+(games[b.id]||0))*300;
      if(settings.minimizePartners!==false)score+=(partners[pkey(a,b)]||0)*8;
      if(settings.balanceGrade!==false){
        const ca=(partnerGrades[a.id]&&partnerGrades[a.id][b.grade])||0;
        const cb=(partnerGrades[b.id]&&partnerGrades[b.id][a.grade])||0;
        if(targets){
          for(const [p,q,c] of [[a,b,ca],[b,a,cb]]){
            const ratio=targets.get(p.id)?.[q.grade]||0;
            const expected=((games[p.id]||0)+1)*ratio;
            score+=((c+1-expected)**2-(c-expected)**2)*65;
          }
        }else score+=(ca+cb)*5;
      }
      return score;
    }
    function matchupScore(a,b){
      const ca=comboKey(a[0],a[1]),cb=comboKey(b[0],b[1]);
      let score=0;
      if(settings.balanceGrade!==false){
        // Exact composition is the goal: AA-AA, AB-AB, BB-BB, etc.
        if(ca!==cb)score+=10000;
        score+=Math.abs(strength(a)-strength(b))*1000;
      }
      score+=pairHistoryScore(a)+pairHistoryScore(b);
      if(!randomMode){
        const group=[...a,...b];
        for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
          const seen=encounters[okey(group[i],group[j])]||0;
          score+=seen*seen*35;
        }
      }
      if(settings.minimizeOpponents!==false){
        for(const x of a)for(const y of b)score+=(opponents[okey(x,y)]||0)*4;
      }
      return score;
    }
    function candidateMatches(used){
      const pairs=allPairs(used),out=[];
      for(let i=0;i<pairs.length;i++)for(let j=i+1;j<pairs.length;j++){
        const a=pairs[i],b=pairs[j];
        if(a.some(p=>b.some(q=>q.id===p.id)))continue;
        const fa=forcedRuleFor(a),fb=forcedRuleFor(b);
        // Pending partial-fixed pairs get first priority; don't consume one member
        // in a different pair while its required pair can be scheduled.
        let forcedPriority=(fa?1:0)+(fb?1:0);
        const breaksPending=[...a,...b].some(p=>hasPendingForcedPlayer(p))&&!fa&&!fb;
        out.push({a,b,fa,fb,forcedPriority,breaksPending,score:matchupScore(a,b)});
      }
      out.sort((x,y)=>{
        if(x.forcedPriority!==y.forcedPriority)return y.forcedPriority-x.forcedPriority;
        if(x.breaksPending!==y.breaksPending)return Number(x.breaksPending)-Number(y.breaksPending);
        return x.score-y.score;
      });
      return out;
    }

    for(let round=1;round<=settings.rounds&&made<target;round++){
      const matches=[],used=new Set();
      for(let court=1;court<=settings.courts&&made<target;court++){
        let candidates=candidateMatches(used);
        if(!candidates.length)break;
        if(settings.balanceGrade!==false){
          // If an exact same-composition matchup exists, never choose AA-BB merely
          // because it improves another heuristic.
          const exact=candidates.filter(c=>comboKey(c.a[0],c.a[1])===comboKey(c.b[0],c.b[1]));
          const bestForced=candidates[0]?.forcedPriority||0;
          const exactForced=exact.filter(c=>c.forcedPriority===bestForced);
          if(exactForced.length)candidates=exactForced;
          else if(exact.length&&bestForced===0)candidates=exact;
        }
        const pick=candidates[0]; if(!pick)break;
        const {a:pairA,b:pairB}=pick;
        [...pairA,...pairB].forEach(p=>{used.add(p.id);games[p.id]=(games[p.id]||0)+1;});
        if(pick.fa)pick.fa.used++;
        if(pick.fb&&pick.fb!==pick.fa)pick.fb.used++;
        partners[pkey(...pairA)]=(partners[pkey(...pairA)]||0)+1;
        partners[pkey(...pairB)]=(partners[pkey(...pairB)]||0)+1;
        partnerGrades[pairA[0].id][pairA[1].grade]=(partnerGrades[pairA[0].id][pairA[1].grade]||0)+1;
        partnerGrades[pairA[1].id][pairA[0].grade]=(partnerGrades[pairA[1].id][pairA[0].grade]||0)+1;
        partnerGrades[pairB[0].id][pairB[1].grade]=(partnerGrades[pairB[0].id][pairB[1].grade]||0)+1;
        partnerGrades[pairB[1].id][pairB[0].grade]=(partnerGrades[pairB[1].id][pairB[0].grade]||0)+1;
        for(const x of pairA)for(const y of pairB)opponents[okey(x,y)]=(opponents[okey(x,y)]||0)+1;
        const group=[...pairA,...pairB];
        for(let i=0;i<group.length;i++)for(let j=i+1;j<group.length;j++){
          const key=okey(group[i],group[j]);encounters[key]=(encounters[key]||0)+1;
        }
        matches.push({court,team1:pairA,team2:pairB,score1:'',score2:''});made++;
      }
      if(matches.length)schedule.push({round,matches});
    }
    return schedule;
  }

  function resolveFixedPairs(players,settings,team,key){
    const byId=new Map(players.filter(p=>p.team===team).map(p=>[p.id,p]));
    return ((settings.fixedPairs||{})[key]||[]).map(ids=>ids.map(id=>byId.get(id)).filter(Boolean)).filter(pair=>pair.length===2);
  }

  function createFixed(players,settings){
    const pairs1=resolveFixedPairs(players,settings,'팀1','team1');
    const pairs2=resolveFixedPairs(players,settings,'팀2','team2');
    if(!pairs1.length||!pairs2.length)return [];
    const schedule=[];let made=0;
    const target=settings.targetGames||settings.courts*settings.rounds;
    const use1={},use2={},opponents={};
    for(let round=1;round<=settings.rounds&&made<target;round++){
      const matches=[],used1=new Set(),used2=new Set();
      for(let court=1;court<=settings.courts&&made<target;court++){
        const candidates=[];
        pairs1.forEach((a,i)=>pairs2.forEach((b,j)=>{
          if(used1.has(i)||used2.has(j))return;
          const key=`${i}|${j}`;
          const gradeA=a.reduce((s,p)=>s+(gradeScore[p.grade]||0),0),gradeB=b.reduce((s,p)=>s+(gradeScore[p.grade]||0),0);
          const score=(use1[i]||0)+(use2[j]||0)+(opponents[key]||0)*6+Math.abs(gradeA-gradeB)*.3+Math.random();
          candidates.push({i,j,a,b,key,score});
        }));
        candidates.sort((x,y)=>x.score-y.score);
        const pick=candidates[0];if(!pick)break;
        used1.add(pick.i);used2.add(pick.j);use1[pick.i]=(use1[pick.i]||0)+1;use2[pick.j]=(use2[pick.j]||0)+1;opponents[pick.key]=(opponents[pick.key]||0)+1;
        matches.push({court,team1:pick.a,team2:pick.b,score1:'',score2:''});made++;
      }
      if(matches.length)schedule.push({round,matches});
    }
    return schedule;
  }

  function createTeam(players, settings){
    const t1=players.filter(p=>p.team==='팀1');
    const t2=players.filter(p=>p.team==='팀2');
    const games={},partners={};
    players.forEach(p=>games[p.id]=0);
    const schedule=[];let made=0;
    const target=settings.targetGames || settings.courts*settings.rounds;
    for(let round=1;round<=settings.rounds && made<target;round++){
      const matches=[],used=new Set();
      for(let court=1;court<=settings.courts && made<target;court++){
        const pairA=chooseBestPair(t1,used,games,partners,settings.matchType,settings);if(!pairA)break;
        pairA.forEach(p=>used.add(p.id));
        const pairB=chooseBestPair(t2,used,games,partners,settings.matchType,settings);if(!pairB)break;
        [...pairA,...pairB].forEach(p=>{used.add(p.id);games[p.id]=(games[p.id]||0)+1});
        partners[pairKey(pairA[0],pairA[1])] = (partners[pairKey(pairA[0],pairA[1])]||0)+1;
        partners[pairKey(pairB[0],pairB[1])] = (partners[pairKey(pairB[0],pairB[1])]||0)+1;
        matches.push({court,team1:pairA,team2:pairB,score1:'',score2:''});made++;
      }
      if(matches.length)schedule.push({round,matches});
    }
    return schedule;
  }

  // Evaluate the entire draw, not only the next match. A locally fair choice can
  // leave some A players with 4 AA games and others with 2.
  function drawFairness(schedule,players,settings){
    const counts=new Map(players.map(p=>[p.id,{games:0,combinations:{},partners:{},opponents:{}}]));
    const gradeTotals={};
    for(const p of players)gradeTotals[p.grade]=(gradeTotals[p.grade]||0)+1;
    let mismatched=0;
    for(const round of schedule)for(const m of round.matches){
      const a=m.team1,b=m.team2;
      if([a,b].some(pair=>pair.length!==2))continue;
      const type=pair=>[pair[0].grade,pair[1].grade].sort().join('|');
      if(type(a)!==type(b))mismatched++;
      for(const pair of [a,b])for(const [p,q] of [[pair[0],pair[1]],[pair[1],pair[0]]]){
        const c=counts.get(p.id);if(!c)continue;
        c.games++;
        c.combinations[q.grade]=(c.combinations[q.grade]||0)+1;
        c.partners[q.id]=(c.partners[q.id]||0)+1;
      }
      for(const p of a)for(const q of b){
        const x=counts.get(p.id),y=counts.get(q.id);
        if(x)x.opponents[q.id]=(x.opponents[q.id]||0)+1;
        if(y)y.opponents[p.id]=(y.opponents[p.id]||0)+1;
      }
    }
    let score=settings.balanceGrade!==false?mismatched*100000:0;
    const expectedMatches=Math.min(settings.targetGames||settings.courts*settings.rounds,settings.courts*settings.rounds);
    score+=Math.max(0,expectedMatches-schedule.reduce((n,r)=>n+r.matches.length,0))*10000000;
    const values=[...counts.values()];
    const targets=settings.balanceGrade!==false?gradeTargets(players,settings):null;
    if(targets)for(const p of players){const c=counts.get(p.id),ratios=targets.get(p.id);if(!Object.keys(ratios).length)continue;for(const g of new Set([...Object.keys(ratios),...Object.keys(c.combinations)])){score+=((c.combinations[g]||0)-c.games*(ratios[g]||0))**2*1800;}}
    const average=values.reduce((sum,c)=>sum+c.games,0)/Math.max(1,values.length);
    if(settings.balanceGames!==false){
      const low=Math.floor(average),high=Math.ceil(average);
      for(const c of values){
        score+=Math.pow(c.games-average,2)*5000;
        score+=(Math.max(0,low-c.games)+Math.max(0,c.games-high))*100000000;
      }
    }
    if(settings.balanceGrade!==false){
      // Compare players of the SAME grade, ensuring AA/AB and BB/AB
      // participation is distributed evenly among those players.
      for(const grade of Object.keys(gradeTotals)){
        const members=players.filter(p=>p.grade===grade);
        const totalByPartnerGrade={};
        for(const p of members)for(const [other,n] of Object.entries(counts.get(p.id).combinations))totalByPartnerGrade[other]=(totalByPartnerGrade[other]||0)+n;
        for(const p of members)for(const other of Object.keys(totalByPartnerGrade)){
          const ideal=totalByPartnerGrade[other]/members.length;
          score+=Math.pow((counts.get(p.id).combinations[other]||0)-ideal,2)*900;
        }
      }
    }
    for(const c of values){
      if(settings.minimizePartners!==false)for(const n of Object.values(c.partners))score+=n*(n-1)*18;
      if(settings.minimizeOpponents!==false)for(const n of Object.values(c.opponents))score+=n*(n-1)*2;
    }
    return score;
  }

  function generate(players, settings){
    if(settings.mode==='fixed')return createFixed(players,settings);
    if(settings.mode==='team')return createTeam(players,settings);
    if(settings.mode==='random')return createInternal(players,settings,true);
    // Multi-start optimization: retain the best complete schedule, preserving
    // per-round no-duplicate participation and partial fixed-pair constraints.
    let best=null,bestScore=Infinity;
    const attempts=players.length<=16?48:players.length<=28?20:8;
    for(let i=0;i<attempts;i++){
      const candidate=createInternal(players,settings,false);
      const score=drawFairness(candidate,players,settings);
      if(score<bestScore){best=candidate;bestScore=score;}
      if(score===0)break;
    }
    return best||[];
  }

return {generate,validPair};
})();
