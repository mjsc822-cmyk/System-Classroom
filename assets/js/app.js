// app.js - navigation, rendering and events. Every page reads the same DB (rooms + schedules).
const {h}=U,$=id=>document.getElementById(id),PAGES=["dash","pred","sched","env","rooms"];
let DB=Store.load(),cur="dash",sel=null;
KNN.init(HISTORY);const EVAL=KNN.evaluate(HISTORY); // computed once; history never changes
const fmtDate=iso=>{const p=String(iso||"").split("-");return p.length===3?`${p[1]}-${p[2]}-${p[0]}`:""}; // 2026-12-01 -> 12-01-2026
const dayText=s=>s.kind==="temporary"?`${DAY_NAMES[s.day]} ${fmtDate(s.date)}`:DAY_NAMES[s.day];
// Temporary schedules are removed automatically once their end time has passed.
const endMs=s=>{const p=String(s.date||"").split("-").map(Number),m=U.toMin(s.end);return new Date(p[0],p[1]-1,p[2],Math.floor(m/60),m%60).getTime()};
function purgeExpired(){const now=Date.now(),keep=DB.schedules.filter(s=>!(s.kind==="temporary"&&!(endMs(s)>now))),n=DB.schedules.length-keep.length;
 if(n){DB.schedules=keep;Store.save(DB)}return n}
function expireTemp(){const n=purgeExpired();if(n)note(`${n} temporary schedule${n>1?"s":""} ended and ${n>1?"were":"was"} removed automatically.`);return n}
const room=id=>DB.rooms.find(r=>r.id===id);
const mount=(id,n)=>$(id).replaceChildren(n);
const cardsOf=l=>h("div",{class:"cards"},l.map(([t,v])=>h("div",{class:"card"},h("b",{},v),h("span",{},t))));
function note(t,bad){const e=$("toast");e.textContent=t;e.className=bad?"toast bad":"toast";e.hidden=false;clearTimeout(note.t);note.t=setTimeout(()=>e.hidden=true,5000)}
function save(){if(!Store.save(DB))note("Browser storage is unavailable: changes last only until you refresh.",true);render()}
function fillSel(id,vals,labels){const e=$(id),old=e.value;e.replaceChildren(...vals.map((v,i)=>h("option",{value:v},labels?labels[i]:v)));if(vals.map(String).includes(old))e.value=old}
const tempBadge=st=>h("span",{class:"b b-"+({Normal:"ok",Hot:"bad",Cold:"info"}[st]||"info")},st); // Cold / Normal / Hot
const picked=id=>[...document.querySelectorAll(`#${id} input:checked`)].map(i=>i.value); // checked boxes inside a fieldset
const WEEKDAYS=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"];
const pad2=n=>String(n).padStart(2,"0"),isoOf=d=>`${d.getFullYear()}-${pad2(d.getMonth()+1)}-${pad2(d.getDate())}`;
let dashSel=null; // room whose "View details" popup is open
function closeDetails(){dashSel=null;const m=$("occ-modal");if(m.open)m.close()}
function dash(){
 const today=isoOf(new Date()),input=$("d-date");if(!input.value)input.value=today;
 const [y,m,d]=input.value.split("-").map(Number),dayIdx=(new Date(y,m-1,d).getDay()+6)%7,isToday=input.value===today; // Monday = 0
 const label=`${pad2(m)}-${pad2(d)}-${y} ${WEEKDAYS[dayIdx]}`;$("d-text").textContent=label;
 // A room is "Occupied" on a date when at least one schedule uses it on that weekday (weekends have none).
 const onDate=s=>s.kind==="temporary"?s.date===input.value:s.day===dayIdx; // temporary schedules only count on their own date
 const classesOf=r=>DB.schedules.filter(s=>s.room===r.id&&onDate(s)).sort((a,b)=>U.toMin(a.start)-U.toMin(b.start));
 const students=DB.schedules.filter(s=>onDate(s)&&room(s.room)).reduce((a,s)=>a+(+s.att||0),0);
 mount("cards",cardsOf([["Monitored rooms",DB.rooms.length],["Total occupancy",students]]));
 mount("util",U.table(["Room","Building","Room Type","Capacity","Occupancy","Temperature"],DB.rooms.map(r=>{const use=classesOf(r),v=ENV.current(r.id);
  return[r.id,r.building,r.type,r.cap,
   use.length?[U.badge("Occupied")," ",h("button",{class:"link",onclick:()=>{dashSel=r.id;dash()}},"View details")]:"Not Occupied",
   isToday?[ENV.show(v)," ",tempBadge(ENV.state(v))]:"N/A"]}))); // temperature is shown for today only
 // "View details" opens a popup window over the dashboard. It closes if the room has no classes left to show (room deleted, temporary class ended).
 const r=room(dashSel),use=r?classesOf(r):[];
 if(!use.length)return closeDetails();
 const rows=use.map(s=>[s.name,s.course||"-",s.prof||"-",r.type,`${U.clock12(s.start)} - ${U.clock12(s.end)}`,s.att,(s.equip||[]).join(", ")||"None",s.kind==="temporary"?"Temporary":"Permanent"]),
  sig=JSON.stringify([r.id,label,rows]),box=$("occ-detail");
 $("occ-title").textContent=`${r.id} on ${label}`;
 if(box.dataset.sig!==sig){ // the page redraws every 5 seconds; only rebuild the table when its content changed, so scrolling inside the popup is not reset
  mount("occ-detail",U.table(["Subject","Course, year & section","Teacher","Room Type","Time","Students","Equipment Used","Schedule"],rows));box.dataset.sig=sig}
 if(!$("occ-modal").open)$("occ-modal").showModal()}

