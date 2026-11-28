import express from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import crypto from 'crypto';
import { WebSocketServer, WebSocket } from 'ws';
import {
  LUDO_COLOR_ORDER,
  SAFE_TRACK_INDICES,
  getGlobalTrackIndex,
} from './src/shared/ludoConfig.ts';
import type {
  ChatMessage,
  ClientToServerMessage,
  DeviceType,
  LudoColor,
  LudoPlayer,
  MatchPhase,
  RoomSnapshot,
  RoomSummary,
  ServerToClientMessage,
  TurnPhase,
} from './src/shared/types.ts';

const PORT = Number(process.env.PORT) || 3000;

interface ConnectedClient {
  id: string;
  ws: WebSocket;
  roomCode: string | null;
}

interface LudoRoom {
  code: string;
  isPublic: boolean;
  maxPlayers: 2 | 4;
  phase: MatchPhase;
  players: Map<LudoColor, LudoPlayer>;
  clients: Map<string, ConnectedClient>; // key: playerId
  currentTurnColor: LudoColor | null;
  turnPhase: TurnPhase;
  diceValue: number | null;
  consecutiveSixes: number;
  validTokenIndices: number[];
  lastActionText: string;
  winners: LudoColor[];
  chatHistory: ChatMessage[];
  pendingTimer: NodeJS.Timeout | null;
  emptySince: number | null;
}

const rooms = new Map<string, LudoRoom>();

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 5; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return rooms.has(code) ? generateRoomCode() : code;
}

function createRoom(
  code: string,
  isPublic = true,
  maxPlayers: 2 | 4 = 4,
): LudoRoom {
  const room: LudoRoom = {
    code,
    isPublic,
    maxPlayers,
    phase: 'WAITING',
    players: new Map(),
    clients: new Map(),
    currentTurnColor: null,
    turnPhase: 'ROLL',
    diceValue: null,
    consecutiveSixes: 0,
    validTokenIndices: [],
    lastActionText: 'Waiting for players to join the table.',
    winners: [],
    chatHistory: [],
    pendingTimer: null,
    emptySince: null,
  };
  rooms.set(code, room);
  return room;
}

createRoom('ALPHA', true, 4);

function getOppositeColor(color: LudoColor): LudoColor {
  switch (color) {
    case 'red':
      return 'yellow';
    case 'yellow':
      return 'red';
    case 'green':
      return 'blue';
    case 'blue':
      return 'green';
  }
}

function getActiveSeats(room: LudoRoom, preferred?: LudoColor): LudoColor[] {
  if (room.maxPlayers === 4) {
    return [...LUDO_COLOR_ORDER];
  }
  const hasGreenOrBlueHuman =
    (room.players.get('green') && !room.players.get('green')?.isBot) ||
    (room.players.get('blue') && !room.players.get('blue')?.isBot);
  const hasRedOrYellowHuman =
    (room.players.get('red') && !room.players.get('red')?.isBot) ||
    (room.players.get('yellow') && !room.players.get('yellow')?.isBot);

  if (hasGreenOrBlueHuman && !hasRedOrYellowHuman) {
    return ['green', 'blue'];
  }
  if (!hasRedOrYellowHuman && (room.players.has('green') || room.players.has('blue'))) {
    return ['green', 'blue'];
  }
  if (room.players.size === 0 && (preferred === 'green' || preferred === 'blue')) {
    return ['green', 'blue'];
  }
  return ['red', 'yellow'];
}

function makeBot(color: LudoColor): LudoPlayer {
  return {
    id: `bot-${color}`,
    name: `CPU ${color[0].toUpperCase()}${color.slice(1)}`,
    color,
    isBot: true,
    isHost: false,
    connected: true,
    tokens: [-1, -1, -1, -1],
    finishedRank: null,
    deviceType: 'desktop',
  };
}

function fillEmptySeatsWithBots(room: LudoRoom): number {
  let added = 0;
  for (const seat of getActiveSeats(room)) {
    if (!room.players.has(seat)) {
      room.players.set(seat, makeBot(seat));
      added++;
    }
  }
  return added;
}

