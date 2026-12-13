// auth.js - Register, Log in and Log out. The whole website stays hidden until someone is signed in.
// There is no server, so accounts are saved in THIS browser's localStorage: they are not shared between devices or browsers.
// Passwords are never saved. Only a random salt and a PBKDF2 hash are kept. Each account keeps the user's full name, which is used as the teacher name on their schedules.
// This keeps casual visitors out of the site; it is not a replacement for server-side security.
const Auth=(()=>{
 const USERS_KEY="csi-users-v1",SESSION_KEY="csi-session-v1",ITER=200000;
 const $=id=>document.getElementById(id);

 // ----- storage (every read and write is guarded: browser storage can be blocked) -----
 const users=()=>{try{const u=JSON.parse(localStorage.getItem(USERS_KEY));return u&&typeof u==="object"&&!Array.isArray(u)?u:{}}catch(e){return{}}};
 const saveUsers=u=>{try{localStorage.setItem(USERS_KEY,JSON.stringify(u));return true}catch(e){return false}};
 const stores=()=>["sessionStorage","localStorage"].flatMap(n=>{try{return[window[n]]}catch(e){return[]}});
 const getSession=()=>{for(const s of stores()){try{const k=s.getItem(SESSION_KEY);if(k&&users()[k])return k}catch(e){}}return null};
 const clearSession=()=>stores().forEach(s=>{try{s.removeItem(SESSION_KEY)}catch(e){}});
 // "Keep me signed in" uses localStorage (survives closing the browser); otherwise sessionStorage (ends with the tab).
 function setSession(key,keep){clearSession();try{(keep?localStorage:sessionStorage).setItem(SESSION_KEY,key);return true}catch(e){return false}}

 // ----- password hashing (Web Crypto, PBKDF2-SHA256 with a random salt per account) -----
 const hasCrypto=()=>!!(window.crypto&&crypto.subtle);
 const b64=a=>btoa(String.fromCharCode(...a)),unb64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
 async function derive(pw,salt,iter){const k=await crypto.subtle.importKey("raw",new TextEncoder().encode(pw),"PBKDF2",false,["deriveBits"]);
  return new Uint8Array(await crypto.subtle.deriveBits({name:"PBKDF2",hash:"SHA-256",salt,iterations:iter},k,256))}
 const same=(a,b)=>{if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0};
 const NEED_SECURE="Accounts need a secure page. Open this site with https:// or from localhost.";

 // ----- rules -----
 const taken=(all,key)=>all[key]?"That username is already taken.":"";
 // No format rules: the only checks are that nothing is empty and the two passwords match.
 function checkRegister(f){const e=[];
  if(!f.gender)e.push("Choose your gender.");
  if(!f.fullname.trim())e.push("Enter your full name.");
  if(!f.username.trim())e.push("Enter a username.");
  if(!f.password)e.push("Enter a password.");else if(f.password!==f.confirm)e.push("The passwords do not match.");
  return e}

 async function register(f){
  const e=checkRegister(f);if(e.length)return{errors:e};
  if(!hasCrypto())return{errors:[NEED_SECURE]};
  const name=f.username.trim(),key=name.toLowerCase();
  let t=taken(users(),key);if(t)return{errors:[t]};
  const salt=crypto.getRandomValues(new Uint8Array(16)),hash=await derive(f.password,salt,ITER);
  const all=users();t=taken(all,key);if(t)return{errors:[t]}; // check again: another tab may have registered while hashing
  all[key]={username:name,gender:f.gender,title:f.gender==="Female"?"Ma'am":"Sir",fullname:f.fullname.trim(),salt:b64(salt),hash:b64(hash),iter:ITER,created:new Date().toISOString()};
  return saveUsers(all)?{username:name}:{errors:["The account could not be saved because browser storage is unavailable."]}}

 const DUMMY_SALT=new Uint8Array(16); // used for unknown usernames so a wrong username and a wrong password take the same time
 async function login(id,pw,keep){
  id=id.trim().toLowerCase();if(!id||!pw)return{errors:["Enter your username and password."]};
  if(!hasCrypto())return{errors:[NEED_SECURE]};
  const all=users(),u=all[id];
  const h=await derive(pw,u?unb64(u.salt):DUMMY_SALT,u?u.iter:ITER);
  if(!u||!same(h,unb64(u.hash)))return{errors:["Incorrect username or password."]};
  return setSession(u.username.toLowerCase(),keep)?{user:u}:{errors:["Could not start the session because browser storage is unavailable."]}}

 // ----- screens -----
 const teacher=u=>[u.title,u.fullname||u.username].filter(Boolean).join(" "); // e.g. "Sir Tepora"
 function enter(u){$("user-name").textContent=teacher(u);$("auth").hidden=true;$("app").hidden=false;
  if(typeof render==="function")render()} // app.js: redraw the current page now that it is visible
 const msg=(id,list)=>{$(id).textContent=[].concat(list||[]).join("\n")};
 function showForm(which){const reg=which==="register";
  $("login-form").hidden=reg;$("reg-form").hidden=!reg;$("sw-reg").hidden=reg;$("sw-login").hidden=!reg;
  $("auth-title").textContent=reg?"Create an account":"Log in";
  ["login-msg","login-ok","reg-msg"].forEach(i=>msg(i,""));
  $(reg?"reg-user":"login-id").focus()}
 const busy=(form,on)=>{const b=form.querySelector('button[type="submit"]');if(on)b.dataset.t=b.textContent;b.disabled=on;b.textContent=on?"Please wait...":b.dataset.t};
 const showPw=(cb,...ids)=>cb.addEventListener("change",()=>ids.forEach(i=>$(i).type=cb.checked?"text":"password"));

 function submit(form,msgId,run){form.addEventListener("submit",async ev=>{ev.preventDefault();msg(msgId,"");msg("login-ok","");busy(form,true);
  try{await run()}catch(e){msg(msgId,"Something went wrong. Please try again.")}finally{busy(form,false)}})}

 function init(){
  const key=getSession();if(key)enter(users()[key]);else showForm("login");
  $("to-reg").onclick=()=>showForm("register");$("to-login").onclick=()=>showForm("login");
  showPw($("login-show"),"login-pw");showPw($("reg-show"),"reg-pw","reg-pw2");
  submit($("login-form"),"login-msg",async()=>{
   const r=await login($("login-id").value,$("login-pw").value,$("login-keep").checked);
   if(r.errors)return msg("login-msg",r.errors);
   $("login-form").reset();enter(r.user)});
  submit($("reg-form"),"reg-msg",async()=>{
   const r=await register({gender:$("reg-gender").value,fullname:$("reg-fullname").value,username:$("reg-user").value,password:$("reg-pw").value,confirm:$("reg-pw2").value});
   if(r.errors)return msg("reg-msg",r.errors);
   $("reg-form").reset();$("reg-pw").type=$("reg-pw2").type="password";
   showForm("login");$("login-id").value=r.username;msg("login-ok","Account created. Please log in.");$("login-pw").focus()});
  $("logout").onclick=()=>{clearSession();location.reload()}; // reloading also clears the chat and any open popup
  addEventListener("storage",e=>{if(e.key===SESSION_KEY)location.reload()})} // logging in or out in another tab updates this one
 init();
 // the signed-in user's full name (used as the teacher name on schedules they create)
 const fullName=()=>{const k=getSession(),u=k&&users()[k];return u?teacher(u):""};
 return{current:getSession,fullName}})();
