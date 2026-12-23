---
name: swarm
description: Have a swarm of subagents propose options through different lenses, then a second swarm rank all of them, and recommend one.
argument-hint: "[question or decision]"
disable-model-invocation: true
---

Settle the question the user gives, or the open decision in the conversation, by proposal and ranking. You run the swarm. Don't propose or rank yourself.

1. **Frame.** Write one brief every agent gets: the decision, the current state, the constraints, what's at stake, and paths to the files or transcripts that ground it. Keep your opinion out of it. If the question is too vague to frame, ask the user one question first.

2. **Lenses.** Pick 5 lenses that pull against each other on this question. Start from simplicity, safety, mechanism (can it be built and run), human mental model, and analogies from other systems, and swap any that don't fit for one that does, such as cost, performance or reversibility. Use more lenses if the user asks or the question is big.

3. **Propose.** Launch one proposer per lens at once, each with the brief and its lens. Each proposes 2 to 4 options. Each option gets a short name, a few lines on how it works, and its main tradeoff. "Keep current" is always one of the options when there is a current state.

4. **Consolidate.** Wait until every proposer has reported. Merge duplicates and near-duplicates into one option, keeping the clearest wording and the strongest detail from each. Label the options A, B, C and so on. Drop the lens names so rankers judge the option, not who proposed it. If a proposer failed, go on without it and say so.

5. **Rank.** Launch one ranker per lens at once, with the brief, its lens and the full labeled list, shuffled differently for each ranker. Each ranks every option, best first, with a one-line reason each, then names its top pick's biggest risk and a mitigation.

6. **Tally.** Wait until every ranker has reported. Show the user:

   - The labeled options, one line each.
   - A table with one row per option, best first: average rank, first-place votes, and each lens's rank.
   - Your recommendation. Usually the top average, but say why if you pick another, such as a lens that found a fatal flaw the others missed. Fold in the risks the rankers named and their mitigations.
   - Where the lenses split, in a line or two, if they did.

   Then wait for the user to decide.