function clearRoomTimer(room: LudoRoom) {
  if (room.pendingTimer) {
    clearTimeout(room.pendingTimer);
    room.pendingTimer = null;
  }
}

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Player';
  const cleaned = raw.replace(/[^\w\s\-]/g, '').trim().slice(0, 18);
  return cleaned.length > 0 ? cleaned : 'Player';
}

function sanitizeRoomCode(raw: unknown): string {
  if (typeof raw !== 'string') return 'ALPHA';
  const cleaned = raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
  return cleaned.length >= 3 ? cleaned : 'ALPHA';
}

function sanitizeDevice(raw: unknown): DeviceType {
  if (raw === 'mobile' || raw === 'tablet' || raw === 'desktop') return raw;
  return 'desktop';
}

function sanitizeAvatarUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\/\S{4,600}$/i.test(trimmed)) {
    return trimmed;
  }
  if (
    /^data:image\/(png|jpeg|jpg|webp|svg\+xml);base64,[A-Za-z0-9+/=]{8,24000}$/i.test(
      trimmed,
    )
  ) {
    return trimmed;
  }
  return undefined;
}

function sendTo(ws: WebSocket, msg: ServerToClientMessage) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcast(room: LudoRoom, msg: ServerToClientMessage, excludeId?: string) {
  const payload = JSON.stringify(msg);
  for (const [id, client] of room.clients.entries()) {
    if (id !== excludeId && client.ws.readyState === WebSocket.OPEN) {
      client.ws.send(payload);
    }
  }
}

function buildSnapshot(room: LudoRoom): RoomSnapshot {
  const orderedPlayers: LudoPlayer[] = [];
  for (const c of LUDO_COLOR_ORDER) {
    const p = room.players.get(c);
    if (p) orderedPlayers.push(p);
  }
  return {
    roomCode: room.code,
    maxPlayers: room.maxPlayers,
    phase: room.phase,
    players: orderedPlayers,
    currentTurnColor: room.currentTurnColor,
    turnPhase: room.turnPhase,
    diceValue: room.diceValue,
    consecutiveSixes: room.consecutiveSixes,
    validTokenIndices: room.validTokenIndices,
    lastActionText: room.lastActionText,
    winners: room.winners,
  };
}

function broadcastSnapshot(room: LudoRoom) {
  broadcast(room, { type: 'state:snapshot', snapshot: buildSnapshot(room) });
}

function pushSystemChat(room: LudoRoom, text: string) {
  const msg: ChatMessage = {
    id: crypto.randomUUID().slice(0, 10),
    senderId: 'system',
    senderName: 'Table',
    text,
    timestamp: Date.now(),
    isSystem: true,
  };
  room.chatHistory.push(msg);
  if (room.chatHistory.length > 40) room.chatHistory.shift();
  broadcast(room, { type: 'chat:message', message: msg });
}

function findPlayerById(room: LudoRoom, playerId: string): LudoPlayer | null {
  for (const p of room.players.values()) {
    if (p.id === playerId) return p;
  }
  return null;
}

function getValidTokenIndices(player: LudoPlayer, dice: number): number[] {
  const valid: number[] = [];
  for (let i = 0; i < 4; i++) {
    const step = player.tokens[i];
    if (step === -1) {
      if (dice === 6) valid.push(i);
    } else if (step >= 0 && step < 56) {
      if (step + dice <= 56) valid.push(i);
    }
  }
  return valid;
}

function getNextActiveColor(room: LudoRoom, afterColor: LudoColor): LudoColor | null {
  const idx = LUDO_COLOR_ORDER.indexOf(afterColor);
  for (let offset = 1; offset <= 4; offset++) {
    const candidate = LUDO_COLOR_ORDER[(idx + offset) % 4];
    const p = room.players.get(candidate);
    if (p && p.finishedRank === null) {
      return candidate;
    }
  }
  return null;
}

