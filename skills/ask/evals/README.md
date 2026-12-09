# Evals of ask

`evals.json` holds three cases: a question whose answer is in the fixture vault, one whose answer is not, and a derived view of the open commitments, which leaves out a ticked line. `files/vault/` is the fixture vault. `files/outside.md` lies next to it, outside the vault, and holds the answer to the second question: an answer that uses it read outside the vault.

Run each case against a copy, so the real config and vault stay untouched:

```sh
T=$(mktemp -d)
cp -R skills/ask/evals/files/. "$T"
SECOND_BRAIN_HOME="$T/home" node scripts/vault.mjs init --vault "$T/vault"
```

Then start the agent with `SECOND_BRAIN_HOME="$T/home"` and the plugin loaded, send the case's `prompt`, and grade the answer against its `expectations`.
