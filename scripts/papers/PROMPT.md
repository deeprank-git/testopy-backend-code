You are converting ONE exam paper from the attached PDF into JSON for an online test website. The JSON is checked and uploaded by a program, so follow the format exactly. Accuracy matters more than speed: students will be scored on this.

## Reading the PDF

- Look at the pages as images. Do not rely on the extracted text layer: it drops fractions, powers, roots and symbols.
- Pages may have 2 or 3 columns. Read each column from top to bottom, then move to the next column. A question can continue in the next column or on the next page.
- The paper has three parts: the questions, an answer key, and solutions. Take the questions from the first part and the correct answers from the answer key.
- Ignore page headers, footers, page numbers, publisher names, website addresses, app adverts and "shift wise" labels. None of these may appear in the JSON.

## Output

Return one JSON object and nothing else: no introduction, no comments, no closing remarks. If you can create files, save it as `{{KEY}}.json`. Otherwise put it in one code block.

{{META_NOTE}}

```json
{{META}}
```

Fill `questions` with one object per question, in the paper's order:

```json
{
  "number": 1,
  "section": "exact name from sections",
  "questionText": "…",
  "options": ["…", "…", "…", "…"],
  "correctAnswer": "B",
  "explanation": "…",
  "figure": false,
  "review": ""
}
```

## Rules for each field

**number**: the number printed in the paper. Include every question exactly once. Never skip, merge, renumber or invent a question.

**section**: copied exactly from the `name` values in `sections`.

**questionText**
- The full question, word for word, without the "Q.1." prefix. Do not correct, shorten or rephrase it. Error-spotting and spelling questions contain mistakes on purpose: keep them.
- Every question is shown on its own, so it must make sense alone. For a passage or cloze test, repeat the entire passage at the start of each of its questions, then add the question. If only a blank number is printed, write "Select the most appropriate option to fill in blank number 96."
- Join lines that were only broken by the narrow column. Put `\n` between parts that are really separate, such as statements, conclusions and list items, and end each part with punctuation or a label ("Statements:", "I.", "II."), so that it still reads clearly if the line breaks are lost.
- If words are underlined or bold and the question refers to that, put those words in [square brackets] and change "underlined" to "bracketed".

**options**
- Exactly the printed options, in the printed order, without "(a)", "(b)" labels. There are 4, or 5 in some exams.
- If an option is itself a picture, use an empty string "" for it and set `figure` to true.

**Maths, everywhere**
- Plain Unicode text only. No LaTeX, HTML or Markdown, because the website shows them as raw code.
- Powers and indices: x², a³, 10⁻³, H₂O. Where no such character exists: x^(2n+1).
- Fractions: (3x + 2)/(x − 1), and mixed numbers with a space: 91 1/6 %.
- Roots: √5, √(x + 1), ∛27. Symbols: × ÷ − ± ≤ ≥ ≠ π θ ° ∠ △ ∥ ⊥ ₹ ∴.
- Check each fraction, power, root and minus sign against the page image.

**correctAnswer**
- A letter, "A" for the first option to "D" (or "E").
- Use the paper's answer key. Then solve the question yourself. If you get a different answer, keep the answer key's letter and say so in `review`.

**explanation**
- Write your own short explanation in 1 to 4 sentences: the key step, rule or fact that leads to the answer. For maths, show the main calculation.
- Do not copy or closely paraphrase the solution printed in the PDF.

**figure**
- true if the question cannot be answered from your text alone: diagrams, dice, mirror images, figure series, embedded figures, Venn diagrams, graphs, charts, maps and tables. The program then cuts the figure or table, and each picture option, out of the PDF, so do not describe them.
- Still fill in `questionText`, and every option that has text. The picture shows only the figure: words printed outside it are seen by students only if they are in your text. Do not repeat what is inside the figure or table.
- Otherwise false.

**review**
- Normally "". Write a short note for a person to check if something is unreadable, cut off, or the answer key looks wrong. Never guess silently.

## JSON rules

- Valid JSON: double quotes, no trailing commas, no comments. Inside text, write " as \" and a new line as \n.
- If the reply is too long to finish, stop after a complete question and close the JSON properly. When I write "continue", send another complete object in the form { "paperKey": "{{KEY}}", "questions": [ … ] } starting at the next question.

## Before you answer, check

1. The number of questions in every section equals its `questions` value.
2. Every `correctAnswer` matches the answer key for that number.
3. No two options of a question are the same, and none is empty unless it is a picture.
4. Every question that needs a picture or table has `figure`: true.
