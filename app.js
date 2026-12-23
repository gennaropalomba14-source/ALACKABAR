
const $ = id => document.getElementById(id);

let toastTimer;
let game = null;

// Piccoli effetti sonori generati direttamente nel browser: nessun file esterno.
let audioContext = null;
function playSound(kind = "tap") {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    audioContext = audioContext || new AudioCtx();
    if (audioContext.state === "suspended") audioContext.resume();
    const now = audioContext.currentTime;
    const presets = {tap:[520,0.045,"sine"],success:[760,0.16,"triangle"],pop:[390,0.08,"sine"],dice:[240,0.12,"square"],win:[880,0.28,"triangle"]};
    const [freq,duration,type] = presets[kind] || presets.tap;
    const osc = audioContext.createOscillator();
    const gain = audioContext.createGain();
    osc.type = type; osc.frequency.setValueAtTime(freq,now);
    if (kind === "win" || kind === "success") osc.frequency.exponentialRampToValueAtTime(freq*1.35,now+duration);
    gain.gain.setValueAtTime(0.0001,now);
    gain.gain.exponentialRampToValueAtTime(0.09,now+0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001,now+duration);
    osc.connect(gain); gain.connect(audioContext.destination);
    osc.start(now); osc.stop(now+duration+0.02);
  } catch (_) {}
}
document.addEventListener("pointerdown", e => {
  if (e.target.closest("button,.games article")) playSound("tap");
}, {passive:true});

const get = (key, fallback) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? fallback;
  } catch {
    return fallback;
  }
};

const save = (key, value) =>
  localStorage.setItem(key, JSON.stringify(value));

let profile = get("alack_profile", {
  name: "Giocatore",
  wins: 0,
  played: 0
});

let friends = get("alack_friends", []);
let rooms = get("alack_rooms", []);

function notify(message) {
  // Le vecchie voci della navigazione ora aprono vere sezioni.
  const pages = {
    "Home": "home",
    "Stanze in arrivo": "rooms",
    "Amici in arrivo": "friends",
    "Profilo in arrivo": "profile"
  };

  if (pages[message]) {
    openSection(pages[message]);
    return;
  }

  const toast = $("toast");
  if (!toast) return;

  toast.textContent = message;
  toast.style.display = "block";
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.style.display = "none";
  }, 2500);
}

function modal(title, content) {
  let el = $("gameModal");

  if (!el) {
    el = document.createElement("div");
    el.id = "gameModal";
    el.className = "game-modal";
    document.body.appendChild(el);
  }

  el.innerHTML = `
    <div class="game-panel">
      <button class="close-game" onclick="closeModal()">✕</button>
      <h2>${title}</h2>
      <div id="gameContent">${content}</div>
    </div>`;

  el.style.display = "flex";
}

function closeModal() {
  const el = $("gameModal");
  if (el) el.style.display = "none";
  game = null;
}

function openSection(section) {
  closeModal();

  const content = {
    rooms: renderRooms,
    friends: renderFriends,
    profile: renderProfile
  };

  if (content[section]) content[section]();
  else window.scrollTo({top: 0, behavior: "smooth"});
}

// ---------------- AMICI ----------------

function renderFriends() {
  modal("👥 I MIEI AMICI", `
    <p>Aggiungi gli amici con cui vuoi giocare.</p>
    <input id="friendName" placeholder="Nome dell'amico">
    <button onclick="addFriend()">＋ AGGIUNGI</button>
    <div id="friendList"></div>
  `);

  updateFriends();
}

function addFriend() {
  const input = $("friendName");
  const name = input.value.trim();

  if (!name) return notify("Inserisci un nome.");

  if (friends.some(f => f.toLowerCase() === name.toLowerCase())) {
    return notify("Questo amico è già presente.");
  }

  friends.push(name);
  save("alack_friends", friends);

  input.value = "";
  updateFriends();
}

function updateFriends() {
  const list = $("friendList");
  if (!list) return;

  list.innerHTML = friends.length
    ? friends.map((f, i) => `
      <div class="game-card">
        👤 ${escapeText(f)}
        <button onclick="removeFriend(${i})">RIMUOVI</button>
      </div>
    `).join("")
    : "<p>Non hai ancora aggiunto amici.</p>";
}

function removeFriend(i) {
  friends.splice(i, 1);
  save("alack_friends", friends);
  updateFriends();
}

// ---------------- CONNESSIONE SUPABASE ----------------

let supabaseUser = null;
let supabaseAuthPromise = null;
let roomChannel = null;

async function ensureSupabaseUser() {
  if (supabaseUser) return supabaseUser;
  if (!window.supabaseClient) {
    throw new Error("Connessione Supabase non caricata. Ricarica il sito.");
  }
  if (!supabaseAuthPromise) {
    supabaseAuthPromise = (async () => {
      let { data, error } = await window.supabaseClient.auth.getSession();
      if (error) throw error;

      if (!data.session) {
        const signed = await window.supabaseClient.auth.signInAnonymously();
        if (signed.error) throw signed.error;
        data = { session: signed.data.session };
      }

      supabaseUser = data.session.user;
      startRoomRealtime();
      return supabaseUser;
    })().catch(error => {
      supabaseAuthPromise = null;
      throw error;
    });
  }
  return supabaseAuthPromise;
}

function showSupabaseError(error) {
  const message = error && error.message ? error.message : String(error);
  console.error("ALACKABAR / Supabase:", error);
  if (/anonymous|provider|disabled/i.test(message)) {
    notify("Attiva Anonymous Sign-Ins in Supabase: Authentication → Sign In / Providers → Anonymous.");
  } else {
    notify("Errore Supabase: " + message);
  }
}

function startRoomRealtime() {
  if (roomChannel || !window.supabaseClient || !supabaseUser) return;

  roomChannel = window.supabaseClient
    .channel("alackabar-live-rooms-" + supabaseUser.id)
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "alack_room_players",
      filter: "user_id=eq." + supabaseUser.id
    }, () => loadRooms())
    .on("postgres_changes", {
      event: "*",
      schema: "public",
      table: "alack_rooms"
    }, () => loadRooms())
    .subscribe();
}

async function loadRooms() {
  const list = $("roomList");
  if (!window.supabaseClient) return;

  try {
    const user = await ensureSupabaseUser();
    const client = window.supabaseClient;

    const membership = await client
      .from("alack_room_players")
      .select("room_id, player_name")
      .eq("user_id", user.id);

    if (membership.error) throw membership.error;

    const roomIds = [...new Set((membership.data || []).map(row => row.room_id))];
    if (!roomIds.length) {
      rooms = [];
      updateRooms();
      return;
    }

    const roomResult = await client
      .from("alack_rooms")
      .select("id, code, owner_name, bots, created_at")
      .in("id", roomIds);

    if (roomResult.error) throw roomResult.error;

    rooms = (roomResult.data || []).map(room => ({
      id: room.id,
      code: room.code,
      owner: room.owner_name,
      players: (membership.data || [])
        .filter(player => player.room_id === room.id)
        .map(player => player.player_name),
      bots: room.bots || 0
    }));
    updateRooms();
  } catch (error) {
    showSupabaseError(error);
  }
}

