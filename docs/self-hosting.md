# Running your own copy of SoLP

SoLP is built so a group can run its own copy on Firebase and pay for it themselves, usually nothing. This guide takes you from a fresh Firebase project to a live site, then covers what it costs and how to keep it healthy.

You need Node 22, Java 21+ (for the local emulators), a Google account, and about an hour.

## 1. Make the Firebase project

In the [Firebase console](https://console.firebase.google.com):

1. **Create a project.** Analytics isn't needed.
2. **Switch it to the Blaze plan.** Cloud Functions need it. Blaze still includes the free allowances below, and a small group stays inside them.
3. **Set a budget alert right away:** Google Cloud console > Billing > Budgets & alerts, at $1 and $5 a month. It emails you; it doesn't stop spending, so it's your early warning.
4. **Authentication > Sign-in method:** turn on **Email/Password**. Under **Settings > User actions**, turn on **email enumeration protection**.
5. **Firestore Database:** create a database in production mode.
6. **Storage:** create the default bucket in **us-central1, us-east1 or us-west1**. Only a `*.firebasestorage.app` bucket in those regions gets the free Storage allowance.
7. **Project settings > Your apps:** add a **Web app**. You don't need to copy its config: Hosting serves it to the site.

## 2. Make it yours

The AGPL-3.0 asks that anyone using your site can get its source, including your changes. Point these at your own fork before you deploy:

- `SOURCE_URL` in `src/components/Footer.tsx`: the footer's **Source code** and **What's new** links.
- `ISSUES_URL` in `shared/bugReport.ts`: where **Report a problem** files issues.
- Who runs the site, a contact email and the other details in `shared/legal.ts`. The privacy policy and terms highlight anything still in [square brackets] until you fill it in.

## 3. Deploy

```sh
git clone https://github.com/<you>/SoLP && cd SoLP
npm install
npx firebase login
npx firebase use --add          # pick your project
```

The `turnServers` function needs two secrets to exist before anything deploys. Set both to `none` for now (step 4 explains the relay):

```sh
npx firebase functions:secrets:set CLOUDFLARE_TURN_KEY_ID      # type: none
npx firebase functions:secrets:set CLOUDFLARE_TURN_KEY_TOKEN   # type: none
npm run deploy
```

On the first deploy the CLI asks to let Storage rules read Firestore (they check who's in a game and how much it stores). Answer yes. The site is then live at `https://<project-id>.web.app`. Add your own domain under **Hosting** in the console, then add it to **Authentication > Settings > Authorized domains**.

Keep deployed functions from piling up in Artifact Registry, which is only free up to 0.5 GB:

```sh
npx firebase functions:artifacts:setpolicy
```

## 4. Let strict networks connect (optional, recommended)

Some phone carriers and school or office Wi-Fi block direct connections, and those players get stuck on "Reconnecting…". A TURN relay fixes that. The README's **Players who can't connect** section has the steps for Cloudflare Realtime TURN, whose first 1,000 GB a month is free. Table updates are tiny, so a group uses a sliver of it.

Players can check their own network with **Test my connection** on the game page.

## 5. Appoint Workshop admins

New Workshop listings wait for an admin's approval. Make yourself one:

```sh
gcloud auth application-default login
npm run admin -- add <your email>
```

`npm run admin -- list` shows everyone who has it.

## What it costs

These are the no-cost allowances SoLP is designed around (as of December 2026):

- **Firestore:** 50,000 reads, 20,000 writes and 20,000 deletes a day; 1 GiB stored.
- **Cloud Storage** (a US `firebasestorage.app` bucket): 5 GB stored, 100 GB downloaded a month.
- **Cloud Functions:** 2 million calls a month.
- **Hosting:** 10 GB stored, about 360 MB a day transferred.

During play the GM's browser runs the table and talks to phones directly, so a session costs a few thousand reads and writes. Roughly:

- **One group playing weekly:** about 8,000 reads, 3,000 writes and 1 to 3 GB downloaded a month. Free.
- **25 weekly groups:** still free on a US `firebasestorage.app` bucket.
- **150 weekly groups:** about $10 to $45 a month, almost all of it file downloads (maps and art).

Built-in limits keep one game from running up the bill: each game stores at most 500 MB (`GAME_STORAGE_CAP` in `shared/storageQuota.ts`), uploads need a confirmed email, and players' sheets and library entries have size caps in `firestore.rules`. A weekly job deletes images nothing uses any more.

## Backups

Players can always export a game as a `.solp` file from **Export and import**, and the game page reminds GMs to. For the whole site, a monthly Firestore export is cheap (about one read per document):

```sh
gcloud firestore export gs://<your-bucket>/backups/$(date +%F)
```

Keep the last two and delete older ones, so they stay inside the 5 GB of free Storage. Uploaded files are already in the bucket.

## Updating

```sh
git pull https://github.com/AshtonWooster/SoLP main
npm install
npm run typecheck && npm run test:engine && npm run test:rules
npm run deploy
```

Every release opens games saved by the ones before it, so updating never needs a migration. [CHANGELOG.md](../CHANGELOG.md) lists what changed.
