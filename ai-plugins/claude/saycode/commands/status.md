---
description: Show the Saycode connection and the state of a Saycode request
argument-hint: "[request_id]"
---

Use the `saycode-remote` MCP server from the Saycode plugin.

1. Call `whoami` and report which Saycode account and organization this key belongs to and what the key may do.
   If the server is not connected or rejects the key, say so and point the user to `/plugin` to set the Saycode
   personal key (Saycode Settings > External AI tools issues one). Do not print or repeat the key.
2. If a request id was given (`$ARGUMENTS`), call `get_request_status` with that `request_id` and report its status,
   message, and any `open_url`.

Answer in the user's language, in a few short lines.
