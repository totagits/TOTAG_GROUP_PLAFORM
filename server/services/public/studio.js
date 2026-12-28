// Original practice examples. Never include paid quiz keys here.
const examples=[["A better WhatsApp request","Write a message for our group.","The draft guesses a meeting place.","We meet at the market at 8.","The notes give no place or time.","Ask 3 helpers to register by Friday.","Mark the venue as unconfirmed.","Can three helpers join us?","Reply by Friday. Venue to follow.","Write for a youth group","The organiser needs three helpers. Replies are due Friday. No venue has been agreed.",["Three helpers","Reply by Friday","Venue to follow"],["Two helpers","Reply on Monday","Meet at the market"],"Include the number, deadline and unknown venue."],["Check a public notice","Office hours change this week.","Transport is still under review.","Closed Monday. Free rides for all.","Both claims go beyond the notes.","The memo says Tuesday at 2 pm.","Transport has no approval.","We close Tuesday at 2 pm.","Please plan your visit accordingly.","Repair an office notice","The signed memo confirms a Tuesday closure at 2 pm. No ride has been approved.",["Tuesday","2 pm","Leave out the ride"],["Monday","Noon","Promise free rides"],"Match each detail to the signed memo."],["Quote without guessing","A school requests 8 chairs.","Each chair costs US$25.","We can deliver today for US$200.","Stock and transport are unknown.","8 × US$25 = US$200","Separate the goods from delivery.","Eight chairs cost US$200.","Where should we quote delivery to?","Prepare a price reply","Eight chairs cost US$25 each. The school gave no address and stock is unconfirmed.",["US$200 for goods","Check stock","Ask for destination"],["US$225 for goods","Promise stock","Free delivery"],"Quote the goods and flag both uncertainties."],["Ask for the missing price","The quote covers 12 boxes.","Delivery to Ganta is missing.","Can you send details soon?","Neither the cost nor deadline is clear.","Ask for the delivered total.","Request a reply by Tuesday.","Please quote 12 boxes to Ganta.","Include transport and reply by Tuesday.","Write to a supplier","A quote for 12 boxes omits transport to Ganta. You need a response by Tuesday.",["12 boxes","Total to Ganta","Reply by Tuesday"],["20 boxes","Unit price only","Reply soon"],"Use a specific quantity, destination and deadline."],["Write an honest CV","A vacancy asks for Excel.","The applicant has a paper ledger.","Expert in Excel and inventory.","The record only proves stock counts.","Weekly counts are documented.","Ask about spreadsheet experience.","Counted stock every Friday.","Recorded quantities in a ledger.","Match evidence to a job","The applicant counted supplies each Friday and kept a paper ledger. The vacancy asks for Excel.",["Weekly stock counts","Paper ledger","Ask about Excel"],["Daily audits","Digital database","Claim Excel skills"],"Support each claim with evidence."],["Compare delivered prices","A offers 10 bags at US$8.","B offers US$95 delivered.","Choose A at US$80.","That leaves out the truck fare.","A adds US$20 transport.","US$80 + US$20 = US$100","B costs US$95 delivered.","That saves US$5 on this order.","Compare two suppliers","A charges US$8 per bag for ten bags plus US$20 transport. B charges US$95 delivered.",["A totals US$100","Choose B","Save US$5"],["A totals US$80","Choose A","Save US$15"],"Compare the cost at your door."],["Explain the balance","Sales come to US$90.","Listed costs total US$55.","Net profit is US$35.","The shop has not included rent.","US$90 less US$55 leaves US$35.","Rent could reduce that balance.","US$35 remains before rent.","Confirm rent before stating profit.","Review the shop report","Sales total US$90, known expenses US$55. Rent is missing from the report.",["US$35 balance","Before rent","Ask for rent"],["US$45 balance","Final profit","Publish as final"],"Identify the balance and its limitation."]];
const escape=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
let speaking=false;
export function silence(){
  if(speaking) window.speechSynthesis?.cancel();
  speaking=false;
}
export function studio(i,url="/service-assets/film-0.mp4"){
  const ex=examples[i];
  return '<div class="studio"><div class="watch"><div class="tag">01 &nbsp; Watch · 24 seconds</div><h2>'+escape(ex[0])+'</h2>'+
  '<video playsinline muted controls preload="metadata" aria-label="'+escape(ex[0])+'" src="'+escape(url)+'#t=0.1"></video>'+
  '<div class="chapters">'+['Source','First draft','Check','Revision'].map((label,n)=>'<button type="button" class="alt" data-cue="'+n+'">'+label+'</button>').join('')+'</div>'+
  '<details><summary>Read the walkthrough</summary>'+['Source','First draft','Check','Revision'].map((k,j)=>'<p><strong>'+k+'</strong><br>'+escape(ex[j*2+1]+' '+ex[j*2+2])+'</p>').join('')+'</details>'+
  ('speechSynthesis' in window?'<button type="button" class="alt" data-voice>Read aloud</button>':'')+'</div>'+
  '<div class="work"><div class="tag">02 &nbsp; Your turn</div><h2>'+escape(ex[9])+'</h2><p>'+escape(ex[10])+'</p><p><b>Pick one detail per row.</b> '+escape(ex[13])+'</p>'+
  ex[11].map((v,j)=>'<div class="pair" role="group" aria-label="Choice '+(j+1)+'">'+[v,ex[12][j]].sort((a,b)=>a.localeCompare(b)).map(t=>'<button type="button" aria-pressed="false" class="option" data-pick="'+j+'">'+escape(t)+'</button>').join('')+'</div>').join('')+
  '<div class="coach" role="status">Choose a detail to see how it changes your draft.</div><button class="alt" type="button" data-reset>Start over</button></div></div>';
}
export function engage(i){
 const zone=document.querySelector(".studio"),ex=examples[i],picks=[],video=zone.querySelector("video"),coach=zone.querySelector(".coach");
 video.onplay=()=>silence();
 zone.onclick=e=>{
   const b=e.target.closest("button"); if(!b)return;
   const k=b.dataset;
   if(k.cue!==undefined){ video.currentTime=Number(k.cue)*6;video.play().catch(()=>{coach.textContent="Press play or open the written walkthrough."});return; }
   if(k.voice!==undefined){
     if(speaking){silence();b.textContent="Read aloud";return}
     video.pause();
     const speech=new SpeechSynthesisUtterance(ex.slice(0,9).join(". ").replaceAll("US$","US dollars "));
     const voices=speechSynthesis.getVoices();
     const voice=['en-LR','en-NG','en-GH','en-ZA','en-GB'].map(lang=>voices.find(v=>v.lang===lang)).find(Boolean);
     if(voice)speech.voice=voice;else speech.lang="en-NG";
     speech.rate=.91;speaking=true;b.textContent="Stop reading";
     speech.onend=()=>{speaking=false;b.textContent="Read aloud"};
     speech.onerror=()=>{speech.onend();b.textContent="Read aloud"};
     speechSynthesis.speak(speech);return;
   }
   if(k.reset!==undefined){
     picks.length=0;
     zone.querySelectorAll(".option").forEach(v=>{v.setAttribute("aria-pressed","false");v.removeAttribute("data-valid")});
     coach.textContent="Ready for another attempt.";return;
   }
   if(k.pick===undefined)return;
   const j=Number(k.pick);picks[j]=b.textContent;
   b.parentElement.querySelectorAll("button").forEach(v=>{v.setAttribute("aria-pressed",String(v===b));v.removeAttribute("data-valid")});
   const correct=picks[j]===ex[11][j];b.dataset.valid=String(correct);
   const score=picks.filter((v,n)=>v===ex[11][n]).length;
   coach.textContent=score+" / 3 correct. "+(score===3?"Ready to use. "+ex[7]+" "+ex[8]:correct?"That matches the notes. Check the other rows.":"Check the notes again. "+ex[13])+"\nYour choices — "+picks.filter(Boolean).join(" · ");
 };
}
window.addEventListener("pagehide",silence);
