// chatbot.js - Fast Gemini chat assistant with strict timeouts. Runs in the browser (no backend).
// NOTE: the key is saved in this browser's localStorage so it is never committed to GitHub.
const GEMINI_KEY_STORAGE="gemini_api_key";
const GEMINI_MODELS=["gemini-3.5-flash-lite","gemini-3.8-flash","gemini-2.5-flash"]; // tries in order
const TIMEOUT_MS=12000; // 12-second max wait per request (prevents 5-minute browser hangs)
const MAX_TURNS=3, MAX_STEPS=4;
const GEMINI_URL=m=>`https://generativelanguage.googleapis.com/v1beta/models/${m}:generateContent`;

function getGeminiApiKey(){
 let k=localStorage.getItem(GEMINI_KEY_STORAGE);
 if(!k){
  k=prompt("Enter your Gemini API key for this device:");
  if(k&&k.trim())localStorage.setItem(GEMINI_KEY_STORAGE,k.trim());
 }
 return(localStorage.getItem(GEMINI_KEY_STORAGE)||"").trim();
}

// Uses globals from the other scripts: DB, save(), room(), SCHED, ENV, KNN, HISTORY, EVAL, predStatus(), U, h, $, TYPES, EQUIP, DAY_NAMES.
let busy=false, preferredModel=0;const turns=[];

// ---------- 1. Live website data, sent with every message ----------
function siteState(){return JSON.stringify({
 rooms:DB.rooms.map(r=>{const t=ENV.current(r.id);return{id:r.id,building:r.building,type:r.type,capacity:r.cap,equipment:r.equip,occ:r.occ,temp_c:t,temp_status:ENV.state(t)}}),
 schedules:DB.schedules.map(s=>({subject:s.name,course:s.course||"",professor:s.prof||"",day:DAY_NAMES[s.day],start:s.start,end:s.end,students:s.att,room:s.room,equipment:s.equip||[]})),
 room_types:TYPES,equipment_options:EQUIP,
 prediction_eval:{test_records:EVAL.n,mae:+EVAL.mae.toFixed(2),rmse:+EVAL.rmse.toFixed(2)}})}
function systemText(){return `You are the assistant of "Campus Space Intelligence", a room-management website. All data is simulated.
Rules:
- Answer only from the site data below or from tool results. Never invent rooms, schedules or temperatures.
- To find free rooms use get_available_rooms. When looking for a class room, always set min_capacity to the number of students. A room must never have fewer seats than the number of students.
- To book a NEW class use assign_room, only after the user clearly asks for it and you know the subject, course (year and section), professor name, day, start time, end time and number of students. Ask for anything missing in one short question.
- To move or change an EXISTING class (reschedule) use reschedule_room with the subject and professor name. It deletes the old schedule and saves the new one. Never use assign_room for that and never create a second schedule for the same class. Anything the user does not change stays as it was.
- Say a room was assigned or changed only if the tool returned success. If it fails, explain why in plain words and say nothing was changed.
- The website already shows a confirmation card after a booking, so reply in one short sentence.
- Tool times are 24-hour HH:MM; show times to the user like 8:00 AM. Days are Monday to Friday.
- Reply in short plain text, no markdown.
SITE DATA:
${siteState()}`}

