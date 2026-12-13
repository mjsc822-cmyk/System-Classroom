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
 rooms:DB.rooms.map(r=>{const t=ENV.current(r.id);return{id:r.id,building:r.building,type:r.type,capacity:r.cap,equipment:r.equip,temp_c:t,temp_status:ENV.state(t)}}),
 schedules:DB.schedules.map(s=>({subject:s.name,course:s.course||"",professor:s.prof||"",schedule_type:s.kind||"permanent",date:s.date||"",day:DAY_NAMES[s.day],start:s.start,end:s.end,students:s.att,room:s.room,equipment:s.equip||[]})),
 room_types:TYPES,equipment_options:EQUIP})}
function systemText(){return `You are the assistant of "Campus Space Intelligence", a room-management website. All data is simulated.
Rules:
- Answer only from the site data below or from tool results. Never invent rooms, schedules or temperatures.
- To find free rooms use get_available_rooms. When looking for a class room, always set min_capacity to the number of students. A room must never have fewer seats than the number of students.
- To book a NEW class call start_room_booking right away, passing only the details the user already gave. The website then asks for every missing detail itself, so do NOT ask booking questions yourself, and never say a room was booked.
- A schedule is either permanent (repeats every week until the user removes it) or temporary (one date only, removed automatically after its end time). The website asks the user which one; if the user already said it, pass schedule_type (and date as YYYY-MM-DD for temporary).
- To move or change an EXISTING class (reschedule) use reschedule_room with the subject (and the professor name only if the user gave one). It deletes the old schedule and saves the new one. Never use start_room_booking for that and never create a second schedule for the same class. Anything the user does not change stays as it was.
- Say a room was assigned or changed only if the tool returned success. If it fails, explain why in plain words and say nothing was changed.
- The website already shows a confirmation card after a booking, so reply in one short sentence.
- You cannot give occupancy predictions or estimates. If asked, say you can't help with that.
- When you must refuse something, give the one main reason in a short sentence.
- Tool times are 24-hour HH:MM; show times to the user like 8:00 AM. Days are Monday to Saturday.
- Reply in short plain text, no markdown. Use short sentences, and put each room or schedule on its own line.
SITE DATA:
${siteState()}`}

// ---------- 2. Tools the model can call ----------
const timeProp={type:"string",description:"24-hour time HH:MM, for example 14:30"},dayProp={type:"string",description:"Monday, Tuesday, Wednesday, Thursday, Friday or Saturday"};
const equipProp={type:"array",items:{type:"string",enum:EQUIP}};
const DECLS=[
 {name:"get_available_rooms",description:"List rooms that match the filters. If day, start_time and end_time are all given, only rooms free at that time are listed as available. Set min_capacity to the number of students.",
  parameters:{type:"object",properties:{day:dayProp,start_time:timeProp,end_time:timeProp,min_capacity:{type:"integer",description:"Minimum number of seats"},room_type:{type:"string",enum:TYPES},equipment:equipProp}}},
 {name:"start_room_booking",description:"Start the guided booking for a NEW class when the user wants to assign or book a room. Pass whatever details the user already gave; the website asks for the rest.",
  parameters:{type:"object",properties:{schedule_type:{type:"string",enum:["permanent","temporary"]},date:{type:"string",description:"YYYY-MM-DD, for a temporary schedule"},subject:{type:"string"},course:{type:"string",description:"Course, year and section, e.g. BSCS - 1D"},professor:{type:"string"},day:dayProp,start_time:timeProp,end_time:timeProp,students:{type:"integer"},room_type:{type:"string",enum:TYPES}}}},
 {name:"reschedule_room",description:"Change an EXISTING class: finds the user's saved schedule by subject and professor, deletes it and saves the new one in its place. Only give the fields that change.",
  parameters:{type:"object",properties:{subject:{type:"string",description:"Subject of the existing schedule"},professor:{type:"string",description:"Professor of the existing schedule, only if the user said one"},course:{type:"string",description:"Only needed if the same subject has several courses"},new_day:dayProp,new_date:{type:"string",description:"YYYY-MM-DD, to move a temporary schedule to another date"},new_start_time:timeProp,new_end_time:timeProp,students:{type:"integer"},room_id:{type:"string",description:"Optional new room"},room_type:{type:"string",enum:TYPES},equipment:equipProp},required:["subject"]}},
];

