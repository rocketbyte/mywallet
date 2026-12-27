# Notes for the builder

Write here anything the builder must know or do in this project. It reads this file on every run, before CLAUDE.md.
Changing this file also makes it retry work it had set aside as blocked.

## Goal

## Rules and preferences

- Run the cross-repo spec check (`node scripts/openspec-sync.mjs check`) only in this project's own folder, where
  `../mintly-app` sits beside it. That result is the one that counts, and a failure there is real: fix it.
  Do not run it on a copy without `../mintly-app`: it cannot pass there, so do not report that as a failed test.

## Answers to the builder's questions