// ---------- 2. Tools the model can call ----------
const timeProp={type:"string",description:"24-hour time HH:MM, for example 14:30"},dayProp={type:"string",description:"Monday, Tuesday, Wednesday, Thursday or Friday"};
const equipProp={type:"array",items:{type:"string",enum:EQUIP}};
const DECLS=[
 {name:"get_available_rooms",description:"List rooms that match the filters. If day, start_time and end_time are all given, only rooms free at that time are listed as available. Set min_capacity to the number of students.",
  parameters:{type:"object",properties:{day:dayProp,start_time:timeProp,end_time:timeProp,min_capacity:{type:"integer",description:"Minimum number of seats"},room_type:{type:"string",enum:TYPES},equipment:equipProp}}},
 {name:"assign_room",description:"Book a room for a NEW class and save the schedule. If room_id is omitted the best-fitting free room is chosen. Rooms with fewer seats than students are rejected.",
  parameters:{type:"object",properties:{subject:{type:"string"},course:{type:"string",description:"Course, year and section, e.g. BSCS - 1D"},professor:{type:"string",description:"Professor name, e.g. Prof. Santos"},day:dayProp,start_time:timeProp,end_time:timeProp,students:{type:"integer"},room_id:{type:"string",description:"Optional, e.g. OB-101"},room_type:{type:"string",enum:TYPES},equipment:equipProp},required:["subject","course","professor","day","start_time","end_time","students"]}},
 {name:"reschedule_room",description:"Change an EXISTING class: finds the user's saved schedule by subject and professor, deletes it and saves the new one in its place. Only give the fields that change.",
  parameters:{type:"object",properties:{subject:{type:"string",description:"Subject of the existing schedule"},professor:{type:"string",description:"Professor of the existing schedule"},course:{type:"string",description:"Only needed if the same subject has several courses"},new_day:dayProp,new_start_time:timeProp,new_end_time:timeProp,students:{type:"integer"},room_id:{type:"string",description:"Optional new room"},room_type:{type:"string",enum:TYPES},equipment:equipProp},required:["subject","professor"]}},
 {name:"predict_occupancy",description:"Estimate how many people will use a room, from past simulated records.",
  parameters:{type:"object",properties:{room_id:{type:"string"},day:dayProp,time:timeProp,class_scheduled:{type:"boolean"},students:{type:"integer",description:"Expected students if a class is scheduled"}},required:["room_id","day","time","class_scheduled"]}}];

const dayIdx=x=>{const k=String(x||"").trim().slice(0,3).toLowerCase();return k?DAY_NAMES.findIndex(d=>d.slice(0,3).toLowerCase()===k):-1};
const findRoom=id=>DB.rooms.find(r=>r.id.toLowerCase()===String(id||"").trim().toLowerCase());
const norm=x=>String(x||"").toLowerCase().replace(/\s+/g," ").trim();
const fail=errors=>({success:false,errors,note:"Nothing was changed. Do not tell the user a room was assigned."});
const eventFrom=a=>({name:String(a.subject||"").trim(),course:String(a.course||"").trim(),prof:String(a.professor||"").trim(),day:dayIdx(a.day),start:a.start_time,end:a.end_time,att:Number(a.students),type:a.room_type||"",equip:a.equipment||[]});
// Choose the room: the named room if it fits, otherwise the best-fitting free room (preferId wins if it fits). Uses the same rules as the Room Scheduling tab, so a room with fewer seats than students is never chosen.
function pickRoom(ev,wantedId,schedules,preferId){
 if(wantedId){const r=findRoom(wantedId);if(!r)return{errors:["Unknown room "+wantedId]};const f=SCHED.check(r,ev,schedules);return f.length?{errors:[`${r.id} does not fit: ${f.join("; ")}`]}:{room:r}}
 const ok=SCHED.recommend(ev,DB.rooms,schedules).filter(x=>!x.fails.length).map(x=>x.room);
 return ok.length?{room:ok.find(r=>r.id===preferId)||ok[0]}:{errors:["No room available for that schedule."]}}
// Save the schedule (deleting the one it replaces, if any), store it and redraw the page.
function book(ev,r,replaceId){
 if(r.cap<ev.att)return fail([`${r.id} has only ${r.cap} seats for ${ev.att} students.`]); // last safety check
 DB.schedules=DB.schedules.filter(s=>s.id!==replaceId);
 DB.schedules.push({id:"s"+Date.now(),name:ev.name,course:ev.course,prof:ev.prof,day:ev.day,start:ev.start,end:ev.end,att:ev.att,type:ev.type,equip:ev.equip,room:r.id});
 save(); // app.js: writes to localStorage (storage.js) and redraws the current page
 return{success:true,replaced_previous:!!replaceId,room:r.id,building:r.building,capacity:r.cap,subject:ev.name,course:ev.course,professor:ev.prof,day:DAY_NAMES[ev.day],start:ev.start,end:ev.end,students:ev.att}}
