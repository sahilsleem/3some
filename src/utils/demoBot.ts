import type { ChatMessage, Gender, Role, RoomScores } from '../types';

const RIVAL_LINES = [
  'so do you always ghost on sunday nights or just testing us first',
  'i already made coffee at 11pm so my judgment is officially compromised',
  'wait tell me what actually makes someone worth staying up for',
  'honest question: best terrible movie you secretly defend',
  'okay but you still haven’t picked who’s funnier yet',
];

const BOY_OPENERS = [
  'first rule: no boring small talk, what got you smiling today',
  'be honest, did you join out of boredom or curiosity',
  'give us one unpopular opinion to start the room properly',
];

const GIRL_REPLIES = [
  'okay that actually made me laugh',
  'bold opening line, i respect the confidence',
  'wait explain that because now i’m curious',
  'honestly you two are trying way too hard and it’s working a little',
];

const GIRL_PROMPTS = [
  'both of you tell me your worst 2am impulse buy',
  'alright who here can hold a real conversation past three lines',
];

export function roleLabel(role: Role | 'system', myRole?: Role): string {
  if (role === 'system') return 'room';
  if (role === myRole) return 'You';
  if (role === 'girl') return 'Girl';
  if (role === 'boy1') return 'Boy 1';
  return 'Boy 2';
}

export function createDemoInitialState(gender: Gender, age: number): {
  myRole: Role;
  members: { boy1: number; boy2: number; girl: number };
  scores: RoomScores;
  messages: ChatMessage[];
  endsAt: number;
} {
  const myRole: Role = gender === 'girl' ? 'girl' : 'boy1';
  const now = Date.now();
  const members = {
    boy1: myRole === 'boy1' ? age : Math.max(18, age - 1),
    boy2: Math.min(99, age + 1),
    girl: myRole === 'girl' ? age : age,
  };

  const starterMsg: ChatMessage = {
    id: crypto.randomUUID(),
    senderRole: 'system',
    text: 'Demo room — try swiping right or tapping ↩ on any message to reply.',
    createdAt: now - 8000,
  };

  const firstPeerRole: Role = myRole === 'girl' ? 'boy1' : 'girl';
  const firstPeerText =
    myRole === 'girl'
      ? BOY_OPENERS[0]
      : 'okay both of you are here. impress me — swipe right on a message to reply.';

  const secondPeerRole: Role = 'boy2';
  const secondPeerText =
    myRole === 'girl'
      ? BOY_OPENERS[1]
      : RIVAL_LINES[0];

  const messages: ChatMessage[] = [
    starterMsg,
    {
      id: crypto.randomUUID(),
      senderRole: firstPeerRole,
      senderAge: members[firstPeerRole],
      text: firstPeerText,
      createdAt: now - 5000,
    },
    {
      id: crypto.randomUUID(),
      senderRole: secondPeerRole,
      senderAge: members[secondPeerRole],
      text: secondPeerText,
      createdAt: now - 2500,
    },
  ];

  return {
    myRole,
    members,
    scores: { boy1: 0, boy2: 0 },
    messages,
    endsAt: now + 90_000,
  };
}

export function pickDemoReaction(
  myRole: Role,
  sentMsg: ChatMessage,
  existingMessages: ChatMessage[],
): { delayMs: number; message: Omit<ChatMessage, 'id' | 'createdAt'> } {
  const randomIdx = existingMessages.length;

  if (myRole === 'girl') {
    const speaker: 'boy1' | 'boy2' = sentMsg.senderRole === 'girl' && existingMessages.length % 2 === 0 ? 'boy1' : 'boy2';
    const text = BOY_OPENERS[randomIdx % BOY_OPENERS.length];
    return {
      delayMs: 1100,
      message: {
        senderRole: speaker,
        text,
        replyTo: {
          id: sentMsg.id,
          senderRole: myRole,
          snippet: sentMsg.text.length > 72 ? `${sentMsg.text.slice(0, 71)}…` : sentMsg.text,
        },
      },
    };
  }

  // User is Boy 1: 65% chance Girl replies directly to user (scoring +1), otherwise Girl replies to Boy 2 or Rival replies.
  const latestBoy2 = [...existingMessages].reverse().find((m) => m.senderRole === 'boy2');
  const shouldScoreUser = sentMsg.text.length >= 6 && randomIdx % 3 !== 0;

  if (shouldScoreUser) {
    return {
      delayMs: 1200,
      message: {
        senderRole: 'girl',
        text: GIRL_REPLIES[randomIdx % GIRL_REPLIES.length],
        replyTo: {
          id: sentMsg.id,
          senderRole: myRole,
          snippet: sentMsg.text.length > 72 ? `${sentMsg.text.slice(0, 71)}…` : sentMsg.text,
        },
        scoredFor: myRole,
      },
    };
  }

  if (latestBoy2 && randomIdx % 2 === 0) {
    return {
      delayMs: 1400,
      message: {
        senderRole: 'girl',
        text: GIRL_PROMPTS[randomIdx % GIRL_PROMPTS.length],
        replyTo: {
          id: latestBoy2.id,
          senderRole: 'boy2',
          snippet: latestBoy2.text.length > 72 ? `${latestBoy2.text.slice(0, 71)}…` : latestBoy2.text,
        },
        scoredFor: 'boy2',
      },
    };
  }

  return {
    delayMs: 1050,
    message: {
      senderRole: 'boy2',
      text: RIVAL_LINES[randomIdx % RIVAL_LINES.length],
    },
  };
}
