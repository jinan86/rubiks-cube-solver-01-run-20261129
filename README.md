# Rubik's Cube solver — two-phase Kociemba, 29 November 2026

[![make.fun](https://make.fun/badge/rubiks-cube-solver-01-run-20261129.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![rank](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/jinan86/rubiks-cube-solver-01-run-20261129/rank.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)
[![reward](https://make.fun/badge/rubiks-cube-solver-01-run-20261129/jinan86/rubiks-cube-solver-01-run-20261129/reward.svg)](https://make.fun/bounty/rubiks-cube-solver-01-run-20261129)

A Rubik's Cube solver for make.fun's `rubiks-cube-solver-01`: `main.ts`
(Node 22, no dependencies) answers all 10 instances of a set in one run,
in as few moves as its search finds.

## How it works

My own two-phase (Kociemba) solver, written from scratch:

- a cubie model (corner/edge permutation + orientation) with all 18 moves,
  and the cube parsed from the 54-letter Kociemba facelet string;
- phase 1 into the subgroup `<U, D, R2, F2, L2, B2>` (corner/edge
  orientation + middle slice), phase 2 inside it;
- combined pruning tables built at startup by breadth-first search —
  (slice × twist), (slice × flip), (corner permutation × slice
  permutation), (edge permutation × slice permutation) — exact distances in
  the combined coordinate spaces, far stronger than the max of the separate
  tables, which is what makes the search fast;
- iterative deepening over the phase-1 depth, trying phase 2 from its lower
  bound upward for every phase-1 solution, keeping the shortest total
  found; the phase-1 enumeration is spread over every (first, second) move
  pair, so the phase-2 states tried are genuinely different instead of
  near-copies of each other;
- every budget is a count of search nodes, never the wall clock, so two runs
  write byte-identical answers. No clock, no randomness, no network.

## Local check

On the kit's practice set, all 10 cubes solve in 16, 20, 20, 21, 19, 20, 20,
19, 20, 20 moves — score **662,198** with the kit's own scorer, against
**564,967** for the house baseline two-phase 1.0.0 (21–22 moves). Two further
sets drawn with the kit generator from other seeds score 696,320 (baseline
591,073) and 655,287 (baseline 582,655). The whole 10-cube run takes about
8 seconds on this machine, far under the 60-second wall, and two runs write
byte-identical `solution.txt` files.

---

Built with [make.fun](https://make.fun) — referral code `95rs49se`.
