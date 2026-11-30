// chatbot.js - Fast Gemini chat assistant with strict timeouts. Runs in the browser (no backend).
// DEMO ONLY: the key is saved in this browser's localStorage so it is never committed to GitHub.
const GEMINI_KEY_STORAGE="gemini_api_key";
const GEMINI_MODELS=["gemini-3.5-flash-lite","gemini-3.8-flash","gemini-2.5-flash"]; // tries in order
const TIMEOUT_MS=12000; // 12-second max wait per request (prevents 5-minute browser hangs)
const MAX_TURNS=3, MAX_STEPS=4;
const GEMINI_URL=m=>`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

function getGeminiApiKey(){
 let k=localStorage.getItem(GEMINI_KEY_STORAGE);
 if(!k){
  k=prompt("Enter your Gemini API key for this demo device:");
  if(k&&k.trim())localStorage.setItem(GEMINI_KEY_STORAGE,k.trim());
 }
 return(localStorage.getItem(GEMINI_KEY_STORAGE)||"").trim();
}

// Uses globals from the other scripts: DB, save(), room(), SCHED, ENV, KNN, HISTORY, EVAL, predStatus(), U, h, $, TYPES, EQUIP, DAY_NAMES.
let busy=false, preferredModel=0;const turns=[];

// ---------- 1. Live website data, sent with every message ----------
function siteState(){return JSON.stringify({
 rooms:DB.rooms.map(r=>{const t=ENV.current(r.id);return{id:r.id,building:r.building,type:r.type,capacity:r.cap,equipment:r.equip,occ:r.occ,temp_c:t,temp_status:ENV.state(t)}}),
 schedules:DB.schedules.map(s=>({subject:s.name,course:s.course||"",day:DAY_NAMES[s.day],start:s.start,end:s.end,students:s.att,room:s.room})),
 room_types:TYPES,equipment_options:EQUIP,
 prediction_eval:{test_records:EVAL.n,mae:+EVAL.mae.toFixed(2),rmse:+EVAL.rmse.toFixed(2)}})}
function systemText(){return `You are the assistant of "Campus Space Intelligence", a demo room-management website. All data is simulated.
Rules:
- Answer only from the site data below or from tool results. Never invent rooms, schedules or temperatures.
- To find free rooms use get_available_rooms. To book use assign_room, only after the user clearly asks for it and you know the subject, day, start time, end time and number of students (ask for anything missing in one short question). For occupancy estimates use predict_occupancy.
- Say a room was assigned only if assign_room returned success. If it fails, explain why in plain words.
- Tool times are 24-hour HH:MM; show times to the user like 8:00 AM. Days are Monday to Friday.
- Reply in short plain text, no markdown. Assignments are suggestions that staff can review and remove on the Room Scheduling tab.
SITE DATA:
${siteState()}`}

// ---------- 2. Tools the model can call ----------
const timeProp={type:"string",description:"24-hour time HH:MM, for example 14:30"},dayProp={type:"string",description:"Monday, Tuesday, Wednesday, Thursday or Friday"};
const DECLS=[
 {name:"get_available_rooms",description:"List rooms that match the filters. If day, start_time and end_time are all given, only rooms free at that time are listed as available.",
  parameters:{type:"object",properties:{day:dayProp,start_time:timeProp,end_time:timeProp,min_capacity:{type:"integer",description:"Minimum number of seats"},room_type:{type:"string",enum:TYPES},equipment:{type:"array",items:{type:"string",enum:EQUIP}}}}},
 {name:"assign_room",description:"Book a room for a class. Saves the schedule on the website. If room_id is omitted the best-fitting free room is chosen.",
  parameters:{type:"object",properties:{subject:{type:"string"},course:{type:"string",description:"Course, year and section, e.g. BSCS - 1D (optional)"},day:dayProp,start_time:timeProp,end_time:timeProp,students:{type:"integer"},room_id:{type:"string",description:"Optional, e.g. OB-101"},room_type:{type:"string",enum:TYPES},equipment:{type:"array",items:{type:"string",enum:EQUIP}}},required:["subject","day","start_time","end_time","students"]}},
 {name:"predict_occupancy",description:"Estimate how many people will use a room, from past simulated records.",
  parameters:{type:"object",properties:{room_id:{type:"string"},day:dayProp,time:timeProp,class_scheduled:{type:"boolean"},students:{type:"integer",description:"Expected students if a class is scheduled"}},required:["room_id","day","time","class_scheduled"]}}];

const dayIdx=x=>{const k=String(x||"").trim().slice(0,3).toLowerCase();return k?DAY_NAMES.findIndex(d=>d.slice(0,3).toLowerCase()===k):-1};
const findRoom=id=>DB.rooms.find(r=>r.id.toLowerCase()===String(id||"").trim().toLowerCase());
const TOOLS={
 get_available_rooms(a){const day=dayIdx(a.day),timed=day>=0&&U.toMin(a.start_time)>=0&&U.toMin(a.end_time)>U.toMin(a.start_time);
  const ev={day,start:a.start_time,end:a.end_time,att:a.min_capacity||1,type:a.room_type||"",equip:a.equipment||[]},ok=[],no=[];
  DB.rooms.forEach(r=>{const f=SCHED.check(r,ev,timed?DB.schedules:[]);
   if(!f.length)ok.push({id:r.id,building:r.building,type:r.type,capacity:r.cap,equipment:r.equip});else no.push({id:r.id,reasons:f})});
  return{availability_checked_for_time:timed,available_rooms:ok,not_available:no}},
 assign_room(a){const day=dayIdx(a.day),ev={name:String(a.subject||"").trim(),course:String(a.course||"").trim(),day,start:a.start_time,end:a.end_time,att:Number(a.students),type:a.room_type||"",equip:a.equipment||[]};
  const errs=SCHED.validate(ev);if(day<0)errs.push("Day must be Monday to Friday.");if(errs.length)return{success:false,errors:errs};
  let r;
  if(a.room_id){r=findRoom(a.room_id);if(!r)return{success:false,errors:["Unknown room "+a.room_id]};const f=SCHED.check(r,ev,DB.schedules);if(f.length)return{success:false,errors:[`${r.id} does not fit: ${f.join("; ")}`]}}
  else{const best=SCHED.recommend(ev,DB.rooms,DB.schedules).find(x=>!x.fails.length);if(!best)return{success:false,errors:["No room available for that schedule."]};r=best.room}
  DB.schedules.push({id:"s"+Date.now(),name:ev.name,course:ev.course,day,start:ev.start,end:ev.end,att:ev.att,type:ev.type,equip:ev.equip,room:r.id});
  save(); // app.js: writes to localStorage (storage.js) and redraws the current page
  return{success:true,room:r.id,building:r.building,subject:ev.name,day:DAY_NAMES[day],start:ev.start,end:ev.end,students:ev.att}},
 predict_occupancy(a){const r=findRoom(a.room_id),day=dayIdx(a.day),m=U.toMin(a.time),sc=a.class_scheduled?1:0,size=sc?Number(a.students):0;
  if(!r)return{error:"Unknown room"};if(day<0||isNaN(m))return{error:"Need a valid day (Monday-Friday) and time"};
  if(!Number.isInteger(size)||size<0||size>r.cap||(sc&&size<1))return{error:`Students must be a whole number from 1 to ${r.cap}`};
  const res=KNN.predict({type:r.type,cap:r.cap,day,hour:Math.floor(m/60),sched:sc,size},HISTORY);if(res.error)return{error:res.error};
  const u=U.util(res.pred,r.cap);return{room:r.id,estimated_people:res.pred,capacity:r.cap,utilization_percent:Math.round(u),status:predStatus(u),note:"Estimate from simulated records, not a headcount."}}};
const runTool=c=>{try{return TOOLS[c.name]?TOOLS[c.name](c.args||{}):{error:"Unknown tool"}}catch(e){return{error:"Tool failed"}}};

// ---------- 3. Calling Gemini (12s timeout + sticky working model) ----------
const wait=ms=>new Promise(r=>setTimeout(r,ms));
async function callGemini(contents,apiKey){
 let lastErr;
 const order=[preferredModel,...GEMINI_MODELS.map((_,i)=>i).filter(i=>i!==preferredModel)];
 for(let step=0;step<order.length;step++){
  const idx=order[step],model=GEMINI_MODELS[idx];
  const ctrl=new AbortController(),timer=setTimeout(()=>ctrl.abort(),TIMEOUT_MS);
  try{
   const res=await fetch(GEMINI_URL(model),{method:"POST",signal:ctrl.signal,
    headers:{"Content-Type":"application/json","x-goog-api-key":apiKey},
    body:JSON.stringify({systemInstruction:{parts:[{text:systemText()}]},contents,tools:[{functionDeclarations:DECLS}],generationConfig:{temperature:0.2,maxOutputTokens:300}})});
   clearTimeout(timer);
   if(res.ok){preferredModel=idx;return res.json()}
   let m="";try{m=(await res.json()).error.message}catch(e){}
   lastErr=new Error(m||res.statusText);lastErr.status=res.status;
   if((res.status===503||res.status===429||res.status===404)&&step<order.length-1){await wait(300);continue}
   throw lastErr;
  }catch(e){
   clearTimeout(timer);
   lastErr=e;
   if((e.name==="AbortError"||e instanceof TypeError)&&step<order.length-1)continue;
   throw e;
  }
 }
 throw lastErr;
}
function friendly(e){
 if(e.name==="AbortError")return"Request timed out after 12 seconds. Check your internet connection and try again.";
 if(e.status===503)return"Google's servers are temporarily busy across all models. Wait a few seconds and send your message again.";
 if(e.status===429)return"The free-tier rate limit was reached. Please wait a minute and try again.";
 if(e.status===404)return"Model not found. Check GEMINI_MODELS in assets/js/chatbot.js.";
 if(e.status===401||e.status===403||(e.status===400&&/api.?key|token/i.test(e.message))){
  localStorage.removeItem(GEMINI_KEY_STORAGE);
  return"Gemini rejected the API key. The saved key was cleared—send your message again to enter a new key.";
 }
 if(!e.status)return e instanceof TypeError?"Could not reach Gemini. Check your internet connection or switch networks.":e.message;
 return`Gemini error ${e.status}: ${String(e.message).slice(0,160)}`}

// ---------- 4. Chat window ----------
const TOOL_LABELS={get_available_rooms:"Checking available rooms...",assign_room:"Assigning room...",predict_occupancy:"Estimating occupancy..."};
function addMsg(role,text,cls=""){const m=h("div",{class:`msg ${role} ${cls}`},text.replace(/\*\*(.*?)\*\*/g,"$1"));$("chat-log").append(m);$("chat-log").scrollTop=$("chat-log").scrollHeight;return m}
async function send(text){text=text.trim();if(!text||busy)return;$("chat-text").value="";$("chat-chips").hidden=true;addMsg("user",text);
 if(text.toLowerCase()==="/resetkey"){localStorage.removeItem(GEMINI_KEY_STORAGE);addMsg("bot","Saved API key cleared. Send a message to enter a new key.");return}
 const apiKey=getGeminiApiKey();
 if(!apiKey){addMsg("bot","No Gemini API key entered. Send a message again to enter your key.","err");return}
 busy=true;$("chat-send").disabled=true;const typing=addMsg("bot","Thinking...","typing"),turn=[{role:"user",parts:[{text}]}];
 turns.push(turn);while(turns.length>MAX_TURNS)turns.shift();
 try{let done=false;
  for(let i=0;i<MAX_STEPS&&!done;i++){
   const data=await callGemini(turns.flat(),apiKey),content=data.candidates&&data.candidates[0]&&data.candidates[0].content;
   if(!content||!content.parts||!content.parts.length)throw new Error("The model sent an empty answer. Please try again.");
   turn.push(content);
   const calls=content.parts.filter(p=>p.functionCall);
   if(!calls.length){addMsg("bot",content.parts.map(p=>p.text||"").join("").trim()||"(no answer)");done=true}
   else{
    typing.textContent=TOOL_LABELS[calls[0].functionCall.name]||"Working...";
    turn.push({role:"user",parts:calls.map(p=>({functionResponse:{name:p.functionCall.name,response:{result:runTool(p.functionCall)}}}))});
   }
  }
  if(!done)throw new Error("Sorry, I could not finish that request.")
 }catch(e){const k=turns.indexOf(turn);if(k>=0)turns.splice(k,1);addMsg("bot",friendly(e),"err")}
 finally{typing.remove();busy=false;$("chat-send").disabled=false}}
function chatInit(){const open=v=>{$("chat-panel").hidden=!v;$("chat-toggle").setAttribute("aria-expanded",String(v));if(v)$("chat-text").focus()};
 $("chat-toggle").onclick=()=>open($("chat-panel").hidden);$("chat-close").onclick=()=>open(false);
 $("chat-send").onclick=()=>send($("chat-text").value);
 $("chat-text").addEventListener("keydown",e=>{if(e.key==="Enter")send($("chat-text").value);if(e.key==="Escape")open(false)});
 ["What rooms are available?","Assign a room for 30 students","What is the temperature in each room?"].forEach(q=>$("chat-chips").append(h("button",{class:"chip",onclick:()=>send(q)},q)));
 addMsg("bot","Hi! I can list free rooms, assign a room, estimate occupancy and report temperatures. All data on this site is simulated.")}
chatInit();