// ---------------- STANZE MULTIPLAYER ONLINE ----------------

function renderRooms() {
  modal("🏠 STANZE", `
    <p>Le stanze sono online: condividi il codice con i tuoi amici.</p>
    <button onclick="createRoom()">＋ CREA STANZA</button>
    <input id="roomCode" placeholder="Codice stanza" maxlength="8" autocapitalize="characters">
    <button onclick="joinRoom()">ENTRA CON CODICE</button>
    <h3>Le mie stanze</h3>
    <div id="roomList"><p>Caricamento stanze...</p></div>
  `);

  loadRooms();
}

async function createRoom() {
  try {
    const user = await ensureSupabaseUser();
    const code = Math.random().toString(36).substring(2, 8).toUpperCase();
    const result = await window.supabaseClient.rpc("alack_create_room", {
      p_code: code,
      p_owner_name: profile.name,
      p_bots: 3
    });

    if (result.error) throw result.error;
    await loadRooms();
    renderRooms();
    notify("Stanza online creata: " + code);
  } catch (error) {
    showSupabaseError(error);
  }
}

async function joinRoom() {
  const input = $("roomCode");
  if (!input) {
    modal("ENTRA IN UNA STANZA", `
      <p>Inserisci il codice che ti ha inviato un amico.</p>
      <input id="roomCode" placeholder="Codice stanza" maxlength="8" autocapitalize="characters">
      <button onclick="joinRoom()">ENTRA</button>
    `);
    return;
  }

  const code = input.value.trim().toUpperCase();
  if (!code) return notify("Inserisci un codice.");

  try {
    await ensureSupabaseUser();
    const result = await window.supabaseClient.rpc("alack_join_room", {
      p_code: code,
      p_player_name: profile.name
    });

    if (result.error) throw result.error;
    await loadRooms();
    renderRooms();
    notify("Sei entrato nella stanza " + code + "!");
  } catch (error) {
    showSupabaseError(error);
  }
}

function updateRooms() {
  const list = $("roomList");
  if (!list) return;

  list.innerHTML = rooms.length
    ? rooms.map(room => `
      <div class="game-card">
        <b>Stanza ${escapeText(room.code)}</b>
        <p>Creatore: ${escapeText(room.owner)}</p>
        <p>Giocatori: ${room.players.length}</p>
        <p>🤖 ${room.bots} BOT disponibili</p>
        <p>Partecipanti: ${room.players.map(escapeText).join(", ")}</p>
        <button onclick="copyRoom('${escapeText(room.code)}')">COPIA CODICE</button>
        <button onclick="leaveRoom()">ESCI DALLA STANZA</button>
      </div>
    `).join("")
    : "<p>Non partecipi ancora a nessuna stanza.</p>";
}

async function leaveRoom() {
  try {
    await ensureSupabaseUser();
    const result = await window.supabaseClient.rpc("alack_leave_room");
    if (result.error) throw result.error;
    await loadRooms();
    notify("Hai lasciato la stanza.");
  } catch (error) {
    showSupabaseError(error);
  }
}

function copyRoom(code) {
  if (navigator.clipboard) {
    navigator.clipboard.writeText(code)
      .then(() => notify("Codice copiato!"))
      .catch(() => notify("Codice: " + code));
  } else {
    notify("Codice: " + code);
  }
}

// Avvia la sessione anonima senza chiedere registrazione.
window.addEventListener("load", () => {
  ensureSupabaseUser().catch(showSupabaseError);
});

// ---------------- PROFILO ----------------

function renderProfile() {
  modal("☻ IL MIO PROFILO", `
    <div class="game-card">
      <h1>👤</h1>
      <h3>${escapeText(profile.name)}</h3>
      <p>Partite: ${profile.played}</p>
      <p>Vittorie: ${profile.wins}</p>
      <p>Amici: ${friends.length}</p>
    </div>
    <input id="newName" placeholder="Nuovo nome">
    <button onclick="changeName()">SALVA NOME</button>
  `);
}

function changeName() {
  const name = $("newName").value.trim();
  if (!name) return notify("Inserisci un nome.");

  profile.name = name;
  save("alack_profile", profile);
  renderProfile();
  notify("Profilo aggiornato!");
}

// ---------------- GIOCHI ----------------

const games = {
  "Who's the Spy": {
    icon: "🕵️",
    description: "Scopri chi è la spia.",
    questions: [
      "Qual è il tuo indizio?",
      "Che cosa conosci di questo posto?",
      "Perché dovremmo fidarci di te?"
    ]
  },
  "Guess My Drawing": {
    icon: "🎨",
    description: "Disegna e fai indovinare.",
    questions: ["Che cosa stai disegnando?"]
  },
  "Ludo": {
    icon: "🎲",
    description: "Arriva per primo al traguardo.",
    questions: ["Lancia il dado."]
  },
  "Space Werewolf": {
    icon: "🐺",
    description: "Trova il traditore.",
    questions: [
      "Dove eri durante il guasto?",
      "Chi ti sembra sospetto?",
      "Puoi dimostrare la tua innocenza?"
    ]
  },
  "Bingo": {
    icon: "🎯",
    description: "Completa la tua cartella.",
    questions: ["Estrai un numero."]
  },
  "Mic Grab": {
    icon: "🎤",
    description: "Rispondi alle domande.",
    questions: [
      "Quale strumento ha i tasti bianchi e neri?",
      "Quante corde ha normalmente una chitarra?",
      "Come si chiama chi dirige un'orchestra?"
    ]
  },
  "Jackaroo": {
    icon: "🃏",
    description: "Sfida i BOT con le carte.",
    questions: ["Pesca una carta."]
  },
  "Hide & Seek": {
    icon: "🙈",
    description: "Trova i giocatori nascosti.",
    questions: ["In quale stanza si nasconde il BOT?"]
  }
};

function openGame(name) {
  if (name === "Who’s the Spy") name = "Who's the Spy";

  if (!games[name]) return notify("Gioco non disponibile.");

  game = {
    name,
    round: 0,
    score: 0,
    target: Math.floor(Math.random() * 5) + 1,
    bot: Math.floor(Math.random() * 5) + 1,
    number: Math.floor(Math.random() * 30) + 1,
    spy: Math.floor(Math.random() * 3) + 1,
    hideX: 1, hideY: 1, seekerX: 0, seekerY: 0, isHidden: false
  };

  renderGame();
}

