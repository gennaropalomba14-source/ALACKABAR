
function notify(message){
 const t=document.getElementById("toast");
 t.textContent=message;
 t.style.display="block";
 clearTimeout(window.toastTimer);
 window.toastTimer=setTimeout(()=>t.style.display="none",2500);
}

function openGame(name){
 notify(name+" — gioco in preparazione!");
}

function createRoom(){
 const name=prompt("Come vuoi chiamare la stanza?");
 if(!name)return;
 notify("Stanza "+name+" — multiplayer da collegare!");
}

function joinRoom(){
 const code=prompt("Inserisci il codice della stanza:");
 if(code)notify("Codice "+code+" — collegamento da attivare!");
}

if("serviceWorker" in navigator){
 window.addEventListener("load",()=>{
  navigator.serviceWorker.register("./sw.js").catch(console.error);
 });
}
