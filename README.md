# Baccarat Clash

Multiplayer baccarat, people against people. Everyone bets **practice SOL** on Ram or Bull, and the
losing side pays the winning side. There is no house to play against.

**Practice SOL only, no real money.** Practice SOL is just a number in this game. It is free, has no value,
and can't be deposited, bought or withdrawn. This code has no deposits, withdrawals, token or smart
contract, and it never asks a wallet for a payment.

Bots keep the table going while few people are there. They are always marked as bots, bet at random and
know nothing. Each real person who bet in the last three hands takes the place of one bot, so with ten
people there are none left.

## Put it on Fly.io

1. Push to GitHub.
2. In the Fly.io dashboard, open the app and deploy. If it deploys by itself after a push, just wait.
3. Open https://baccaratclash.fly.dev/api/health. It should say `"ok":true`. Then open the game.
4. On the app's **Machines** page, destroy the spare machine if there are two. One is best. With two, the
   game still has one table, and the spare stops itself after a minute and a half.

**Balances start again** when the machine restarts. That happens at every deploy, and when it goes to sleep a
few minutes after the last visitor leaves.

### Keep balances for good

This needs a volume, a small disk that Fly.io charges a little for every month. Set it up once, in this order:

1. Choose the place, because a volume can't move. `iad` is in the US. `sin` (Singapore) is closer to
   Southeast Asia. For `sin`, ask for help first: the machine has to move too.
