# Hue

**A self-hosted multimedia chat platform — rooms where people talk, share images, watch video, and listen to radio together in real time.**

Hue is built on Node.js, Express and Socket.IO. Each room combines a live chat with shared media panes that everyone in the room sees change at the same moment, plus the moderation tools needed to run a community.

[Installation & Configuration](installation.md)

---

## Highlights

- **Real-Time Rooms** — Create as many rooms as you like. A main room is created automatically, and each room has its own name, topic, background, theme and permissions.
- **Shared Image Pane** — Upload images or link them by URL (with Imgur support). Every change is logged with an optional comment.
- **Shared TV Pane** — Play YouTube, Twitch or direct video URLs, or upload video files, synced for the whole room. Search YouTube right from the input with `/tv`.
- **Radio** — Built-in radio player for listening along while chatting.
- **Rich Chat** — Reactions (`:smile:`), highlights, whispers, link previews, chat search, autocomplete and a large set of slash commands.
- **Message Board** — Persistent per-room posts that outlive the scrolling chat.
- **Drawing** — Sketch an image in the browser and post it straight to the image pane.
- **Profiles** — Usernames, profile images, bios, audio clips and per-user settings.
- **Moderation** — Admin and op roles, kicks, bans (by username, user ID or IP), message deletion, admin activity logs, spam protection, rate limiting, and superusers with server-wide tools.
- **Registration Controls** — Optional reCAPTCHA and invite/registration codes that can be toggled live with `/openreg`, `/closereg` and `/regcode`.
- **Bot Friendly** — An `alternative` join flag lets bots connect without the web login portal.
- **Live Reload** — Config and template changes are picked up automatically without restarting the server.

---

## Requirements

- [Node.js](https://nodejs.org) (22 recommended)
- [Redis](https://redis.io) — used for sessions and caching
- A reverse proxy such as Apache or Nginx for production (a sample Apache vhost is in [`info/`](info))

A Nix flake is included: `nix develop` drops you into a shell with everything needed for development.

---

## Quick Start

```sh
git clone --depth 1 https://github.com/Merkoba/hue
cd hue
npm install
node utils/bundle.js
```

Create `config/user_config.secret.yml` with at least your admin username and secrets:

```yaml
superuser_usernames:
  - "yourname"

session_secret: "change-me"
jwt_secret: "change-me-too"
```

Then start the server:

```sh
./utils/run.sh     # development
./utils/prod.sh    # production
```

Join the main room and type `!annex` to take admin rights over it.

See [installation.md](installation.md) for the full guide: configuration overrides, API keys, PM2, updates, join flags, reactions and registration codes.

---

## Configuration

Defaults live in `config/config.yml` and `config/config.secret.yml`. Override any value by putting it in:

| File | Purpose |
| :--- | :--- |
| `config/user_config.yml` | General settings (limits, defaults, feature toggles) |
| `config/user_config.secret.yml` | Secrets, API keys, superusers, paths |

Only the keys you want to change need to be listed. User config files are git-ignored, so updates never overwrite them.

Optional integrations can each be turned off if you don't have keys for them: `youtube_enabled`, `twitch_enabled`, `imgur_enabled`, `recaptcha_enabled`.

---

## Development

| Command | Description |
| :--- | :--- |
| `npm start` | Start the server |
| `node utils/bundle.js` | Rebuild the frontend JS/CSS bundles |
| `npm run lint` | Lint with ESLint |
| `./utils/fix.sh` | Auto-fix lint issues in tracked files |

Rebundle after changing anything under `public/static/assets`. Backend changes need a server restart; config and `.ejs` changes reload live.

---

## License

Hue is **dual-licensed**:

### 1. Open Source — GNU GPLv3

Hue is free and open-source software licensed under the **GNU General Public License v3.0** ([LICENSE](LICENSE)).

You are free to use, study, modify, and redistribute it. If you distribute a modified version or a derivative work, you **must** license it under the GPL-3.0 and make the complete corresponding source code available.

### 2. Commercial License

If you wish to use, integrate, or distribute Hue in a closed-source, proprietary, or commercial product without the copyleft obligations of GPL-3.0, a **commercial license** is available.

For commercial licensing inquiries, contact **Merkoba** at [merkoba.com](https://merkoba.com) or via [GitHub](https://github.com/Merkoba/hue).
