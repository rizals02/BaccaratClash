# Baccarat Clash

Multiplayer baccarat, people against people. Everyone bets **practice SOL** on Ram or Bull, and the
losing side pays the winning side. There is no house to play against.

**No real money.** Practice SOL is only a number in this game. It is free, has no value, and can't be deposited, bought or withdrawn. This code has no
deposits, withdrawals, token or smart contract, and it never asks a wallet for a payment.

## Run it

You need [Node.js](https://nodejs.org) 22.13 or newer. There is nothing else to install.

```bash
npm start
```

Open http://localhost:8788. Open it in a second browser to play against yourself. Ten bots keep the
table busy. They are always marked "bot".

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
| Deal | 4 to 7 s | Two cards each, then third cards by the standard baccarat rules. Eight decks, freshly shuffled for every hand. |
| Result | 6.5 s | Winners are paid. |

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
| `BOTS` | `10` | 0 to 16. Use 0 for real people only. |
| `ENTROPY` | `local` | `local` or `solana`. See below. |
| `RPC_URL` | Solana's public node | Used when `ENTROPY=solana`. Get your own for a busy table. |
| `KEEP_HANDS` | `100000` | Older hands are deleted, so the file stops growing. |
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

## Putting it online

```bash
docker build -t clash . && docker run -d --restart unless-stopped -p 127.0.0.1:8788:8788 -v clash-data:/data \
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
`GET /api/health` answers 200 while the table is running.

### Fly.io

`fly.toml` has the settings. If your app has another name or address, change `app` and `PUBLIC_ORIGIN`.

- **Run exactly one machine:** `fly scale count 1`. Each machine would be a separate table with its own players.
- **Balances reset** when the machine stops or a new version is deployed, because there is no volume yet.

## Tests

`npm test` checks the card rules, the known win rates over 60,000 hands, that no lamport appears or
disappears, two players over HTTP, wallet sign-in, a crash in the middle of a hand, and the Solana
draw against a pretend node.

**Not tested:** `ENTROPY=solana` against the real network, sign-in with a real wallet app, and heavy traffic.

## Before you ever think about real money

Real stakes would turn this into online gambling. In Indonesia that is a crime for the people who run
or build it, and crypto doesn't obviously change that. Talk to a lawyer first.

## Layout

```
web/core/   the game: cards, payouts, rounds, bots (the same code runs in the server and the browser)
web/        the page: plain HTML, CSS and JavaScript, no build step
web/art/    the 3D ram, the 3D bull and the coin, made for this game
server/     HTTP, live updates, SQLite, wallet sign-in, random numbers
test/       tests
```

In the code and in saved hands Ram is called `player` and Bull is called `banker`, the usual baccarat names.

Fonts: Anybody and Figtree, under the SIL Open Font License (`web/fonts/OFL.txt`).
