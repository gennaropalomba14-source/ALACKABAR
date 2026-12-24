(() => {
const modal=document.getElementById("inviteModal");
const code=document.getElementById("inviteCode");
const note=document.getElementById("formNote");
function openModal(){modal.hidden=false;note.textContent="";setTimeout(()=>code.focus(),50)}
function closeModal(){modal.hidden=true}
["openInvite","heroInvite","joinBtn"].forEach(id=>document.getElementById(id).addEventListener("click",openModal));
document.getElementById("closeModal").addEventListener("click",closeModal);
modal.addEventListener("click",e=>{if(e.target===modal)closeModal()});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeModal()});
document.getElementById("checkInvite").addEventListener("click",()=>{
 const value=code.value.trim();
 note.textContent=value
 ? "Anteprima: il controllo degli inviti sarà collegato a un backend sicuro. Nessun codice viene verificato in questa demo."
 : "Inserisci il codice invito.";
});
})();