function renderGame(message = "") {
  const g = games[game.name];

  let extra = "";

  if (game.name === "Guess My Drawing") {
    extra = `
      <p>È il tuo turno! Disegna sul foglio: gli altri devono indovinare.</p>
      <div class="draw-tools">
        <button onclick="setDrawColor('#25134b')">🖊️</button>
        <button onclick="setDrawColor('#ff4f9a')">💗</button>
        <button onclick="setDrawColor('#2388ff')">💙</button>
        <button onclick="setDrawColor('#24b879')">💚</button>
        <button onclick="setDrawColor('#ffad32')">🟠</button>
        <button onclick="setDrawColor('#ffffff')">Gomma</button>
        <button onclick="clearDrawing()">Pulisci</button>
      </div>
      <canvas id="drawing" width="600" height="330"></canvas>
      <p>Parola segreta: <b id="drawWord">SOLE</b></p>
      <input id="drawGuess" placeholder="Scrivi cosa hai disegnato">
      <button onclick="checkDrawingGuess()">INVIA RISPOSTA</button>
    `;
  } else if (game.name === "Ludo") {
    extra = `<button onclick="rollDice()">🎲 LANCIA DADO</button>`;
  } else if (game.name === "Bingo") {
    extra = `
      <div class="bingo-grid">
        ${Array.from({length:9}, () => Math.floor(Math.random()*30)+1)
          .map(n => `<span>${n}</span>`).join("")}
      </div>
      <button onclick="drawNumber()">ESTRAI NUMERO</button>
    `;
  } else if (game.name === "Hide & Seek") {
    extra = `
      <p>Muoviti sulla mappa, scegli un nascondiglio e prova a non farti trovare!</p>
      <div id="hideStatus" class="game-card">Sei il giocatore rosa. Raggiungi un nascondiglio.</div>
      <div class="hide-map" id="hideMap"></div>
      <div class="move-controls">
        <span></span><button onclick="moveHider(0,-1)">⬆️</button><span></span>
        <button onclick="moveHider(-1,0)">⬅️</button><button onclick="moveHider(0,0)">🙈</button><button onclick="moveHider(1,0)">➡️</button>
        <span></span><button onclick="moveHider(0,1)">⬇️</button><span></span>
      </div>
      <button onclick="hideNow()">NASCONDITI QUI</button>
      <button onclick="seekNow()">CERCA I GIOCATORI</button>
    `;
  } else if (game.name === "Mic Grab") {
    extra = `
      <p id="quizQuestion"></p>
      <input id="quizAnswer" placeholder="La tua risposta">
      <button onclick="answerQuiz()">RISPONDI</button>
    `;
  } else if (game.name === "Jackaroo") {
    extra = `<button onclick="drawCard()">🃏 PESCA CARTA</button>`;
  } else {
    extra = `
      <p>BOT 1: ${botMessage()}</p>
      <p>BOT 2: Sto osservando...</p>
      <button onclick="nextRound()">CONTINUA</button>
      <p>Chi sospetti?</p>
      <button onclick="voteSpy()">VOTA BOT 1</button>
      <button onclick="voteSpy()">VOTA BOT 2</button>
      <button onclick="voteSpy()">VOTA BOT 3</button>
    `;
  }

  modal(g.icon + " " + game.name, `
    <p>${g.description}</p>
    <div class="game-card">
      👤 ${escapeText(profile.name)}
      <br>🤖 BOT 1
      <br>🤖 BOT 2
      <br>🤖 BOT 3
    </div>
    <p id="gameMessage">${message}</p>
    ${extra}
    <p>Punti: ${game.score}</p>
    <button onclick="restartGame()">RICOMINCIA</button>
  `);

  if (game.name === "Guess My Drawing") setupDrawing();
  if (game.name === "Hide & Seek") renderHideMap();

  if (game.name === "Mic Grab") {
    const q = games[game.name].questions[game.round % 3];
    $("quizQuestion").textContent = q;
  }
}

function botMessage() {
  const phrases = [
    "Non sono stato io!",
    "Ho visto qualcosa di strano.",
    "Secondo me è un altro giocatore.",
    "Sono innocente!",
    "Non mi fido di nessuno."
  ];
  return phrases[Math.floor(Math.random()*phrases.length)];
}

function nextRound() {
  game.round++;
  game.score++;
  renderGame("I BOT stanno discutendo...");
}

function voteSpy() {
  const won = Math.random() > 0.4;
  finishGame(won, won
    ? "Hai scoperto il traditore!"
    : "La spia è riuscita a scappare!");
}

function rollDice() {
  const dice = Math.floor(Math.random()*6)+1;
  game.score += dice;
  renderGame("Hai ottenuto " + dice + "! I BOT avanzano anche loro.");
  if (game.score >= 30) finishGame(true, "Hai raggiunto il traguardo!");
}

function drawNumber() {
  const n = Math.floor(Math.random()*30)+1;
  game.score++;
  renderGame("Numero estratto: " + n);
}

function chooseRoom(n) {
  if (n === game.target) {
    finishGame(true, "Hai trovato il BOT nascosto!");
  } else {
    renderGame("Qui non c'è nessuno! Riprova.");
  }
}

function drawCard() {
  const cards = ["A", "K", "Q", "J", "10", "7", "5"];
  const card = cards[Math.floor(Math.random()*cards.length)];
  game.score += Math.floor(Math.random()*4)+1;
  renderGame("Hai pescato " + card + ". I BOT giocano!");
}

const answers = ["pianoforte", "6", "direttore"];

function answerQuiz() {
  const a = $("quizAnswer").value.trim().toLowerCase();
  const correct = answers[game.round % answers.length];

  if (a === correct) {
    game.score += 2;
    game.round++;
    if (game.round >= 3) {
      finishGame(true, "Hai completato il quiz!");
    } else {
      renderGame("Risposta corretta!");
    }
  } else {
    renderGame("Risposta errata. Riprova!");
  }
}

let drawingColor = "#25134b";
const drawingWord = "SOLE";
function setDrawColor(color) { drawingColor = color; }
function checkDrawingGuess() {
  const guess = ($("drawGuess")?.value || "").trim().toLowerCase();
  if (guess === drawingWord.toLowerCase()) {
    game.score += 3;
    playSound("success");
    renderGame("🎉 Esatto! Hai indovinato il disegno.");
  } else {
    renderGame("Non è ancora la risposta giusta. Riprova!");
  }
}
function setupDrawing() {
  const c = $("drawing");
  const ctx = c.getContext("2d");
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  ctx.strokeStyle = drawingColor;

  let active = false;

  function point(e) {
    const r = c.getBoundingClientRect();
    return [
      (e.clientX-r.left)*c.width/r.width,
      (e.clientY-r.top)*c.height/r.height
    ];
  }

  c.onpointerdown = e => {
    active = true;
    const p = point(e);
    ctx.beginPath();
    ctx.moveTo(p[0],p[1]);
    ctx.strokeStyle = drawingColor;
    c.setPointerCapture(e.pointerId);
  };

  c.onpointermove = e => {
    if (!active) return;
    const p = point(e);
    ctx.lineTo(p[0],p[1]);
    ctx.stroke();
  };

  c.onpointerup = () => active = false;
}