const DAY_NAMES=["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday"]; // rooms can be scheduled Monday to Saturday
const time12=hr=>(hr%12||12)+":00 "+(hr<12?"AM":"PM"); // 13 -> 1:00 PM
// Show the chosen room's capacity beside the room dropdown and cap the class-size field at it.
function showCap(){const r=room($("pr-room").value);$("pr-cap").textContent=r?`Capacity: ${r.cap} people`:"";$("pr-size").max=r?r.cap:""}
function pred(){fillSel("pr-room",["",...DB.rooms.map(r=>r.id)],["Select a room",...DB.rooms.map(r=>`${r.id} (${r.type})`)]);showCap();
 const E=EVAL,f=x=>x.toFixed(1),ppl=x=>f(x)+" people";
 mount("eval",h("div",{},h("p",{class:"muted"},"Sample results: the data is simulated, so these numbers do not show real-world accuracy."),
  cardsOf([["Average Prediction Error (MAE)",ppl(E.mae)],["Larger-Error Score (RMSE)",ppl(E.rmse)]]),
  h("p",{},h("b",{},"Average Prediction Error (MAE): "),"On average, how many people the predictions were away from the actual sample occupancy."),
  h("p",{},h("b",{},"Larger-Error Score (RMSE): "),"A score that gives more importance to predictions with larger mistakes."),
  h("details",{},h("summary",{},"View Evaluation Details"),
   h("p",{},`Past records used to make predictions: ${E.trainN}. Later records used to test them: ${E.n}.`),
   U.table(["Method","MAE (people)","RMSE (people)"],[["Prediction model",f(E.mae),f(E.rmse)],["Simple average of past records (baseline)",f(E.bMae),f(E.bRmse)]]),
   h("p",{class:"muted"},"A lower number means smaller errors. The baseline always guesses the average past occupancy."))))}

const clearRes=()=>mount("s-res",h("p",{class:"muted"},'Press "Find Rooms" to see suggestions here.'));
function sched(){
 const rows=[...DB.schedules].sort((a,b)=>a.day-b.day||U.toMin(a.start)-U.toMin(b.start));
 const problems=s=>{const r=room(s.room);return r?SCHED.check(r,s,DB.schedules,s.id):["The assigned room no longer exists"]};
 const bad=rows.filter(s=>problems(s).length).length;
 mount("s-table",h("div",{},h("p",{class:"muted"},`${rows.length} schedule${rows.length===1?"":"s"}, `+(bad?`${bad} with a problem (shown in red).`:"no problems found.")),
  U.table(["Subject","Course, year & section","Teacher","Day","Time","Students","Room","Status","Equipment Used",""],rows.map(s=>{const f=problems(s);
   return[s.name,s.course||"-",s.prof||"-",[dayText(s)," ",U.badge(s.kind==="temporary"?"Temporary":"Permanent")],`${U.clock12(s.start)} - ${U.clock12(s.end)}`,s.att,s.room,f.length?h("span",{class:"err"},f.join("; ")):U.badge("OK"),(s.equip||[]).join(", ")||"None",
    h("button",{class:"sm",onclick:()=>{if(s.kind==="temporary"||confirm("Remove this permanent schedule?")){DB.schedules=DB.schedules.filter(x=>x.id!==s.id);save()}}},"Remove")]}),"No schedules yet.")))}

function env(){
 mount("e-cards",h("div",{class:"cards"},DB.rooms.map(r=>{const v=ENV.current(r.id);
  return h("div",{class:"card"},h("span",{},`${r.id} (${r.building})`),h("b",{},ENV.show(v)),tempBadge(ENV.state(v)))})));
 $("e-time").textContent="Last updated: "+new Date().toLocaleTimeString()}

