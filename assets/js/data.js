// data.js - FICTIONAL sample data. Not real CvSU-Imus data. Identical on every page load.
const DAYS=["Mon","Tue","Wed","Thu","Fri"], HOURS=[8,9,10,11,13,14,15];
const TYPES=["Lecture","Computer Lab","Science Lab"];
const BUILDINGS=["Old Building","New Building"];
const EQUIP=["Projector","Whiteboard","Computers","Lab Bench","Sound System","TV"];
// Choices in the Room Scheduling form's Subject and Section dropdowns. Edit these lists to add or remove options.
const SUBJECTS=["LINEAR ALGEBRA","SOFTWARE ENGINEERING II","OPERATING SYSTEMS","NETWORKS AND COMMUNICATION","CS ELECTIVE 1 (COMPUTER GRAPHICS AND VISUAL COMPUTING)","APPLICATION DEVT AND EMERGING TECHNOLOGIES","SOCIAL AND PROFESSIONAL ISSUES"];
const SECTIONS=["BSCS - 3A","BSCS - 3B","BSCS - 3C","BSCS - 3D"];
// occ = simulated current number of people in the room.
// 15 rooms: 5 Computer Labs, 3 Science Labs, 7 Lecture Rooms (7 in the Old Building, 8 in the New Building).
// Capacity rule: Computer Lab 40, Lecture 50, Science Lab 50. Every room of a type has the same equipment:
//   Computer Lab = Whiteboard, Projector, Computers, Sound System, TV
//   Science Lab  = Lab Bench, Whiteboard, Projector, TV
//   Lecture      = Whiteboard, Projector, TV, Sound System
const SAMPLE_ROOMS=[
 {id:"OB-101",building:"Old Building",type:"Lecture",cap:50,equip:["Whiteboard","Projector","TV","Sound System"],occ:31},
 {id:"OB-102",building:"Old Building",type:"Lecture",cap:50,equip:["Whiteboard","Projector","TV","Sound System"],occ:44},
 {id:"OB-103",building:"Old Building",type:"Lecture",cap:50,equip:["Whiteboard","Projector","TV","Sound System"],occ:27},
 {id:"OB-104",building:"Old Building",type:"Lecture",cap:50,equip:["Whiteboard","Projector","TV","Sound System"],occ:38},
 {id:"OB-201",building:"Old Building",type:"Computer Lab",cap:40,equip:["Whiteboard","Projector","Computers","Sound System","TV"],occ:26},
 {id:"OB-202",building:"Old Building",type:"Computer Lab",cap:40,equip:["Whiteboard","Projector","Computers","Sound System","TV"],occ:33},
 {id:"OB-301",building:"Old Building",type:"Science Lab",cap:50,equip:["Lab Bench","Whiteboard","Projector","TV"],occ:12},
 {id:"NB-101",building:"New Building",type:"Lecture",cap:50,equip:["Whiteboard","Projector","TV","Sound System"],occ:42},
 {id:"NB-102",building:"New Building",type:"Lecture",cap:50,equip:["Whiteboard","Projector","TV","Sound System"],occ:35},
 {id:"NB-103",building:"New Building",type:"Lecture",cap:50,equip:["Whiteboard","Projector","TV","Sound System"],occ:40},
 {id:"NB-201",building:"New Building",type:"Computer Lab",cap:40,equip:["Whiteboard","Projector","Computers","Sound System","TV"],occ:18},
 {id:"NB-202",building:"New Building",type:"Computer Lab",cap:40,equip:["Whiteboard","Projector","Computers","Sound System","TV"],occ:35},
 {id:"NB-203",building:"New Building",type:"Computer Lab",cap:40,equip:["Whiteboard","Projector","Computers","Sound System","TV"],occ:22},
 {id:"NB-301",building:"New Building",type:"Science Lab",cap:50,equip:["Lab Bench","Whiteboard","Projector","TV"],occ:9},
 {id:"NB-302",building:"New Building",type:"Science Lab",cap:50,equip:["Lab Bench","Whiteboard","Projector","TV"],occ:28}];
// day: 0=Mon..4=Fri. One schedule for each day.
const SAMPLE_SCHEDULES=[
 {id:"s1",name:"Intro to Programming",course:"BSCS - 1D",prof:"Prof. Reyes",day:0,start:"08:00",end:"10:00",att:35,type:"Computer Lab",equip:["Computers"],room:"OB-201"},
 {id:"s2",name:"General Physics",course:"BSIT - 1B",prof:"Prof. Cruz",day:1,start:"10:00",end:"12:00",att:45,type:"Lecture",equip:["TV"],room:"OB-102"},
 {id:"s3",name:"Chemistry Lab",course:"BSED - 2A",prof:"Prof. Garcia",day:2,start:"13:00",end:"15:00",att:30,type:"Science Lab",equip:["Lab Bench"],room:"NB-301"},
 {id:"s4",name:"Software Engineering",course:"BSCS - 3C",prof:"Prof. Ramos",day:3,start:"09:00",end:"11:00",att:48,type:"Lecture",equip:["Projector"],room:"NB-101"},
 {id:"s5",name:"Networks Lab",course:"BSIT - 3A",prof:"Prof. Aquino",day:4,start:"14:00",end:"16:00",att:38,type:"Computer Lab",equip:["Computers"],room:"NB-202"}];
// Small seeded random generator: same numbers every time (not Math.random).
function rng(s){return()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
// Simulated history: 4 weeks x rooms x 5 days x 7 time slots. w = week number (used for the train/test split).
const HISTORY=(()=>{const r=rng(42),o=[];
 for(let w=1;w<=4;w++)SAMPLE_ROOMS.forEach(rm=>DAYS.forEach((d,di)=>HOURS.forEach(h=>{
  const sched=r()<0.55?1:0,size=sched?Math.round(rm.cap*(0.4+r()*0.5)):0;
  const occ=sched?Math.round(size*(0.75+r()*0.25)):Math.round(rm.cap*(0.02+r()*0.12));
  o.push({w,room:rm.id,type:rm.type,cap:rm.cap,day:di,hour:h,sched,size,occ})})));
 return o})();