function scheduleBotActionIfNeeded(room: LudoRoom) {
  clearRoomTimer(room);
  if (room.phase !== 'PLAYING' || !room.currentTurnColor) return;
  const active = room.players.get(room.currentTurnColor);
  if (!active || !active.isBot) return;

  if (room.turnPhase === 'ROLL') {
    room.pendingTimer = setTimeout(() => {
      performRoll(room, active);
    }, 650);
  } else if (room.turnPhase === 'MOVE' && room.validTokenIndices.length > 0) {
    room.pendingTimer = setTimeout(() => {
      const choice = pickSmartBotToken(room, active, room.diceValue ?? 1);
      performMove(room, active, choice);
    }, 700);
  }
}

function pickSmartBotToken(room: LudoRoom, bot: LudoPlayer, dice: number): number {
  let bestIdx = room.validTokenIndices[0];
  let bestScore = -999;

  for (const idx of room.validTokenIndices) {
    const cur = bot.tokens[idx];
    const next = cur === -1 ? 0 : cur + dice;
    let score = next;

    if (next === 56) score += 200; // Reach home!
    if (cur === -1) score += 90; // Exit yard on 6

    const gIdx = getGlobalTrackIndex(bot.color, next);
    if (gIdx !== null) {
      if (SAFE_TRACK_INDICES.has(gIdx)) score += 35;
      else {
        // Check capture opportunity
        for (const other of room.players.values()) {
          if (other.color === bot.color) continue;
          for (const oStep of other.tokens) {
            if (getGlobalTrackIndex(other.color, oStep) === gIdx) {
              score += 140;
            }
          }
        }
      }
    }

    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  }
  return bestIdx;
}

function advanceTurn(room: LudoRoom) {
  if (room.phase !== 'PLAYING' || !room.currentTurnColor) return;
  const next = getNextActiveColor(room, room.currentTurnColor);
  if (!next) {
    room.phase = 'GAME_OVER';
    broadcastSnapshot(room);
    return;
  }
  room.currentTurnColor = next;
  room.turnPhase = 'ROLL';
  room.diceValue = null;
  room.consecutiveSixes = 0;
  room.validTokenIndices = [];
  const nextPlayer = room.players.get(next);
  room.lastActionText = `${nextPlayer?.name ?? next}'s turn — Roll the dice!`;
  broadcastSnapshot(room);
  scheduleBotActionIfNeeded(room);
}

function performRoll(room: LudoRoom, player: LudoPlayer) {
  if (room.phase !== 'PLAYING' || room.turnPhase !== 'ROLL') return;
  if (room.currentTurnColor !== player.color) return;

  const dice = Math.floor(Math.random() * 6) + 1;
  room.diceValue = dice;

  broadcast(room, { type: 'event:dice_rolled', color: player.color, value: dice });

  if (dice === 6 && room.consecutiveSixes >= 2) {
    room.validTokenIndices = [];
    room.lastActionText = `${player.name} rolled three 6s — turn skipped!`;
    room.turnPhase = 'ANIMATING';
    broadcastSnapshot(room);
    room.pendingTimer = setTimeout(() => {
      advanceTurn(room);
    }, 950);
    return;
  }

  if (dice === 6) {
    room.consecutiveSixes += 1;
  }

  const valid = getValidTokenIndices(player, dice);
  room.validTokenIndices = valid;

  if (valid.length === 0) {
    room.lastActionText = `${player.name} rolled ${dice} — no moves available.`;
    room.turnPhase = 'ANIMATING';
    broadcastSnapshot(room);
    room.pendingTimer = setTimeout(() => {
      advanceTurn(room);
    }, 900);
    return;
  }

  room.turnPhase = 'MOVE';
  room.lastActionText = `${player.name} rolled ${dice} — pick a highlighted token.`;
  broadcastSnapshot(room);

  // If human has only 1 valid choice and all valid tokens are at same step (e.g. all in yard on 6), still let them click or bot moves
  if (player.isBot) {
    scheduleBotActionIfNeeded(room);
  }
}

