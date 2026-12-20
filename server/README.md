# SGH Auto Publisher — Backend API (Study Group Hub)

Node.js + Express + MongoDB + Socket.IO + Gemini/OpenAI Dual AI Notice Automation Backend.

## Local Development

```bash
npm install
cp .env.example .env   # Fill in your keys
npm run dev
```

Run tests:

```bash
npm test
```

## Deploy on Render

1. Create a new **Web Service** on [Render](https://render.com) connected to this `server` repository (or set **Root Directory** to `server` if using a monorepo).
2. **Build Command:** `npm install`
3. **Start Command:** `npm start`
4. **Health Check Path:** `/api/health`
5. Add Environment Variables from `.env.example`:
   - `NODE_ENV=production`
   - `MONGODB_URI` (MongoDB Atlas URI with `0.0.0.0/0` allowed)
   - `CLIENT_URL` (your deployed Vercel URL, e.g., `https://your-app.vercel.app`)
   - `JWT_SECRET` (random 64+ hex string)
   - `ENCRYPTION_KEY` (random 64-hex string for AES-256-GCM)
   - `INITIAL_ADMIN_EMAIL` & `INITIAL_ADMIN_PASSWORD` (strong password, min 10 chars)
   - `GEMINI_API_KEY` (and optional `OPENAI_API_KEY`)
   - `REDIS_ENABLED=false` (recommended for Render Free Tier)
   - `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` (recommended for persistent media storage)
