# Clarity

A calm, privacy-first personal finance companion built with Expo (iOS, Android, and Web PWA) and Gemini.

## Features

- **Focused Insights**: Swipeable visual cards showing month pacing, weekday spending rhythms, 6-month cash flow trends, category splits, and on-chain dollar reserves.
- **Financial Compass & Adaptive Waypoints**: A 0–100 financial health bearing with automatically scaling savings and runway milestones.
- **Conversational AI Chat**: iMessage-style chat powered by Gemini with local deterministic tool calling (`find_person`, `search_transactions`, `get_summary`, `get_wallets`), persistent AI memory, and downloadable PNG / animated video charts.
- **Multi-Bank Statement Import**: Import CSV/JSON statements directly in-app or decrypt and merge PDF bank statements locally using the included CLI scripts, with automatic deduplication.
- **Live Solana Wallet Tracking**: Track SOL and SPL token balances (USDC, USDT, JUP, mSOL, JitoSOL, etc.) with automatic cache preservation on RPC errors.
- **Optional Passcode Gate**: Built-in Vercel proxy (`proxy.ts`) for optional passcode-protected personal web deployments with `noindex` headers.

## Getting Started

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   ```bash
   cp .env.example .env
   ```

   Add your Gemini API key (`EXPO_PUBLIC_GEMINI_API_KEY` for local/native, `GEMINI_API_KEY` for Vercel serverless API routes).

3. **Run the app**

   ```bash
   npm run web      # Web
   npm run ios      # iOS simulator
   npm run android  # Android emulator
   ```

   The app ships with synthetic demo data in `src/data/seedStatements.json` so you can explore immediately. Import your own CSV/JSON statements from Settings, or place PDF statements in a local `statements/` directory (gitignored) and run the local import scripts.

## Deploying to Vercel

Clarity is configured for one-click Web PWA deployment on Vercel (`vercel.json`):

- Set `GEMINI_API_KEY` in your Vercel project environment variables.
- Optionally set `CLARITY_PASSCODE` and `CLARITY_AUTH_SECRET` to enable the built-in lock screen in `proxy.ts`.

## License

MIT
