import express from "express";
import {randomUUID} from "node:crypto";
import {readFileSync} from "node:fs";

const fields="id,sku,category,series,module_name,episode,position,transcript,published,revision,coalesce(length(media),0) as bytes";
const sort=" ORDER BY category,series,module_name,position,episode,id";
const max=16*1024*1024;
export function stream(r,res,mime,buf){
  res.set({"Accept-Ranges":"bytes","Cross-Origin-Resource-Policy":"same-origin","Cache-Control":"private, no-store","Content-Type":mime});
  const range=r.range(buf.length);
  if(range===-1||range===-2||range && (range.type!=="bytes"||range.length!==1)){
    res.set("Content-Range","bytes */"+buf.length).status(416).end();return;
  }
  if(!range){res.send(buf);return}
  const {start,end}=range[0];
  res.status(206).set("Content-Range","bytes "+start+"-"+end+"/"+buf.length).send(buf.subarray(start,end+1));
}
export function library({api,pool,wrap,guard,one,str,access,permit,transaction,throttle,pub}){
 const admin=r=>guard(r.scope==="all","Director access required.",403);
 const enrolled=async r=>{
    const o=await one(pool,"SELECT * FROM service_orders WHERE id=$1",r.params.id);
    if(o?.sku==="library"){
      permit(r,o);
      guard(o.status==="paid"&&!o.suspended&&Number(o.paid_at)+30*86400000>Date.now(),"Active video pass required.",403);
    }else await access(pool,r,o);
    return o;
 };
 api.get("/orders/:id/watch/:step",wrap(async(r,res)=>{
   const o=await enrolled(r), n=Number(r.params.step);
   guard(Number.isInteger(n)&&n>=0&&(o.sku==="library"?n<7:n<=o.progress&&n<(o.sku==="basics"?2:5)),"Unavailable episode.",403);
   stream(r,res,"video/mp4",readFileSync(pub+"/film-"+((o.sku==="practical"?2:0)+n)+".mp4"));
 }));
 api.get("/orders/:id/library",wrap(async r=>{
   const o=await enrolled(r);
   const rows=(await pool.query("SELECT "+fields+" FROM service_video WHERE (sku=$1 OR $1='library') AND published=1"+sort,[o.sku])).rows;
   if(o.sku==="library")rows.unshift(...["A better WhatsApp request","Check a public notice","Quote without guessing","Ask for the missing price","Write an honest CV","Compare delivered prices","Explain the balance"].map((episode,i)=>({step:i,category:"AI training",series:i<2?"AI fundamentals":"AI for everyday work",module_name:"Guided examples",position:i<2?i+1:i-1,episode})));
   return rows;
 }));
 api.get("/staff/library",wrap(async r=>{
   admin(r);
   return (await pool.query("SELECT "+fields+" FROM service_video"+sort)).rows;
 }));
 api.get(["/staff/library/:video","/orders/:id/library/:video"],wrap(async(r,res)=>{
   let row;
   if(r.scope){admin(r);row=await one(pool,"SELECT media,mime FROM service_video WHERE id=$1",r.params.video)}
   else{
     const o=await enrolled(r);
     row=await one(pool,"SELECT media,mime FROM service_video WHERE id=$1 AND published=1 AND (sku=$2 OR $2='library')",r.params.video,o.sku);
   }
   guard(row?.media,"Video unavailable.",404);
   stream(r,res,row.mime,row.media);
 }));
 api.post("/staff/library",wrap(async r=>{
   admin(r);throttle("edit:"+r.actor,120);
   const b=r.body, position=Number(b.position);
   guard(["basics","practical","library"].includes(b.sku)&&Number.isInteger(position)&&position>=1&&position<=9999,"Select a course and an episode number.");
   const values=[b.sku,str(b.category,1,70),str(b.series,1,90),str(b.module_name,1,90),str(b.episode,1,100),position,str(b.transcript,1,3500),Date.now(),r.actor];
   if(b.id){
     const row=await one(pool,"UPDATE service_video SET sku=$1,category=$2,series=$3,module_name=$4,episode=$5,position=$6,transcript=$7,updated=$8,editor=$9,revision=revision+1 WHERE id=$10 AND revision=$11 AND published=0 RETURNING id",...values,b.id,b.revision);
     guard(row,"Unpublish or refresh before editing.",409);return row;
   }
   return one(pool,"INSERT INTO service_video(sku,category,series,module_name,episode,position,transcript,updated,editor,id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id",...values,randomUUID());
 }));
 api.post("/staff/library/:video/:rev/state",wrap(async r=>{
   admin(r);
   const live=r.body.publish===true;
   guard(typeof r.body.publish==="boolean","Choose a publication state.");
   const row=await one(pool,"UPDATE service_video SET published=$1,updated=$2,editor=$3,revision=revision+1 WHERE id=$4 AND revision=$5 AND media IS NOT NULL RETURNING id",live?1:0,Date.now(),r.actor,r.params.video,r.params.rev);
   guard(row,"Upload a video and refresh before publishing.",409);return row;
 }));
 api.post("/staff/library/:video/:rev/media",(r,res,next)=>r.scope==="all"?next():res.sendStatus(403),
   express.raw({type:"application/octet-stream",limit:max}),wrap(async r=>{
   admin(r);throttle("video:"+r.actor,20);
   const buf=r.body;
   guard(Buffer.isBuffer(buf)&&buf.length>32,"Select a video.");
   const mime=buf.subarray(4,8).toString()==="ftyp"?"video/mp4":buf.readUInt32BE(0)===0x1a45dfa3?"video/webm":null;
   guard(mime,"Use MP4 or WebM.");
   return transaction(pool,async db=>{
     await db.query("LOCK TABLE service_video IN SHARE ROW EXCLUSIVE MODE");
     const used=await one(db,"SELECT SUM(length(media)) AS total FROM service_video WHERE id<>$1",r.params.video);
     guard(Number(used.total)+buf.length<=256*1024*1024,"Pilot storage is full. Contact TOTAG.");
     const row=await one(db,"UPDATE service_video SET media=$1,mime=$2,updated=$3,editor=$4,revision=revision+1 WHERE id=$5 AND revision=$6 AND published=0 RETURNING id",buf,mime,Date.now(),r.actor,r.params.video,r.params.rev);
     guard(row,"Unpublish or refresh before uploading.",409);return row;
   });
 }));
}
