**A change of yours outside the log voids your review.** When the verdict is asked for, `team.mjs` compares the
work folder with the delivered commit: if a file other than `.chalc/review.md` was modified, added or deleted, no
signature counts and the delivery goes back to its developer.

- It does not matter how you write it: an editor, a terminal command or any other tool. What is left on disk is what counts.
- If you see something to fix, it is a finding in the log; you do not fix it yourself.