function performMove(room: LudoRoom, player: LudoPlayer, tokenIndex: number) {
  if (room.phase !== 'PLAYING' || room.turnPhase !== 'MOVE') return;
  if (room.currentTurnColor !== player.color) return;
  if (!room.validTokenIndices.includes(tokenIndex)) return;
  const dice = room.diceValue;
  if (!dice) return;

  const fromStep = player.tokens[tokenIndex];
  const toStep = fromStep === -1 ? 0 : fromStep + dice;
  player.tokens[tokenIndex] = toStep;

  // Check capture on non-safe outer track squares
  let captured:
    | { color: LudoColor; tokenIndex: number; fromStep: number }
    | undefined;
  const landingGlobalIdx = getGlobalTrackIndex(player.color, toStep);
  if (landingGlobalIdx !== null && !SAFE_TRACK_INDICES.has(landingGlobalIdx)) {
    for (const other of room.players.values()) {
      if (other.color === player.color) continue;
      for (let oi = 0; oi < 4; oi++) {
        if (getGlobalTrackIndex(other.color, other.tokens[oi]) === landingGlobalIdx) {
          const victimFromStep = other.tokens[oi];
          other.tokens[oi] = -1;
          captured = { color: other.color, tokenIndex: oi, fromStep: victimFromStep };
          break;
        }
      }
      if (captured) break;
    }
  }

  const reachedHome = toStep === 56;
  broadcast(room, {
    type: 'event:token_moved',
    color: player.color,
    tokenIndex,
    fromStep,
    toStep,
    captured,
    reachedHome,
  });

  const hopCount = fromStep === -1 ? 1 : Math.max(1, toStep - fromStep);
  const animDurationMs = hopCount * 150 + (captured ? 260 : 90);

  room.turnPhase = 'ANIMATING';
  room.validTokenIndices = [];
  room.lastActionText =
    fromStep === -1
      ? `${player.name} enters the board!`
      : `${player.name} moves ${hopCount} step${hopCount > 1 ? 's' : ''}...`;
  broadcastSnapshot(room);

  clearRoomTimer(room);
  room.pendingTimer = setTimeout(() => {
    if (room.phase !== 'PLAYING') return;

    // Check if player got all 4 tokens home
    if (player.tokens.every((s) => s === 56)) {
      player.finishedRank = room.winners.length + 1;
      room.winners.push(player.color);
      pushSystemChat(room, `${player.name} finished in position #${player.finishedRank}!`);

      const unfinished = Array.from(room.players.values()).filter(
        (p) => p.finishedRank === null,
      );
      if (unfinished.length <= 1) {
        if (unfinished.length === 1) {
          unfinished[0].finishedRank = room.winners.length + 1;
          room.winners.push(unfinished[0].color);
        }
        room.phase = 'GAME_OVER';
        room.turnPhase = 'ROLL';
        room.validTokenIndices = [];
        room.lastActionText = `${player.name} wins the Ludo match!`;
        broadcastSnapshot(room);
        return;
      }
    }

    // Bonus roll on rolling 6, capturing an opponent, or reaching home (if player hasn't finished yet)
    const getsBonusRoll =
      player.finishedRank === null && (dice === 6 || Boolean(captured) || reachedHome);

    if (getsBonusRoll) {
      room.turnPhase = 'ROLL';
      room.diceValue = null;
      room.validTokenIndices = [];
      if (captured) {
        const victim = room.players.get(captured.color);
        room.lastActionText = `${player.name} captured ${victim?.name ?? captured.color}! Bonus roll!`;
        pushSystemChat(
          room,
          `${player.name} sent ${victim?.name ?? captured.color}'s token back to yard!`,
        );
      } else if (reachedHome) {
        room.lastActionText = `${player.name} reached Home! Bonus roll!`;
      } else {
        room.lastActionText = `${player.name} rolled 6! Bonus roll!`;
      }
      broadcastSnapshot(room);
      scheduleBotActionIfNeeded(room);
    } else {
      advanceTurn(room);
    }
  }, animDurationMs);
}

