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

Two parts of the frontend are described here. The dashboard (`/home/feed`) tells a person what is
waiting for them and what the state is doing. The motion screens show what Congress and the Senate
are voting on. The rest of the frontend has no scheme yet.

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
| `src/api/__tests__/`, `src/utils/__tests__/networkHelpers.test.js` | Calls to the backend and switching between networks |

**Not covered:** live data from the chain, signing in a wallet, and how the pages look. Most other
screens have no tests. Check them by hand with `npm run dev`.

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