const weekdayOf=iso=>{const m=/^(\d{4})-(\d{2})-(\d{2})$/.exec(iso||"");return m?(new Date(+m[1],+m[2]-1,+m[3]).getDay()+6)%7:-1}; // Monday = 0
const nextDateOf=idx=>{const d=new Date();for(let i=0;i<8&&idx>=0;i++){if((d.getDay()+6)%7===idx)return isoOf(d);d.setDate(d.getDate()+1)}return""}; // next date (today included) that falls on a weekday
const dayIdx=x=>{const k=String(x||"").trim().slice(0,3).toLowerCase();return k?DAY_NAMES.findIndex(d=>d.slice(0,3).toLowerCase()===k):-1};
const findRoom=id=>DB.rooms.find(r=>r.id.toLowerCase()===String(id||"").trim().toLowerCase());
const norm=x=>String(x||"").toLowerCase().replace(/\s+/g," ").trim();
const fail=errors=>({success:false,errors,note:"Nothing was changed. Do not tell the user a room was assigned."});
const eventFrom=a=>({name:String(a.subject||"").trim(),course:String(a.course||"").trim(),prof:String(a.professor||"").trim(),day:dayIdx(a.day),start:a.start_time,end:a.end_time,att:Number(a.students),type:a.room_type||"",equip:a.equipment||[]});
// Choose the room: the named room if it fits, otherwise the best-fitting free room (preferId wins if it fits). Uses the same rules as the Room Scheduling tab, so a room with fewer seats than students is never chosen.
// One short sentence with the main reason no room can be given.
function whyNoRoom(ev,schedules){schedules=schedules||DB.schedules;
 const when=`${dayText(ev)}, ${U.clock12(ev.start)} - ${U.clock12(ev.end)}`,type=ev.type?ev.type+" ":"";
 const ofType=DB.rooms.filter(r=>!ev.type||r.type===ev.type);
 if(!ofType.length)return`There is no ${type}room.`;
 const tmax=Math.max(...ofType.map(r=>r.cap));
 if(ev.att>tmax)return`The largest ${type}room seats ${tmax}, but you need ${ev.att} seats.`;
 const free=ofType.filter(r=>r.cap>=ev.att&&!SCHED.check(r,{...ev,equip:[]},schedules).length);
 if(!free.length)return`All ${type}rooms that seat ${ev.att} are booked on ${when}.`;
 return`No free ${type}room has ${(ev.equip||[]).join(" and ")}.`}
function pickRoom(ev,wantedId,schedules,preferId){
 if(wantedId){const r=findRoom(wantedId);if(!r)return{errors:["Unknown room "+wantedId]};const f=SCHED.check(r,ev,schedules);return f.length?{errors:[`${r.id} can't be used: ${f[0]}`]}:{room:r}}
 const ok=SCHED.recommend(ev,DB.rooms,schedules).filter(x=>!x.fails.length).map(x=>x.room);
 return ok.length?{room:ok.find(r=>r.id===preferId)||ok[0]}:{errors:[whyNoRoom(ev,schedules)]}}
// Save the schedule (deleting the one it replaces, if any), store it and redraw the page.
function book(ev,r,replaceId){
 if(r.cap<ev.att)return fail([`${r.id} has only ${r.cap} seats for ${ev.att} students.`]); // last safety check
 DB.schedules=DB.schedules.filter(s=>s.id!==replaceId);
 DB.schedules.push({id:"s"+Date.now(),name:ev.name,course:ev.course,prof:ev.prof,kind:ev.kind||"permanent",date:ev.kind==="temporary"?ev.date:"",day:ev.day,start:ev.start,end:ev.end,att:ev.att,type:ev.type,equip:ev.equip,room:r.id});
 save(); // app.js: writes to localStorage (storage.js) and redraws the current page
 return{success:true,replaced_previous:!!replaceId,kind:ev.kind||"permanent",date:ev.kind==="temporary"?ev.date:"",room:r.id,building:r.building,capacity:r.cap,subject:ev.name,course:ev.course,professor:ev.prof,day:DAY_NAMES[ev.day],start:ev.start,end:ev.end,students:ev.att}}
