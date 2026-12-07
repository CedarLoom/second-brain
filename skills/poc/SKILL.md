---
name: poc
description: Build a small proof of concept in the vault, or file it as one issue in a repository the user names when CedarLoom is installed.
disable-model-invocation: true
---

# Proof of concept

The idea is the user's text after the command. A proof of concept is the smallest build that shows whether the idea works.

1. Find the vault: run `node <plugin root>/scripts/vault.mjs ensure`, where the plugin root is two folders above this skill's folder. It prints the vault path. On an error, show the message to the user and stop.
2. Read the vault's `rules.md`. Keep to it in everything you build or file.
3. Pick the branch:
   - **Issue**: CedarLoom is installed (this session lists its skills, such as `cl-workflow:workflow`) and the user names a repository. Go to step 4.
   - **Build**: every other case. Go to step 5.
4. Search the open issues in the named repository first (`gh issue list --repo <owner/repo> --search <words>`). When one already covers the idea, file nothing and give the user its URL. Else file one issue with `gh issue create --repo <owner/repo> --title <title> --body-file <file>`. Write the body to a temporary file outside the vault first:

   ```markdown
   ## Goal

   <the idea in one or two sentences>

   ## Done when

   - <a check that shows the idea works>
   ```

   Add no labels: the repository's owner decides whether and when the issue starts. On a `gh` error, show it to the user and stop. Then tell the user the issue's URL. Build nothing.
5. Build in `poc/<slug>/` in the vault: `<slug>` is the idea in at most six lowercase ASCII words joined by hyphens, transliterated where needed, else `poc`. Create the folder new; when the name is taken, add `-2`, `-3` and so on. Use only the languages and tools already installed, and install nothing outside the folder. Put a `README.md` there:

   ```markdown
   # <the idea>

   Date: <today as YYYY-MM-DD>

   ## Run

   <the commands that run it>

   ## Result

   <whether it works, what it showed, and its limits>
   ```

   Run the proof of concept and write what it showed under `## Result`. Then tell the user the result and the folder's path.

A proof of concept sends no message and pays for nothing: no paid API, no cloud resource, no account sign-up, no secret in a file. The one issue of step 4 is the only thing it posts.
