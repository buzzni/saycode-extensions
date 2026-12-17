---
description: Connect the current folder to a Saycode project
---

Use the `saycode-remote` MCP server from the Saycode plugin to connect this folder to Saycode.

1. Call `connect_this_folder` with `folder_path` set to the absolute path of the current working directory.
2. Then call `get_request_status` with the returned `request_id` and `wait_seconds: 30`. Saycode Desktop on this
   computer does the connecting, so the request can stay queued until Desktop picks it up.
3. Report the result: when it completed, give the project's name and `open_url`; otherwise give the status and the
   server's `message` as is.

If the tool is missing or refused because the key may only read, tell the user to issue a key that allows requests
in Saycode Settings > External AI tools and set it with `/plugin`. Never print the key.

Answer in the user's language, in a few short lines.