const TOOLS={
 get_available_rooms(a){const day=dayIdx(a.day),timed=day>=0&&U.toMin(a.start_time)>=0&&U.toMin(a.end_time)>U.toMin(a.start_time);
  const ev={day,start:a.start_time,end:a.end_time,att:Number(a.min_capacity)||1,type:a.room_type||"",equip:a.equipment||[]},ok=[],no=[];
  DB.rooms.forEach(r=>{const f=SCHED.check(r,ev,timed?DB.schedules:[]);
   if(!f.length)ok.push({id:r.id,building:r.building,type:r.type,capacity:r.cap,equipment:r.equip});else no.push({id:r.id,reasons:f})});
  return{availability_checked_for_time:timed,available_rooms:ok,not_available:no}},
 assign_room(a){const ev=eventFrom(a),errs=SCHED.validate(ev);if(ev.day<0)errs.push("Day must be Monday to Friday.");if(errs.length)return fail(errs);
  const p=pickRoom(ev,a.room_id,DB.schedules);return p.errors?fail(p.errors):book(ev,p.room)},
 reschedule_room(a){const sub=norm(a.subject),prof=norm(a.professor);
  if(!sub||!prof)return fail(["The subject and the professor name are needed to find the schedule to change."]);
  const like=(x,y)=>x&&y&&(x===y||x.includes(y)||y.includes(x));
  let found=DB.schedules.filter(s=>like(norm(s.name),sub)&&like(norm(s.prof),prof));
  if(a.course)found=found.filter(s=>norm(s.course)===norm(a.course));
  if(!found.length)return fail(["No saved schedule matches that subject and professor. Check the Schedules table, or use assign_room to create a new one."]);
  if(found.length>1)return fail(["More than one schedule matches. Ask which course: "+found.map(s=>`${s.name} (${s.course}), ${DAY_NAMES[s.day]} ${s.start}-${s.end}`).join("; ")]);
  const old=found[0],ev={name:old.name,course:old.course,prof:old.prof,day:a.new_day?dayIdx(a.new_day):old.day,start:a.new_start_time||old.start,end:a.new_end_time||old.end,
   att:a.students?Number(a.students):old.att,type:a.room_type||old.type||"",equip:a.equipment||old.equip||[]};
  const errs=SCHED.validate(ev);if(ev.day<0)errs.push("Day must be Monday to Friday.");if(errs.length)return fail([...errs,"The previous schedule was kept."]);
  const rest=DB.schedules.filter(s=>s.id!==old.id),p=pickRoom(ev,a.room_id,rest,old.room); // the old schedule no longer blocks its own time
  return p.errors?fail([...p.errors,"The previous schedule was kept."]):book(ev,p.room,old.id)},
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
const TOOL_LABELS={get_available_rooms:"Checking available rooms...",assign_room:"Assigning room...",reschedule_room:"Updating schedule...",predict_occupancy:"Estimating occupancy..."};
// A confirmation (or failure) card written by the website itself from the saved data, so it is always correct.
function reportAction(name,r){if(name!=="assign_room"&&name!=="reschedule_room")return;
 if(!r.success){addMsg("bot","Not saved: "+r.errors.join(" "),"err");return}
 addMsg("bot",`${r.replaced_previous?"Schedule updated (old one replaced)":"Schedule saved"}\n${r.subject}, ${r.course}, ${r.professor}\n${r.day}, ${U.clock12(r.start)} - ${U.clock12(r.end)}\nRoom ${r.room} (${r.capacity} seats, ${r.students} students)`,"ok")}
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
    turn.push({role:"user",parts:calls.map(p=>{const r=runTool(p.functionCall);reportAction(p.functionCall.name,r);return{functionResponse:{name:p.functionCall.name,response:{result:r}}}})});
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
