// data.js - FICTIONAL sample data. Not real CvSU-Imus data. Identical on every page load.
const DAYS=["Mon","Tue","Wed","Thu","Fri"], HOURS=[8,9,10,11,13,14,15];
const TYPES=["Lecture","Computer Lab","Science Lab"];
const BUILDINGS=["Old Building","New Building"];
const EQUIP=["Projector","Whiteboard","Computers","Lab Bench","Sound System"];
// occ = simulated current number of people in the room.
const SAMPLE_ROOMS=[
 {id:"OB-101",building:"Old Building",type:"Lecture",cap:40,equip:["Projector","Whiteboard"],occ:31},
 {id:"OB-102",building:"Old Building",type:"Lecture",cap:50,equip:["Whiteboard"],occ:50},
 {id:"OB-201",building:"Old Building",type:"Computer Lab",cap:30,equip:["Computers","Projector"],occ:26},
 {id:"OB-202",building:"Old Building",type:"Science Lab",cap:25,equip:["Lab Bench"],occ:12},
 {id:"NB-101",building:"New Building",type:"Lecture",cap:60,equip:["Projector","Whiteboard"],occ:42},
 {id:"NB-102",building:"New Building",type:"Lecture",cap:80,equip:["Projector","Whiteboard","Sound System"],occ:35},
 {id:"NB-201",building:"New Building",type:"Computer Lab",cap:40,equip:["Computers","Projector"],occ:18},
 {id:"NB-202",building:"New Building",type:"Computer Lab",cap:35,equip:["Computers"],occ:35},
 {id:"NB-301",building:"New Building",type:"Science Lab",cap:30,equip:["Lab Bench","Projector"],occ:9},
 {id:"NB-302",building:"New Building",type:"Lecture",cap:100,equip:["Projector","Sound System"],occ:64}];
// day: 0=Mon..4=Fri. s1 and s2 deliberately overlap in OB-201 so conflict detection has something to find.
const SAMPLE_SCHEDULES=[
 {id:"s1",name:"Intro to Programming",course:"BSCS - 1D",day:0,start:"08:00",end:"10:00",att:28,type:"Computer Lab",equip:["Computers"],room:"OB-201"},
 {id:"s2",name:"Data Structures Lab",course:"BSCS - 2A",day:0,start:"09:00",end:"11:00",att:25,type:"Computer Lab",equip:["Computers"],room:"OB-201"},
 {id:"s3",name:"General Physics",course:"BSIT - 1B",day:0,start:"10:00",end:"12:00",att:38,type:"Lecture",equip:["Projector"],room:"OB-101"},
 {id:"s4",name:"Chemistry Lab",course:"BSED - 2A",day:1,start:"13:00",end:"15:00",att:20,type:"Science Lab",equip:["Lab Bench"],room:"OB-202"},
 {id:"s5",name:"Math Seminar",course:"BSCS - 3A",day:1,start:"08:00",end:"09:30",att:15,type:"Lecture",equip:[],room:"OB-102"},
 {id:"s6",name:"Orientation Talk",course:"BSIT - 1A",day:2,start:"13:00",end:"16:00",att:90,type:"Lecture",equip:["Sound System"],room:"NB-302"},
 {id:"s7",name:"Software Engineering",course:"BSCS - 3C",day:2,start:"09:00",end:"11:00",att:45,type:"Lecture",equip:["Projector"],room:"NB-101"},
 {id:"s8",name:"Technical Writing",course:"BSIT - 2B",day:3,start:"10:00",end:"12:00",att:40,type:"Lecture",equip:[],room:"OB-102"},
 {id:"s9",name:"Networks Lab",course:"BSIT - 3A",day:4,start:"14:00",end:"16:00",att:30,type:"Computer Lab",equip:["Computers"],room:"NB-202"}];
// Small seeded random generator: same numbers every time (not Math.random).
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
// Simulated history: 4 weeks x rooms x 5 days x 7 time slots. w = week number (used for the train/test split).
const HISTORY=(()=>{const r=rng(42),o=[];
 for(let w=1;w<=4;w++)SAMPLE_ROOMS.forEach(rm=>DAYS.forEach((d,di)=>HOURS.forEach(h=>{
  const sched=r()<0.55?1:0,size=sched?Math.round(rm.cap*(0.4+r()*0.5)):0;
  const occ=sched?Math.round(size*(0.75+r()*0.25)):Math.round(rm.cap*(0.02+r()*0.12));
  o.push({w,room:rm.id,type:rm.type,cap:rm.cap,day:di,hour:h,sched,size,occ})})));
 return o})();
