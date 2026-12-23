---
name: swarm
description: Have subagents each attempt a question or task, as concretely as it allows, then a panel rank every attempt, and recommend the winner improved with the best of the rest.
argument-hint: "[question, decision or task]"
disable-model-invocation: true
---

Settle the question, decision or task the user gives, or the open decision in the conversation, by having many agents attempt it and many agents judge the attempts. You run the swarm. Don't attempt or judge it yourself.

Scale the swarm to the stakes. About 5 agents per phase is the default. Use more when the space is wide or a wrong call is costly, and fewer when each attempt is expensive to build.

1. **Frame.** Write one brief every agent gets: the goal, the current state, the constraints, what's at stake, what a good result looks like, and paths to the files or transcripts that ground it. Keep your opinion out of it. If the goal is too vague to frame, ask the user one question first.

2. **Attempt.** Launch the attempters at once, each with the brief and a different angle, chosen for this question so the attempts pull apart. Each returns its best candidate, or a few when candidates are cheap. Make every candidate as concrete as the task allows, because a judge weighs evidence better than a promise. Build it when it can be built, each in its own worktree or scratchpad folder. Otherwise make the closest thing to built: prototype the riskiest part, write the actual text, or walk it through a real case. When there is a current approach, it is a candidate too.

3. **Pool.** Wait until every attempter has reported. Merge duplicates, label the candidates A, B, C and so on, and remove any sign of who made which. If they converge on one shape, say so, since that is strong agreement. If an attempter failed, go on without it and say so.

4. **Check.** Where an objective check exists, such as tests, a benchmark or a run of the prototype, run it on every candidate and give the results to the judges. Drop a candidate that fails a hard requirement, with the reason.

5. **Judge.** Launch the judges at once, each with the brief, the check results and every candidate, in a different shuffled order for each judge. Give each a different view of what matters most for this question. Each ranks every candidate, best first, with a one-line reason each, names its top pick's biggest risk and a mitigation, and names the one thing worth keeping from each other candidate. If there are too many candidates to compare well at once, have them shortlist first.

6. **Recommend.** Wait until every judge has reported. Show the user:

   - The candidates, one line each, with links to anything built.
   - A table with one row per candidate, best first: average rank, first-place votes, and each judge's rank.
   - Your recommendation. Usually the top average, but say why if you pick another, such as a judge who found a fatal flaw the others missed. Fold in the risks the judges named and their mitigations.
   - What to graft from the other candidates into the winner, from what the judges said was worth keeping.
   - Where the judges split, in a line or two, if they did.

   Then wait for the user to decide. Graft and finish only once they have.