// Save a new class: pick the best-fitting free room (same rules as the Room Scheduling tab) and store it.
function createSchedule(ev){purgeExpired();const errs=SCHED.validate(ev);if(errs.length)return fail(errs);const p=pickRoom(ev,"",DB.schedules);return p.errors?fail(p.errors):book(ev,p.room)}
const TOOLS={
 get_available_rooms(a){const day=dayIdx(a.day),timed=day>=0&&U.toMin(a.start_time)>=0&&U.toMin(a.end_time)>U.toMin(a.start_time);
  const ev={day,start:a.start_time,end:a.end_time,att:Number(a.min_capacity)||1,type:a.room_type||"",equip:a.equipment||[]},ok=[],no=[];
  DB.rooms.forEach(r=>{const f=SCHED.check(r,ev,timed?DB.schedules:[]);
   if(!f.length)ok.push({id:r.id,building:r.building,type:r.type,capacity:r.cap,equipment:r.equip});else no.push({id:r.id,reasons:f})});
  return{availability_checked_for_time:timed,available_rooms:ok,not_available:no}},
 start_room_booking(a){startWizard(argsToDraft(a));return{started:true}},
 reschedule_room(a){const sub=norm(a.subject),prof=norm(a.professor);
  if(!sub)return fail(["The subject is needed to find the schedule to change."]);
  const like=(x,y)=>x&&y&&(x===y||x.includes(y)||y.includes(x));
  // The Room Scheduling form no longer asks for a teacher, so schedules made there have none: match on the professor only when both sides have one.
  let found=DB.schedules.filter(s=>like(norm(s.name),sub)&&(!prof||!s.prof||like(norm(s.prof),prof)));
  if(a.course)found=found.filter(s=>norm(s.course)===norm(a.course));
  if(!found.length)return fail(["No saved schedule matches that subject and professor. Check the Schedules table, or start a new booking instead."]);
  if(found.length>1)return fail(["More than one schedule matches. Ask which course: "+found.map(s=>`${s.name} (${s.course}), ${DAY_NAMES[s.day]} ${s.start}-${s.end}`).join("; ")]);
  const old=found[0],temp=old.kind==="temporary",date=temp?(/^\d{4}-\d{2}-\d{2}$/.test(a.new_date||"")?a.new_date:a.new_day?nextDateOf(dayIdx(a.new_day)):old.date):"",
   ev={name:old.name,course:old.course,prof:old.prof,kind:old.kind||"permanent",date,day:temp?weekdayOf(date):a.new_day?dayIdx(a.new_day):old.day,start:a.new_start_time||old.start,end:a.new_end_time||old.end,
   att:a.students?Number(a.students):old.att,type:a.room_type||old.type||"",equip:a.equipment||old.equip||[]};
  const errs=SCHED.validate(ev);if(ev.day<0)errs.push("Day must be Monday to Saturday.");if(errs.length)return fail([...errs,"The previous schedule was kept."]);
  const rest=DB.schedules.filter(s=>s.id!==old.id),p=pickRoom(ev,a.room_id,rest,old.room); // the old schedule no longer blocks its own time
  return p.errors?fail([...p.errors,"The previous schedule was kept."]):book(ev,p.room,old.id)},
};
const runTool=c=>{try{purgeExpired();return TOOLS[c.name]?TOOLS[c.name](c.args||{}):{error:"Unknown tool"}}catch(e){return{error:"Tool failed"}}};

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
const TOOL_LABELS={get_available_rooms:"Checking available rooms...",reschedule_room:"Updating schedule..."};
// A confirmation (or failure) card written by the website itself from the saved data, so it is always correct.
function reportAction(name,r){if(!r||!("success" in r))return;
 if(!r.success){addMsg("bot","Sorry, I can't save that.\nReason: "+r.errors.join(" "),"err");return}
 addMsg("bot",[r.replaced_previous?"Schedule updated (old one replaced)":`Schedule saved (${r.kind})`,[r.subject,r.course,r.professor].filter(Boolean).join(", "),
  `${r.kind==="temporary"?r.day+" "+fmtDate(r.date):r.day}, ${U.clock12(r.start)} - ${U.clock12(r.end)}`,`Room ${r.room} (${r.capacity} seats, ${r.students} students)`,
  ...(r.kind==="temporary"?[`Removed automatically after ${U.clock12(r.end)} on ${fmtDate(r.date)}.`]:[])].join("\n"),"ok")}
function addMsg(role,text,cls=""){const m=h("div",{class:`msg ${role} ${cls}`},text.replace(/\*\*(.*?)\*\*/g,"$1"));$("chat-log").append(m);$("chat-log").scrollTop=$("chat-log").scrollHeight;return m}
async function send(text){text=text.trim();if(!text||busy)return;$("chat-text").value="";$("chat-text").style.height="auto";$("chat-chips").hidden=true;addMsg("user",text);
 if(text.toLowerCase()==="/resetkey"){localStorage.removeItem(GEMINI_KEY_STORAGE);addMsg("bot","Saved API key cleared. Send a message to enter a new key.");return}
 if(wiz){wizardInput(text);return} // a booking is in progress: the website handles the answers
 if(bookingIntent(text)){startWizard(prefillFrom(text));return}
 if(availabilityIntent(text)){showAvailability(text);return} // answered by the website, no Gemini call
 if(/\b(predict\w*|forecast\w*)\b/i.test(text)||/\b(estimate|expected)\b.*\b(occupancy|occupants|people)\b/i.test(text)){addMsg("bot","Sorry, I can't give occupancy predictions. I can list free rooms, assign or reschedule a class, and report temperatures.");return}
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
   else if(calls.some(p=>p.functionCall.name==="start_room_booking")){ // the model only starts the guided booking
    startWizard(argsToDraft(calls.find(p=>p.functionCall.name==="start_room_booking").functionCall.args||{}));turns.splice(turns.indexOf(turn),1);done=true}
   else{
    typing.textContent=TOOL_LABELS[calls[0].functionCall.name]||"Working...";
    turn.push({role:"user",parts:calls.map(p=>{const r=runTool(p.functionCall);reportAction(p.functionCall.name,r);return{functionResponse:{name:p.functionCall.name,response:{result:r}}}})});
   }
  }
  if(!done)throw new Error("Sorry, I could not finish that request.")
 }catch(e){const k=turns.indexOf(turn);if(k>=0)turns.splice(k,1);addMsg("bot",friendly(e),"err")}
 finally{typing.remove();busy=false;$("chat-send").disabled=false}}
