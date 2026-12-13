# 3some

A fast, ephemeral 3-way group chat. Two boys and one girl drop into a live room at the same time—every reply the girl sends to your message scores a point. When time runs out, one guy stays and the other gets smoked.

No accounts, no tracking, no database. Messages live strictly in memory while the room is open and vanish the moment everyone leaves.

## Run locally

```bash
npm install
npm run dev
```

To test full WebSocket matchmaking locally alongside Vite:

```bash
npm run build
npx wrangler dev
```

## Deploy free on Cloudflare

```bash
npm run build
npx wrangler deploy
```

Uses Cloudflare Workers Static Assets + SQLite-backed Durable Objects (with WebSocket Hibernation and RAM-only room state) on the Workers Free plan (`$0/month`).
