# Maintainer release checklist

## First publication

1. Confirm permission to distribute all source and examples. Resolve any exposed credentials with the providers and their owners before publishing.
2. Check the candidate with `git log --all --oneline`, `git ls-files data` and `git ls-files -ci --exclude-standard`. Review the complete tree for private data. Only the example belongs in data. Preserve the original private repository separately.
3. Create an empty repository at `afkar-gg/goose`. Push only the reviewed branch with `git push -u origin main`. Keep deployment configuration off GitHub.
4. Enable Issues, squash merging and automatic deletion of merged branches. Confirm that a contributor can fork and open a pull request.
5. Enable private vulnerability reporting, secret scanning, push protection and dependency alerts. Check the security report link from a contributor account.
6. After CI runs, protect main. Require pull requests and both Node test checks, allow zero required approvals for solo maintenance, and prohibit force pushes and branch deletion.

## Each release

- Test a fresh clone with `npm ci` and `npm test` on both Node versions in CI. Run the [live check](SELF_HOSTING.md#verification-and-updates) in a dedicated Discord server and verify basic commands without AI credentials.
- Review open issues, update the package and lockfile versions together, and date the corresponding changelog entry.
- Tag the reviewed commit as `vX.Y.Z` and create a GitHub release with the changelog entry and any migration steps.
- Deploy that tag with private configuration. Verify registration, command replies and provider logs. Roll back to the previous tag and restore the matching backup if necessary.
