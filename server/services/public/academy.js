import {practice} from "./printshop.js";
const names=["A better WhatsApp request","Check a public notice","Quote without guessing","Ask for the missing price","Write an honest CV","Compare delivered prices","Explain the balance"];
export async function openLibrary({main,request,esc,notify,admin,base,course}){
 const url=base+"/library";
 let clips=await request(url);
 if(!admin && course.sku!=="library"){
   const start=course.sku==="basics"?0:2;
   const built=names.slice(start,start+Math.min(course.total,Number(course.progress)+1)).map((episode,step)=>({episode,step,position:step+1,category:"AI training",series:start?"AI for everyday work":"AI fundamentals",module_name:"Unlocked lessons"}));
   clips=built.concat(clips);
 }
 main.innerHTML='<div class="bar"><button class="alt" data-action="refresh">← Back to workspace</button></div><section class="academy"><div class="tag">TOTAG Academy</div><h1>'+(admin?"Video studio":"Video library")+'</h1><p id="usage">'+(admin?'Save a draft, attach a short video, preview it and publish. All published videos are included in the 30-day pass. '+(clips.reduce((n,v)=>n+Number(v.bytes),0)/1048576).toFixed(1)+' of 256 MB used.':'Choose a module and select an episode to watch. Use the player controls for full screen.')+'</p>'+(admin?'<button id="newclip">+ Create episode</button>':'')+'</section><div class="cinema"><section id="screen"></section><section id="shelf"><h2>Browse episodes</h2><label>Search the library<input id="findclip" type="search" placeholder="Course, module or topic"></label><div id="titles"></div></section></div>';
 if(!admin)clips.sort((a,b)=>Number(Boolean(b.id?.startsWith("printshop-v1-")))-Number(Boolean(a.id?.startsWith("printshop-v1-"))));
 const $=id=>document.getElementById(id), screen=$("screen");
 function list(){
   const term=$("findclip").value.toLowerCase();
   const groups=new Map();
   clips.forEach((v,i)=>{
     const k=[v.category,v.series,v.module_name].join(" / ");
     if(!(k+" "+v.episode).toLowerCase().includes(term))return;
     if(!groups.has(k))groups.set(k,[]);
     groups.get(k).push('<button class="alt" data-clip="'+i+'">'+(admin?(v.published?"Published · ":"Draft · "):"")+v.position+'. '+esc(v.episode)+'</button>');
   });
   $("titles").innerHTML=Array.from(groups,([k,buttons])=>'<details open><summary>'+esc(k)+'</summary>'+buttons.join("")+'</details>').join("")||"<p>No matching episodes.</p>";
 }
 function view(v){
   const src=v.step!=null?base+"/watch/"+v.step:url+"/"+v.id;
   screen.innerHTML='<div class="tag">'+esc(v.series)+'</div><h2>'+esc(v.episode)+'</h2>'+
    (v.step!=null||Number(v.bytes)?'<video controls playsinline preload="metadata" controlslist="nodownload" src="'+esc(src)+'"></video>':"<p>Attach a video to preview this draft.</p>")+
    (v.transcript?'<details><summary>Transcript</summary><p class="copy">'+esc(v.transcript)+'</p></details>':'');
   const video=screen.querySelector("video");
   if(video&&!admin){
     const at=clips.indexOf(v);
     screen.insertAdjacentHTML("beforeend",'<div class="bar"><button class="alt" id="prevclip">← Previous</button><button id="nextclip">Next episode →</button></div>');
     $("prevclip").disabled=at===0;$("nextclip").disabled=at===clips.length-1;
     $("prevclip").onclick=()=>view(clips[at-1]);$("nextclip").onclick=()=>view(clips[at+1]);
   }
   if(/^printshop-v1-[0-5]$/.test(v.id)&&v.revision===1){
     if(!admin)practice(screen,Number(v.id.slice(-1)));
     else if(v.id==="printshop-v1-0")screen.insertAdjacentHTML("beforeend","<p>This episode also appears as the public preview. Unpublishing it removes that preview. A replacement stays private.</p>");
   }
   if(video)video.onerror=()=>notify("Playback unavailable. Refresh your access or try another browser.");
   if(admin){
     if(!v.published){
       screen.insertAdjacentHTML("beforeend",'<button id="editclip" class="alt">Edit details</button><form id="uploadclip"><label>MP4 or WebM · up to 16 MB<input name="file" type="file" accept="video/mp4,video/webm" required></label><button>'+(v.bytes?"Replace video":"Upload video")+'</button></form>');
       $("editclip").onclick=()=>edit(v);
       $("uploadclip").onsubmit=ev=>{
         ev.preventDefault();ev.stopPropagation();
         const file=ev.target.elements.file.files[0];
         if(file.size>16777216)return notify("Choose a file under 16 MB.");
         save(url+"/"+v.id+"/"+v.revision+"/media",null,file);
       };
     }
     if(v.bytes){
       screen.insertAdjacentHTML("beforeend",'<button id="release">'+(v.published?"Unpublish":"Publish episode")+'</button>');
       $("release").onclick=()=>save(url+"/"+v.id+"/"+v.revision+"/state",{publish:!v.published});
     }
   }
   screen.scrollIntoView({block:"nearest"});
 }
 let busy=false;
 async function save(endpoint,data,file){
   if(busy)return;
   busy=true;
   try{
     const saved=await request(endpoint,data,file);
     clips=await request(url);
     if(!$("titles"))return;
     $("usage").textContent="All published videos are included in the 30-day pass. "+(clips.reduce((n,v)=>n+Number(v.bytes),0)/1048576).toFixed(1)+" of 256 MB used.";
     $("findclip").value="";list();view(clips.find(v=>v.id===saved.id));notify("Library updated.");
   }catch(err){notify(err.message)}finally{busy=false}
 }
 function edit(v={}){
   const input=(key,label,max)=>'<label>'+label+'<input required name="'+key+'" maxlength="'+max+'" value="'+esc(v[key])+'"></label>';
   screen.innerHTML='<h2>Episode details</h2><form id="editor">'+input("category","Category",70)+input("series","Course title",90)+input("module_name","Module",90)+input("episode","Episode title",100)+
   '<label>Episode number<input name="position" type="number" min="1" max="9999" value="'+(v.position||1)+'" required></label><label>Audience<select name="sku"><option value="library">Video pass only</option><option value="basics">Pass + AI fundamentals</option><option value="practical">Pass + AI for everyday work</option></select></label><label>Transcript or lesson script<textarea name="transcript" maxlength="3500" required>'+esc(v.transcript)+'</textarea></label><button>Save draft</button></form><p>Attach your own video after saving, or turn a short script into a silent video with one slide per line.</p><button id="generate" class="alt">Generate video from script</button><div id="result"></div>';
   $("editor").elements.sku.value=v.sku||"library";
   $("editor").onsubmit=ev=>{
     ev.stopPropagation();ev.preventDefault();
     save(url,{...Object.fromEntries(new FormData(ev.target)),id:v.id,revision:v.revision});
   };
   $("generate").onclick=()=>generate($("editor").elements.transcript.value,$("result"),$("generate"));
   screen.scrollIntoView({block:"start"});
 }
 $("findclip").oninput=list;
 $("titles").onclick=e=>{if(e.target.dataset.clip!=null)view(clips[Number(e.target.dataset.clip)])};
 if(admin)$("newclip").onclick=()=>edit();
 list();if(clips.length)view(clips[0]);else if(admin)edit();else screen.textContent="No videos are available yet.";
 window.scrollTo(0,0);
}
function generate(text,out,button){
 const lines=text.split("\n").map(t=>t.trim()).filter(Boolean);
 if(!lines.length||lines.length>12||lines.some(t=>t.length>105))return out.textContent="Use 1 to 12 lines, each up to 105 characters.";
 const canvas=document.createElement("canvas");canvas.width=960;canvas.height=540;
 if(!window.MediaRecorder||!canvas.captureStream)return out.textContent="Your browser can upload videos but cannot record slides.";
 const mime=["video/mp4","video/webm"].find(t=>MediaRecorder.isTypeSupported(t));
 if(!mime)return out.textContent="Use a browser with MP4 or WebM recording.";
 const ctx=canvas.getContext("2d"),stream=canvas.captureStream(10),rec=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:550000}),parts=[];
 button.disabled=true;out.replaceChildren(canvas);let i=0;
 rec.ondataavailable=e=>parts.push(e.data);
 rec.onstop=()=>{
   stream.getTracks().forEach(t=>t.stop());button.disabled=false;
   if(!out.isConnected||!parts.length)return;
   const a=document.createElement("a");a.className="btn";a.href=URL.createObjectURL(new Blob(parts,{type:mime}));
   a.download="TOTAG-Academy."+mime.split("/")[1];a.textContent="Download video to upload to your draft";out.append(a);
   setTimeout(()=>URL.revokeObjectURL(a.href),600000);
 };
 function draw(){
   if(!out.isConnected||i>=lines.length){rec.stop();return}
   ctx.fillStyle="#102639";ctx.fillRect(0,0,960,540);ctx.fillStyle="#60e1b4";ctx.font="bold 28px sans-serif";ctx.fillText("TOTAG   /   ACADEMY",58,75);
   ctx.fillText((i+1)+" / "+lines.length,790,75);ctx.fillStyle="white";ctx.font="bold 40px sans-serif";
   let y=176;for(const line of lines[i].match(/.{1,30}(?:\s|$)|.{1,30}/g)){ctx.fillText(line.trim(),58,y,838);y+=62}
   ctx.fillStyle="#60e1b4";ctx.fillRect(0,524,960*(i+1)/lines.length,16);i++;setTimeout(draw,6000);
 }
 rec.start();draw();
 const tick=setInterval(()=>{if(rec.state==="inactive"){clearInterval(tick);return}ctx.fillStyle="#60e1b4";ctx.fillRect(0,0,1,1)},250);
}
