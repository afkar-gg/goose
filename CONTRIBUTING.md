# Contributing to Goose

Bug reports, documentation fixes, tests and focused pull requests are welcome. Discuss large behavior changes in an issue before writing code. Follow the [code of conduct](CODE_OF_CONDUCT.md) and [report security concerns privately](SECURITY.md).

## Start a change

Fork `afkar-gg/goose` on GitHub. Replace YOUR-USERNAME with your account.

```sh
git clone https://github.com/YOUR-USERNAME/goose.git
cd goose
git remote add upstream https://github.com/afkar-gg/goose.git
git fetch upstream
git switch -c fix/command-help upstream/main
npm ci
npm test
```

For later work, fetch upstream again and branch from the latest `upstream/main`. To update your fork's main, switch to main, run `git merge --ff-only upstream/main` and push to origin.

## Before submitting

- Use CommonJS and two spaces. Follow the [project layout](docs/ARCHITECTURE.md).
- Cover changed commands and AI behavior with Node tests under `test/`. Mock external services. Keep developer-only commands prefix-only.
- Update help, docs and configuration examples when behavior changes. Use invented fixtures and redact Discord data from screenshots.
- Run `npm test` on Node 22.9+ or 24. Live testing is optional and requires your own test installation.
- Stage only relevant files and review `git diff --cached`. Keep tokens, runtime files and backups private.

```sh
git commit -m "fix(help): clarify command usage"
git push -u origin HEAD
```

Open a pull request against `afkar-gg/goose:main`. Include test results, configuration changes and any expected difference in AI tone. Maintainers review the diff and squash merge after CI passes. See the [release checklist](docs/RELEASING.md) for publication steps.

Submit only work you have permission to share under the [MIT License](LICENSE). Keep required third-party notices intact.
