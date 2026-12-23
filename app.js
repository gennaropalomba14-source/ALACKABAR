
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
