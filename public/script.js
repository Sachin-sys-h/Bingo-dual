// Client script for Bingo Duel (updated: golden-line + scoring + stop-on-win)
const socket = io();
const boardEl = document.getElementById('board');
const createBtn = document.getElementById('createBtn');
const joinBtn = document.getElementById('joinBtn');
const roomInput = document.getElementById('roomInput');

let roomId = null;
let player = null; // 'player1' or 'player2'
let currentTurn = 'player1';
let myBoardNumbers = [];
let score = { player1: 0, player2: 0 };

// track completed lines locally to avoid double counting on this client
const localCompletedLines = new Set();
// player's own points (mirrors server-side trust)
let playerPoints = 0;

let gameOver = false;

// Render board (5x5 numbers)
function renderBoard(nums) {
  myBoardNumbers = nums;
  boardEl.innerHTML = '';
  // ensure board container is positioned for absolute highlights if needed
  boardEl.style.position = 'relative';

  nums.forEach(num => {
    const div = document.createElement('div');
    div.className = 'cell';
    div.textContent = num;
    div.addEventListener('click', () => {
      if (gameOver) return;
      if (!player) return showPopup('⚠️ Join a room first!', 'loss');
if (player !== currentTurn) return showPopup('⏳ Not your turn!', 'info');

      if (div.classList.contains('marked') || div.classList.contains('completed')) return;

      // locally mark immediately for snappy UI, server will broadcast
      div.classList.add('marked');

      // tell server
      socket.emit('numberSelected', { roomId, number: num });
      // do NOT award points here — wait for server broadcast and only the selecting player's client awards points
    });
    boardEl.appendChild(div);
  });
}

// Create / Join handlers
createBtn.addEventListener('click', () => {
  const maybe = (roomInput.value || '').trim();
  socket.emit('createRoom', maybe);
});

joinBtn.addEventListener('click', () => {
  const id = (roomInput.value || '').trim();
  socket.emit('joinRoom', id);
});

// socket listeners
socket.on('roomCreated', (data) => {
  roomId = data.roomId;
  player = data.slot;
  currentTurn = data.turn || 'player1';
  score = data.scores || score;
  showPopup(`🏠 Room Created! Share this ID: ${roomId}`, 'info');

  if (data.board) renderBoard(data.board);
  updateScoreUI();
  updateTurnUI();
});

socket.on('gameStart', (data) => {
  roomId = data.roomId;
  player = data.slot || player;
  currentTurn = data.turn || currentTurn;
  score = data.scores || score;
  showPopup('🎮 Game Started! Good luck!', 'info');

  if (data.board) renderBoard(data.board);
  // reset local tracking
  localCompletedLines.clear();
  playerPoints = 0;
  gameOver = false;
  updateScoreUI();
  updateTurnUI();
});

socket.on('numberSelected', ({ number, by, turn }) => {
  // mark that number on this client's board
  document.querySelectorAll('.cell').forEach(cell => {
    if (Number(cell.textContent) === Number(number)) {
      cell.classList.add('marked');
    }
  });

  // set next turn
  if (turn) currentTurn = turn;
  updateTurnUI();

  // If the selecting player is this client, check for new completed lines and award points
  if (by && by === player) {
    // find newly completed lines and award them
    const newLines = getNewCompletedLines(); // lines that completed now
    if (newLines.length > 0) {
      // mark those cells as completed (golden) visually and update localCompletedLines
      markLinesAsCompleted(newLines);

      // update local playerPoints and notify server
      playerPoints += newLines.length;
      // tell server our new points for this player (server trusts client currently)
      socket.emit('scoreUpdate', { roomId, score: { [player]: playerPoints } });
      updateScoreUI();

      // If reached win condition locally, show alert (server will also send gameOver)
      if (playerPoints >= 5) {
  gameOver = true;
  showWinPopup('🎉 BINGO! You completed 5 lines and win!');
}

    }
  }
});

socket.on('scoreUpdate', ({ score: updated }) => {
  if (!updated) return;
  score = updated;
  updateScoreUI();
});

socket.on('gameOver', ({ winner }) => {
  if (gameOver) return; // prevent duplicate popup

  const winnerSlot = winner || 'player1';
  gameOver = true;

  // Update any status text
  const winnerMsg = document.getElementById('winnerMsg');
  if (winnerMsg) winnerMsg.textContent = `${winnerSlot.toUpperCase()} WINS!`;

  // Show popup based on player result
  if (player === winnerSlot) {
    showWinPopup("🎉 You Win the Match!");
  } else {
    showWinPopup("😢 You Lost the Match!");
  }
});



socket.on('log', (msg) => {
  const la = document.getElementById('logArea');
  if (la) {
    const el = document.createElement('div');
    el.textContent = msg;
    la.appendChild(el);
    la.scrollTop = la.scrollHeight;
  }
});