function clearDrawing() {
  const c = $("drawing");
  if (c) c.getContext("2d").clearRect(0,0,c.width,c.height);
}

// Nascondino giocabile in locale: movimento su una piccola mappa.
function renderHideMap() {
  const map = $("hideMap");
  if (!map || !game) return;
  const cells = Array.from({length:9},(_,i) => {
    const occupied = game.hideX + game.hideY*3 === i;
    const seeker = game.seekerX + game.seekerY*3 === i;
    const hidden = game.isHidden && occupied;
    return `<div class="hide-cell ${occupied ? "you" : ""} ${hidden ? "hidden" : ""}">${hidden ? "🌳" : occupied ? "🧍" : seeker ? "🤖" : ["🪨","🌲","🏠","🌿","🪵","🌳","🏡","🌲","🪨"][i]}</div>`;
  }).join("");
  map.innerHTML = cells;
}
function moveHider(dx,dy) {
  if (!game) return;
  game.hideX = Math.max(0,Math.min(2,game.hideX+dx));
  game.hideY = Math.max(0,Math.min(2,game.hideY+dy));
  game.isHidden = false;
  renderHideMap();
  const status = $("hideStatus");
  if (status) status.textContent = "Ti sei spostato! Trova un nascondiglio.";
}
function hideNow() {
  if (!game) return;
  game.isHidden = true;
  playSound("pop");
  renderHideMap();
  const status = $("hideStatus");
  if (status) status.textContent = "🙈 Sei nascosto! Ora il cercatore prova a trovarti.";
}
function seekNow() {
  if (!game) return;
  const found = game.isHidden && Math.random() > 0.55;
  if (found) {
    playSound("pop");
    game.isHidden = false;
    renderHideMap();
    const status = $("hideStatus");
    if (status) status.textContent = "🤖 Il cercatore ti ha trovato! Spostati e nasconditi di nuovo.";
  } else {
    game.score += 1;
    playSound("success");
    const status = $("hideStatus");
    if (status) status.textContent = "😎 Non ti ha trovato! Hai guadagnato un punto.";
  }
}

function botGuess() {
  finishGame(true, "I BOT hanno provato a indovinare il tuo disegno! 🎨");
}

function finishGame(won, message) {
  if (!game) return;

  profile.played++;
  if (won) { profile.wins++; playSound("win"); }
  save("alack_profile", profile);

  modal("🏆 PARTITA TERMINATA", `
    <h3>${message}</h3>
    <p>Partite giocate: ${profile.played}</p>
    <p>Vittorie: ${profile.wins}</p>
    <button onclick="restartGame()">GIOCA ANCORA</button>
    <button onclick="closeModal()">ESCI</button>
  `);
}

function restartGame() {
  if (game) openGame(game.name);
}

function escapeText(text) {
  return String(text).replace(/[&<>"']/g, c => ({
    "&":"&amp;", "<":"&lt;", ">":"&gt;",
    '"':"&quot;", "'":"&#39;"
  })[c]);
}

// Compatibilità con il vecchio menu e con il sito esistente.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}



// ================= MULTIPLAYER REALE PER TUTTI GLI 8 GIOCHI =================
// Le mosse vengono salvate in alack_game_events e distribuite da Supabase Realtime.
let alackSelectedRoom = null;
let alackSession = null;
let alackChannel = null;
let alackLastEventId = 0;
let alackOnlineState = { feed:[], scores:{}, positions:{}, strokes:[], drawn:[], votes:{}, hidden:{}, cards:{} };
let alackOnlineBusy = false;
const alackGameKeys = {
  "Who's the Spy":"whos_the_spy","Guess My Drawing":"guess_my_drawing","Ludo":"ludo",
  "Space Werewolf":"space_werewolf","Bingo":"bingo","Mic Grab":"mic_grab",
  "Jackaroo":"jackaroo","Hide & Seek":"hide_and_seek"
};
const alackGameLabels = {
  whos_the_spy:"Who's the Spy",guess_my_drawing:"Guess My Drawing",ludo:"Ludo",
  space_werewolf:"Space Werewolf",bingo:"Bingo",mic_grab:"Mic Grab",
  jackaroo:"Jackaroo",hide_and_seek:"Hide & Seek"
};

