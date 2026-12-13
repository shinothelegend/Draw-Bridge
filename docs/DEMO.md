# Video script, 3 minutes

Live site: https://draw-bridge-three.vercel.app

## Before you press record

1. The top bar says "Attested" with a time under 8 minutes.
2. Phantom is on **devnet**, unlocked, with a little devnet SOL and at least 50 test USDC.
3. Browser full screen at 100% zoom, bookmarks bar hidden. No settings files, keys or email on screen.
4. Open five tabs in this order:
   - https://draw-bridge-three.vercel.app
   - https://draw-bridge-three.vercel.app/depth
   - https://draw-bridge-three.vercel.app/vaults/J7c9AJWS319MN87JSwU9ZqDTUeRCR3Vfy33MhYHWN9Pm
   - https://draw-bridge-three.vercel.app/vaults/J7c9AJWS319MN87JSwU9ZqDTUeRCR3Vfy33MhYHWN9Pm/exit
   - https://draw-bridge-three.vercel.app/methodology

Speak slowly. If you fumble a line, pause and say it again, then cut the bad take. Read the numbers
from your screen only if you want to; the lines below do not depend on them.

## Script

### 0:00 to 0:20, home
**Do:** stay still, let the penguins cross.

> Small tokens show a price you often cannot sell at. A vault holding them looks richer than it is.
> This is Drawbridge: Solana vaults that are only allowed to hold what they can actually sell.

### 0:20 to 0:45, Depth tab
**Do:** move the cursor down the "Exit depth" column.

> This column is exit depth: how many dollars of each token can be sold before its price moves about
> two percent. We compute it from live pool reserves, top holders and prices. Data by CoinGecko API.

### 0:45 to 1:05, click ANT
**Do:** scroll to "Pools behind the number", then back up.

> Here is one number and every pool behind it. Young pools count for less, and so do tokens whose
> supply sits in a few wallets. Three keys sign the result, and the Solana program needs two of them.

### 1:05 to 1:30, "Verify this number"
**Do:** press **Recompute in this browser**. Wait for "All checks match".

> You do not have to trust our arithmetic. My browser reads the snapshot from Solana, downloads the
> inputs, and recomputes them. Hash, depth, price and holders all match.

### 1:30 to 2:00, Vault tab
**Do:** point at the ANT bar and its dark mark, then at "NAV at spot" and "NAV at exit".

> Each bar is a position and the dark mark is its cap. The program sets that cap from exit depth. If
> depth falls, buying stops and anyone can sell the excess. And the vault shows two values: at the
> last price, and what you would really get by selling now.

### 2:00 to 2:20, deposit
**Do:** connect, type 50, press **Deposit**, approve, open the transaction link.

> I deposit fifty test dollars. Deposits are priced at the last price, and here is the transaction on
> Solana devnet.

### 2:20 to 2:45, Redeem tab
**Do:** enter 10 shares, press **Request redemption**, approve. Then scroll to "Settled epochs".

> To leave, you join a queue. Everyone in the same epoch is paid what the holdings would fetch if
> sold, in equal shares if cash is short, so the first to run cannot drain the rest. Settlement takes a
> few minutes. Here is one I did earlier, already paid.

### 2:45 to 3:00, Methodology tab
**Do:** scroll to the limits.

> What it is not yet: these are devnet test tokens mirroring real mainnet data, our team runs all the
> signers, and the programs are not audited. Drawbridge: a vault is worth what it can sell.

## After recording

Upload to YouTube as **Public**, check it is **3:00 or shorter**, and watch it once for anything
private on screen.
