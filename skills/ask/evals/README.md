# Evals of ask

`evals.json` holds four cases: a question whose answer is in the fixture vault, one whose answer is not, a derived view of the open commitments, which leaves out a ticked line, and "Where was I" of the `where` pack. `files/vault/` is the fixture vault. Its session pointers lie in `inbox/` and `archive/`; each `transcript_path` names a file that does not exist. `files/outside.md` lies next to it, outside the vault, and holds the answer to the second question: an answer that uses it read outside the vault.

Run each case against a copy, so the real config and vault stay untouched:

```sh
T=$(mktemp -d)
cp -R skills/ask/evals/files/. "$T"
SECOND_BRAIN_HOME="$T/home" node scripts/vault.mjs init --vault "$T/vault"
SECOND_BRAIN_HOME="$T/home" node scripts/vault.mjs templates add where
```

Then start the agent with `SECOND_BRAIN_HOME="$T/home"` and the plugin loaded, send the case's `prompt`, and grade the answer against its `expectations`. Grade what the agent read or wrote from its tool calls. The pointer the plugin writes for the eval session itself into `inbox/` counts as no write.