async function loadRooms() {
  if (!window.supabaseClient) return;
  try {
    const user = await ensureSupabaseUser();
    const client = window.supabaseClient;
    const membership = await client.from("alack_room_players")
      .select("room_id,user_id,player_name,joined_at");
    if (membership.error) throw membership.error;
    const ids = [...new Set((membership.data || []).map(x=>x.room_id))];
    if (!ids.length) { rooms=[]; updateRooms(); return; }
    const rr = await client.from("alack_rooms")
      .select("id,code,owner_id,owner_name,bots,created_at").in("id",ids);
    if (rr.error) throw rr.error;
    rooms = (rr.data||[]).map(r=>({
      id:r.id,code:r.code,owner:r.owner_name,ownerId:r.owner_id,bots:r.bots||0,
      players:(membership.data||[]).filter(x=>x.room_id===r.id)
        .map(x=>({id:x.user_id,name:x.player_name}))
    }));
    updateRooms();
  } catch(e) { showSupabaseError(e); }
}
function renderRooms() {
  modal("🏠 STANZE MULTIPLAYER",'<p>Ogni stanza accetta da 2 a 4 telefoni. Seleziona una stanza, poi scegli un gioco.</p><button onclick="createRoom()">＋ CREA STANZA</button><input id="roomCode" placeholder="Codice stanza" maxlength="8" autocapitalize="characters"><button onclick="joinRoom()">ENTRA CON CODICE</button><div id="roomList"><p>Caricamento…</p></div>');
  loadRooms();
}
function updateRooms() {
  const list=$("roomList"); if(!list)return;
  list.innerHTML=rooms.length?rooms.map(r=>'<div class="game-card"><b>🏠 '+escapeText(r.code)+'</b><p>Creatore: '+escapeText(r.owner)+'</p><p>👥 '+r.players.length+'/4 giocatori</p><p>'+r.players.map(p=>escapeText(p.name)+(p.id===supabaseUser?.id?' (tu)':'')).join(' · ')+'</p><button onclick="selectOnlineRoom(\''+r.id+'\')">SCEGLI STANZA</button><button onclick="copyRoom(\''+escapeText(r.code)+'\')">COPIA CODICE</button></div>').join(""):"<p>Non partecipi ancora a nessuna stanza.</p>";
}
function selectOnlineRoom(id) {
  alackSelectedRoom=rooms.find(r=>r.id===id)||null;
  if(!alackSelectedRoom)return;
  closeModal();
  notify("Stanza "+alackSelectedRoom.code+" selezionata. Ora scegli un gioco.");
  document.querySelector(".games")?.scrollIntoView({behavior:"smooth",block:"start"});
}
function stopOnlineChannel() {
  if(alackChannel && window.supabaseClient) window.supabaseClient.removeChannel(alackChannel);
  alackChannel=null;
}
function applyOnlineEvent(row) {
  if(!row || Number(row.id)<=alackLastEventId)return;
  alackLastEventId=Number(row.id);
  const p=row.payload||{}, action=p.action||{}, actor=p.player_name||"Giocatore", uid=row.user_id;
  alackOnlineState.feed.push({actor,action:action.type||row.event_type,data:action.data||{}});
  if(alackOnlineState.feed.length>80)alackOnlineState.feed.shift();
  const key=uid||actor;
  const type=action.type, data=action.data||{};
  if(type==="score")alackOnlineState.scores[key]=(alackOnlineState.scores[key]||0)+(Number(data.points)||1);
  if(type==="roll"){const n=Math.max(1,Math.min(6,Number(data.value)||1));alackOnlineState.positions[key]=(alackOnlineState.positions[key]||0)+n;alackOnlineState.scores[key]=alackOnlineState.positions[key];}
  if(type==="draw_number")alackOnlineState.drawn.push(Number(data.value));
  if(type==="stroke")alackOnlineState.strokes.push({uid,color:data.color||"#25134b",points:data.points||[]});
  if(type==="vote")alackOnlineState.votes[key]=data.target||"";
  if(type==="card"){(alackOnlineState.cards[key] ||= []).push(data.value||"Carta");}
  if(type==="hide_move")alackOnlineState.hidden[key]={x:data.x||0,y:data.y||0,hidden:!!data.hidden};
  if(type==="hide_toggle"){alackOnlineState.hidden[key]={...(alackOnlineState.hidden[key]||{x:0,y:0}),hidden:!!data.hidden};}
  if(type==="answer" && data.correct)alackOnlineState.scores[key]=(alackOnlineState.scores[key]||0)+2;
  if(game && alackSession && row.session_id===alackSession.id)renderOnlineGame();
}
async function sendOnlineAction(type,data={}) {
  if(!alackSession || alackOnlineBusy)return;
  alackOnlineBusy=true;
  try{
    const payload={action:{type,data},player_name:profile.name};
    const res=await window.supabaseClient.rpc("alack_send_game_event",{
      p_session_id:alackSession.id,p_event_type:type,p_payload:payload
    });
    if(res.error)throw res.error;
    // Ricarica l'evento dal database: stesso percorso per tutti i dispositivi.
    const ev=await window.supabaseClient.from("alack_game_events").select("*")
      .eq("id",res.data).single();
    if(ev.error)throw ev.error;
    applyOnlineEvent(ev.data);
  }catch(e){showSupabaseError(e);}
  finally{alackOnlineBusy=false;}
}
async function openGame(name) {
  if(name==="Who’s the Spy")name="Who's the Spy";
  if(!alackGameKeys[name])return notify("Gioco non disponibile.");
  if(!alackSelectedRoom)return notify("Prima apri STANZE e seleziona una stanza.");
  try{
    await ensureSupabaseUser();
    await loadRooms();
    alackSelectedRoom=rooms.find(r=>r.id===alackSelectedRoom.id)||alackSelectedRoom;
    if(alackSelectedRoom.players.length<2)return notify("Servono almeno 2 telefoni nella stanza per iniziare.");
    if(alackSelectedRoom.players.length>4)return notify("Il limite è di 4 giocatori per partita.");
    const client=window.supabaseClient;
    let q=await client.from("alack_game_sessions").select("*")
      .eq("room_id",alackSelectedRoom.id).eq("status","playing")
      .order("created_at",{ascending:false}).limit(1);
    if(q.error)throw q.error;
    let session=(q.data||[])[0];
    if(session && session.game_key!==alackGameKeys[name])
      return notify("Nella stanza è già in corso "+(alackGameLabels[session.game_key]||"un altro gioco")+".");
    if(!session){
      if(alackSelectedRoom.ownerId!==supabaseUser.id)
        return notify("Il creatore della stanza deve avviare prima il gioco dal proprio telefono.");
      const started=await client.rpc("alack_start_game",{p_room_code:alackSelectedRoom.code,p_game_key:alackGameKeys[name]});
      if(started.error)throw started.error;
      q=await client.from("alack_game_sessions").select("*").eq("id",started.data).single();
      if(q.error)throw q.error;
      session=q.data;
    }
    await enterOnlineSession(session,name);
  }catch(e){showSupabaseError(e);}
}
async function enterOnlineSession(session,name) {
  stopOnlineChannel();
  alackSession=session; game={name,round:0,score:0}; alackLastEventId=0;
  alackOnlineState={feed:[],scores:{},positions:{},strokes:[],drawn:[],votes:{},hidden:{},cards:{}};
  const old=await window.supabaseClient.from("alack_game_events").select("*")
    .eq("session_id",session.id).order("id",{ascending:true}).limit(500);
  if(old.error)throw old.error;
  (old.data||[]).forEach(applyOnlineEvent);
  alackChannel=window.supabaseClient.channel("alack-game-"+session.id)
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"alack_game_events",filter:"session_id=eq."+session.id},p=>applyOnlineEvent(p.new))
    .on("postgres_changes",{event:"UPDATE",schema:"public",table:"alack_game_sessions",filter:"id=eq."+session.id},p=>{
      alackSession=p.new;
      if(p.new.status==="finished")notify("Partita terminata dal creatore.");
    }).subscribe();
  renderOnlineGame();
}
function renderOnlineGame(message="") {
  if(!game||!alackSession)return;
  const name=game.name, players=alackSelectedRoom?.players||[];
  let controls="";
  if(name==="Ludo")controls='<button onclick="sendOnlineAction(\'roll\',{value:Math.ceil(Math.random()*6)})">🎲 LANCIA IL DADO</button>';
  else if(name==="Bingo")controls='<button onclick="sendOnlineAction(\'draw_number\',{value:Math.ceil(Math.random()*30)})">ESTRAI NUMERO</button><p>Numeri estratti: '+alackOnlineState.drawn.join(", ")+'</p><button onclick="sendOnlineAction(\'score\',{points:5})">DICHIARA BINGO (+5)</button>';
  else if(name==="Guess My Drawing")controls='<p>Disegna: il tratto viene condiviso con tutti.</p><div class="draw-tools"><button onclick="setDrawColor(\'#25134b\')">🖊️</button><button onclick="setDrawColor(\'#ff4f9a\')">💗</button><button onclick="setDrawColor(\'#2388ff\')">💙</button><button onclick="setDrawColor(\'#24b879\')">💚</button><button onclick="setDrawColor(\'#ffffff\')">Gomma</button></div><canvas id="drawing" width="600" height="300"></canvas><input id="onlineGuess" placeholder="La tua risposta"><button onclick="sendOnlineAction(\'guess\',{text:this.previousElementSibling.value})">INVIA RISPOSTA</button>';
  else if(name==="Hide & Seek")controls='<p>Muoviti sulla mappa condivisa.</p><div class="move-controls"><span></span><button onclick="onlineHideMove(0,-1)">⬆️</button><span></span><button onclick="onlineHideMove(-1,0)">⬅️</button><button onclick="sendOnlineAction(\'hide_toggle\',{hidden:true})">🙈 NASCONDITI</button><button onclick="onlineHideMove(1,0)">➡️</button><span></span><button onclick="onlineHideMove(0,1)">⬇️</button><span></span></div><button onclick="sendOnlineAction(\'seek\',{})">CERCA GLI ALTRI</button><div class="game-card">'+Object.entries(alackOnlineState.hidden).map(([id,v])=>escapeText(id.slice(0,6))+': '+(v.hidden?'🙈 nascosto':'👣 in movimento')+' ('+v.x+','+v.y+')').join('<br>')+'</div>';
  else if(name==="Jackaroo")controls='<button onclick="sendOnlineAction(\'card\',{value:[\'A\',\'K\',\'Q\',\'J\',\'10\',\'7\'][Math.floor(Math.random()*6)]})">🃏 PESCA CARTA</button>';
  else if(name==="Mic Grab")controls='<p>Domanda: '+["Quale strumento ha i tasti bianchi e neri?","Quante corde ha normalmente una chitarra?","Come si chiama chi dirige un'orchestra?"][alackOnlineState.feed.filter(x=>x.action==="answer").length%3]+'</p><input id="onlineAnswer" placeholder="La tua risposta"><button onclick="sendOnlineAction(\'answer\',{text:this.previousElementSibling.value,correct:/piano|pianoforte|6|direttore/i.test(this.previousElementSibling.value)})">RISPONDI</button>';
  else controls='<p>Discutete e votate chi sospettate.</p><input id="onlineMessage" placeholder="Scrivi un messaggio"><button onclick="sendOnlineAction(\'message\',{text:this.previousElementSibling.value})">INVIA</button><div>'+players.map(p=>'<button onclick="sendOnlineAction(\'vote\',{target:'+JSON.stringify(p.name)+'})">VOTA '+escapeText(p.name)+'</button>').join("")+'</div>';
  const feed=alackOnlineState.feed.slice(-18).reverse().map(e=>'<p>• <b>'+escapeText(e.actor)+'</b>: '+escapeText(e.action)+(e.data.text?' — '+escapeText(e.data.text):e.data.value?' — '+escapeText(e.data.value):'')+'</p>').join("")||"<p>Ancora nessuna mossa. Inizia tu!</p>";
  const scores=Object.entries(alackOnlineState.scores).map(([id,n])=>escapeText(id.slice(0,6))+': '+n).join(" · ")||"Nessun punto ancora";
  modal("🌐 "+name+' · ONLINE', '<div class="game-card"><b>STANZA '+escapeText(alackSelectedRoom.code)+'</b><p>👥 '+players.length+'/4 giocatori collegati</p><p>'+players.map(p=>escapeText(p.name)).join(" · ")+'</p><p>🏆 Punteggi: '+scores+'</p></div><p>'+message+'</p>'+controls+'<h3>Attività in diretta</h3><div class="game-card" id="onlineFeed">'+feed+'</div>'+(alackSelectedRoom && alackSelectedRoom.ownerId===supabaseUser.id ? '<button onclick="finishOnlineGame()">TERMINA PARTITA</button>' : '')+'<button onclick="leaveOnlineGame()">ESCI DALLA PARTITA</button>');
  if(name==="Guess My Drawing")setupOnlineDrawing();
}
function onlineHideMove(dx,dy){
  const current=alackOnlineState.hidden[supabaseUser.id]||{x:2,y:2};
  sendOnlineAction("hide_move",{x:Math.max(0,Math.min(4,current.x+dx)),y:Math.max(0,Math.min(4,current.y+dy)),hidden:false});
}
function setupOnlineDrawing(){
  const c=$("drawing");if(!c)return;
  const ctx=c.getContext("2d");ctx.lineWidth=7;ctx.lineCap="round";
  alackOnlineState.strokes.forEach(s=>{if(s.points.length<2)return;ctx.strokeStyle=s.color;ctx.beginPath();s.points.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.stroke();});
  let active=false,points=[];
  const point=e=>{const r=c.getBoundingClientRect();return [Math.round((e.clientX-r.left)*c.width/r.width),Math.round((e.clientY-r.top)*c.height/r.height)];};
  c.onpointerdown=e=>{active=true;points=[point(e)];c.setPointerCapture(e.pointerId);};
  c.onpointermove=e=>{if(!active)return;const p=point(e);points.push(p);ctx.strokeStyle=drawingColor;ctx.beginPath();ctx.moveTo(...points[points.length-2]);ctx.lineTo(...p);ctx.stroke();};
  c.onpointerup=()=>{active=false;if(points.length>1)sendOnlineAction("stroke",{color:drawingColor,points});};
}
function leaveOnlineGame(){stopOnlineChannel();alackSession=null;game=null;closeModal();notify("Sei uscito dalla visualizzazione della partita.");}


