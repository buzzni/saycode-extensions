---
description: Save this conversation to Saycode under the current folder's project
---

Use the `saycode-remote` MCP server from the Saycode plugin to save this conversation to Saycode.

1. Call `save_conversation` with `folder_path` set to the absolute path of the current working directory and
   `provider` set to `claude`.
2. Then call `get_request_status` with the returned `request_id` and `wait_seconds: 30`. Saycode Desktop on this
   computer does the saving, so the request can stay queued until Desktop picks it up.
3. Report the result: when it completed, give the conversation's `open_url`; otherwise give the status and the
   server's `message` as is.

If the tool is missing or refused because the key may only read, tell the user to issue a key that allows requests
in Saycode Settings > External AI tools and set it with `/plugin`. Never print the key.

Answer in the user's language, in a few short lines.
