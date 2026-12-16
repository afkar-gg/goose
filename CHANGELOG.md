# Changelog

## 0.8.0 (2026-12-16)

- Disable inference by default until operators approve providers and require encryption for server keys.
- Remove saved user memories, restrict diagnostics and limit reply sessions to two minutes.
- Clear guild configuration on removal and honor opt-outs in recent presence counts.
- Prepare Goose for self-hosting with a Discord token and optional AI services.
- Configure owner access, moderation exemptions and policy links per installation.
- Restore prefix dispatch and restrict bot updates to owner-only text commands.
- Remove bundled provider credentials and keep private queues off by default.
- Separate live Discord checks from the offline test suite.

### Known limitations

The earlier Discord deployment ran for months, but the maintainer observed memory growth and intermittent bugs. Their causes remain unconfirmed. Monitor memory during long runs and report reproducible problems with redacted details.
