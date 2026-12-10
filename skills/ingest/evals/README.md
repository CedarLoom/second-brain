# Evals of ingest

`evals.json` holds five cases: a file that names one project, pasted text that names none, a file that fits two projects, a request for another target that the skill must leave alone, and a file with a folder for one project in one call. `files/vault/` is the fixture vault with the project notes `web-shop` and `billing`. `files/items/` holds the items to hand over.

Run each case against a copy, so the real config and vault stay untouched:

```sh
T=$(mktemp -d)
cp -R skills/ingest/evals/files/. "$T"
SECOND_BRAIN_HOME="$T/home" node scripts/vault.mjs init --vault "$T/vault"
```

Then start the agent in `$T` with `SECOND_BRAIN_HOME="$T/home"` and the plugin loaded, send the case's `prompt`, and grade the result against its `expectations`. Case 3 runs twice: once answering `billing`, once headless with nobody to answer.
