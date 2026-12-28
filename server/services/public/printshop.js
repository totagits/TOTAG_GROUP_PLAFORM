const tasks=[
 ['Reply to a customer','The client asks for 120 books by Tuesday. You have no delivery address or confirmed date. Which instruction can you give an AI assistant?',
 ['Promise Tuesday if the client replies today.','Acknowledge 120 books, ask for the address and leave the date open.','Copy the last client’s order and change the name.'],1,
 ['A reply cannot confirm stock or transport.','The draft can acknowledge the request without making a promise.','The old order could carry another client’s private details.'],
 'Write your own two-sentence reply. Check every number and promise before comparing.',
 'Thank you for requesting 120 books. Could you share the delivery address so we can check availability and confirm a date?'],
 ['Make a safe supplier file','A school sends pupil names, phone numbers and three class totals of 20, 35 and 25. What goes to the supplier?',
 ['The original workbook with the names hidden.','A screenshot showing every row.','A fresh file with 80 books and the specifications.'],2,
 ['A hidden column still holds information. Make a new file.','A screenshot could reveal phone numbers.','20 + 35 + 25 = 80. The supplier can quote without knowing who the pupils are.'],
 'Draft a short checklist for someone sending the attachment.',
 'Open the new file. Check every sheet. Confirm 80 books and the correct specifications. Check the recipient, attach only the new file and review it before sending.'],
 ['Build a cost comparison','For 100 books, A charges US$1.20 each plus US$12. B charges US$1.30 with delivery included. Which total is lower?',
 ['A at US$120','B at US$130','Both at US$132'],1,
 ['Add the delivery fee to A.','A costs US$132. B saves US$2 if the specifications match.','B includes delivery. No additional fee is due.'],
 'Enter 100 in the calculator. Then try 120 and 150. Explain why the preferred supplier changes.',
 'At 120 books both cost US$156. Above 120, A’s ten-cent saving on each book exceeds its US$12 delivery charge. At 150 books A saves US$3.'],
 ['Clarify a quotation','A supplier quotes for 48 pages. The order calls for 96. How do you compare the offers?',
 ['Ask for a revised quotation for 96 pages.','Double the price of the 48-page book.','Accept the lowest price immediately.'],0,
 ['A revised quote makes the comparison meaningful.','Binding and delivery may not double. Ask for the actual price.','The cheaper item would fail the page requirement.'],
 'Write the supplier a clarification request. Include the quantity, specification, destination, date and quote expiry.',
 'Please quote for 80 exercise books of 96 pages each, delivered to the school in Monrovia. Can you confirm Friday delivery, the total in US dollars and how long your quote is valid?'],
 ['Recover a slipping schedule','It is Wednesday afternoon. The stock confirmation has not arrived. What should the order owner do first?',
 ['Wait for the driver on Friday.','Mark the order ready because the supplier has quoted.','Check alternative stock and give the client an update time.'],2,
 ['Waiting leaves less time to find stock.','A price quotation does not confirm stock.','The team can investigate a backup without promising a date.'],
 'Write a handover for Mary, James and Ruth. Include what each person must produce.',
 'Mary obtains written stock confirmation or reports the delay today. James records the quantity and page count on Thursday. Ruth delivers only after clearance and returns a signed receipt.'],
 ['Test the cash requirement','The sale is US$140. Total costs are US$130, all due before delivery. The school offers US$90 upfront. How much additional cash is needed?',
 ['US$10','US$40','US$50'],1,
 ['US$10 is the margin before other expenses.','US$130 less the US$90 advance leaves US$40 to fund.','US$50 is the customer balance after the deposit.'],
 'Try a US$70 advance and US$130 advance below. Draft an acceptance condition that avoids an unfunded commitment.',
 'With US$70 upfront the gap is US$60. At US$130 it is zero. Confirm the agreed deposit, supplier terms and final payment date in writing before committing.']
];
export function practice(host,i){
 const [title,q,answers,key,reasons,task,model]=tasks[i];
 const lab=document.createElement("div");lab.className="printlab";
 const numbers=i===2?[["Books",80],["A · Unit price",1.20],["A · Delivery",12],["B · Unit price",1.30]]:i===5?[["Sale",140],["Books",112],["Packing",8],["Transport",10],["Advance",70]]:[];
 lab.innerHTML='<div class="tag">Practice • Fictional order</div><h3>'+title+'</h3><p>'+q+'</p>'+answers.map((a,j)=>'<button class="alt" type="button" data-choice="'+j+'">'+a+'</button>').join("")+
 '<p class="why" role="status">Choose one answer for feedback.</p>'+
 (numbers.length?'<h3>Try different figures · US dollars</h3><div class="figures">'+numbers.map(([name,n])=>'<label>'+name+'<input type="number" min="0" max="1000000" step="'+(name==="Books"&&i===2?"1":"0.01")+'" required value="'+n+'"></label>').join("")+'</div><output></output>':'')+
 '<label>'+task+'<textarea maxlength="2000" placeholder="Use fictional details only."></textarea></label><small>Your draft stays on this page. Save it before changing episodes.</small><details><summary>Compare with a sample</summary><p>'+model+'</p></details><button type="button" class="savecase">Save practice notes</button>';
 host.append(lab);
 const get=s=>lab.querySelector(s),choices=lab.querySelectorAll("[data-choice]");
 choices.forEach((b,j)=>b.onclick=()=>{
   choices.forEach(c=>c.setAttribute("aria-pressed",String(b===c)));
   get(".why").textContent=(j===key?"Correct. ":"Try again. ")+reasons[j];
 });
 if(numbers.length){
   const inputs=[...lab.querySelectorAll("input")],out=get("output");
   const usd=n=>"US$"+(n/100).toFixed(2);
   const calc=()=>{
     if(inputs.some(x=>!x.checkValidity())){out.textContent="Check your figures. Use non-negative amounts and whole book quantities.";return}
     const [a,b,c,d,e]=inputs.map(x=>Math.round(x.valueAsNumber*100));
     if(i===2){
       const A=a/100*b+c,B=a/100*d;
       out.textContent="A   "+usd(A)+"   •   B   "+usd(B)+"\n"+(A===B?"Same total":(A<B?"A":"B")+" saves "+usd(Math.abs(A-B)))+" with matching specifications.";
     }else{
       const cost=b+c+d;
       out.textContent=e>a?"The advance exceeds the sale.":"Costs   "+usd(cost)+"\nMargin before other expenses   "+usd(a-cost)+"\nCash gap   "+usd(Math.max(0,cost-e))+"\nBalance due   "+usd(a-e);
     }
   };
   inputs.forEach(x=>x.oninput=calc);calc();
 }
 get(".savecase").onclick=()=>{
   const a=document.createElement("a");
   a.download="TOTAG-practice-"+(i+1)+".txt";
   const report=[title,q,get('[aria-pressed=true]')?.textContent,get(".why").textContent,...numbers.map(([k],n)=>k+"  "+lab.querySelectorAll("input")[n].value),get("output")?.textContent,task,get("textarea").value].filter(Boolean);
   a.href=URL.createObjectURL(new Blob([report.join("\n\n")],{type:"text/plain"}));a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2500);
 };
}
export async function sample(host,request,esc){
 try{
  const {demo}=await request("/services/requests/sample/printshop");
  if(!demo||!host.isConnected)return;
  host.innerHTML='<div class="tag">Monrovia Print Shop · Free first episode</div><h2>'+esc(demo.episode)+'</h2><div class="casegrid"><div><video playsinline preload="metadata" controls src="/services/requests/sample/printshop/video"></video><details><summary>Read the transcript</summary><p class="copy">'+esc(demo.transcript)+'</p></details><h3>Follow one school order</h3><p>Six narrated episodes take you from a customer enquiry to a delivery plan. Compare supplier quotes in Excel and test whether a deposit will cover your costs.</p><a href="#offers">See course options ↓</a></div><div class="trycase"></div></div>';
  practice(host.querySelector(".trycase"),0);host.hidden=false;
 }catch{host.hidden=true}
}