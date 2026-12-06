# Saycode plugin for Claude Code

Connects Claude Code on your computer to Saycode with your personal key.

- **Saycode tools** through the `saycode-remote` MCP server: read your projects and deployments, and — when your key
  allows requests — save the current conversation or connect the current folder through Saycode Desktop.
- **Slash commands**: `/saycode:status` (who the key belongs to, or the state of a request id), `/saycode:save`
  (save this conversation under the current folder's project), `/saycode:connect` (connect the current folder).
- **Session start line**: when a session starts, one line about your open Saycode requests is added to Claude's
  context. It is skipped inside sessions that Saycode itself runs on a work PC, and it prints nothing if Saycode
  cannot be reached within two seconds.

Codex does not use this plugin. Add Saycode to Codex with `codex mcp add` as shown in Saycode Settings > External AI
tools.

## Install

Requires Claude Code with plugin support. Install from a release tag so that what runs on your computer is the
reviewed release, not whatever `main` holds later:

```bash
claude plugin marketplace add buzzni/saycode-extensions#saycode-plugin-v0.1.0 --sparse .claude-plugin ai-plugins
claude plugin install saycode@saycode
```

To pin to an exact commit instead of a tag (Claude Code 2.1.324 or later), use the full commit SHA:

```bash
claude plugin marketplace add buzzni/saycode-extensions#<40-character-commit-sha> --sparse .claude-plugin ai-plugins
```

Then set your key: issue one in Saycode Settings > External AI tools, open Claude Code, run `/plugin`, pick
**saycode**, and choose **Configure**. Leave **Saycode address** at `https://saycode.ai` unless your organization
tells you otherwise. Restart Claude Code to apply it. `claude plugin configure saycode@saycode` shows which options
are still unset.

Avoid `claude plugin install --config apiKey=…`: the key would stay in your shell history.

### Moving to a newer release

A marketplace added at a tag or SHA stays there; `claude plugin marketplace update` does not move it. To switch to a
newer release tag, remove the marketplace and add it again at the new tag, then install and set the key again
(removing the marketplace also deletes the plugin's saved options and key):

```bash
claude plugin marketplace remove saycode
claude plugin marketplace add buzzni/saycode-extensions#saycode-plugin-v<new-version> --sparse .claude-plugin ai-plugins
claude plugin install saycode@saycode
```

## Privacy

- The key is a `sensitive` plugin option: Claude Code keeps it in your OS secure storage, not in its settings files.
- The key is sent only to the Saycode address you configured: as the `Authorization` header of the MCP connection,
  and by the session start line, which reads it from the environment Claude Code gives plugin hooks. The session start
  line only calls `https://` addresses (or `http://localhost` / `http://127.0.0.1`), refuses redirects, and never
  prints the key.
- Revoke the key in Saycode Settings > External AI tools to cut off access immediately.
