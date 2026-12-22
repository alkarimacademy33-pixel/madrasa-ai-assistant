# Madrasa AI Assistant

## Files
- `server.js`: Messenger webhook, AI auto-reply, admin dashboard.
- `package.json`: Node.js dependencies.
- `.env.example`: environment variable names only.

## Local setup
1. Install Node.js 20 or newer.
2. Run `npm install`.
3. Copy `.env.example` to `.env` and fill in the secrets privately.
4. Run `npm start`.
5. Open `http://localhost:3000/health` and then `http://localhost:3000`.

## Render setup
- Build Command: `npm install`
- Start Command: `npm start`
- Add environment variables from `.env.example` in Render Environment.
- Set Meta callback URL to `https://YOUR-SERVICE.onrender.com/webhook`.
- Set the same VERIFY_TOKEN in Render and Meta.
- Subscribe the Facebook Page to the app's `messages` webhook field.
- Ensure the Page access token belongs to the correct Page and has the required messaging permissions.
- Test `/health`; it reports whether required environment variables are present.

## Important
- Never publish `.env` or share access tokens/passwords.
- This project saves message history to `messages.json`. On Render, local filesystem may be ephemeral; configure a persistent disk and set `DATA_DIR` to its mount path if you need history to survive restarts.
- Meta must deliver webhook events to this URL. If `/health` works but logs show no `Webhook POST received`, troubleshoot Meta webhook subscription, Page subscription, permissions, and token.
- The assistant is constrained by the information in `MADRASA_INFO`; review all fees and contact details before production use.
- Follow Meta's current Messenger Platform policies and messaging window rules. A successful HTTP response from the webhook only confirms receipt; check logs for send success or failure.
