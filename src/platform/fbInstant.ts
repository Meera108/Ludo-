interface FBInstantSDK {
  initializeAsync: () => Promise<void>;
  setLoadingProgress: (percentage: number) => void;
  startGameAsync: () => Promise<void>;
  player: {
    getName: () => string | null;
    getID: () => string | null;
    getPhoto?: () => string | null;
  };
  context: {
    getID: () => string | null;
    chooseAsync: (options?: { minSize?: number; maxSize?: number }) => Promise<void>;
  };
  shareAsync?: (payload: {
    intent: 'INVITE' | 'REQUEST' | 'CHALLENGE' | 'SHARE';
    text: string;
    data?: Record<string, unknown>;
  }) => Promise<void>;
}

declare global {
  interface Window {
    FBInstant?: FBInstantSDK;
  }
}

export interface FBInitResult {
  isInstantGame: boolean;
  playerName: string | null;
  playerPhoto: string | null;
  contextRoomCode: string | null;
}

function hashContextToRoomCode(contextId: string): string {
  const cleaned = contextId.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  if (cleaned.length >= 6) {
    return `FB${cleaned.slice(-6)}`;
  }
  return `FB${cleaned.padEnd(4, 'X')}`.slice(0, 8);
}

let initializedResult: FBInitResult | null = null;

export async function initFacebookInstant(): Promise<FBInitResult> {
  if (initializedResult) return initializedResult;

  if (typeof window === 'undefined') {
    initializedResult = {
      isInstantGame: false,
      playerName: null,
      playerPhoto: null,
      contextRoomCode: null,
    };
    return initializedResult;
  }

  const looksLikeFbHost =
    window.location.hostname.includes('fbsbx') ||
    window.location.hostname.includes('facebook') ||
    document.referrer.includes('facebook.com');

  if (!window.FBInstant && looksLikeFbHost) {
    for (let i = 0; i < 10; i++) {
      if (window.FBInstant) break;
      await new Promise((r) => window.setTimeout(r, 80));
    }
  }

  const fb = window.FBInstant;
  if (!fb) {
    initializedResult = {
      isInstantGame: false,
      playerName: null,
      playerPhoto: null,
      contextRoomCode: null,
    };
    return initializedResult;
  }

  try {
    await fb.initializeAsync();
    fb.setLoadingProgress(100);
    await fb.startGameAsync();

    const playerName = fb.player?.getName() ?? null;
    const playerPhoto = fb.player?.getPhoto?.() ?? null;
    const contextId = fb.context?.getID() ?? null;
    initializedResult = {
      isInstantGame: true,
      playerName,
      playerPhoto,
      contextRoomCode: contextId ? hashContextToRoomCode(contextId) : null,
    };
    return initializedResult;
  } catch {
    initializedResult = {
      isInstantGame: false,
      playerName: null,
      playerPhoto: null,
      contextRoomCode: null,
    };
    return initializedResult;
  }
}

export async function inviteViaFacebook(roomCode: string): Promise<string | null> {
  const fb = typeof window !== 'undefined' ? window.FBInstant : undefined;
  if (!fb) return null;

  try {
    if (fb.context?.chooseAsync) {
      await fb.context.chooseAsync({ minSize: 2, maxSize: 4 });
      const ctxId = fb.context.getID();
      if (ctxId) {
        return hashContextToRoomCode(ctxId);
      }
    }
    if (fb.shareAsync) {
      await fb.shareAsync({
        intent: 'INVITE',
        text: `Join my Royal Ludo table! Room Code: ${roomCode}`,
        data: { roomCode },
      });
    }
  } catch {
    // User cancelled FB picker
  }
  return null;
}
