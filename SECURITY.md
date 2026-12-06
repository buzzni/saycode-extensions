# Security Policy

## Supported versions

The latest `0.3.x` Extension SDK contract is supported during the v1 preview.

## Reporting a vulnerability

Do not open a public issue for sandbox escapes, credential exposure, package traversal, or capability bypasses.

Use this repository's private vulnerability reporting form:
https://github.com/buzzni/saycode-extensions/security/advisories/new. GitHub keeps the report visible only to the
reporter and Saycode maintainers; do not include real production credentials in the report.

Either way, include the affected SDK/API version, a minimal extension package, and reproduction steps without
real credentials.

Saycode Desktop extensions have no public marketplace or automatic updates in v1. Users must install an explicitly
selected local artifact and review its requested permissions.

The one exception is the Claude Code plugin in `ai-plugins/claude/saycode`, listed in this repository's public
Claude Code marketplace (`.claude-plugin/marketplace.json`). Install it only from a `saycode-plugin-v*` release tag
or a full commit SHA, as its [README](ai-plugins/claude/saycode/README.md) shows; a marketplace added that way does
not follow `main`. `/ai-plugins/` and `/.claude-plugin/` have code owners (`.github/CODEOWNERS`) who review every
change, and release tags are cut only from reviewed `main` commits.
