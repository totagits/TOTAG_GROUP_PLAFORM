import {readFileSync} from "node:fs";
export const episodes=[
  {
    "episode": "Write a reliable AI reply",
    "subject": "AI at work",
    "transcript": "Imagine you run a small printing business in Monrovia. A school wants eighty exercise books by Friday. You ask an AI assistant to reply. It says, yes, we can deliver. What went wrong?\n\nThe school asked for Friday. Your team never promised Friday. Try this instruction instead. Draft a short reply to the school. Confirm the quantity. Ask for the delivery address. Leave the date open.\n\nNow read the draft. Thank you for requesting eighty exercise books. Where should we deliver them? We will check our schedule and confirm the date. Before sending, check every promise against your notes."
  },
  {
    "episode": "Share only what is needed",
    "subject": "Digital literacy",
    "transcript": "Before you share a file, take a second look. Our school sent a spreadsheet with the names of pupils, phone numbers and the quantity needed for each class. Which details belong in a supplier enquiry?\n\nMake a new file. Copy only the book specifications and quantities. In this example, one class needs thirty books and another needs fifty. Add them together. The supplier needs just the total, eighty.\n\nOpen the new file and check it again. Do you see any names or numbers that identify people? Check every sheet. Then confirm the recipient and attach only the new file. Keep the original private."
  },
  {
    "episode": "Compare delivered prices",
    "subject": "Microsoft Excel",
    "transcript": "Two suppliers have replied. The first offers each book for one dollar and twenty cents, plus twelve dollars for delivery. The second asks one dollar and thirty cents per book, with delivery included. Which costs less?\n\nOpen Excel. Put the quantity in column B, the unit price in C, and delivery in D. In cell E two, type equals, B two, times C two, plus D two. Press Enter.\n\nCopy the formula down one row. The first offer totals a hundred and eight dollars. The second totals a hundred and four. The higher unit price saves four dollars on this order. Check the currency before comparing."
  },
  {
    "episode": "Check the specifications",
    "subject": "Procurement",
    "transcript": "Before you accept the cheaper quote, check what you are buying. Our school requested eighty exercise books, each with ninety-six pages. Supplier B quoted a hundred and four US dollars, delivered. Look at the details.\n\nThe quote says eighty books, but it says nothing about the page count. Ask the supplier to confirm ninety-six pages per book, the delivery address, the date, and how long the price will hold.\n\nSuppose the reply says forty-eight pages. Would you still accept? Pause here and decide. The price covers a different product. Ask for a revised quote. Compare again only when both suppliers offer the same specification."
  },
  {
    "episode": "Plan a Friday delivery",
    "subject": "Project management",
    "transcript": "The school has confirmed its address. A supplier has confirmed the right books. Now we need a plan. Work backwards from Friday. Who will check the books, who will deliver them, and what could delay the job?\n\nAssign one owner to each task. On Wednesday, Mary confirms stock in writing. On Thursday, James counts the books and checks the page count. On Friday, Ruth delivers and gets a signed receipt.\n\nNow change one fact. It is Wednesday afternoon and stock is still unconfirmed. Mark the job at risk. Mary calls the backup supplier. Tell the school when to expect an update, and wait for confirmation before promising delivery."
  },
  {
    "episode": "Can you fund the order?",
    "subject": "Entrepreneurship",
    "transcript": "The school offers a hundred and forty US dollars for the order. Our revised supplier quote is a hundred and twelve dollars. Packing costs eight dollars. Transport to the school costs ten. How much remains?\n\nStart with the sale. Subtract the books, packing and transport. That leaves ten dollars before any other expenses. Now suppose the school pays half in advance. How much cash must the business find before delivery?\n\nThe advance is seventy dollars. If all three costs are due first, you need another sixty dollars. A positive margin does not pay today's bills. Before accepting, confirm the deposit, the supplier's terms and when the balance will arrive."
  }
];
export async function seedPrintShop(db){
  for (const [i,v] of episodes.entries()){
    const id="printshop-v1-"+i;
    if((await db.query("SELECT id FROM service_video WHERE id=$1",[id])).rows.length)continue;
    await db.query("INSERT INTO service_video(id,sku,category,series,module_name,episode,position,transcript,published,mime,media,updated,editor) VALUES($1,$2,$3,$4,$5,$6,$7,$8,1,'video/mp4',$9,$10,'TOTAG Academy') ON CONFLICT(id) DO NOTHING",
    [id,i<2?'basics':'practical','Business skills','Monrovia Print Shop',['01 · Customer requests','02 · Supplier selection','03 · Delivery and cash flow'][Math.floor(i/2)],v.episode,i+1,v.transcript,readFileSync('server/services/printshop/'+i+'.mp4'),Date.now()]);
  }
}
