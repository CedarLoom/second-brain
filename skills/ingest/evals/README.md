# Evals of ingest

`evals.json` holds four cases: a file that names one project, pasted text that names none, a file that fits two projects, and a request for another target that the skill must leave alone. `files/vault/` is the fixture vault with the project notes `web-shop` and `billing`. `files/items/` holds the items to hand over.

Run each case against a copy, so the real config and vault stay untouched:

```sh
T=$(mktemp -d)
cp -R skills/ingest/evals/files/. "$T"
SECOND_BRAIN_HOME="$T/home" node scripts/vault.mjs init --vault "$T/vault"
```

Then start the agent in `$T` with `SECOND_BRAIN_HOME="$T/home"` and the plugin loaded, send the case's `prompt`, and grade the result against its `expectations`. Case 3 runs twice: once answering `billing`, once headless with nobody to answer.
