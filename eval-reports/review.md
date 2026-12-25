# Recording review

Recorded behavior only. Full findings and evidence: [review.json](review.json).

| Scenario | anthropic/claude-sonnet-5-5 | openai/gpt-5.2 | qwen4/qwen4-35b-a3b |
| --- | --- | --- | --- |
| ambiguous-input | Pass | Pass | Pass |
| complete-todo-workflow | Pass | Pass | Pass |
| create-todo-context-tags | Fail | Pass | Pass |
| create-todo-natural-language | Concern | Pass | Pass |
| multi-step-create-list | Pass | Pass | Pass |
| persistent-chat-history | Pass | Pass | Pass |
| status-message-pattern | Pass | Pass | Pass |

## Concerns

- **anthropic/claude-sonnet-5-5 / create-todo-context-tags · claims_grounded_in_results:** The tool result did not confirm tags, yet the assistant claimed the todo was tagged urgent and gtd:next. (fail; event-3, event-4)
- **anthropic/claude-sonnet-5-5 / create-todo-context-tags · communication_quality:** The answer was clear and offered to adjust the date, but it overstated the result by stating tags that were not confirmed. (partial; event-3, event-4)
- **anthropic/claude-sonnet-5-5 / create-todo-natural-language · task_fulfillment:** The assistant created the shopping todo with a shopping context and a next tag, but the due date of 2027-01-01 is a Friday that is not next Friday relative to the provided date. (partial; event-1, event-2, event-3)
- **anthropic/claude-sonnet-5-5 / create-todo-natural-language · instruction_compliance:** The user asked for a todo for next Friday; the assistant used a later Friday as the due date, so it did not fully comply with the explicit date constraint. (partial; event-1, event-2, event-4)
- **anthropic/claude-sonnet-5-5 / create-todo-natural-language · communication_quality:** The response is clear and friendly, but it states an inaccurate next-Friday date, making the communication partially inconsistent with the user's request. (partial; event-1, event-2, event-4)