// ---------- 5. Guided room booking in 3 steps: schedule type, class details (one message), equipment ----------
let wiz=null; // while a booking is in progress: {data:{...}, step:"kind"|"details"|"equipAsk"|"equipPick", notes:[]}
const FIELDS=[["subject","Subject"],["course","Course, year & section"],["day",""],["time","Start and end time"],["students","Number of students"],["type","Room type (Lecture, Computer Lab or Science Lab)"]];
const fieldLabel=(k,d)=>k==="day"?(d.kind==="temporary"?"Date (today, tomorrow, a day name or MM-DD-YYYY)":"Day (Monday to Saturday)"):FIELDS.find(f=>f[0]===k)[1];
const fieldNo=k=>FIELDS.findIndex(f=>f[0]===k)+1;
const EXAMPLE={permanent:"Intro to Programming, BSCS - 1D, Monday, 9:00 AM to 11:00 AM, 35, Computer Lab",temporary:"Quiz 1, BSIT - 1A, Friday, 2:00 PM to 3:00 PM, 25, Lecture"};
const ASK_KIND="Choose a Schedule Type\n\nPermanent: Repeats every week until you decide to remove it.\n\nTemporary: Only happens once. It will be automatically removed after its set time ends.";
const bookingIntent=t=>/\b(assign|book|reserve|find (me )?a room|need a room|get a room)\b/i.test(t)&&!/\b(re-?schedule|move|change|transfer|postpone)\b/i.test(t);
const has=(d,k)=>k==="time"?!!(d.start&&d.end):k==="day"?(d.kind==="temporary"?!!d.date:d.day>=0):k==="students"?d.att>0:k==="subject"?!!d.name:!!d[k];
const missingKeys=d=>FIELDS.map(f=>f[0]).filter(k=>!has(d,k));
const maxCap=()=>Math.max(0,...DB.rooms.map(r=>r.cap));
const parseKind=t=>/\b(temporary|temp|one[- ]?time|one[- ]?day|urgent|quiz|meeting|meetup|make-?up)\b/i.test(t)?"temporary":/\b(permanent|every week|weekly|regular|fixed)\b/i.test(t)?"permanent":"";
function parseDay(t){const m=/\b(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:r(?:s(?:day)?)?)?|fri(?:day)?|sat(?:urday)?)\b/i.exec(t);return m?DAY_NAMES.findIndex(d=>d.slice(0,3).toLowerCase()===m[1].slice(0,3).toLowerCase()):-1}
// "today", "tomorrow", "12-01-2026" (month-day-year), "2026-12-01" or a weekday name (the next one) -> "YYYY-MM-DD"
function parseDate(t){let m;const mk=(y,mo,d)=>{const x=new Date(y,mo-1,d);return x.getFullYear()===y&&x.getMonth()===mo-1&&x.getDate()===d?isoOf(x):""};
 if(/\btoday\b/i.test(t))return isoOf(new Date());
 if(/\b(tomorrow|tmrw)\b/i.test(t)){const x=new Date();x.setDate(x.getDate()+1);return isoOf(x)}
 if((m=/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(t)))return mk(+m[1],+m[2],+m[3]);
 if((m=/\b(\d{1,2})[-\/](\d{1,2})[-\/](\d{4})\b/.exec(t)))return mk(+m[3],+m[1],+m[2]);
 return nextDateOf(parseDay(t))}
// "9-11", "9am to 11am", "9:00 AM - 11:00 AM", "13:00-15:00" -> {start:"09:00",end:"11:00"}
function parseTimes(t){const m=/(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|–|—|to|until)\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?/i.exec(t);if(!m)return null;
 const mer=x=>x?(/^a/i.test(x)?"am":"pm"):"",h1=+m[1],h2=+m[4],n1=+(m[2]||0),n2=+(m[5]||0),a1=mer(m[3]),a2=mer(m[6]);
 if(h1>23||h2>23||n1>59||n2>59)return null;
 const to24=(h,ap)=>ap==="pm"?(h%12)+12:ap==="am"?h%12:h;let s,e;
 if(h1>12||h2>12){s=h1*60+n1;e=h2*60+n2}
 else if(a1||a2){const b1=a1||a2,b2=a2||a1;s=to24(h1,b1)*60+n1;e=to24(h2,b2)*60+n2;if(!a1&&e<=s){s=to24(h1,b1==="pm"?"am":"pm")*60+n1}}
 else{const cls=h=>h===12?12:h<7?h+12:h;s=cls(h1)*60+n1;e=cls(h2)*60+n2} // no am/pm given: assume normal class hours
 const f=x=>pad2(Math.floor(x/60))+":"+pad2(x%60);return{start:f(s),end:f(e)}}
