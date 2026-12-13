import {
  MAX_ATTRACTION,
  makeId,
  type ChatMessage,
  type Gender,
  type MemberInfo,
  type Role,
  type RoomMembers,
} from '../types';

const RIVAL_LINES = [
  'so do you always show up late or are we the exception',
  'i already made coffee at 11pm so my judgment is gone anyway',
  'okay tell me what actually keeps you up talking past 2am',
  'best terrible movie you still defend without shame?',
  'alright i need to know who here has better taste in music',
];

const BOY_OPENERS = [
  'no boring small talk — what actually got you smiling today',
  'honest question: are you here out of boredom or curiosity',
  'drop one unpopular opinion so we know who we’re dealing with',
];

const GIRL_REPLIES = [
  'okay that actually got me',
  'bold opening line, i’ll give you that',
  'wait explain that part right now',
  'why is this actually getting fun',
];

const GIRL_PROMPTS = [
  'tell me your worst 2am impulse decision',
  'okay who here can actually keep a conversation interesting',
];

export function clampAttraction(val: number): number {
  return Math.max(-MAX_ATTRACTION, Math.min(MAX_ATTRACTION, val));
}

export function displayMemberName(
  role: Role | 'system',
  members: RoomMembers,
  fallbackName?: string,
): string {
  if (role === 'system') return 'room';
  return fallbackName ?? members[role]?.name ?? (role === 'girl' ? 'Her' : 'Him');
}

export function createDemoInitialState(
  gender: Gender,
  age: number,
  chosenName: string,
): {
  myRole: Role;
  myName: string;
  members: { boy1: MemberInfo; boy2: MemberInfo; girl: MemberInfo };
  attraction: number;
  messages: ChatMessage[];
} {
  const myRole: Role = gender === 'girl' ? 'girl' : 'boy1';
  const myName = chosenName.trim() || (gender === 'girl' ? 'Mira' : 'Rohan');
  const now = Date.now();

  const members: { boy1: MemberInfo; boy2: MemberInfo; girl: MemberInfo } = {
    boy1: myRole === 'boy1' ? { name: myName, age } : { name: 'Rohan', age: Math.max(18, age - 1) },
    boy2: { name: 'Kabir', age: Math.min(99, age + 1) },
    girl: myRole === 'girl' ? { name: myName, age } : { name: 'Mira', age },
  };

  // Clean Instagram-style join lines showing everyone's name and age
  const joinMessages: ChatMessage[] = [
    {
      id: makeId(),
      senderRole: 'system',
      text: `${members.boy1.name} aged ${members.boy1.age} joined the chat`,
      createdAt: now - 7000,
    },
    {
      id: makeId(),
      senderRole: 'system',
      text: `${members.girl.name} aged ${members.girl.age} joined the chat`,
      createdAt: now - 6000,
    },
    {
      id: makeId(),
      senderRole: 'system',
      text: `${members.boy2.name} aged ${members.boy2.age} joined the chat`,
      createdAt: now - 5000,
    },
  ];

  const firstRole: Role = myRole === 'girl' ? 'boy1' : 'girl';
  const firstText =
    myRole === 'girl'
      ? BOY_OPENERS[0]
      : 'okay both of you are here. impress me.';

  const secondRole: Role = 'boy2';
  const secondText = myRole === 'girl' ? BOY_OPENERS[1] : RIVAL_LINES[0];

  const messages: ChatMessage[] = [
    ...joinMessages,
    {
      id: makeId(),
      senderRole: firstRole,
      senderName: members[firstRole].name,
      senderAge: members[firstRole].age,
      text: firstText,
      createdAt: now - 3500,
    },
    {
      id: makeId(),
      senderRole: secondRole,
      senderName: members[secondRole].name,
      senderAge: members[secondRole].age,
      text: secondText,
      createdAt: now - 1500,
    },
  ];

  // Start with a subtle natural nudge from Kabir speaking cleanly first if user is a boy
  const initialAttraction = myRole === 'girl' ? 0 : 0;

  return {
    myRole,
    myName,
    members,
    attraction: initialAttraction,
    messages,
  };
}

export function evaluateDemoUserDelta(
  myRole: Role,
  _text: string,
  replyToId?: string,
  existingMessages: ChatMessage[] = [],
): number {
  if (myRole === 'girl') {
    const target = replyToId ? existingMessages.find((m) => m.id === replyToId) : undefined;
    if (target?.senderRole === 'boy1') return -0.3;
    if (target?.senderRole === 'boy2') return 0.3;
    const latestBoy = [...existingMessages]
      .reverse()
      .find((m) => m.senderRole === 'boy1' || m.senderRole === 'boy2');
    if (latestBoy?.senderRole === 'boy1') return -0.18;
    if (latestBoy?.senderRole === 'boy2') return 0.18;
    return 0;
  }

  return 0;
}

export function pickDemoReaction(
  myRole: Role,
  members: RoomMembers,
  sentMsg: ChatMessage,
  existingMessages: ChatMessage[],
): {
  delayMs: number;
  attractionDelta: number;
  message: Omit<ChatMessage, 'id' | 'createdAt'>;
} {
  const idx = existingMessages.length;

  if (myRole === 'girl') {
    const speaker: 'boy1' | 'boy2' = idx % 2 === 0 ? 'boy1' : 'boy2';
    const text = BOY_OPENERS[idx % BOY_OPENERS.length];
    return {
      delayMs: 1000,
      attractionDelta: 0,
      message: {
        senderRole: speaker,
        senderName: members[speaker]?.name ?? speaker,
        text,
        replyTo: {
          id: sentMsg.id,
          senderRole: myRole,
          senderName: sentMsg.senderName ?? members[myRole]?.name ?? 'You',
          snippet: sentMsg.text.length > 72 ? `${sentMsg.text.slice(0, 71)}…` : sentMsg.text,
        },
      },
    };
  }

  // User is boy1: Girl responds to user if message has vibe, else interacts with Kabir
  const latestBoy2 = [...existingMessages].reverse().find((m) => m.senderRole === 'boy2');
  const userHasVibe = sentMsg.text.trim().length >= 5 && idx % 3 !== 0;

  if (userHasVibe) {
    return {
      delayMs: 950,
      attractionDelta: -0.22,
      message: {
        senderRole: 'girl',
        senderName: members.girl?.name ?? 'Mira',
        text: GIRL_REPLIES[idx % GIRL_REPLIES.length],
        replyTo: {
          id: sentMsg.id,
          senderRole: myRole,
          senderName: sentMsg.senderName ?? members[myRole]?.name ?? 'Rohan',
          snippet: sentMsg.text.length > 72 ? `${sentMsg.text.slice(0, 71)}…` : sentMsg.text,
        },
      },
    };
  }

  if (latestBoy2 && idx % 2 === 0) {
    return {
      delayMs: 1150,
      attractionDelta: 0.28,
      message: {
        senderRole: 'girl',
        senderName: members.girl?.name ?? 'Mira',
        text: GIRL_PROMPTS[idx % GIRL_PROMPTS.length],
        replyTo: {
          id: latestBoy2.id,
          senderRole: 'boy2',
          senderName: latestBoy2.senderName ?? members.boy2?.name ?? 'Kabir',
          snippet: latestBoy2.text.length > 72 ? `${latestBoy2.text.slice(0, 71)}…` : latestBoy2.text,
        },
      },
    };
  }

  return {
    delayMs: 950,
    attractionDelta: 0,
    message: {
      senderRole: 'boy2',
      senderName: members.boy2?.name ?? 'Kabir',
      text: RIVAL_LINES[idx % RIVAL_LINES.length],
    },
  };
}