function startMatch(room: LudoRoom) {
  if (room.players.size < 2) return;
  clearRoomTimer(room);
  room.phase = 'PLAYING';
  room.winners = [];
  room.consecutiveSixes = 0;
  room.diceValue = null;
  room.validTokenIndices = [];

  for (const p of room.players.values()) {
    p.tokens = [-1, -1, -1, -1];
    p.finishedRank = null;
  }

  // Start with first occupied color clockwise
  const firstColor = LUDO_COLOR_ORDER.find((c) => room.players.has(c)) ?? 'red';
  room.currentTurnColor = firstColor;
  room.turnPhase = 'ROLL';
  const starter = room.players.get(firstColor);
  room.lastActionText = `Match started! ${starter?.name ?? firstColor}'s turn to roll.`;
  pushSystemChat(room, 'Ludo match started!');
  broadcastSnapshot(room);
  scheduleBotActionIfNeeded(room);
}

function leaveCurrentRoom(client: ConnectedClient) {
  if (!client.roomCode) return;
  const room = rooms.get(client.roomCode);
  client.roomCode = null;
  if (!room) return;

  room.clients.delete(client.id);
  const player = findPlayerById(room, client.id);

  if (player) {
    if (room.phase === 'WAITING') {
      room.players.delete(player.color);
    } else {
      // Mid-match: convert disconnected human seat to CPU Bot so remaining friends aren't stuck!
      player.connected = false;
      player.isBot = true;
      player.name = `${player.name} (CPU)`;
    }

    // Reassign host if needed
    if (player.isHost) {
      player.isHost = false;
      for (const p of room.players.values()) {
        if (!p.isBot && p.connected) {
          p.isHost = true;
          break;
        }
      }
    }

    pushSystemChat(room, `${player.name} left the table.`);
    broadcastSnapshot(room);
    if (room.phase === 'PLAYING' && room.currentTurnColor === player.color) {
      scheduleBotActionIfNeeded(room);
    }
  }

  const remainingHumans = Array.from(room.players.values()).filter((p) => !p.isBot);
  if (remainingHumans.length === 0) {
    clearRoomTimer(room);
    room.players.clear();
    room.phase = 'WAITING';
    room.currentTurnColor = null;
    if (room.code === 'ALPHA') room.maxPlayers = 4;
    room.emptySince = Date.now();
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/health', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  });
  app.use('/api/rooms', (_req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    next();
  });

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: rooms.size });
  });

  app.get('/api/rooms', (_req, res) => {
    const list: RoomSummary[] = [];
    for (const room of rooms.values()) {
      if (room.isPublic || room.code === 'ALPHA') {
        list.push({
          roomCode: room.code,
          playerCount: room.players.size,
          maxPlayers: room.maxPlayers,
          phase: room.phase,
        });
      }
    }
    list.sort((a, b) => b.playerCount - a.playerCount);
    res.json({ rooms: list });
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: '/ws' });

  wss.on('connection', (ws) => {
    const clientId = crypto.randomUUID().slice(0, 12);
    const client: ConnectedClient = {
      id: clientId,
      ws,
      roomCode: null,
    };

    ws.on('message', (raw) => {
      let msg: ClientToServerMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientToServerMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object') return;

      switch (msg.type) {
        case 'ping': {
          sendTo(ws, { type: 'pong', t: msg.t });
          break;
        }

        case 'room:join': {
          leaveCurrentRoom(client);
          const code = msg.createNew
            ? generateRoomCode()
            : sanitizeRoomCode(msg.roomCode);
          const requestedMax: 2 | 4 = msg.maxPlayers === 2 ? 2 : 4;

          let room = rooms.get(code);
          if (!room) {
            room = createRoom(code, msg.isPublic !== false, requestedMax);
          } else if (room.players.size === 0 && msg.maxPlayers) {
            room.maxPlayers = requestedMax;
          }

          if (room.phase !== 'WAITING') {
            sendTo(ws, {
              type: 'room:error',
              message: `Room ${code} is currently mid-match. Create a new room or wait for restart.`,
            });
            return;
          }

          const activeSeats = getActiveSeats(room, msg.preferredColor);

          // Find free seat within activeSeats (preferred color first, else clockwise)
          let assignedColor: LudoColor | undefined =
            msg.preferredColor &&
            activeSeats.includes(msg.preferredColor) &&
            !room.players.has(msg.preferredColor)
              ? msg.preferredColor
              : activeSeats.find((c) => !room!.players.has(c));

          // If active seats are full, replace a bot if one exists
          if (!assignedColor) {
            const botSeat = activeSeats.find((c) => room!.players.get(c)?.isBot);
            if (botSeat) assignedColor = botSeat;
          }

          if (!assignedColor) {
            sendTo(ws, {
              type: 'room:error',
              message: `Ludo table ${code} is full (${room.maxPlayers}/${room.maxPlayers} players).`,
            });
            return;
          }

          room.emptySince = null;
          const hasHost = Array.from(room.players.values()).some(
            (p) => p.isHost && !p.isBot,
          );
          const playerName = sanitizeName(msg.name);

          const player: LudoPlayer = {
            id: client.id,
            name: playerName,
            color: assignedColor,
            isBot: false,
            isHost: !hasHost,
            connected: true,
            tokens: [-1, -1, -1, -1],
            finishedRank: null,
            deviceType: sanitizeDevice(msg.deviceType),
            avatarUrl: sanitizeAvatarUrl(msg.avatarUrl),
          };

          client.roomCode = room.code;
          room.players.set(assignedColor, player);
          room.clients.set(client.id, client);

          if (msg.fillBots && player.isHost) {
            fillEmptySeatsWithBots(room);
          }

          sendTo(ws, {
            type: 'room:joined',
            playerId: client.id,
            roomCode: room.code,
            snapshot: buildSnapshot(room),
            chatHistory: room.chatHistory,
          });

          broadcastSnapshot(room);
          pushSystemChat(
            room,
            `${playerName} took the ${assignedColor.toUpperCase()} seat (${player.deviceType}).`,
          );

          if (msg.autoStart && player.isHost && room.players.size >= 2) {
            startMatch(room);
          }
          break;
        }

        case 'room:set_max_players': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.phase !== 'WAITING') return;
          const requester = findPlayerById(room, client.id);
          if (!requester?.isHost) return;
          const nextMax: 2 | 4 = msg.maxPlayers === 2 ? 2 : 4;
          if (room.maxPlayers === nextMax) return;

          if (nextMax === 2) {
            const humans = Array.from(room.players.values()).filter((p) => !p.isBot);
            if (humans.length > 2) {
              sendTo(ws, {
                type: 'room:error',
                message: 'Cannot switch to 2-Player mode with more than 2 players seated.',
              });
              return;
            }
            const bots = Array.from(room.players.values()).filter((p) => p.isBot);
            const anchorColor = requester.color;
            const oppColor = getOppositeColor(anchorColor);
            const nextPlayers = new Map<LudoColor, LudoPlayer>();
            nextPlayers.set(anchorColor, requester);

            const otherHuman = humans.find((h) => h.id !== requester.id);
            if (otherHuman) {
              otherHuman.color = oppColor;
              nextPlayers.set(oppColor, otherHuman);
            } else if (bots.length > 0) {
              nextPlayers.set(oppColor, makeBot(oppColor));
            }
            room.players = nextPlayers;
          }

          room.maxPlayers = nextMax;
          room.lastActionText = `Table switched to ${nextMax}-Player mode.`;
          broadcastSnapshot(room);
          break;
        }

        case 'room:fill_bots': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.phase !== 'WAITING') return;
          const requester = findPlayerById(room, client.id);
          if (!requester?.isHost) return;
          const added = fillEmptySeatsWithBots(room);
          if (added > 0) {
            pushSystemChat(room, `Added ${added} CPU Bot${added > 1 ? 's' : ''} to empty seats.`);
            broadcastSnapshot(room);
          }
          break;
        }

        case 'seat:select_color': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.phase !== 'WAITING') return;
          const player = findPlayerById(room, client.id);
          if (!player) return;
          if (!LUDO_COLOR_ORDER.includes(msg.color)) return;
          if (room.players.has(msg.color)) return;

          if (room.maxPlayers === 2) {
            const opp = getOppositeColor(msg.color);
            const otherPlayers = Array.from(room.players.values()).filter(
              (p) => p.id !== player.id,
            );
            room.players.clear();
            player.color = msg.color;
            room.players.set(msg.color, player);
            if (otherPlayers.length > 0) {
              const second = otherPlayers[0];
              if (second.isBot) {
                room.players.set(opp, makeBot(opp));
              } else {
                second.color = opp;
                room.players.set(opp, second);
              }
            }
            broadcastSnapshot(room);
            break;
          }

          room.players.delete(player.color);
          player.color = msg.color;
          room.players.set(msg.color, player);
          broadcastSnapshot(room);
          break;
        }

        case 'seat:add_bot': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.phase !== 'WAITING') return;
          const requester = findPlayerById(room, client.id);
          if (!requester?.isHost) return;
          const activeSeats = getActiveSeats(room);
          if (!activeSeats.includes(msg.color) || room.players.has(msg.color)) return;

          room.players.set(msg.color, makeBot(msg.color));
          broadcastSnapshot(room);
          break;
        }

        case 'seat:remove_bot': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.phase !== 'WAITING') return;
          const requester = findPlayerById(room, client.id);
          if (!requester?.isHost) return;
          const target = room.players.get(msg.color);
          if (target?.isBot) {
            room.players.delete(msg.color);
            broadcastSnapshot(room);
          }
          break;
        }

        case 'game:start': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room || room.phase !== 'WAITING') return;
          const requester = findPlayerById(room, client.id);
          if (!requester?.isHost) return;
          startMatch(room);
          break;
        }

        case 'game:restart': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          const requester = findPlayerById(room, client.id);
          if (!requester?.isHost && room.phase !== 'GAME_OVER') return;
          startMatch(room);
          break;
        }

        case 'ludo:roll': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          const player = findPlayerById(room, client.id);
          if (!player) return;
          performRoll(room, player);
          break;
        }

        case 'ludo:move': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          const player = findPlayerById(room, client.id);
          if (!player) return;
          performMove(room, player, msg.tokenIndex);
          break;
        }

        case 'chat:send': {
          if (!client.roomCode) return;
          const room = rooms.get(client.roomCode);
          if (!room) return;
          const player = findPlayerById(room, client.id);
          if (!player) return;
          const text =
            typeof msg.text === 'string' ? msg.text.trim().slice(0, 180) : '';
          if (!text) return;

          const chatMsg: ChatMessage = {
            id: crypto.randomUUID().slice(0, 10),
            senderId: client.id,
            senderName: player.name,
            senderColor: player.color,
            senderAvatarUrl: player.avatarUrl,
            text,
            timestamp: Date.now(),
          };
          room.chatHistory.push(chatMsg);
          if (room.chatHistory.length > 40) room.chatHistory.shift();
          broadcast(room, { type: 'chat:message', message: chatMsg });
          break;
        }
      }
    });

    ws.on('close', () => {
      leaveCurrentRoom(client);
    });
    ws.on('error', () => {
      leaveCurrentRoom(client);
    });
  });

  // Periodic stale empty room cleanup
  setInterval(() => {
    const now = Date.now();
    for (const [code, room] of rooms.entries()) {
      if (
        code !== 'ALPHA' &&
        room.clients.size === 0 &&
        room.emptySince &&
        now - room.emptySince > 120_000
      ) {
        clearRoomTimer(room);
        rooms.delete(code);
      }
    }
  }, 30_000);

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distPath, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('Build not found.');
      }
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`Royal Ludo server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