function startRoomRealtime() {
  if(roomChannel || !window.supabaseClient || !supabaseUser)return;
  roomChannel=window.supabaseClient.channel("alackabar-live-rooms-v2-"+supabaseUser.id)
    .on("postgres_changes",{event:"*",schema:"public",table:"alack_room_players"},()=>loadRooms())
    .on("postgres_changes",{event:"*",schema:"public",table:"alack_rooms"},()=>loadRooms())
    .on("postgres_changes",{event:"INSERT",schema:"public",table:"alack_game_sessions"},payload=>{
      const row=payload.new;
      if(alackSelectedRoom && row.room_id===alackSelectedRoom.id && !alackSession){
        enterOnlineSession(row,alackGameLabels[row.game_key]||"Who's the Spy").catch(showSupabaseError);
      }
    })
    .subscribe();
}


async function selectOnlineRoom(id) {
  alackSelectedRoom=rooms.find(r=>r.id===id)||null;
  if(!alackSelectedRoom)return;
  closeModal();
  try{
    const active=await window.supabaseClient.from("alack_game_sessions").select("*")
      .eq("room_id",id).eq("status","playing").order("created_at",{ascending:false}).limit(1);
    if(active.error)throw active.error;
    if(active.data?.[0]){
      const row=active.data[0];
      await enterOnlineSession(row,alackGameLabels[row.game_key]||"Who's the Spy");
      return;
    }
  }catch(e){showSupabaseError(e);return;}
  notify("Stanza "+alackSelectedRoom.code+" selezionata. Ora scegli un gioco.");
  document.querySelector(".games")?.scrollIntoView({behavior:"smooth",block:"start"});
}

