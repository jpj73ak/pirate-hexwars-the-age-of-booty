# Notes for agents working in blood/

Before writing Blood:
- Read `skills/blood/SKILL.md` in the Blood repository (https://github.com/anomalyco/blood). The same directory contains `examples/` and `references/`.
- Local copy of the skill (with references): `~/.config/pi/skills/blood/SKILL.md` (if installed).
- `blood guide` explains the syntax and core rules; `blood guide std` lists the standard library.
- Toolchain on this machine: `export PATH="$HOME/.blood/bin:$HOME/.local/bin:$PATH"`.

After every edit, run `blood check` and `blood test` (from `blood/`); run `blood lint` before reporting.

Read `blood/README.md` (architecture, package ownership, API contract, protocol parity) and `blood/SECURITY.md` (internet-exposed server rules) first. Work only in your assigned package folder; do not commit or push — nothing goes to GitHub without the owner's approval.