2. Install the [fly command](https://fly.io/docs/flyctl/install/), run `fly auth login`, and then:

   ```bash
   fly scale count 1 --app baccaratclash
   fly volumes create data --region iad --size 1 --app baccaratclash
   ```

3. In `fly.toml`, remove the `# ` in front of `[[mounts]]` and of the two lines below it. Push and deploy.
4. `/api/health` now says `"volume":true`.

If you do step 3 before step 2, the deploy stops with an error and the old version stays online.

### Good to know

- A deploy takes the table away for a few seconds. Open pages come back by themselves and load the new version. Bets of that hand go back.
- No bots: `fly secrets set BOTS=0 --app baccaratclash`.
- A table that never sleeps: set `auto_stop_machines = 'off'` and `min_machines_running = 1` in `fly.toml`. It costs more.
- Another app name or your own domain: change `app` and `PUBLIC_ORIGIN` in `fly.toml`.

## Run it on your own computer

You need [Node.js](https://nodejs.org) 22.13 or newer. There is nothing else to install.

```bash
npm start
```

Open http://localhost:8788. Open it in a second browser to play against yourself.

Friends on the same Wi-Fi can join too. Use your computer's address on that network:

```bash
HOST=0.0.0.0 PUBLIC_ORIGIN=http://192.168.1.20:8788 npm start
```

On Windows PowerShell:

```powershell
$env:HOST="0.0.0.0"; $env:PUBLIC_ORIGIN="http://192.168.1.20:8788"; npm start
```

## Rules

| Step | Time | What happens |
| --- | --- | --- |
| Bet | 15 s | 0.1, 0.2, 0.5, 1 or 5 SOL a press, up to 10 SOL a hand, on one side only. Bets can't be taken back. |
| Lock | 2.5 s | Bets close. Only now is the second random number made. |
| Deal | 6.3 to 11 s | Four cards face down: Ram, Bull, Ram, Bull. Ram's two are opened, then Bull's, then third cards by the standard baccarat rules. Eight decks, freshly shuffled for every hand. |
| Result | 5.2 s | Winners are paid. |

- **Win:** you get your bet back plus your share of the losing side, less 5%. Of that 5%, 3 go to the tie pot and 2 leave the game.
- **Tie:** every bet goes back, and half the tie pot is shared by everyone in the hand, by bet size.
- **Nobody on the other side:** every bet goes back.
- Everyone starts with 20 practice SOL. Under 0.1, you can refill for free.
- Amounts are counted in lamports (a billionth of a SOL). The page shows four decimals.

## Settings

Set these as environment variables.

| Name | Default | Meaning |
| --- | --- | --- |
| `PORT`, `HOST` | `8788`, `127.0.0.1` | Where the server listens. `0.0.0.0` lets other devices in. |
| `PUBLIC_ORIGIN` | `http://localhost:8788` | The exact address people open. Wallet sign-in needs it. |
| `DATABASE_PATH` | `baccarat.db` | The one file that holds accounts, balances and hands. To back it up, stop the server with Ctrl+C, then copy the file. If there is a file ending in `-wal` next to it, copy that too. |
| `BOTS` | `10` | The most bots at the table, 0 to 16. `0` means real people only. |
| `ENTROPY` | `local` | `local` or `solana`. See below. |
| `RPC_URL` | Solana's public node | Used when `ENTROPY=solana`. Get your own for a busy table. |
| `KEEP_HANDS`, `MAX_DB_MB` | `100000`, `500` | Older hands are deleted once there are more than this, or once the file is bigger than this many MB. Balances are never deleted. |
| `TRUST_PROXY` | off | `1` only behind your own proxy, such as Caddy or nginx. `fly` on Fly.io. |

## How a draw can be checked

1. Before betting opens, the server picks a secret and shows its hash.
2. When betting closes, the list of bets is hashed too. Then a second number is made.
3. The cards follow from the secret, that number, the hand number and the bets.
4. After the hand, the secret is shown. The page deals the hand again in your browser and compares it with what it saw while the hand was being played. `npm run check -- 12` checks a saved record too, but it can't tell whether that record was changed later.

With `ENTROPY=local` the server makes the second number itself, so players still have to trust you.
With `ENTROPY=solana` it is the hash of a Solana block whose slot is announced before the block
exists. If the node is more than about 5 seconds behind, or this computer's clock is wrong, hands are cancelled and the log says so. Keep the clock on automatic. This only reads the chain and costs nothing. Players still trust the server to take every bet as it was
made and not to cancel hands it doesn't like, because nothing is written on chain.

## Your own server

```bash
docker build -t clash . && docker run -d --name clash --restart unless-stopped -p 127.0.0.1:8788:8788 -v clash-data:/data \
  -e PUBLIC_ORIGIN=https://your-domain -e TRUST_PROXY=1 clash
```

Put a web server with HTTPS in front. With [Caddy](https://caddyserver.com) this is the whole setup:

```
your-domain {
  reverse_proxy 127.0.0.1:8788
}
```

With nginx, use this inside `server { }`:

```
location / {
  proxy_pass http://127.0.0.1:8788;
  proxy_http_version 1.1;
  proxy_set_header Host $host;
  proxy_set_header X-Forwarded-For $remote_addr;
  proxy_set_header Connection "";
  proxy_buffering off;
}
```

`TRUST_PROXY=1` matters: without it, everyone seems to come from one address and shares its limits.
Run one copy per database. A second copy refuses to start.

`GET /api/health` answers 200 while the table is running, and 500 when it hangs. In a container it
also says `"volume":true` or `false`. False means that balances last only until it restarts.

When the server is stopped, open bets go back first. When it is killed, they go back at the next start.

## Tests

`npm test` checks the card rules, the order of the deal, the known win rates over 60,000 hands, that no
lamport appears or disappears, players over HTTP, wallet sign-in, the live updates, a full disk, a server
that is killed or stopped in the middle of a hand, and the Solana draw against a pretend node.

It was also played by 200 scripted people at once, with the server killed twice in the middle of a hand.
Every balance added up.

**Not tested:** `ENTROPY=solana` against the real network, sign-in with a real wallet app, and two machines on the
real Fly.io (only with a pretend one).

## Before you ever think about real money

Real stakes would turn this into online gambling. In Indonesia that is a crime for the people who run
or build it, and crypto doesn't obviously change that. Talk to a lawyer first.

## Layout

```
web/core/   the game: cards, payouts, rounds, bots (the browser uses the same code to check a hand)
web/        the page: plain HTML, CSS and JavaScript, no build step
web/art/    the 3D table, dealers and chips, made for this game
server/     HTTP, live updates, SQLite, wallet sign-in, random numbers
test/       tests
```

In the code and in saved hands Ram is called `player` and Bull is called `banker`, the usual baccarat names.

Fonts: Anybody and Figtree, under the SIL Open Font License (`web/fonts/OFL.txt`).