socket.on('playerLeft', ({ slot }) => {
  const winnerMsg = document.getElementById('winnerMsg');
  if (winnerMsg) winnerMsg.textContent = `${slot} left the game`;
});

socket.on('errorMsg', (m) => { showPopup(`⚠️ ${m}`, 'loss'); });


// ----- Helpers: lines detection, marking, UI update -----

// Returns array of lines currently completed: {type:'row'|'col'|'diag', index}
function checkBingoLines() {
  const cells = Array.from(document.querySelectorAll('.cell'));
  // build 5x5 grid: each element is a cell element
  const grid = [];
  for (let i = 0; i < 25; i += 5) grid.push(cells.slice(i, i + 5));

  const lines = [];

  // rows
  for (let r = 0; r < 5; r++) {
    if (grid[r].every(c => c.classList.contains('marked') || c.classList.contains('completed'))) {
      lines.push({ type: 'row', index: r });
    }
  }

  // cols
  for (let c = 0; c < 5; c++) {
    if (grid.every(row => row[c].classList.contains('marked') || row[c].classList.contains('completed'))) {
      lines.push({ type: 'col', index: c });
    }
  }

  // diag 0: top-left -> bottom-right
  if ([0,1,2,3,4].every(i => grid[i][i].classList.contains('marked') || grid[i][i].classList.contains('completed'))) {
    lines.push({ type: 'diag', index: 0 });
  }
  // diag 1: top-right -> bottom-left
  if ([0,1,2,3,4].every(i => grid[i][4 - i].classList.contains('marked') || grid[i][4 - i].classList.contains('completed'))) {
    lines.push({ type: 'diag', index: 1 });
  }

  return lines;
}

// Return lines that have completed now but were not in localCompletedLines
function getNewCompletedLines() {
  const all = checkBingoLines();
  const newLines = all.filter(line => {
    const id = `${line.type}-${line.index}`;
    return !localCompletedLines.has(id);
  });
  return newLines;
}

// visually mark the cells of given lines as completed (golden)
function markLinesAsCompleted(lines) {
  if (!lines || lines.length === 0) return;

  const cells = Array.from(document.querySelectorAll('.cell'));
  const grid = [];
  for (let i = 0; i < 25; i += 5) grid.push(cells.slice(i, i + 5));

  lines.forEach(line => {
    const id = `${line.type}-${line.index}`;
    if (localCompletedLines.has(id)) return;
    localCompletedLines.add(id);

    if (line.type === 'row') {
      grid[line.index].forEach(c => {
        c.classList.remove('marked');
        c.classList.add('completed'); // golden
      });
    } else if (line.type === 'col') {
      grid.forEach(row => {
        const c = row[line.index];
        c.classList.remove('marked');
        c.classList.add('completed');
      });
    } else if (line.type === 'diag') {
      if (line.index === 0) {
        for (let i = 0; i < 5; i++) {
          const c = grid[i][i];
          c.classList.remove('marked');
          c.classList.add('completed');
        }
      } else {
        for (let i = 0; i < 5; i++) {
          const c = grid[i][4 - i];
          c.classList.remove('marked');
          c.classList.add('completed');
        }
      }
    }
  });
}

// Update scoreboard UI
function updateScoreUI() {
  const scoreDisplay = document.getElementById('scoreDisplay');
  const s1 = document.getElementById('score1');
  const s2 = document.getElementById('score2');
  if (scoreDisplay) scoreDisplay.textContent = `Player1: ${score.player1} | Player2: ${score.player2}`;
  if (s1) s1.textContent = score.player1 ?? 0;
  if (s2) s2.textContent = score.player2 ?? 0;
}

// Update turn info UI
function updateTurnUI() {
  const infoTurn = document.getElementById('infoTurn');
  if (infoTurn) infoTurn.textContent = `Turn: ${currentTurn.toUpperCase()}`;
}


// Show Bingo Win Popup
function showWinPopup(text = "🎉 You got Bingo!") {
  const popup = document.getElementById('winPopup');
  const winText = document.getElementById('winText');
  const closeBtn = document.getElementById('closePopup');

  winText.textContent = text;
  popup.classList.add('show');

  closeBtn.onclick = () => {
    popup.classList.remove('show');
  };
}


// General popup function (use this for info / win / loss / error)
function showPopup(message, type = 'info') {
  const popup = document.getElementById('winPopup');
  const card = document.getElementById('popupCard');
  const winText = document.getElementById('winText');
  const closeBtn = document.getElementById('closePopup');

  // reset classes then add type class for styling
  card.classList.remove('win','loss','info');
  card.classList.add(type);

  winText.textContent = message;
  popup.classList.add('show');

  // close handler
  closeBtn.onclick = () => {
    popup.classList.remove('show');
  };

  // optional: close on Escape key
  function esc(e) {
    if (e.key === 'Escape') { popup.classList.remove('show'); window.removeEventListener('keydown', esc); }
  }
  window.addEventListener('keydown', esc);
}
