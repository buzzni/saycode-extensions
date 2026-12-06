# Saycode plugin for Claude Code

Connects Claude Code on your computer to Saycode with your personal key.

- **Saycode tools** through the `saycode-remote` MCP server: read your projects and deployments, and — when your key
  allows requests — save the current conversation or connect the current folder through Saycode Desktop.
- **Slash commands**: `/saycode:status` (who the key belongs to, or the state of a request id), `/saycode:save`
  (save this conversation under the current folder's project), `/saycode:connect` (connect the current folder).
- **Session start line**: when a session starts, one line about your open Saycode requests is added to Claude's
  context, starting with `Saycode 상태(참고용): ` so that Claude reads it as a status report. It is skipped inside
  sessions that Saycode itself runs on a work PC, and it prints nothing if Saycode cannot be reached within two
  seconds.

Codex does not use this plugin. Add Saycode to Codex with `codex mcp add` as shown in Saycode Settings > External AI
tools.

## Install

Requires Claude Code 2.1.324 or later. Install pinned to the full 40-character commit SHA of a release, so that
what runs on your computer is exactly the reviewed release, not whatever `main` or a branch holds later:

```bash
claude plugin marketplace add buzzni/saycode-extensions#<40-character-commit-sha> --sparse .claude-plugin ai-plugins
claude plugin install saycode@saycode
```

The exact SHA for each release is published in its GitHub release notes and on Saycode Settings > External AI
tools; copy the whole command from there. Do not shorten the SHA.

Each release also has a `saycode-plugin-v<version>` tag, which only tells you which version a SHA is. **Do not
install from the tag name** (`#saycode-plugin-v<version>`): Claude Code fetches a `#ref` with
`git clone --branch`, and when a branch and a tag have the same name git picks the branch, so the tag name alone
does not guarantee you get the release commit. A full commit SHA always means one commit.

Then set your key: issue one in Saycode Settings > External AI tools, open Claude Code, run `/plugin`, pick
**saycode**, and choose **Configure**. Leave **Saycode address** at `https://saycode.ai` unless your organization
tells you otherwise. Restart Claude Code to apply it. `claude plugin configure saycode@saycode` shows which options
are still unset.

Avoid `claude plugin install --config apiKey=…`: the key would stay in your shell history.

### Moving to a newer release

A marketplace added at a SHA stays there; `claude plugin marketplace update` does not move it. To switch to a newer
release, remove the marketplace and add it again at the new release's SHA, then install and set the key again
(removing the marketplace also deletes the plugin's saved options and key):

```bash
claude plugin marketplace remove saycode
claude plugin marketplace add buzzni/saycode-extensions#<new-release-commit-sha> --sparse .claude-plugin ai-plugins
claude plugin install saycode@saycode
```

## Privacy

- The key is a `sensitive` plugin option: Claude Code keeps it in your OS secure storage, not in its settings files.
- The key is sent only to the Saycode address you configured: as the `Authorization` header of the MCP connection,
  and by the session start line, which reads it from the environment Claude Code gives plugin hooks. The session start
  line only calls `https://` addresses (or `http://localhost` / `http://127.0.0.1`), refuses redirects, removes
  invisible characters from what Saycode returns, and prints nothing if that text contains the key.
- Revoke the key in Saycode Settings > External AI tools to cut off access immediately.
