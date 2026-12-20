# SGH Auto Publisher — Admin Dashboard (Frontend)

React + Vite + Tailwind CSS + Framer Motion + Socket.IO Client Admin Dashboard for Study Group Hub.

## Local Development

```bash
npm install
cp .env.example .env
npm run dev
```

## Deploy on Vercel

1. Import this `client` repository (or set **Root Directory** to `client` if using a monorepo) on [Vercel](https://vercel.com).
2. **Framework Preset:** `Vite`
3. **Build Command:** `npm run build`
4. **Output Directory:** `dist`
5. Set **Environment Variables** in Vercel Project Settings:
   - `VITE_API_URL=https://<your-render-service>.onrender.com/api`
   - `VITE_SOCKET_URL=https://<your-render-service>.onrender.com`
6. After deploying, paste your final Vercel URL into your Render backend's `CLIENT_URL` environment variable.