const parseType=(t,loose)=>/computer\s*lab/i.test(t)||(loose&&/comp/i.test(t))?"Computer Lab":/science\s*lab/i.test(t)||(loose&&/sci/i.test(t))?"Science Lab":/lecture/i.test(t)||(loose&&/lec|class/i.test(t))?"Lecture":"";
const parseEquip=t=>EQUIP.filter(q=>new RegExp("\\b"+q.replace(/ /g,"\\s*")+"s?\\b","i").test(t)||(q==="Computers"&&/\bcomputer/i.test(t)));
const cleanProf=t=>{t=t.trim().replace(/\s+/g," ").replace(/\b[a-z]/g,c=>c.toUpperCase());return/^(prof|professor|dr|sir|ma'?am|mam|engr|mr|ms|mrs)\b/i.test(t)?t:"Prof. "+t};
// Details found in a free-text message (only clear patterns; the rest is asked for).
function prefillFrom(t,ctx){const d={},u=t.replace(/\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{4}/g," "), // dates must not be read as times
 tm=parseTimes(u),n=/(\d{1,3})\s*(?:students?|pax|people|persons?)/i.exec(u),c=/\b[A-Za-z]{2,6}\s*-\s*\d\s*[A-Za-z]\b/.exec(u),ty=parseType(u,false);
 const exact=/\b(today|tomorrow|tmrw)\b|\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[-\/]\d{1,2}[-\/]\d{4}/i.test(t),k=parseKind(t)||ctx||(exact?"temporary":"");
 if(k)d.kind=k;
 if(k==="temporary"){const dt=parseDate(t);if(dt){d.date=dt;d.day=weekdayOf(dt)}}else{const day=parseDay(t);if(day>=0)d.day=day}
 if(tm&&tm.end>tm.start)Object.assign(d,tm);if(n&&+n[1]>0)d.att=+n[1];if(c)d.course=c[0].toUpperCase();if(ty)d.type=ty;return d}
function argsToDraft(a){const d={},day=dayIdx(a.day);
 if(a.schedule_type==="permanent"||a.schedule_type==="temporary")d.kind=a.schedule_type;
 if(a.subject)d.name=String(a.subject).trim();if(a.course)d.course=String(a.course).trim().toUpperCase();if(a.professor)d.prof=cleanProf(String(a.professor));if(day>=0)d.day=day;
 const wd=weekdayOf(a.date);if(wd>=0){d.date=a.date;d.day=wd;if(!d.kind)d.kind="temporary"}
 if(d.kind==="temporary"&&!d.date&&d.day>=0)d.date=nextDateOf(d.day);
 if(U.toMin(a.start_time)>=0&&U.toMin(a.end_time)>U.toMin(a.start_time)){d.start=a.start_time;d.end=a.end_time}
 if(Number(a.students)>0)d.att=Math.floor(Number(a.students));if(TYPES.includes(a.room_type))d.type=a.room_type;return d}
function setChips(list){$("chat-chips").replaceChildren(...list.map(q=>h("button",{class:"chip",onclick:()=>send(q)},q)));$("chat-chips").hidden=!list.length}
// A temporary schedule needs a weekday date that has not passed, and an end time that is still ahead.
function checkTemp(d){if(d.kind!=="temporary")return"";const today=isoOf(new Date());
 if(d.date&&weekdayOf(d.date)>5){delete d.date;return"Rooms are scheduled Monday to Saturday only, so please choose another date."}
 if(d.date&&d.date<today){delete d.date;return"That date has already passed. Please choose today or a later date."}
 if(d.date&&d.end&&endMs({date:d.date,end:d.end})<=Date.now()){delete d.start;delete d.end;return"That time has already passed. Please enter a later time."}return""}
function startWizard(pre){wiz={data:{...pre,prof:Auth.fullName()||pre.prof}, // the teacher is the signed-in user
  step:null,notes:[]};const d=wiz.data,got=[];
 if(d.kind)got.push(d.kind+" schedule");if(d.name)got.push("subject "+d.name);if(d.course)got.push("course "+d.course);if(d.prof)got.push("professor "+d.prof);
 if(d.kind==="temporary"&&d.date)got.push(dayText(d));else if(d.day>=0)got.push(DAY_NAMES[d.day]);
 if(d.start)got.push(U.clock12(d.start)+" - "+U.clock12(d.end));if(d.att)got.push(d.att+" students");if(d.type)got.push(d.type+" room");
 addMsg("bot","Sure, let's assign a room. You can type cancel anytime."+(got.length?`\nSo far I have: ${got.join(", ")}.`:""));nextStep()}
const summary=d=>["Got it:","Subject: "+d.name,"Course: "+d.course,"Professor: "+d.prof,`${d.kind==="temporary"?"Temporary":"Permanent"} schedule: ${dayText(d)}, ${U.clock12(d.start)} - ${U.clock12(d.end)}`,"Students: "+d.att,"Room type: "+d.type].join("\n");
// Rooms of the chosen type that are big enough and free at that time, and the equipment they have.
function fitRooms(d){purgeExpired();const ev={kind:d.kind,date:d.kind==="temporary"?d.date:"",day:d.day,start:d.start,end:d.end,att:d.att,type:d.type,equip:[]};return DB.rooms.filter(r=>!SCHED.check(r,ev,DB.schedules).length)}
const notAvail=(no)=>`${no.join(", ")} isn't available in these rooms. Available: ${wiz.avail.join(", ")}.`;
function nextStep(){const d=wiz.data,notes=wiz.notes.splice(0);
 if(d.att>0){const cap=d.type?Math.max(0,...DB.rooms.filter(r=>r.type===d.type).map(r=>r.cap)):maxCap(); // too many students for any room: refuse and stop
  if(d.att>cap){wiz=null;setChips([]);return addMsg("bot",`Sorry, I can't assign a room for ${d.att} students.\nReason: The largest ${d.type?d.type+" ":""}room seats ${cap}, but you need ${d.att} seats.`,"err")}}
 const bad=checkTemp(d);if(bad)notes.push(bad);
 const lead=notes.length?notes.join("\n")+"\n\n":"";
 if(!d.kind){wiz.step="kind";addMsg("bot",lead+ASK_KIND);return setChips(["Permanent","Temporary","Cancel"])}
 const miss=missingKeys(d);
 if(miss.length){wiz.step="details";const list=miss.map(k=>`${fieldNo(k)}. ${fieldLabel(k,d)}`).join("\n");
  addMsg("bot",lead+(miss.length===FIELDS.length?"Please send these details in one message, separated by commas:\n"+list+"\n\nExample:\n"+EXAMPLE[d.kind]:"I still need:\n"+list+"\n\nPlease send only these, separated by commas."));
  return setChips(["Cancel"])}

 if(d.equip===undefined){const rooms=fitRooms(d);wiz.avail=EQUIP.filter(q=>rooms.some(r=>r.equip.includes(q)));
  if(!rooms.length){d.equip=[];return finishWizard()} // nothing fits: say so now instead of asking about equipment
  if(!wiz.avail.length){addMsg("bot",lead+summary(d)+"\n\nThese rooms have no extra equipment.");d.equip=[];return finishWizard()}
  wiz.step="equipAsk";addMsg("bot",lead+summary(d)+"\n\nDo you need any equipment?\nAvailable: "+wiz.avail.join(", "));return setChips(["Yes","No","Cancel"])}
 finishWizard()}
function askEquipPick(){const card=h("div",{class:"msg bot"},"Choose the equipment you need:",h("div",{class:"eq-list"},EQUIP.filter(q=>wiz.avail.includes(q)).map(q=>h("label",{class:"chk"},h("input",{type:"checkbox",value:q}),q))),h("button",{class:"pri sm"},"Confirm equipment"));
 card.querySelector("button").onclick=()=>{const p=[...card.querySelectorAll("input:checked")].map(i=>i.value);card.querySelectorAll("input,button").forEach(x=>x.disabled=true);send(p.length?p.join(", "):"none")};
 $("chat-log").append(card);$("chat-log").scrollTop=$("chat-log").scrollHeight;setChips(["No equipment","Cancel"])}
// ----- reading the class details sent in one message -----
const clockOnly=s=>/^\d{1,2}:\d{2}\s*(?:a\.?m\.?|p\.?m\.?)?$|^\d{1,2}\s*(?:a\.?m\.?|p\.?m\.?)$/i.test(s);
const keyOfLabel=l=>{l=l.toLowerCase();return/^subject/.test(l)?"subject":/^(course|year|section)/.test(l)?"course":/^(prof|teacher|instructor)/.test(l)?"prof":/^(day|date)/.test(l)?"day":/^(start|end|time)/.test(l)?"time":/^(students?|number|no\b|pax)/.test(l)?"students":/^(room|type)/.test(l)?"type":""};
function setField(d,k,v){v=v.trim();
 switch(k){
  case"subject":if(!v)return"enter the subject";d.name=v.slice(0,60);return"";
  case"course":if(!v)return"enter the course, year and section";d.course=v.toUpperCase().slice(0,20);return"";
  case"prof":if(!v)return"enter the professor's name";d.prof=cleanProf(v).slice(0,40);return"";
  case"day":if(d.kind==="temporary"){const dt=parseDate(v);if(!dt)return"use today, tomorrow, a day name or MM-DD-YYYY";d.date=dt;d.day=weekdayOf(dt);return""}
   {const di=parseDay(v);if(di<0)return"use Monday to Saturday";d.day=di;return""}
  case"time":{const tm=parseTimes(v);if(!tm)return"use a range such as 9:00 AM to 11:00 AM";if(tm.end<=tm.start)return"the end time must be later than the start time";d.start=tm.start;d.end=tm.end;return""}
  case"students":{const m=/^\s*(\d{1,3})\s*(?:students?|pax|people)?\s*$/i.exec(v);if(!m||+m[1]<1)return"use a whole number such as 35";d.att=+m[1];return""}
  case"type":{const ty=parseType(v,true);if(!ty)return"choose Lecture, Computer Lab or Science Lab";d.type=ty;return""}}
 return""}
// Accepts "a, b, c, ..." (one detail per comma or line, in order) or labelled items ("Subject: Math"). Returns note lines for the next message.
function readDetails(text){const d=wiz.data,out=[],bad=[],raw={};
 const T=text.split(/[\n;,]+/).map(x=>x.trim().replace(/^\d+\s*[.)]\s+/,"")).filter(Boolean);
 for(let i=0;i<T.length-1;i++)if(clockOnly(T[i])&&clockOnly(T[i+1]))T.splice(i,2,T[i]+" to "+T[i+1]); // "9am, 11am" -> one time range
 let st="",en="";const rest=[];
 T.forEach(tok=>{const m=/^([A-Za-z][A-Za-z .&()\/]{1,40}?)\s*(?::|=|\s-\s)\s*(.+)$/.exec(tok),k=m?keyOfLabel(m[1].trim()):"";
  if(!k)return rest.push(tok);
  if(k==="time"&&/^start/i.test(m[1]))st=m[2];else if(k==="time"&&/^end/i.test(m[1]))en=m[2];else raw[k]=m[2]});
 if(st&&en)raw.time=st+" to "+en;
 const miss=missingKeys(d).filter(k=>!(k in raw));
 if(rest.length&&rest.length===miss.length)miss.forEach((k,i)=>raw[k]=rest[i]);
 else if(rest.length){ // the count does not match: keep only the clear patterns (day, time, students, room type, course)
  out.push(`I found ${rest.length} item${rest.length===1?"":"s"} but I need ${miss.length}.`);
  const x=prefillFrom(rest.join(" , "),d.kind);
  if(miss.includes("day")){if(d.kind==="temporary"){if(x.date){d.date=x.date;d.day=x.day}}else if(x.day!==undefined)d.day=x.day}
  if(miss.includes("time")&&x.start){d.start=x.start;d.end=x.end}if(miss.includes("students")&&x.att)d.att=x.att;if(miss.includes("type")&&x.type)d.type=x.type;if(miss.includes("course")&&x.course)d.course=x.course}
 for(const[k,v]of Object.entries(raw)){const e=setField(d,k,v);if(e)bad.push(`- ${fieldNo(k)}. ${fieldLabel(k,d).split(" (")[0]}: ${e}`)}
 if(bad.length)out.push("Please check:",...bad);
 if(!rest.length&&!Object.keys(raw).length)out.push("I could not read any details from that message.");
 return out}
function wizardInput(text){
 if(/^\s*(cancel|stop|never ?mind|exit|quit)\b/i.test(text)){wiz=null;setChips([]);addMsg("bot","Okay, cancelled. Nothing was saved.");return}
 const d=wiz.data;
 switch(wiz.step){
  case"kind":{const x=prefillFrom(text,""),k=x.kind||(/\b(perm|regular|weekly)/i.test(text)?"permanent":/\b(temp|urgent|one)/i.test(text)?"temporary":"");
   if(!k)return addMsg("bot","Please choose Permanent or Temporary.","err");
   d.kind=k;if(k==="temporary"&&d.day>=0&&!d.date)d.date=nextDateOf(d.day); // "monday" said earlier -> the next Monday
   if(k==="temporary"&&x.date&&!d.date){d.date=x.date;d.day=x.day}else if(k==="permanent"&&x.day>=0&&!(d.day>=0))d.day=x.day;
   if(x.start&&!has(d,"time")){d.start=x.start;d.end=x.end}if(x.att&&!has(d,"students"))d.att=x.att;if(x.type&&!d.type)d.type=x.type;if(x.course&&!d.course)d.course=x.course;break}
  case"details":wiz.notes.push(...readDetails(text));break;
  case"equipAsk":
   if(/^\s*(y|yes|yeah|yep|sure|oo|i need|need)\b/i.test(text)){wiz.step="equipPick";return askEquipPick()}
   if(/^\s*(n|no|nope|none|nah|skip|wala|not needed|no need)\b/i.test(text)){d.equip=[];break}
   if(parseEquip(text).length){const eq=parseEquip(text),no=eq.filter(q=>!wiz.avail.includes(q));if(no.length)return addMsg("bot",notAvail(no),"err");d.equip=eq;break}
   return addMsg("bot","Please answer Yes or No.","err");
  case"equipPick":{const eq=parseEquip(text);
   if(eq.length){const no=eq.filter(q=>!wiz.avail.includes(q));if(no.length)return addMsg("bot",notAvail(no),"err");d.equip=eq}else if(/^\s*(n|no|none|nothing|skip|no equipment)\b/i.test(text))d.equip=[];
   else return addMsg("bot",`Please tick the boxes above, or type equipment names such as ${wiz.avail.slice(0,2).join(", ")}.`,"err");break}}
 nextStep()}
function finishWizard(){const d=wiz.data;wiz=null;setChips([]);
 const ev={name:d.name,course:d.course,prof:d.prof,kind:d.kind,date:d.kind==="temporary"?d.date:"",day:d.day,start:d.start,end:d.end,att:d.att,type:d.type,equip:d.equip},r=createSchedule(ev);
 if(r.success){reportAction("book",r);addMsg("bot",ev.kind==="temporary"?"Done! You can also remove it yourself in the Room Scheduling tab.":"Done! You can remove it anytime in the Room Scheduling tab.")}
 else addMsg("bot",`Sorry, I can't assign this booking.\nReason: ${r.errors.join(" ")}`,"err")}

// ---------- 6. "What rooms are available?" (today by default, or the day/date asked) ----------
const availabilityIntent=t=>/\b(available|vacant|free|open)\b/i.test(t)&&/\brooms?\b/i.test(t)&&!bookingIntent(t);
function showAvailability(text){purgeExpired();
 const x=prefillFrom(text,""),today=isoOf(new Date()),iso=parseDate(text)||today,idx=weekdayOf(iso);
 const label=`${WEEKDAYS[idx]} ${fmtDate(iso)}${iso===today?" (today)":""}`,timed=!!(x.start&&x.end);
 // schedules that use a room on that date: permanent ones by weekday, temporary ones by date
 const booked=r=>DB.schedules.filter(s=>s.room===r.id&&(s.kind==="temporary"?s.date===iso:s.day===idx)).sort((a,b)=>U.toMin(a.start)-U.toMin(b.start));
 let rooms=DB.rooms.filter(r=>(!x.type||r.type===x.type)&&(!x.att||r.cap>=x.att));
 if(timed)rooms=rooms.filter(r=>!booked(r).some(s=>U.overlap(U.toMin(x.start),U.toMin(x.end),U.toMin(s.start),U.toMin(s.end))));
 const line=r=>`${r.id} - ${r.type}, ${r.cap} seats`,head=`Available ${x.type?x.type+" ":""}rooms on ${label}${timed?", "+U.clock12(x.start)+" - "+U.clock12(x.end):""}${x.att?` (at least ${x.att} seats)`:""}:`;
 const out=[head];
 if(!rooms.length)out.push("","No rooms found.");
 else if(timed)out.push("",...rooms.map(line));
 else{const free=rooms.filter(r=>!booked(r).length),part=rooms.filter(r=>booked(r).length);
  if(free.length)out.push("","Free all day:",...free.map(line));
  if(part.length)out.push("","Free except these times:",...part.map(r=>`${line(r)} (booked ${booked(r).map(s=>U.clock12(s.start)+" - "+U.clock12(s.end)).join(", ")})`))}
 if(idx>5)out.push("","No classes are scheduled on Sundays.");
 addMsg("bot",out.join("\n"))}

function chatInit(){const open=v=>{$("chat-panel").hidden=!v;$("chat-toggle").setAttribute("aria-expanded",String(v));if(v)$("chat-text").focus()};
 $("chat-toggle").onclick=()=>open($("chat-panel").hidden);$("chat-close").onclick=()=>open(false);
 $("chat-send").onclick=()=>send($("chat-text").value);
 $("chat-text").addEventListener("keydown",e=>{if(e.key==="Enter"&&!e.shiftKey){e.preventDefault();send($("chat-text").value)}if(e.key==="Escape")open(false)});
 $("chat-text").addEventListener("input",e=>{const x=e.target;x.style.height="auto";x.style.height=Math.min(x.scrollHeight,90)+"px"}); // grows up to 3 lines
 ["What rooms are available?","Assign a room for 30 students","What is the temperature in each room?"].forEach(q=>$("chat-chips").append(h("button",{class:"chip",onclick:()=>send(q)},q)));
 addMsg("bot","Hi! I can list free rooms, assign a room, reschedule a class and report temperatures. All data on this site is simulated.")}
chatInit();
