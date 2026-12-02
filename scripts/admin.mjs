// Appoints Workshop admins (shared/workshop.ts): sets or removes the `admin` custom claim on an
// account, with the Firebase Admin SDK. Only someone with the project's credentials can run it; the
// app never lets a client set the claim, and the rules and Cloud Functions check it on every admin action.
//
//   npm run admin -- add <email>       make them an admin
//   npm run admin -- remove <email>    take it away
//   npm run admin -- list              everyone who has it
//
// Credentials: run `gcloud auth application-default login`, or point GOOGLE_APPLICATION_CREDENTIALS
// at a service account key for the project. The project is the one `firebase use` picked (.firebaserc),
// or pass --project <id>. With FIREBASE_AUTH_EMULATOR_HOST set it works on the local emulator instead.
// The person sees the change the next time they open the Workshop page (it refreshes their sign-in).
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
// firebase-admin lives with the Cloud Functions.
const require = createRequire(join(root, "functions", "package.json"));
const { initializeApp } = require("firebase-admin/app");
const { getAuth } = require("firebase-admin/auth");

const args = process.argv.slice(2);
const flag = args.indexOf("--project");
let projectId = flag >= 0 ? args.splice(flag, 2)[1] : process.env.GCLOUD_PROJECT;
if (!projectId) {
  try {
    projectId = JSON.parse(readFileSync(join(root, ".firebaserc"), "utf8")).projects?.default;
  } catch {
    // No .firebaserc: the credentials' own project is used.
  }
}
const [command, email] = args;

function usage() {
  console.log("Usage: npm run admin -- add <email> | remove <email> | list [--project <id>]");
  process.exit(1);
}

if (!["add", "remove", "list"].includes(command) || (command !== "list" && !email)) usage();

initializeApp(projectId ? { projectId } : undefined);
const auth = getAuth();

try {
  if (command === "list") {
    let page;
    let found = 0;
    do {
      page = await auth.listUsers(1000, page?.pageToken);
      for (const u of page.users) {
        if (u.customClaims?.admin === true) {
          console.log(u.email ?? u.uid);
          found++;
        }
      }
    } while (page.pageToken);
    if (!found) console.log("No admins yet.");
  } else {
    const user = await auth.getUserByEmail(email);
    const claims = { ...(user.customClaims ?? {}) };
    if (command === "add") claims.admin = true;
    else delete claims.admin;
    await auth.setCustomUserClaims(user.uid, claims);
    console.log(command === "add" ? `${email} is now a Workshop admin.` : `${email} is no longer a Workshop admin.`);
  }
} catch (err) {
  console.error(err?.code === "auth/user-not-found" ? `No account with the email ${email}.` : err?.message ?? err);
  process.exit(1);
}
