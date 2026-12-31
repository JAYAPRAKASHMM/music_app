((root) => {
'use strict';
function parseLrc(input) {
 const out=[];
 for(const raw of String(input||'').split(/\r?\n/)){
  const tags=[...raw.matchAll(/\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
  const text=raw.replace(/\[[^\]]+\]/g,'').trim();
  if(!text) continue;
  for(const t of tags) out.push({time:Number(t[1])*60+Number(t[2])+(t[3]?Number('0.'+t[3]):0),text});
 }
 return out.sort((a,b)=>a.time-b.time);
}
function activeLineIndex(lines,seconds){let lo=0,hi=lines.length-1,found=-1;while(lo<=hi){const m=(lo+hi)>>1;if(lines[m].time<=seconds){found=m;lo=m+1;}else hi=m-1;}return found;}
const panel=document.getElementById('lyrics-panel'), body=document.getElementById('lyrics-lines'), status=document.getElementById('lyrics-status'), toggle=document.getElementById('lyrics-toggle');
let songKey='', lines=[], active=-1, request=0, auto=true;
function update(seconds){if(!auto||!lines.length)return;const next=activeLineIndex(lines,seconds);if(next===active)return;active=next;const nodes=body.querySelectorAll('.lyrics-line');nodes.forEach((n,i)=>{n.classList.toggle('active',i===next);n.classList.toggle('past',i<next);});if(nodes[next])nodes[next].scrollIntoView({block:'center',behavior:'smooth'});}
async function load(song){
 const title=String(song?.title||'').trim(), artist=String(song?.channelTitle||song?.artist||'').trim(), key=(title+'|'+artist).toLowerCase();
 if(!title||key===songKey)return;songKey=key;const id=++request;lines=[];active=-1;body.replaceChildren();panel.classList.remove('hidden');status.textContent='Finding lyrics…';
 let cache={};try{cache=JSON.parse(localStorage.getItem('musicjp_lyrics_cache_v1')||'{}');}catch(_){}
 if(cache[key]){show(cache[key]);return;}
 try{
  const q=new URLSearchParams({track_name:title,artist_name:artist});if(song.durationSeconds>0)q.set('duration',String(Math.round(song.durationSeconds)));
  const res=await fetch('https://lrclib.net/api/get?'+q.toString(),{headers:{Accept:'application/json'}});
  if(!res.ok)throw new Error(res.status===404?'No lyrics available for this track.':'Could not load lyrics. Check your connection.');
  const data=await res.json();if(id!==request)return;
  const synced=parseLrc(data.syncedLyrics||''), plain=String(data.plainLyrics||'').split(/\r?\n/).map(text=>({time:0,text:text.trim()})).filter(x=>x.text);
  const value={lines:synced.length?synced:plain,synced:!!synced.length};if(!value.lines.length)throw new Error('No lyrics available for this track.');
  cache[key]=value;const keys=Object.keys(cache);while(keys.length>40)delete cache[keys.shift()];try{localStorage.setItem('musicjp_lyrics_cache_v1',JSON.stringify(cache));}catch(_){}
  show(value);
 }catch(e){if(id===request)status.textContent=e.message;}
}
function show(value){lines=value.lines;active=-1;status.textContent=value.synced?'Synced lyrics':'Plain lyrics · not synchronized';body.replaceChildren();lines.forEach(line=>{const p=document.createElement('p');p.className='lyrics-line';p.textContent=line.text;body.appendChild(p);});}
toggle.addEventListener('click',()=>{auto=!auto;toggle.textContent=auto?'Auto-scroll on':'Auto-scroll off';toggle.setAttribute('aria-pressed',String(auto));});
document.getElementById('audio-player').addEventListener('timeupdate',e=>update(e.target.currentTime||0));
root.MusicJPLyrics={parseLrc,activeLineIndex,load,update};
})(window);
