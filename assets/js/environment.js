// environment.js - simulated live room temperature. Edit ENV.limits to change the demonstration thresholds.
const ENV={
 limits:{temp:{min:20,max:28}}, // degrees Celsius; demonstration values, not an official standard
 // FUTURE: replace current() with a call to a real sensor or API (not implemented).
 // Simulated reading: a slow wave around a base temperature, calculated from the clock, so every page shows the same value.
 current(id){const k=[...id].reduce((a,c)=>a+c.charCodeAt(0),0),base=id==="OB-201"?28:23.5+(k%5)*0.5,t=Date.now()/1000;
  return +(base+1.2*Math.sin(t/25+k)+0.15*Math.sin(t/3+k)).toFixed(1)},
 state(v){if(!Number.isFinite(v))return"No data";const l=this.limits.temp;return v>l.max?"Hot":v<l.min?"Cold":"Normal"},
 show(v){return Number.isFinite(v)?v.toFixed(1)+" °C":"No data"}};
