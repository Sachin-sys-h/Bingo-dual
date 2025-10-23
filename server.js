// server.js
const express = require("express");
const http = require("http");
const { Server } = require("socket.io");

const app = express();
const server = http.createServer(app);
const io = new Server(server);
app.use(express.static("public"));

const rooms = {};
const socketMap = {}; // socket.id -> {roomId, slot}

function genRoomCode(len = 4) {
  const chars = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < len; i++) s += chars[Math.floor(Math.random() * chars.length)];
  return s;
}

function generateBoard() {
  const nums = Array.from({ length: 25 }, (_, i) => i + 1);
  for (let i = nums.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [nums[i], nums[j]] = [nums[j], nums[i]];
  }
  return nums;
}

io.on("connection", (socket) => {
  console.log("Socket connected:", socket.id);

  // 🔹 Create Room
  socket.on("createRoom", (maybeRoom) => {
    const roomId = (maybeRoom || "").trim() || genRoomCode(4);

    if (rooms[roomId]) {
      socket.emit("errorMsg", "Room already exists. Try another code.");
      return;
    }

    const board = generateBoard();
    rooms[roomId] = {
      players: { player1: socket.id },
      boards: { player1: board },
      scores: { player1: 0, player2: 0 },
      selectedNumbers: [],
      turn: "player1",
    };

    socket.join(roomId);
    socketMap[socket.id] = { roomId, slot: "player1" };
    socket.emit("roomCreated", {
      roomId,
      slot: "player1",
      board,
      turn: "player1",
      scores: rooms[roomId].scores,
    });

    console.log(`Room ${roomId} created by ${socket.id}`);
  });

  // 🔹 Join Room
  socket.on("joinRoom", (roomId) => {
    roomId = String(roomId || "").trim();
    if (!roomId || !rooms[roomId]) return socket.emit("errorMsg", "Room not found");

    const room = rooms[roomId];
    if (room.players.player2) return socket.emit("errorMsg", "Room full");

    const board = generateBoard();
    room.players.player2 = socket.id;
    room.boards.player2 = board;
    socket.join(roomId);
    socketMap[socket.id] = { roomId, slot: "player2" };

    // Notify both players
    const p1Socket = io.sockets.sockets.get(room.players.player1);
    const p2Socket = io.sockets.sockets.get(room.players.player2);

    if (p1Socket) {
      p1Socket.emit("gameStart", {
        roomId,
        slot: "player1",
        board: room.boards.player1,
        turn: room.turn,
        scores: room.scores,
      });
    }

    if (p2Socket) {
      p2Socket.emit("gameStart", {
        roomId,
        slot: "player2",
        board: room.boards.player2,
        turn: room.turn,
        scores: room.scores,
      });
    }

    io.to(roomId).emit("log", "Both players joined! Game started.");
  });

  // 🔹 Handle number selection
  socket.on("numberSelected", ({ roomId, number }) => {
    const r = rooms[roomId];
    if (!r) return socket.emit("errorMsg", "Room not found.");
    const map = socketMap[socket.id];
    if (!map || map.roomId !== roomId) return socket.emit("errorMsg", "You are not in this room");

    const slot = map.slot;
    if (r.turn !== slot) return socket.emit("errorMsg", "Not your turn");

    number = Number(number);
    if (r.selectedNumbers.includes(number)) return socket.emit("errorMsg", "Already selected");

    // ✅ Save and broadcast
    r.selectedNumbers.push(number);
    r.turn = slot === "player1" ? "player2" : "player1";
    io.to(roomId).emit("numberSelected", { number, by: slot, turn: r.turn });
  });

  // 🔹 Update scores
  socket.on("scoreUpdate", ({ roomId, score }) => {
    const r = rooms[roomId];
    if (!r) return;
    const map = socketMap[socket.id];
    if (!map || map.roomId !== roomId) return;

    const slot = map.slot;
    r.scores[slot] = score[slot];
    io.to(roomId).emit("scoreUpdate", { score: r.scores });

    if (r.scores[slot] >= 5) {
      io.to(roomId).emit("gameOver", { winner: slot });
      console.log(`Room ${roomId} winner: ${slot}`);
      setTimeout(() => delete rooms[roomId], 20000);
    }
  });

  // 🔹 Leave Room
  socket.on("leaveRoom", () => {
    const map = socketMap[socket.id];
    if (!map) return;
    const { roomId, slot } = map;
    const r = rooms[roomId];
    if (r) {
      socket.to(roomId).emit("playerLeft", { slot });
      delete r.players[slot];
      if (Object.keys(r.players).length === 0) {
        delete rooms[roomId];
      }
    }
    delete socketMap[socket.id];
    console.log(`Player ${socket.id} left room ${roomId}`);
  });

  // 🔹 Disconnect Cleanup
  socket.on("disconnect", () => {
    const map = socketMap[socket.id];
    if (map) {
      const { roomId, slot } = map;
      const r = rooms[roomId];
      if (r) {
        socket.to(roomId).emit("playerLeft", { slot });
        delete r.players[slot];
        if (Object.keys(r.players).length === 0) {
          delete rooms[roomId];
        }
      }
      delete socketMap[socket.id];
    }
    console.log("Socket disconnected:", socket.id);
  });
});

// 🔹 Server Start
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`✅ Server running on http://localhost:${PORT}`));
