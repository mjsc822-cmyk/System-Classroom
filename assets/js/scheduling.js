// scheduling.js - transparent rule-based room checks (not an advanced optimizer).
const SCHED={
 // Mandatory rules. Returns the reasons a room does NOT fit (empty list = the room fits).
 check(room,ev,schedules,skipId){const f=[];
  if(room.cap<ev.att)f.push(`Only ${room.cap} seats, but ${ev.att} students are expected`);
  if(ev.type&&room.type!==ev.type)f.push(`It is a ${room.type} room, but a ${ev.type} room is needed`);
  (ev.equip||[]).forEach(q=>{if(!room.equip.includes(q))f.push("No "+q)});
  const a=U.toMin(ev.start),b=U.toMin(ev.end);
  // Same room + same day + overlapping times = conflict (back-to-back is allowed).
  schedules.filter(s=>s.room===room.id&&s.day===ev.day&&s.id!==skipId&&U.overlap(a,b,U.toMin(s.start),U.toMin(s.end)))
   .forEach(s=>f.push(`Already booked for "${s.name}" (${U.clock12(s.start)} - ${U.clock12(s.end)})`));
  return f},
 // Rooms that fit are ranked by how little seating goes unused (a simple preference, not a rule).
 recommend(ev,rooms,schedules){return rooms.map(r=>({room:r,fails:this.check(r,ev,schedules),score:Math.round(100-(r.cap-ev.att)/r.cap*100)}))
  .sort((x,y)=>(x.fails.length>0)-(y.fails.length>0)||y.score-x.score)},
 validate(e){const x=[];if(!e.name)x.push("Enter the subject.");
  if(!e.course)x.push("Enter the course, year and section.");
  if(!e.prof)x.push("Enter the professor's name.");
  if(!Number.isInteger(e.att)||e.att<=0)x.push("Enter a whole number of students greater than zero.");
  const a=U.toMin(e.start),b=U.toMin(e.end);
  if(isNaN(a)||isNaN(b))x.push("Enter a start and end time.");else if(b<=a)x.push("The end time must be later than the start time.");
  return x}};
