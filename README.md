## Local Installation instructions

```console
git clone {repo}
yarn install
cp .env.dist .env
```
In .env setup real values

- Install polkadotjs browser extension [https://polkadot.js.org/extension/](https://polkadot.js.org/extension/) and add non citizen, citizen, and assemblyMember accounts from seeds
- for local development, run `npm run dev` and Open [http://localhost:8080](http://localhost:8080) to view it in the browser.

### Linting

To autolint, run
```console
npm run eslint --fix
```

## Build for production
```console
npm run build
```
 
## How the program works: the dashboard and motions

The dashboard (`/home/feed`) tells a person what is
waiting for them and what the state is doing. The motion screens show what Congress and the Senate
are voting on.

The rules are plain functions in `src/utils/`. The hooks fetch the data and the components only draw
it, so both design languages (Ledger and State) show the same answers.

### Dashboard

**In:** referenda, elections, chamber members, motions and contracts from the chain; Congress spending
and weekly statistics from the middleware
**Out:** the task list and the "The republic, live" panel; nothing is written

```
SHOW THE DASHBOARD                                     [Feed, StateDashboard]
|
+-- 1. Collect this person's tasks                     [usePendingTasks]
|   |
|   +-- 1.1 Fetch the data
|   |      ask for referenda, members of both chambers and contracts
|   |      IF the person sits in a chamber?
|   |         yes -> ask for its motions too
|   |         no  -> skip them, only members can act on a motion
|   |
|   +-- 1.2 Turn the data into tasks                   src/utils/pendingTasks.js
|   |      FOR EACH motion of the person's chamber     [motionTasks]
|   |         IF decided?           yes -> "Close"
|   |         IF expired or voted?  yes -> skip
|   |         otherwise                 -> "Your vote"
|   |      FOR EACH referendum                         [referendumTasks]
|   |         IF voted, delegated or ended?  yes -> skip,  no -> "Your vote"
|   |      IF candidates stand and the person ranked none?  [electionTask]
|   |         yes -> "Your vote",  no -> nothing
|   |      FOR EACH contract the person is a party to  [contractTasks]
|   |         IF signed?  yes -> skip,  no -> "Your signature"
|   |
|   +-- 1.3 Put the most pressing first                [sortTasks]
|
+-- 2. Read the state of the republic                  [useRepublicLive]
|   |
|   +-- 2.1 Fetch spending and statistics
|   |
|   +-- 2.2 Turn the data into rows                    src/utils/republicLive.js
|          calls the scheduler will run, soonest first [readScheduledCalls]
|          payments from the Congress treasury         [readSpending]
|          weekly figures, only those that arrived     [readFigures]
|
+-- 3. Draw both                                       [PendingTasks, RepublicLive]
       IF a list is empty?
          yes -> say why: still loading, could not be read, or nothing there
          no  -> draw the rows
```

### Motions

**In:** proposal hash, proposed call and votes of each motion, and the chamber's members
**Out:** the motion screens; votes and closing go to the chain through the person's wallet

```
SHOW THE MOTIONS                                       [MotionsBoard, MotionDetail, Motion]
|
+-- 1. Read each motion                                src/utils/motions.js
|   |
|   +-- 1.1 Take off the procedural wrappers           [unwrapCall]
|   |      IF the call only says who runs it, when, or is a batch of one?
|   |         yes -> look inside and repeat
|   |         no  -> this is what is being voted on
|   |
|   +-- 1.2 Name it                                    [motionTitle, referendumLookup]
|   |      IF it is a referendum whose text is stored separately?
|   |         yes -> show the hash, fetch the text, then name it by the text  [useMotionTitle]
|   |         no  -> name it from the call
|   |      ON ERROR -> use a general name for that kind of call
|   |
|   +-- 1.3 Say what passing it would do               [describeFate]
|   |
|   +-- 1.4 Work out where the vote stands             [readMotion]
|          IF enough ayes?                yes -> Passing
|          IF threshold out of reach?     yes -> Rejected
|          IF the voting period is over?  yes -> Expired
|          otherwise                          -> Voting
|
+-- 2. List them, newest first                         [sortMotionsNewestFirst, countByStatus]
|
+-- 3. Show how each member voted                      [rollCall, RollCall]
|
+-- 4. Offer the allowed actions to members            [useMotionActions]
       vote aye, vote nay, close and execute, or close as rejected
```

### Decisions

- A task is shown only when the person can act on it. Someone who has delegated their vote does not
  see referenda, because the delegate votes for them.
- Motions are ordered by the chain's own motion index. The chain returns them in storage order,
  which is not the order they were proposed in.
- A motion is named after its innermost call. Otherwise every motion run from the Congress account
  would have the same title.
- Every step that reads a call has a fallback. A new kind of call gets a general name instead of
  taking down the whole list.
- Enough ayes or nays decide a motion even after its voting period ends, so "Passing" and "Rejected"
  are checked before "Expired".

## How the program works: the chain layer

Everything the frontend reads from the blockchain or writes to it goes through one door,
`src/api/nodeRpcCall.js`. The work behind it is done in `src/api/chain/`, one file per area.

Of the frontend, only this layer, the dashboard and the motions have a scheme so far.

**In:** calls from the sagas and screens; the chain's node at the address from `getNetworkRpc`
**Out:** data for the screens; transactions signed by the person's wallet; names and descriptions of
referenda sent to the backend; the description of the chain cached in `localStorage`

```
TALK TO THE CHAIN                                      src/api/nodeRpcCall.js
|
+-- 1. Connect                                         connection.js, chainTypes.js
|      IF connected already?                           [getApi]
|         yes -> use the same connection
|         no  -> connect, teach it Liberland's own data types, remember the chain's description
|
+-- 2. Read                                            one file per area, listed below
|      ask for everything that can be asked at once
|      take the values out of their wrappers
|      IF hashes, addresses or compressed data came back?
|         yes -> look up the name, the call or the text behind them
|      ON ERROR -> depends on the function: pass the error on, or return something empty
|
+-- 3. Change something
    |
    +-- 3.1 Build the call                             one file per area
    |
    +-- 3.2 Wrap it for whoever acts
    |      IF a person acts for themselves?  -> leave it as it is
    |      IF an office acts?                -> run it in the name of the office
    |      IF Congress or the Senate acts?   -> make a motion of it, tree below
    |      IF it should be decided by referendum?  -> tree below
    |
    +-- 3.3 Sign and send                              transactions.js [submitExtrinsic]
           ask the person's wallet to sign
           ON ERROR -> the person refused: pass the error on
           wait until the transaction is in a block
           IF the call failed inside the block?
              yes -> reject with the translated reason
              no  -> return the block and its events
```

| Area | File in `src/api/chain/` |
|---|---|
| Identity, roles, Identity Office | `identity.js` |
| Balances, transfers, politipool | `wallet.js`, `remarks.js` |
| Assets and companies | `assets.js`, `companies.js` |
| Staking and validators | `staking.js` |
| Referenda and laws | `democracy.js`, `legislation.js`, `referendumProposals.js` |
| Planned calls and stored texts | `scheduledCalls.js` |
| Congress and Senate | `chamber.js` (shared), `congress.js`, `senate.js` |
| Public money | `officeSpending.js`, `treasury.js` |
| Exchange, contracts, NFTs, land | `dex.js`, `contracts.js`, `nfts.js`, `land.js` |
| Blocks and pallets | `blocks.js` |

### Motions of a chamber

```
PROPOSE A MOTION                                       chamber.js [proposeMotion]
|
+-- 1. Count the ayes it needs                         [majorityThreshold]
|      more than half of all members
|
+-- 2. Build the motion and its author's aye           [buildMotion]
|      the vote needs the motion's number, so take the next free one
|
+-- 3. Send
       IF one aye is enough?
          yes -> send the motion alone, the chain carries it out at once
          no  -> send motion and aye together
```

Payments from public money end here too:

```
SPEND PUBLIC MONEY                                     officeSpending.js [spendFromOffice]
|
+-- 1. Tie the payment to its remark                   [withRemark]
|
+-- 2. Hand it to the office
       Congress            -> plan it for a later block, propose a motion   [congressProposeSpend]
       Senate              -> propose a motion                              [senateProposeSpend]
       Ministry of Finance -> pay at once                                   [ministryFinanceSpend]
```

### Referenda

```
PROPOSE A REFERENDUM                                   referendumProposals.js
|
+-- 1. Build the call that would run                   legislation.js
|      new law, repeal, or new wording                 [buildRepealCall, buildAmendCall]
|      IF it changes an existing law?  yes -> name the version of the text it is about
|
+-- 2. Save name, description and link in the backend  [saveDescription]
|
+-- 3. Propose it
|      IF a citizen proposes?                          [proposeAsCitizen]
|         Constitution -> proposal with higher rights
|         other laws   -> ordinary proposal
|      IF Congress proposes?                           [proposeAsCongress]
|         propose a motion that starts the referendum, on a fast track if asked
|
+-- 4. Store the text of the call on the chain         [buildPreimageStep]
       IF it is stored already?  yes -> skip
```

### Reading the laws

```
READ THE LAWS OF ONE TIER                              legislation.js [getLegislation]
|
+-- 1. Put the sections together into laws             [groupSections]
|
+-- 2. Add the citizens' vetoes                        [addVetos]
|
+-- 3. Collect hashes of everything being decided      [readPendingHashes]
|      motions of Congress, citizens' proposals, referenda
|
+-- 4. Mark laws whose repeal is being decided         [addRepeals]
       FOR EACH law and section
          build its repeal and take the hash           [buildRepealHashes]
          IF the hash is among those from step 3?  yes -> mark it
```

### Decisions

- Only the wallet extension signs. The app builds a transaction and hands it over; it never holds a
  private key.
- Everything is imported through `nodeRpcCall.js` and not from `chain/` directly. Tests can then
  replace the whole chain at one place.
- A payment and its remark go in one all-or-nothing transaction when public money is spent. In a
  person's own transfer the money goes through even if the remark fails.
- Congress and the Senate share `chamber.js`, because the chain runs both by the same rules under two
  names, `council` and `senate`.
- Whether a repeal is being decided is found by building the same repeal and comparing hashes. A
  proposal on the chain is only a hash, so there is nothing else to compare.
- Planned calls above 10 kB are not downloaded with the list. They can be a whole new version of the
  chain.

## Tests

```console
yarn test:ci
```

Takes a few seconds and needs no network. CI runs them on every pull request.

| File | What it checks |
|---|---|
| `src/utils/__tests__/motions.test.js` | Names, effects and status of motions, limits of the threshold and the deadline, the roll call |
| `src/utils/__tests__/pendingTasks.test.js` | Who is asked to do what on the dashboard, and in which order |
| `src/utils/__tests__/republicLive.test.js` | Scheduled calls, payments and weekly figures, including missing values |
| `src/hooks/__tests__/dashboardHooks.test.js` | What the dashboard fetches and for whom, and how it recognises a failed request |
| `src/components/RepublicLive/__tests__/`, `src/components/PendingTasks/__tests__/` | Messages for empty lists, links of the rows |
| `src/components/WalletCongresSenate/__tests__/motionHooks.test.js` | Which buttons a member gets, and titles of referenda |
| `src/components/WalletCongresSenate/__tests__/senateMotions.test.js` | Opening and voting on motions of both chambers, in both designs |
| `src/components/Feed/__tests__/`, `src/components/Layout/*/__tests__/` | The Ledger dashboard, the sidebar and the header |
| `src/api/chain/__tests__/chamber.test.js`, `senate`, `congress`, `treasuryAndBlocks` | How many ayes a motion needs, proposing, closing, elections, what a cancelled call was |
| `src/api/chain/__tests__/officeSpending.test.js`, `wallet`, `remarks`, `transactions` | Payments: right currency, right office, never without the remark; refused and failed transactions |
| `src/api/chain/__tests__/legislation.test.js`, `referendumProposals`, `democracy`, `scheduledCalls` | Laws, vetoes, pending repeals, proposing and voting in referenda, planned calls |
| `src/api/chain/__tests__/identity.test.js`, `companies`, `assets`, `staking` | Long names, voting age, damaged company records, rewards that can be claimed |
| `src/api/chain/__tests__/dex.test.js`, `contracts`, `nfts`, `land`, `connection` | Trade limits, contract texts and signatures, pictures from IPFS, coordinates |
| `src/api/__tests__/`, `src/utils/__tests__/networkHelpers.test.js` | Calls to the backend, switching between networks, and that `nodeRpcCall.js` offers all the app imports |

The tests of the chain layer run against `src/api/chain/__tests__/fakeChain.js`. It gives the answers
written in the test and keeps every signed transaction, so a test can compare what would be sent.

**Not covered:** a live chain, a real wallet, and how the pages look. The fake chain accepts any call,
so the tests do not notice when an upgrade of the chain renames one. Most other screens have no
tests. Check them by hand with `npm run dev`.

## Default wallets

You can add the following to the polkadotjs browser extension to use them
Steve (citizen)
Mnemonic phrase: `bargain album current caught tragic slab identify squirrel embark black drip imitate`
Address: `5HGZfBpqUUqGY7uRCYA6aRwnRHJVhrikn8to31GcfNcifkym`


## Local development

Start api and auth servers.

### API 
```console
nvm use 16
PORT=8020 npm run start
```

### SSO 
```console
nvm use 16
npm run start
```

### Middleware
Needed for self onboarding process
[https://github.com/liberland/liberland-blockchain-middleware](https://github.com/liberland/liberland-blockchain-middleware)

### Chain explorer
[https://github.com/liberland/chain_explorer/](https://github.com/liberland/chain_explorer/)
Setup the dev instance as described in README with graphql engine running on port 3000

### Blockchain 
```console
cargo run --release -- --dev
```

### Liberland frontend

Run the following command from their respective directories
```console 
npm run dev
```

### Polkadot explorer
[https://polkadot.js.org/apps/#/explorer?rpc=ws://localhost:9944](https://polkadot.js.org/apps/#/explorer?rpc=ws://localhost:9944)
