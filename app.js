
const $ = id => document.getElementById(id);

let toastTimer;
let game = null;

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

// ---------------- STANZE ----------------

function renderRooms() {
  modal("🏠 STANZE", `
    <p>Crea una stanza o entra con un codice.</p>
    <button onclick="createRoom()">＋ CREA STANZA</button>
    <input id="roomCode" placeholder="Codice stanza">
    <button onclick="joinRoom()">ENTRA</button>
    <h3>Le mie stanze</h3>
    <div id="roomList"></div>
  `);

  updateRooms();
}

function createRoom() {
  const code = Math.random().toString(36)
    .substring(2, 7).toUpperCase();

  rooms.push({
    code,
    owner: profile.name,
    players: [profile.name],
    bots: 3
  });

  save("alack_rooms", rooms);
  renderRooms();
  notify("Stanza creata: " + code);
}

function joinRoom() {
  const code = $("roomCode").value.trim().toUpperCase();

  if (!code) return notify("Inserisci un codice.");

  const room = rooms.find(r => r.code === code);

  if (!room) {
    return notify("Stanza non trovata su questo dispositivo.");
  }

  if (!room.players.includes(profile.name)) {
    room.players.push(profile.name);
  }

  save("alack_rooms", rooms);
  renderRooms();
}

function updateRooms() {
  const list = $("roomList");
  if (!list) return;

  list.innerHTML = rooms.length
    ? rooms.map(r => `
      <div class="game-card">
        <b>Stanza ${r.code}</b>
        <p>Creatore: ${escapeText(r.owner)}</p>
        <p>Giocatori: ${r.players.length}</p>
        <p>🤖 ${r.bots} BOT disponibili</p>
        <button onclick="copyRoom('${r.code}')">COPIA CODICE</button>
      </div>
    `).join("")
    : "<p>Nessuna stanza creata.</p>";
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
    spy: Math.floor(Math.random() * 3) + 1
  };

  renderGame();
}

function renderGame(message = "") {
  const g = games[game.name];

  let extra = "";

  if (game.name === "Guess My Drawing") {
    extra = `
      <canvas id="drawing" width="600" height="300"
        style="width:100%;background:white;border-radius:12px;touch-action:none">
      </canvas>
      <button onclick="clearDrawing()">CANCELLA</button>
      <button onclick="botGuess()">INDOVINA BOT</button>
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
    extra = [1,2,3,4,5].map(n =>
      `<button onclick="chooseRoom(${n})">STANZA ${n}</button>`
    ).join("");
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

function setupDrawing() {
  const c = $("drawing");
  const ctx = c.getContext("2d");
  ctx.lineWidth = 8;
  ctx.lineCap = "round";
  ctx.strokeStyle = "#25134b";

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

function botGuess() {
  finishGame(true, "I BOT hanno provato a indovinare il tuo disegno! 🎨");
}

function finishGame(won, message) {
  if (!game) return;

  profile.played++;
  if (won) profile.wins++;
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