function detail(){const r=room(sel);$("r-detail").classList.toggle("sel",!!r);if(!r)return mount("r-detail",h("p",{class:"muted"},"Select a room to see its details."));
 const ss=DB.schedules.filter(s=>s.room===r.id);
 mount("r-detail",h("div",{},h("h3",{},r.id),h("p",{},`${r.building}, ${r.type}, capacity ${r.cap}`),
  h("p",{},"Equipment: "+(r.equip.join(", ")||"none")),U.table(["Subject","Teacher","Day","Time"],ss.map(s=>[s.name,s.prof||"-",dayText(s)+(s.kind==="temporary"?" (Temporary)":""),s.start+"-"+s.end]),"No scheduled activities.")))}
function rooms(){const q=$("f-q").value.trim().toLowerCase(),t=$("f-type").value,b=$("f-bld").value;
 const L=DB.rooms.filter(r=>(!q||r.id.toLowerCase().includes(q))&&(!t||r.type===t)&&(!b||r.building===b));
 mount("r-table",U.table(["Room","Building","Room type","Capacity","",""],L.map(r=>[r.id,r.building,r.type,r.cap,
  h("button",{class:"sm",onclick:()=>{sel=r.id;rooms()}},"Details"),
  h("button",{class:"sm",onclick:()=>{DB.rooms=DB.rooms.filter(x=>x.id!==r.id);if(sel===r.id)sel=null;save()}},"Delete")]),"No rooms match the filters."));
 document.querySelectorAll("#r-table tbody tr").forEach(tr=>tr.classList.toggle("sel",tr.firstChild.textContent===sel)); // highlight the selected room
 detail()}

function render(){({dash,pred,sched,env,rooms})[cur]()}
function go(p){closeDetails();cur=p;location.hash=p;document.querySelectorAll(".page").forEach(s=>s.hidden=s.id!=="p-"+p);
 document.querySelectorAll("nav button").forEach(b=>b.classList.toggle("on",b.dataset.p===p));render();scrollTo(0,0)}

