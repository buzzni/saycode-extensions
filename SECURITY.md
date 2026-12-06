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
Claude Code marketplace (`.claude-plugin/marketplace.json`). Install it only pinned to a release's full 40-character
commit SHA, as its [README](ai-plugins/claude/saycode/README.md) shows; a marketplace added that way does not follow
`main` or any branch. Each release's SHA is published in its release notes and on Saycode Settings > External AI
tools.

Release tags (`saycode-plugin-v<version>`) are informational aliases, not an install pin: Claude Code fetches a
`#ref` with `git clone --branch`, which picks a branch over a tag of the same name.

Publishing a release SHA requires all of the following:

- `main` requires an approving review before merge, so a release commit is a reviewed `main` commit.
  `.github/CODEOWNERS` routes changes to `/ai-plugins/` and `/.claude-plugin/` to their owner for review; it is not
  a separate merge gate.
- A tag ruleset covers `refs/tags/saycode-plugin-v*`, so only maintainers can create, move, or delete release tags.
- A branch ruleset forbids creating `refs/heads/saycode-plugin-*`, so no branch can shadow a release tag name.
- The `Saycode plugin tag` workflow (`.github/workflows/saycode-plugin-tag.yml`) passes for the tag: the tagged
  commit is an ancestor of `main` and the tag version equals the version in `plugin.json` (and in the marketplace
  entry, if it has one). If it fails, delete the tag and do not publish its SHA.
