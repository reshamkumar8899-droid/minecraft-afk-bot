# Minecraft AFK Bot

[![Tests](https://github.com/reshamkumar8899-droid/minecraft-afk-bot/actions/workflows/test.yml/badge.svg)](https://github.com/reshamkumar8899-droid/minecraft-afk-bot/actions/workflows/test.yml)

**A free Minecraft AFK bot that keeps your account online 24/7.** It logs in by itself (AuthMe, nLogin and other login plugins), eats, stays AFK without moving, and reconnects after a kick. You set it up in 2 steps on a web page, without coding, and can run it on your PC or on free hosting.

![Minecraft AFK Bot: the dashboard of a bot that is online](docs/social.png)

Works with **Minecraft Java Edition** servers from 1.8 up to the newest versions that [mineflayer](https://github.com/PrismarineJS/mineflayer) supports, cracked (offline) or with a Microsoft account. Bedrock Edition is not supported.

### In more detail

A lightweight Minecraft AFK bot built with Node.js and [mineflayer](https://github.com/PrismarineJS/mineflayer). It joins a server, logs in with `/login`, eats automatically, rotates its view, performs harmless anti-AFK actions **without ever moving**, optionally sends `/tpa` to a player, optionally auto-accepts `/tpa` from a whitelist, and reconnects by itself after disconnects.

## Features

- **Auto login**: works with login plugins such as AuthMe, nLogin and LoginSecurity. Sends `/login <PASSWORD>` after spawn, registers when asked (`/register <pw> <pw>` or `/register <pw>`), types captcha codes, and also reads prompts that only show as a title on the screen
- **Auto eat**: eats when food drops below the threshold, prefers high-saturation food
- **Resource pack**: accepts the server's resource pack, so servers that require one do not kick the bot
- **Rotation**: rotates POV by 60 degrees on an interval
- **Anti-AFK**: arm swing, sneak toggle, hotbar slot switch, optional chat command (never moves the bot)
- **TPA outgoing**: sends `/tpa <PLAYER>` with optional retry
- **TPA auto-accept**: accepts `/tpa` from a whitelist of trusted players only
- **Auto reconnect**: reconnects with exponential backoff (max 60s)
- **Stability**: handles `uncaughtException` and `unhandledRejection`, graceful shutdown on SIGINT

- **Easy setup**: double-click one file and fill in a page, no text files to edit
- **Dashboard**: a local web page that shows what the bot is doing, with chat and a stop/start button
- **Discord alerts**: a message when the bot goes online, is disconnected, dies, is hungry or leaves because of danger
- **Discord control**: `/status`, `/bag`, `/say`, `/stop` and `/start`, only for the people you choose
- **Scheduled commands**: runs commands such as `/daily` at a set time or every few minutes
- **Armor and totem**: wears its best armor, keeps a totem in its off hand, and tells you when a totem is used
- **Respawn actions**: runs commands such as `/home afk` after dying
- **Danger logout**: leaves the server when health drops low or an unknown player comes close

### The dashboard

See if your bot is online, its health and food, and send chat messages:

![The dashboard shows that the bot is online, with health, food and a chat box](docs/dashboard.png)

Read what the server says, what the bot did, and what is in its bag:

![The dashboard shows the server chat, the bot's log and its items](docs/dashboard-chat.png)

## Easy setup

### One command

**Windows:** press the Windows key, type `PowerShell`, open it, paste this line and press Enter:

```powershell
irm https://raw.githubusercontent.com/reshamkumar8899-droid/minecraft-afk-bot/main/install.ps1 | iex
```

It puts the bot in a folder named `Minecraft AFK Bot` in your user folder, adds a **Minecraft AFK Bot** icon to your desktop, installs Node.js if you agree, and opens the setup page.

**Linux and macOS:** open the Terminal, paste this line and press Enter:

```sh
curl -fsSL https://raw.githubusercontent.com/reshamkumar8899-droid/minecraft-afk-bot/main/install.sh | sh
```

Run the same command again to update the bot. Your settings stay. Both commands download only this repo, and you can read [install.ps1](install.ps1) and [install.sh](install.sh) first.

### Or download it yourself

1. [Download the bot](https://github.com/reshamkumar8899-droid/minecraft-afk-bot/archive/refs/heads/main.zip), right-click the ZIP file and choose **Extract All**.
2. Open the folder and double-click **`Start Bot`**. It installs what is missing, including Node.js if you agree, and opens a page in your browser.
3. Type the server IP and a bot name, or click **Pick for me**. Under **Server login**, click **No, it is new** or **Yes, it has a password**.
4. Click **This computer**. The bot joins your server.

**Step 1:** type the server IP and a bot name, and answer the login question.

![Step 1 of the setup: server IP, bot name and server login](docs/setup.png)

**Step 2:** choose where the bot lives. **This computer** starts it right away, **The internet** shows the free hosting steps.

![Step 2 of the setup: this computer or the internet](docs/step2.png)

The page checks if the server is awake. For a new bot it makes a password, and the bot types `/register` and `/login` by itself. If the bot already has a password on that server, click **Yes, it has a password** and type it. If a server wants an email to register, join once yourself with the bot's name and register it; the bot then logs in by itself.

Next time, double-click `Start Bot` again. The bot runs as long as its window is open. To change something, click **Settings** on the dashboard.

Windows may warn about the file because it was downloaded. It is a short text file, so you can read it first: right-click it and choose **Edit**. To run it, click **More info**, then **Run anyway**.

On Linux and macOS, install Node.js 22 or newer and run `sh start.sh`.

The setup and Settings pages work only on the computer the bot runs on. They never show saved passwords.

## Free hosting, day and night

On the setup page, click **The internet** and follow the steps there. Each step has a button that opens the site or copies what you need:

<img src="docs/hosting.png" alt="The free hosting guide: pick Bot-Hosting, Botkeep or Railway and tick off four steps" width="560">

 On a running bot, click **Run 24/7** at the top of the dashboard. The page makes one code with all your settings, which you paste on the hosting site as a variable named `BOT_SETUP`.

| Site | Free offer (December 2026) | Good to know |
|---|---|---|
| [Bot-Hosting](https://bot-hosting.net/nodejs-hosting) | 256 MB memory, no bank card | Click Renew every 4 days |
| [Botkeep](https://botkeep.cloud/) | 512 MB memory, no bank card, no renewing | Can be full; under 18 a parent must agree |
| [Railway](https://docs.railway.com/pricing/free-plan) | $5 to use every month, no bank card | Needs a GitHub account; stops when the $5 is used up |
| [Google Cloud](https://docs.cloud.google.com/free/docs/free-cloud-features), [Oracle Cloud](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm) | A small computer that stays free | Needs a bank card and Linux knowledge |

- The bot uses about 130 to 170 MB of memory.
- The code holds the bot's password in readable form. Treat it like a password and paste it only on your hosting site.
- The dashboard is not available there. Start and stop the bot on the hosting site, or use Discord control.
- Stop the bot on your computer first. Two bots with the same name kick each other off the server.
- Only use the bot on servers that allow AFK bots. Railway also forbids bots that break another service's rules. Some servers block bots that come from hosting sites.
- Render's free plan does not work, because it puts the bot to sleep after 15 minutes.

## Manual setup

1. Install **Node.js 22 or newer** (mineflayer needs it).
2. Clone this repo and install dependencies:

   ```bash
   git clone https://github.com/reshamkumar8899-droid/minecraft-afk-bot.git
   cd minecraft-afk-bot
   npm install
   ```

3. Run `npm start` and open the page it shows, or copy `.env.example` to `.env` and fill in your values by hand.

## Where to write your password and player name

Open the local `.env` file and fill in:

- **`HOST`**: the server address
- **`USERNAME`**: the bot's in-game name
- **`PASSWORD`**: sent as `/login <PASSWORD>`. Leave it empty when the server has no `/login`. Put quotes around a password with a `#` or spaces: `PASSWORD='my#pass'`
- **`TPA_PLAYER`**: the exact in-game name. The bot sends `/tpa PlayerName`, and that player must be online and type `/tpaccept`. Leave empty to disable.

Example final `.env`:

```
HOST=play.example.com
MC_PORT=25565
USERNAME=MyBot
AUTH=offline
PASSWORD=supersecret
TPA_PLAYER=Steve
```

> **Warning:** Never put real values in files on GitHub and never commit your real `.env`. Only `.env.example` with fake values goes on GitHub. Run `git status` before every push to confirm `.env` is not listed.

## Config table

| Variable                        | Default               | What it does                                 |
|---------------------------------|-----------------------|----------------------------------------------|
| `HOST`                          | required              | Server address                               |
| `MC_PORT`                       | `25565`               | Server port (`PORT` also works locally)      |
| `USERNAME`                      | required              | Bot's in-game name (`MC_USERNAME` also works and wins) |
| `VERSION`                       | empty                 | Minecraft version; empty = auto-detect       |
| `AUTH`                          | `offline`             | `offline` or `microsoft`                     |
| `PASSWORD`                      | empty                 | Login password (sent as `/login <PASSWORD>`); empty = no login |
| `LOGIN_DELAY_MS`                | `2000`                | Delay after spawn before sending `/login`    |
| `ACCEPT_RESOURCE_PACK`          | `true`                | Accept the server's resource pack            |
| `EAT_BELOW_FOOD`                | `14`                  | Eat when food drops below this               |
| `ROTATE_INTERVAL_MS`            | `5000`                | Rotation interval in ms                      |
| `RECONNECT_DELAY_MS`            | `5000`                | Base reconnect delay in ms                   |
| `ANTI_AFK_ENABLED`              | `true`                | Enable anti-AFK                              |
| `ANTI_AFK_SWING_MIN_MS`         | `20000`               | Min arm-swing interval                       |
| `ANTI_AFK_SWING_MAX_MS`         | `45000`               | Max arm-swing interval                       |
| `ANTI_AFK_SNEAK`                | `true`                | Toggle sneak                                 |
| `ANTI_AFK_SLOT_SWITCH`          | `true`                | Switch hotbar slot                           |
| `ANTI_AFK_COMMAND`              | empty                 | Optional harmless chat command               |
| `ANTI_AFK_COMMAND_INTERVAL_MIN` | `10`                  | Command interval in minutes                  |
| `LOG_ANTI_AFK`                  | `true`                | Log anti-AFK actions                         |
| `DISCORD_WEBHOOK_URL`           | empty                 | Discord webhook for alerts; empty = off      |
| `DISCORD_BOT_TOKEN`             | empty                 | Discord bot token for control from Discord; empty = off |
| `DISCORD_ALLOWED_USERS`         | empty                 | Comma-separated Discord user IDs that may control the bot |
| `SCHEDULED_COMMANDS`            | empty                 | For example `09:00 /daily; every 30m /sell all` |
| `AUTO_ARMOR`                    | `true`                | Wear the best armor                          |
| `AUTO_TOTEM`                    | `true`                | Keep a totem in the off hand                 |
| `RESPAWN_COMMANDS`              | empty                 | Commands to run after dying, separated by `;` |
| `RESPAWN_DELAY_MS`              | `3000`                | Delay before the first respawn command       |
| `DANGER_HEALTH`                 | `6`                   | Leave when hit and health is this or lower (20 = full); `0` = off |
| `DANGER_PLAYER_RADIUS`          | `0`                   | Leave when an unknown player is this close (blocks); `0` = off |
| `DANGER_TRUSTED_PLAYERS`        | empty                 | Comma-separated players who are never a danger (TPA players are trusted too) |
| `DANGER_REJOIN_MIN`             | `10`                  | Minutes before coming back; `0` = stay offline until started |
| `BOT_SETUP`                     | empty                 | All settings in one code, made by the setup page for hosting sites |
| `DASHBOARD_ENABLED`             | `true`                | Turn the dashboard on or off                 |
| `DASHBOARD_PORT`                | `3099`                | Dashboard port                               |
| `DASHBOARD_HOST`                | `127.0.0.1`           | Only this computer; `0.0.0.0` = other devices too |
| `DASHBOARD_PASSWORD`            | empty                 | Needed (8+ characters) when other devices can open it |
| `TPA_PLAYER`                    | empty                 | Player to send `/tpa` to                     |
| `TPA_DELAY_MS`                  | `5000`                | Delay before first `/tpa`                    |
| `TPA_RETRY`                     | `false`               | Retry `/tpa` on failure                      |
| `TPA_RETRY_INTERVAL_SEC`        | `60`                  | Retry interval                               |
| `TPA_MAX_RETRIES`               | `3`                   | Max retries                                  |
| `TPA_ACCEPT_ENABLED`            | `false`               | Enable auto-accept                           |
| `TPA_ACCEPT_WHITELIST`          | empty                 | Comma-separated trusted players              |
| `TPA_ACCEPT_MAX_PER_HOUR`       | `10`                  | Max accepts per hour                         |
| `TPA_PATTERNS_FILE`             | `./tpa-patterns.json` | Chat pattern file                            |
| `TPA_DEBUG_CHAT`                | `false`               | Log every system message                     |

## How to run

```bash
npm start
```

### Dashboard

Start the bot and open <http://localhost:3099>. The colour, the face and the big word show what the bot is doing. You can send chat or commands, see its bag, and stop or start it.

Only your own computer can open it. To use it from your phone, set `DASHBOARD_HOST=0.0.0.0` and a `DASHBOARD_PASSWORD`, and open `http://<your computer's address>:3099`. Leave the user name empty when the browser asks. The connection is not encrypted, so use this at home only and never open the port to the internet.

With Docker, set the same two values and add this to the service in `docker-compose.yml`:

```yaml
    ports:
      - "127.0.0.1:3099:3099"
```

### Discord alerts

1. In your Discord server, open **Channel settings, Integrations, Webhooks** and create a webhook.
2. Copy its link into `.env` as `DISCORD_WEBHOOK_URL=`.

The link works like a password: anyone who has it can post in that channel. Never share it or commit it.

### Discord control

1. Open the [Discord developer portal](https://discord.com/developers/applications), click **New Application**, and open **Bot**.
2. Click **Reset Token** and copy the token into `.env` as `DISCORD_BOT_TOKEN=`.
3. Open **OAuth2, URL Generator**, tick `bot` and `applications.commands`, open the link it makes, and add the bot to your server. It needs no permissions.
4. In Discord, turn on **Settings, Advanced, Developer Mode**. Right-click your own name, click **Copy User ID**, and put it in `.env` as `DISCORD_ALLOWED_USERS=`.
5. Restart the bot and type `/status` in your server.

Only you can see the answers. Use a Discord application made just for this bot, because the bot replaces that application's slash commands. The token works like a password, so never share it. Everyone in `DISCORD_ALLOWED_USERS` can run any command the Minecraft account can run.

### Scheduled commands

Separate the entries with `;`:

```
SCHEDULED_COMMANDS=09:00 /daily; every 30m /sell all
```

- `09:00` uses the clock of the computer the bot runs on (24-hour time).
- `every` takes seconds, minutes or hours (`90s`, `30m`, `2h`), and 10 seconds is the minimum.
- A command that was due while the bot was offline runs once when it is back.

### Run the tests

```bash
npm test
```

The tests run the bot against a small fake server on your own computer. They take about three minutes and never connect to a real server.

### Run 24/7 with PM2

```bash
npm install -g pm2
pm2 start index.js --name "minecraft-afk-bot"
pm2 save
pm2 startup
```

`pm2 startup` prints a command. Run it once so that the bot also starts after a reboot (Linux and macOS).

### Run with Docker

Create your `.env` file first (see Manual setup), then:

```bash
docker compose up -d --build
docker compose logs -f
```

On older installs the command is `docker-compose` (with a hyphen).

### Deploy on Railway

1. [Fork this repo](https://github.com/reshamkumar8899-droid/minecraft-afk-bot/fork).
2. On [railway.com](https://railway.com/new), click **New Project**, then **GitHub repo**, and pick your copy.
3. Open the service's **Variables** tab, click **RAW Editor**, and paste `BOT_SETUP=` with the code from the setup page. You can also add every value from `.env` on its own. Then always use `MC_PORT`, not `PORT`.
4. Do not generate a public domain. The dashboard stays off the internet this way.
5. In **Settings, Deploy**, set the restart policy to Always (or On Failure with a high retry count).
6. Check **Deployments, View Logs** to see the bot connect.

Notes: every `git push` redeploys and reconnects the bot. Some servers block datacenter IPs, which can cause refused connections or quick kicks. `AUTH=microsoft` needs a volume to keep the login token between deploys.

## Important notes

- **Essentials permissions:** the bot account needs `essentials.tpa`. Some servers block `/tpa` for new or unverified players, so an admin may need to promote or whitelist the bot.
- **Teleport after reconnect:** the bot sends `/tpa` once per session, so it asks again after every reconnect. If this annoys the player, keep `TPA_RETRY=false` and consider increasing `RECONNECT_DELAY_MS`.
- **Auto-accept safety:** keep `TPA_ACCEPT_WHITELIST` short (ideally 1 to 3 trusted players), because anyone on it can teleport to the bot's location. Leave `TPA_ACCEPT_ENABLED=false` if not needed. Player chat is ignored to prevent fake requests, and there is an hourly limit.
- **Danger logout:** on servers with combat logging, leaving during a fight can kill the bot. Set `DANGER_HEALTH=0` there. Plugin NPCs are ignored, but the check cannot tell a friendly stranger from an enemy.
- **Respawn actions:** after 3 deaths in 10 minutes the bot stops running the commands, because its usual spot is probably not safe.
- **Resource pack:** many servers kick clients that ignore the request. The bot accepts by default without downloading anything. Set `ACCEPT_RESOURCE_PACK=false` to decline. A request sent while the bot is still joining is always accepted.
- **Chat message formats:** Essentials messages differ between servers, plugins, and languages. If auto-accept doesn't trigger:
  1. Set `TPA_DEBUG_CHAT=true` and restart.
  2. Have the player send `/tpa` to the bot.
  3. Read the exact message in the console.
  4. Add that wording as a new regex in `tpa-patterns.json`, keeping `(\\w{3,16})` where the player name appears.
  5. Set `TPA_DEBUG_CHAT=false` and restart.

  **Inside JSON files every backslash must be doubled** (`\\w`, not `\w`), otherwise the file is invalid and the bot falls back to the default patterns.

  Example custom patterns for non-English servers (examples only, copy the wording your server actually sends):

  ```json
  "^(\\w{3,16}) a demandé de vous téléporter"
  "^(\\w{3,16}) quiere teletransportarse a ti"
  ```

- **Server rules:** many servers ban AFK bots or have anti-bot rules, so check the rules first. The anti-AFK features never move the bot, so position-based AFK checks may still kick it.

## Update history

### v1.5.0 (2026-12-18)

- Fix: on Railway the bot used Railway's own port instead of the Minecraft port.
- Every change is now tested on Linux and Windows on GitHub.
- Install or update with one command on Windows, Linux and macOS.
- The setup page asks about the server login: a new bot gets a password, or you type the one it has.
- Login works with more plugins: `/register` with one password, captcha codes, prompts shown as a title, and a clear message when a server wants an email.
- New two-step setup with a talking jelly: type the server IP and a name, then choose where the bot lives.
- The page tells if the server is awake, can pick a name, and makes a password for the bot.
- Step-by-step guide for free hosting, with one code (`BOT_SETUP`) instead of a list of settings.
- The dashboard says in simple words why the bot cannot join.

### v1.4.0 (2026-12-17)

- New one-click start (`Start Bot` on Windows, `start.sh` on Linux and macOS) and a setup page in the browser.
- New Settings page, so `.env` no longer has to be edited by hand.
- `PASSWORD` is optional, for servers without `/login`.
- The Microsoft sign-in code is shown on the dashboard, and there is time to enter it.
- On Windows, a missing `USERNAME` is reported instead of using the Windows account name.
- Fixed: every kick left the old bot in memory.
- Fixed: the bot clicked inside open menus when it was hungry. Menus are now closed after a few seconds.
- Fixed: a link or a player mentioning `/register` could replace the login.
- Fixed: very large time settings ran without any pause.
- Fixed: two bots could run at once when a dashboard password was set.
- Fixed: endless tries when the server locks the armor slots or does not let the bot eat.
- Longer waits and fewer alerts when a server kicks the bot after every login, and readable kick reasons.
- Discord control tries again when Discord cannot be reached at the start.
- The dashboard has a Stop button while the bot waits, and works with many open tabs.

### v1.3.0 (2026-12-17)

- New Discord control with slash commands.
- New scheduled commands.
- New automatic armor and totem, on by default. Turn them off with `AUTO_ARMOR=false` and `AUTO_TOTEM=false`.

### v1.2.0 (2026-12-17)

- New web dashboard on <http://localhost:3099>.
- New Discord alerts, respawn actions and danger logout.
- **Changed behaviour:** the bot now leaves when it is hit and has 6 health or less. Set `DANGER_HEALTH=0` to turn this off.

### v1.1.0 (2026-12-17)

- Accepts the server's resource pack (`ACCEPT_RESOURCE_PACK`). Declining no longer drops the connection.
- `EAT_BELOW_FOOD` now works. Before, the bot always used the plugin's own limit of 15.
- Warns when the bot is hungry with nothing to eat, and recovers if eating gets stuck.
- The `USERNAME` in `.env` is now used on Windows. Before, the Windows account name replaced it.
- Auto-accept sends `/tpaccept <player>`, so a stranger's newer request cannot be accepted by mistake.
- Requires Node.js 22+ (also in Docker), because mineflayer needs it.
- Added automatic tests (`npm test`).

### v1.0.0 (2026-11-02)

Full rewrite applying the `minecraft-afk-bot-update.zip` package. All modules now share
a consistent camelCase config shape exported from `src/config.js`.

**`src/bot.js` — lifecycle & reconnect**
- Session-based lifecycle with a single `current` session object. A disconnect can no
  longer leave duplicate loops behind or trigger multiple reconnects (the `end`,
  `kicked` and `error` events all funnel into one reconnect).
- Exponential backoff capped at 60s. Reads a "You must wait N seconds" cooldown from
  the kick reason and waits N+3s (capped at 5 minutes) so a fast rejoiner is not
  re-kicked.
- 60s spawn timeout: gives up and reconnects if the server is too slow to spawn.
- Rotation (+60° per interval, small random pitch) now starts only after a successful
  login, not on raw spawn.
- Auto-eat uses the mineflayer-auto-eat **v5** API (`loader`, `priority: 'saturation'`,
  `startAt`, `bannedFood` with underscore names) and warns at most once a minute on
  `eatFail` instead of crashing.
- Login detection moved to the `messagestr` event with explicit regexes for `/login`,
  `/register` and success messages. Never sends more than one login command per session.

**`src/config.js`**
- Exports camelCase keys (`cfg.host`, `cfg.username`, `cfg.swingMinMs`, ...).
- Validates numbers and booleans; empty/invalid values fall back to defaults.
- Exits with a clear message if `HOST`, `USERNAME` or `PASSWORD` are missing.

**`src/antiAfk.js`**
- Uses the shared `Timers` group from `src/util.js`.
- Never moves the bot: arm swing, sneak toggle, hotbar slot switch, optional chat command.

**`src/tpa.js`**
- Pattern file (`tpa-patterns.json`) is validated at startup; falls back to built-in
  defaults if it is missing or invalid.
- Auto-accept is restricted to `system`/`game_info` messages only, deduplicates requests
  within 10s, applies an hourly rate limit, and warns on large whitelists.
- Teleport detection via `forcedMove` and position delta; only teleports once per session.

**`src/util.js` / `src/log.js` (new)**
- `Timers` group (`loop`, `after`, `cancel`, `clear`) so a whole session's timers can be
  cancelled at once and a dead session can never schedule new work.
- `rand`/`jitter` helpers and structured `[timestamp]` logging with `log`/`warn`/`error`.

**`package.json`**: `node >=20.0.0`, `dotenv ^16.6.1`.

## Troubleshooting

| Problem                      | Likely cause                                                         |
|------------------------------|----------------------------------------------------------------------|
| "Player not found"           | Wrong name or player offline                                         |
| "Nothing happens after /tpa" | Player didn't type `/tpaccept`, or the request expired               |
| "Cooldown"                   | Essentials teleport cooldown; increase `TPA_RETRY_INTERVAL_SEC`      |
| "No permission"              | Bot account needs `essentials.tpa`                                   |
| "Auto-accept doesn't work"   | Check whitelist spelling, `TPA_DEBUG_CHAT` output, and pattern match |
| "Bot gets kicked for AFK"    | Server uses position-based AFK detection                             |
| "Connection refused" on Railway | Server may block datacenter IPs                                   |

## License

MIT