function init(){
 fillSel("pr-day",["",0,1,2,3,4],["Select a day",...DAY_NAMES.slice(0,5)]);fillSel("s-day",[0,1,2,3,4,5],DAY_NAMES);fillSel("pr-hour",["",...HOURS],["Select a time",...HOURS.map(time12)]);
 fillSel("f-bld",["",...BUILDINGS],["All buildings",...BUILDINGS]);fillSel("r-bld",BUILDINGS);
 fillSel("s-name",["",...SUBJECTS],["Select a subject",...SUBJECTS]);fillSel("s-course",["",...SECTIONS],["Select a section",...SECTIONS]);
 fillSel("s-type",["",...TYPES],["Any",...TYPES]);fillSel("r-type",TYPES);fillSel("f-type",["",...TYPES],["All types",...TYPES]);
 ["s-equip","r-equip"].forEach(id=>$(id).append(...EQUIP.map(q=>h("label",{class:"chk"},h("input",{type:"checkbox",value:q}),q))));clearRes();
 document.addEventListener("click",e=>{const b=e.target.closest("[data-p]");if(b)go(b.dataset.p)});
 $("d-date").addEventListener("input",render);
 // Details popup: closes with the Close button, the Esc key, or a click on the dark area outside it.
 const modal=$("occ-modal");let downOnBackdrop=false; // a text selection dragged out of the popup must not close it
 $("occ-close").onclick=closeDetails;
 modal.addEventListener("close",()=>{dashSel=null}); // however it closes, forget the room so changing the date does not reopen it
 modal.addEventListener("mousedown",e=>{downOnBackdrop=e.target===modal});
 modal.addEventListener("click",e=>{if(e.target===modal&&downOnBackdrop)closeDetails()});
 ["f-q","f-type","f-bld"].forEach(i=>$(i).addEventListener("input",rooms));

 $("pr-room").addEventListener("change",showCap);
 $("p-pred").addEventListener("change",()=>$("pred-out").replaceChildren()); // clear an old result when inputs change
 $("pr-sched").addEventListener("change",e=>{const z=$("pr-size");z.disabled=!e.target.checked;if(!e.target.checked)z.value=""});
 $("pred-go").onclick=()=>{const r=room($("pr-room").value),dayV=$("pr-day").value,hourV=$("pr-hour").value,sc=$("pr-sched").checked?1:0,raw=$("pr-size").value.trim();
  const bad=m=>mount("pred-out",h("p",{class:"err",role:"alert"},m));
  if(!r)return bad("Please select a room.");
  if(dayV===""||hourV==="")return bad("Please select a day and time.");
  let size=0; // no class scheduled -> size counts as zero
  if(sc){if(raw==="")return bad("Enter the expected number of students.");size=Number(raw);
   if(!Number.isInteger(size)||size<=0)return bad("Enter a whole number of students greater than zero.");
   if(size>r.cap)return bad("The expected class size cannot exceed the room capacity.")}
  const res=KNN.predict({type:r.type,cap:r.cap,day:+dayV,hour:+hourV,sched:sc,size},HISTORY);
  if(res.error)return bad("Sorry, an estimate could not be made for this room.");
  const u=U.util(res.pred,r.cap),st=predStatus(u),lv={Available:"ok",Moderate:"info","Near Capacity":"warn",Full:"bad"}[st]||"info";
  mount("pred-out",h("div",{class:"result"},h("h3",{},"Estimated Occupancy"),h("p",{class:"big"},res.pred+" people"),
   h("p",{},h("b",{},"Room Capacity: "),r.cap+" people"),h("p",{},h("b",{},"Estimated Utilization: "),U.pct(u)),
   h("div",{class:"bar",role:"progressbar","aria-label":"Room utilization","aria-valuemin":0,"aria-valuemax":100,"aria-valuenow":Math.round(u)},h("div",{class:"fill "+lv,style:`width:${Math.min(100,u)}%`})),
   h("p",{},h("b",{},"Room Status: "),h("span",{class:"b b-"+lv},st)),
   h("p",{class:"muted"},"The result is an estimate based on previous room occupancy records. It is not an actual headcount.")))};

 $("s-check").onclick=()=>{const kind=document.querySelector('input[name="s-kind"]:checked').value,date=$("s-date").value,dm=/^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const ev={name:$("s-name").value.trim(),kind,date:kind==="temporary"?date:"",course:$("s-course").value.trim(),prof:Auth.fullName(),day:kind==="temporary"?(dm?(new Date(+dm[1],+dm[2]-1,+dm[3]).getDay()+6)%7:-1):+$("s-day").value,start:$("s-start").value,end:$("s-end").value,att:+$("s-att").value,type:$("s-type").value,equip:[...document.querySelectorAll("#s-equip input:checked")].map(i=>i.value)};
  const er=SCHED.validate(ev);if(er.length)return mount("s-res",h("p",{class:"err",role:"alert"},er.join(" ")));
  const rec=SCHED.recommend(ev,DB.rooms,DB.schedules),ok=rec.filter(x=>!x.fails.length);
  const when=`${dayText(ev)}, ${U.clock12(ev.start)} - ${U.clock12(ev.end)}`;
  const cards=ok.map((x,i)=>{const r=x.room;
   return h("div",{class:"room-card"},h("div",{},h("b",{},r.id)," ",i===0?h("span",{class:"b b-ok"},"Best match"):"",
     h("div",{},`${r.building}, ${r.type}, ${r.cap} seats (${r.cap-ev.att} spare)`)),
    h("button",{class:"pri",onclick:()=>{DB.schedules.push({...ev,id:"s"+Date.now(),room:r.id});clearRes();save();note(`Saved "${ev.name}" in ${r.id}.`)}},"Assign this room"))});
  mount("s-res",h("div",{},h("p",{class:ok.length?"":"err"},ok.length?`${ok.length} room${ok.length>1?"s":""} can host "${ev.name}" on ${when}:`:`No room available for this schedule. Please try a different day, time, or room type.`),cards))};

 $("r-add").onclick=()=>{const r={id:$("r-id").value.trim(),building:$("r-bld").value,type:$("r-type").value,cap:+$("r-cap").value,occ:0,equip:picked("r-equip")},e=[];
  if(!r.id)e.push("Room ID is required");else if(room(r.id))e.push("Room ID already exists");
  if(!BUILDINGS.includes(r.building))e.push("Choose a building");
  if(!Number.isInteger(r.cap)||r.cap<=0)e.push("Capacity must be a positive whole number");
  if(e.length)return note(e.join(". "),true);DB.rooms.push(r);save();note("Room added.")};

 const syncKind=()=>{const t=document.querySelector('input[name="s-kind"]:checked').value==="temporary";$("s-date-wrap").hidden=!t;$("s-day-wrap").hidden=t;$("s-date").min=isoOf(new Date());if(t&&!$("s-date").value)$("s-date").value=isoOf(new Date())};
 document.querySelectorAll('input[name="s-kind"]').forEach(r=>r.addEventListener("change",syncKind));
 expireTemp();
 setInterval(()=>{const n=expireTemp();if(n||cur==="dash"||cur==="env")render()},5000); // refresh temperatures; remove ended temporary schedules
 const x=location.hash.slice(1);go(PAGES.includes(x)?x:"dash")}
init();
