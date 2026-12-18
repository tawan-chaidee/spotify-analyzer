# Planning Workflow

Playlist ordering is collaborative. Spotify writes are not implied by a
request to analyze or recommend an order.

## 1. Context

Read the current playlist and gather only the metadata needed for the task.
Include provenance and coverage when external context is used.

## 2. Proposal

The planner should state:

- The proposed ordering principle
- Why it fits the user's intent
- Which facts came from Spotify
- Which scene or mood judgments are interpretive
- Which tracks, if any, require special handling

## 3. Feedback

Discuss the direction with the user before producing a final sequence. User
requirements belong to the LLM conversation and are not inferred from metadata.

## 4. Plan preview

Show the proposed final sequence or a representative preview. Include the
number of moves and any important structural tradeoffs.

## 5. Confirmation

Do not modify Spotify until the user explicitly approves the concrete plan.

## 6. Dry run

Run the reorder command without `--yes` first. The tool validates:

- Every original position appears exactly once
- No tracks were added or removed
- The playlist snapshot still matches

## 7. Apply and verify

Only after confirmation, apply with `--yes`. Inspect the live playlist again
and compare its track IDs with the expected sequence.
