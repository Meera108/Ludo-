export type LudoColor = 'red' | 'green' | 'yellow' | 'blue';

export type DeviceType = 'desktop' | 'tablet' | 'mobile';

export type MatchPhase = 'WAITING' | 'PLAYING' | 'GAME_OVER';

export type TurnPhase = 'ROLL' | 'MOVE' | 'ANIMATING';

export interface LudoPlayer {
  id: string;
  name: string;
  color: LudoColor;
  isBot: boolean;
  isHost: boolean;
  connected: boolean;
  tokens: [number, number, number, number]; // -1 = yard, 0..50 = outer track steps from start, 51..55 = home stretch, 56 = home!
  finishedRank: number | null; // 1, 2, 3, 4
  deviceType: DeviceType;
  avatarUrl?: string;
}

export interface RoomSnapshot {
  roomCode: string;
  maxPlayers: 2 | 4;
  phase: MatchPhase;
  players: LudoPlayer[];
  currentTurnColor: LudoColor | null;
  turnPhase: TurnPhase;
  diceValue: number | null;
  consecutiveSixes: number;
  validTokenIndices: number[];
  lastActionText: string;
  winners: LudoColor[];
}

export interface ChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderColor?: LudoColor;
  senderAvatarUrl?: string;
  text: string;
  timestamp: number;
  isSystem?: boolean;
}

export interface RoomSummary {
  roomCode: string;
  playerCount: number;
  maxPlayers: number;
  phase: MatchPhase;
}

export type ClientToServerMessage =
  | {
      type: 'room:join';
      roomCode?: string;
      createNew?: boolean;
      isPublic?: boolean;
      maxPlayers?: 2 | 4;
      fillBots?: boolean;
      autoStart?: boolean;
      name: string;
      preferredColor?: LudoColor;
      deviceType: DeviceType;
      avatarUrl?: string;
    }
  | {
      type: 'room:set_max_players';
      maxPlayers: 2 | 4;
    }
  | {
      type: 'room:fill_bots';
    }
  | {
      type: 'seat:select_color';
      color: LudoColor;
    }
  | {
      type: 'seat:add_bot';
      color: LudoColor;
    }
  | {
      type: 'seat:remove_bot';
      color: LudoColor;
    }
  | {
      type: 'game:start';
    }
  | {
      type: 'game:restart';
    }
  | {
      type: 'ludo:roll';
    }
  | {
      type: 'ludo:move';
      tokenIndex: number;
    }
  | {
      type: 'chat:send';
      text: string;
    }
  | {
      type: 'ping';
      t: number;
    };

export type ServerToClientMessage =
  | {
      type: 'room:joined';
      playerId: string;
      roomCode: string;
      snapshot: RoomSnapshot;
      chatHistory: ChatMessage[];
    }
  | {
      type: 'room:error';
      message: string;
    }
  | {
      type: 'state:snapshot';
      snapshot: RoomSnapshot;
    }
  | {
      type: 'event:dice_rolled';
      color: LudoColor;
      value: number;
    }
  | {
      type: 'event:token_moved';
      color: LudoColor;
      tokenIndex: number;
      fromStep: number;
      toStep: number;
      captured?: { color: LudoColor; tokenIndex: number; fromStep: number };
      reachedHome: boolean;
    }
  | {
      type: 'chat:message';
      message: ChatMessage;
    }
  | {
      type: 'pong';
      t: number;
    };
