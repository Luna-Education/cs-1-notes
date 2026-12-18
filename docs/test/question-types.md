# Question Types

A test page with one or two examples of every activity type. The questions and
answers live in `activities/test/question-types.yaml`, and the server checks
every answer, so this page needs the activity server (`npm run server`).

## Multiple choice

<div data-activity="test/question-types/mc-pointer-declaration"></div>

When more than one choice is correct, students select all that apply:

<div data-activity="test/question-types/mc-evaluates-to-ten"></div>

## Fill in the blank

Blanks can go inside code:

<div data-activity="test/question-types/fib-pointer-code"></div>

Or inside text:

<div data-activity="test/question-types/fib-operator-names"></div>

## Parsons problems

Drag the blocks into order. Some problems include blocks that don't belong:

<div data-activity="test/question-types/parsons-swap"></div>

Blocks can span more than one line:

<div data-activity="test/question-types/parsons-sum"></div>

## Coding exercises

Only the highlighted lines are editable. **Run** shows the output, and
**Check** also runs hidden tests on the server:

<div data-activity="test/question-types/code-swap"></div>

An exercise can have more than one editable region:

<div data-activity="test/question-types/code-sum-array"></div>