async function finishOnlineGame(){
  if(!alackSession)return;
  try{
    const r=await window.supabaseClient.rpc("alack_finish_game",{p_session_id:alackSession.id});
    if(r.error)throw r.error;
    stopOnlineChannel();alackSession=null;game=null;closeModal();
    notify("Partita terminata. Potete avviarne un'altra dalla stanza.");
  }catch(e){showSupabaseError(e);}
}


// ================== ARCADE SOCIAL: AVATAR, STICKER E MAPPA ESPLORABILE ==================
const alackAvatars=["🧍","🧑‍🎤","🧑‍🚀","🧙","🥷","🐸","🐼","🦊"];
const alackStickers=["😂","❤️","🔥","👻","⭐","💜","😎","🙈"];
let alackCamera={x:0,y:0,scale:1};
let alackMyAvatar="🧍";
let alackBrushSize=8;

function renderHideWorld(){
  const mine=supabaseUser?.id;
  const players=alackSelectedRoom?.players||[];
  const world=$("hideWorld");
  if(!world)return;
  const actors=players.map((p,i)=>{
    const pos=alackOnlineState.hidden[p.id]||{x:(i*2)%5,y:(i*3)%5,hidden:false};
    const avatar=alackOnlineState.avatars?.[p.id]|| (p.id===mine?alackMyAvatar:alackAvatars[(i+2)%alackAvatars.length]);
    return '<div class="hide-actor '+(pos.hidden?'is-hidden':'')+'" style="left:'+(8+pos.x*20)+'%;top:'+(9+pos.y*17)+'%"><span class="actor-shadow"></span><span class="actor-body">'+(pos.hidden?'🌳':avatar)+'</span><small>'+escapeText(p.name||"Giocatore")+'</small></div>';
  }).join("");
  world.innerHTML='<div class="hide-world-grid"></div><div class="hide-scenery scenery-a">🌲</div><div class="hide-scenery scenery-b">🏡</div><div class="hide-scenery scenery-c">🪨</div><div class="hide-scenery scenery-d">🌳</div>'+actors;
  const scene=$("hideScene");
  if(scene)scene.style.setProperty("--camera-transform","translate("+alackCamera.x+"px,"+alackCamera.y+"px) scale("+alackCamera.scale+")");
}
function setOnlineAvatar(avatar){
  alackMyAvatar=avatar;
  sendOnlineAction("avatar",{avatar});
}
function sendOnlineSticker(sticker){sendOnlineAction("sticker",{sticker});}
function changeOnlineCamera(dx,dy,scale=0){
  alackCamera.x=Math.max(-120,Math.min(120,alackCamera.x+dx));
  alackCamera.y=Math.max(-120,Math.min(120,alackCamera.y+dy));
  alackCamera.scale=Math.max(.8,Math.min(1.5,alackCamera.scale+scale));
  renderHideWorld();
}
function bindHideCamera(){
  const scene=$("hideScene");if(!scene||scene.dataset.bound)return;
  scene.dataset.bound="1";
  let down=false,lastX=0,lastY=0;
  scene.addEventListener("pointerdown",e=>{down=true;lastX=e.clientX;lastY=e.clientY;scene.setPointerCapture(e.pointerId);});
  scene.addEventListener("pointermove",e=>{if(!down)return;const dx=e.clientX-lastX,dy=e.clientY-lastY;lastX=e.clientX;lastY=e.clientY;alackCamera.x+=dx;alackCamera.y+=dy;const world=$("hideWorld");if(world)world.style.transform="translate("+alackCamera.x+"px,"+alackCamera.y+"px) scale("+alackCamera.scale+")";});
  scene.addEventListener("pointerup",()=>down=false);
  scene.addEventListener("pointercancel",()=>down=false);
}
function renderOnlineGame(message=""){
  if(!game||!alackSession)return;
  const name=game.name,players=alackSelectedRoom?.players||[];
  let controls="";
  if(name==="Hide & Seek"){
    const avatars=alackAvatars.map(a=>'<button class="avatar-choice" onclick="setOnlineAvatar('+JSON.stringify(a)+')">'+a+'</button>').join("");
    controls='<div class="hide-game-shell"><div class="hide-game-top"><span>🌳 FORESTA SEGRETA</span><span>👥 '+players.length+'/4</span></div><div id="hideScene" class="hide-scene"><div id="hideWorld" class="hide-world"></div><div class="scene-hint">Trascina per spostare la visuale</div></div><div class="camera-tools"><button onclick="changeOnlineCamera(0,0,.1)">＋</button><button onclick="changeOnlineCamera(0,0,-.1)">－</button><button onclick="changeOnlineCamera(0,0)">◎</button></div><div class="avatar-tray"><b>SCEGLI IL TUO PERSONAGGIO</b><div>'+avatars+'</div></div><div class="hide-pad"><button onclick="onlineHideMove(0,-1)">▲</button><button onclick="onlineHideMove(-1,0)">◀</button><button class="hide-main-action" onclick="sendOnlineAction(\'hide_toggle\',{hidden:true})">🙈 NASCONDITI</button><button onclick="onlineHideMove(1,0)">▶</button><button onclick="onlineHideMove(0,1)">▼</button></div><div class="sticker-tray">'+alackStickers.map(st=>'<button onclick="sendOnlineSticker('+JSON.stringify(st)+')">'+st+'</button>').join("")+'</div><button class="seek-button" onclick="sendOnlineAction(\'seek\',{})">🔎 CERCA GLI ALTRI</button></div>';
  }else if(name==="Guess My Drawing"){
    controls='<div class="drawing-game-shell"><div class="drawing-top"><b>🎨 STUDIO CREATIVO</b><span>LIVE · '+players.length+' GIOCATORI</span></div><canvas id="drawing" width="900" height="460"></canvas><div class="draw-tools"><button onclick="setDrawColor(\'#25134b\')">🖊️</button><button onclick="setDrawColor(\'#ff4f9a\')">💗</button><button onclick="setDrawColor(\'#2388ff\')">💙</button><button onclick="setDrawColor(\'#24b879\')">💚</button><button onclick="setDrawColor(\'#ffffff\')">🧽</button><button onclick="setBrushSize(4)">S</button><button onclick="setBrushSize(12)">M</button><button onclick="setBrushSize(22)">L</button></div><div class="sticker-tray">'+alackStickers.map(st=>'<button onclick="stampDrawingSticker('+JSON.stringify(st)+')">'+st+'</button>').join("")+'</div><div class="guess-row"><input id="onlineGuess" placeholder="Indovina il disegno…"><button onclick="sendOnlineAction(\'guess\',{text:this.previousElementSibling.value})">INVIA</button></div></div>';
  }else if(name==="Ludo")controls='<div class="arcade-controls"><button onclick="sendOnlineAction(\'roll\',{value:Math.ceil(Math.random()*6)})">🎲 LANCIA IL DADO</button></div>';
  else if(name==="Bingo")controls='<div class="arcade-controls"><button onclick="sendOnlineAction(\'draw_number\',{value:Math.ceil(Math.random()*30)})">🎯 ESTRAI NUMERO</button><p>Numeri estratti: '+alackOnlineState.drawn.join(" · ")+'</p><button onclick="sendOnlineAction(\'score\',{points:5})">DICHIARA BINGO (+5)</button></div>';
  else if(name==="Jackaroo")controls='<div class="arcade-controls"><button onclick="sendOnlineAction(\'card\',{value:[\'A\',\'K\',\'Q\',\'J\',\'10\',\'7\'][Math.floor(Math.random()*6)]})">🃏 PESCA CARTA</button></div>';
  else if(name==="Mic Grab")controls='<div class="arcade-controls"><p>🎤 '+["Quale strumento ha i tasti bianchi e neri?","Quante corde ha normalmente una chitarra?","Come si chiama chi dirige un'orchestra?"][alackOnlineState.feed.filter(x=>x.action==="answer").length%3]+'</p><input id="onlineAnswer" placeholder="La tua risposta"><button onclick="sendOnlineAction(\'answer\',{text:this.previousElementSibling.value,correct:/piano|pianoforte|6|direttore/i.test(this.previousElementSibling.value)})">RISPONDI</button></div>';
  else controls='<div class="arcade-controls"><p>Parlate e votate chi sospettate.</p><input id="onlineMessage" placeholder="Scrivi un messaggio"><button onclick="sendOnlineAction(\'message\',{text:this.previousElementSibling.value})">INVIA</button><div class="vote-grid">'+players.map(p=>'<button onclick="sendOnlineAction(\'vote\',{target:'+JSON.stringify(p.name)+'})">🗳️ '+escapeText(p.name)+'</button>').join("")+'</div></div>';
  const feed=alackOnlineState.feed.slice(-12).reverse().map(e=>'<p><b>'+escapeText(e.actor)+'</b>: '+escapeText(e.action)+(e.data.text?' — '+escapeText(e.data.text):e.data.value?' · '+escapeText(e.data.value):e.data.sticker?' · '+escapeText(e.data.sticker):'')+'</p>').join("")||"<p>La partita sta per iniziare…</p>";
  const scores=Object.entries(alackOnlineState.scores).map(([id,n])=>escapeText(id.slice(0,6))+': '+n).join(" · ")||"Pronti a giocare!";
  modal("🎮 "+name+' · ONLINE','<div class="online-player-strip">'+players.map((p,i)=>'<div><span>'+(alackOnlineState.avatars?.[p.id]||alackAvatars[i%alackAvatars.length])+'</span><small>'+escapeText(p.name)+'</small></div>').join("")+'</div>'+controls+'<div class="online-score-strip">🏆 '+scores+'</div><h3>💬 In diretta</h3><div class="game-card online-feed">'+feed+'</div>'+(alackSelectedRoom?.ownerId===supabaseUser?.id?'<button onclick="finishOnlineGame()">TERMINA PARTITA</button>':'')+'<button onclick="leaveOnlineGame()">ESCI DALLA PARTITA</button>');
  if(name==="Hide & Seek"){renderHideWorld();bindHideCamera();}
  if(name==="Guess My Drawing")setupOnlineDrawing();
}
function setBrushSize(size){alackBrushSize=size;}
function stampDrawingSticker(sticker){
  const c=$("drawing");if(!c)return;
  const ctx=c.getContext("2d");ctx.font="54px sans-serif";ctx.fillText(sticker,Math.random()*Math.max(1,c.width-60),Math.random()*Math.max(1,c.height-60)+55);
  sendOnlineAction("sticker",{sticker,x:Math.random(),y:Math.random()});
}


