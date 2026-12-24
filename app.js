(() => {
const modal=document.getElementById("inviteModal");
const code=document.getElementById("inviteCode");
const note=document.getElementById("formNote");
const DEMO_INVITE_CODE="husshuss67";
function openModal(){modal.hidden=false;note.textContent="";code.value="";setTimeout(()=>code.focus(),50)}
function closeModal(){modal.hidden=true}
["openInvite","heroInvite","joinBtn"].forEach(id=>document.getElementById(id).addEventListener("click",openModal));
document.getElementById("closeModal").addEventListener("click",closeModal);
modal.addEventListener("click",e=>{if(e.target===modal)closeModal()});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModal()});
document.getElementById("checkInvite").addEventListener("click",()=>{
 const value=code.value.trim();
 if(!value){note.textContent="Inserisci il codice invito.";return;}
 if(value===DEMO_INVITE_CODE){
   note.textContent="Codice demo accettato! Benvenuto in VELVET.";
   note.classList.add("success");
 } else {
   note.textContent="Codice non riconosciuto. Riprova.";
   note.classList.remove("success");
 }
});
})();