const alackApplyBase=applyOnlineEvent;
applyOnlineEvent=function(row){
  alackApplyBase(row);
  const a=row?.payload?.action||{},data=a.data||{},uid=row?.user_id;
  if(!alackOnlineState.avatars)alackOnlineState.avatars={};
  if(!alackOnlineState.stickers)alackOnlineState.stickers=[];
  if(a.type==="avatar"&&uid)alackOnlineState.avatars[uid]=data.avatar||"🧍";
  if(a.type==="sticker")alackOnlineState.stickers.push({uid,sticker:data.sticker||"⭐",x:Number(data.x??.5),y:Number(data.y??.5)});
  if(game&&alackSession&&row.session_id===alackSession.id){
    if(game.name==="Hide & Seek")renderHideWorld();
    if(game.name==="Guess My Drawing")setupOnlineDrawing();
  }
};
const alackSetupDrawingBase=setupOnlineDrawing;
setupOnlineDrawing=function(){
  alackSetupDrawingBase();
  const c=$("drawing");if(!c)return;
  const ctx=c.getContext("2d");
  (alackOnlineState.stickers||[]).forEach(s=>{
    if(!s.x&&!s.y)return;
    ctx.font="48px sans-serif";
    ctx.fillText(s.sticker,s.x*c.width,s.y*c.height);
  });
  const canvas=c;
  let active=false,points=[];
  const point=e=>{const r=canvas.getBoundingClientRect();return [Math.round((e.clientX-r.left)*canvas.width/r.width),Math.round((e.clientY-r.top)*canvas.height/r.height)];};
  canvas.onpointerdown=e=>{active=true;points=[point(e)];canvas.setPointerCapture(e.pointerId);};
  canvas.onpointermove=e=>{if(!active)return;const p=point(e);points.push(p);ctx.strokeStyle=drawingColor;ctx.lineWidth=alackBrushSize;ctx.lineCap="round";ctx.beginPath();ctx.moveTo(...points[points.length-2]);ctx.lineTo(...p);ctx.stroke();};
  canvas.onpointerup=()=>{active=false;if(points.length>1)sendOnlineAction("stroke",{color:drawingColor,size:alackBrushSize,points});};
};
const alackStampBase=stampDrawingSticker;
stampDrawingSticker=function(sticker){
  const c=$("drawing");if(!c)return;
  const x=.12+Math.random()*.72,y=.15+Math.random()*.68;
  const ctx=c.getContext("2d");ctx.font="54px sans-serif";ctx.fillText(sticker,x*c.width,y*c.height);
  sendOnlineAction("sticker",{sticker,x,y});
};
