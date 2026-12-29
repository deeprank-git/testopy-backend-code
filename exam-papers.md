# Adding previous-year papers

How exam papers go from our Google Drive folder onto the site as tests, with their figures.

```
Drive PDFs → sync → papers/todo → AI → papers/json → check → papers/ready → admin panel → draft → publish
```

`sync`, the AI step and `check` happen on your own computer. The upload is done in the admin panel.
One PDF usually holds many papers (one per shift), so everything is tracked per paper.

## One-time setup

You need Node and Python on your computer. From `testopy-backend-code/`:

```bash
npm install
pip install -r scripts/papers/requirements.txt
```

If `python` is not the right command on your computer, set `PYTHON_BIN` to the one to use.

## Convert and upload papers

Run all commands from `testopy-backend-code/`.

1. **Fetch new PDFs.** Needed only when something was added to Drive. PDFs already fetched are skipped.

   ```bash
   node scripts/importPapers.js sync
   ```

2. **See what is left.** Add `--all` to list every paper.

   ```bash
   node scripts/importPapers.js status
   ```

3. **Convert a paper.** Give the AI both files from `papers/todo/`: `<name>.pdf` and `<name>.prompt.txt`.
   Save its answer as `papers/json/<name>.json`. If the answer comes in parts, save them as
   `<name>.part1.json`, `<name>.part2.json` and so on.

4. **Check it.** This validates the paper, compares its answers with the printed answer key, cuts out the
   pictures and writes the file to upload.

   ```bash
   node scripts/importPapers.js check          # all converted papers
   node scripts/importPapers.js check <name>   # one paper
   ```

   | Mark | Meaning |
   |---|---|
   | `x` | Must be fixed. The paper is not ready until it is gone. |
   | `?` | Look at it. Notes from the paper's `review` fields also block publishing; clear them once checked. |

5. **Upload it.** In the admin panel, open **Scripts → Upload exam papers** and choose files from
   `papers/ready/` (up to 10 at a time). Run with **Dry run** ticked, then again without it. Leave **Publish** off.

6. **Review the draft.** Open the test in the admin panel and copy its ID from the end of the address. While
   logged in as an admin, open `/test/<ID>/instructions`, take the test and submit it. Check the pictures, line
   breaks, fractions and result page.

7. **Publish it.** Upload the same file again with **Publish** ticked. No second copy is created.

## Pictures

`check` cuts these out of the PDF into `papers/images/<name>/`:

| File | What it shows |
|---|---|
| `q4.png` | Only the figure, chart or table of question 4 |
| `q4a.png` to `q4d.png` | Its options, when they are pictures |

Always look through this folder before uploading. To replace a picture, save your own PNG under the same name and
run `check` again. To have one cut again, delete all the pictures of that question first.

## What counts as already uploaded

A paper is skipped if the site has a test in the same exam with either:

- the same title, or
- the same date and shift, and at least 90% of the questions.

Archived tests with the same title are skipped too. If an upload was interrupted, uploading the file again adds only
the missing questions. Questions already on the site are never changed.

`status` compares with the live site and sees only published tests, not drafts.

## Upload a corrected version

1. Fix `papers/json/<name>.json` or the pictures, then run `check`.
2. In the admin panel, choose **Delete permanently** on the old test. If it has attempts, you are asked again and
   told how many are by students. Deleted results can't be recovered.
3. Upload the new file.

If students have already taken the test, correct the questions in the admin panel instead.

## Problems

| Message or problem | What to do |
|---|---|
| `Python needs one package first` | Run the `pip install` command from the setup. |
| `no picture for Q…` during `check` | Save the figure yourself under the file name shown. |
| `no picture for Q…` during upload | Choose the file from `papers/ready/`, not `papers/json/`. |
| `no single active exam called "…"` | Create the exam in the admin panel, or correct `series` in the JSON. |
| `skipped, it was archived on the site` | Restore the test, or delete it permanently and upload again. |
| Upload is refused as too large | Choose fewer files. The limit is 20 MB per file, and Nginx also limits the total (`client_max_body_size`). |
| Pictures are missing on one server | Pictures are saved on the server that ran the upload. Upload on the server students use. |

## Things to know

- A backend run locally writes to whichever database its `.env` names. If that database is shared, a local
  trial creates a real draft in it, but the pictures stay on your computer.
- The sections are filled in automatically only for SSC CGL Tier-I. For other exams the AI reads them from the
  paper, so check the marks and minutes. To add an exam, extend `PATTERNS` in `scripts/importPapers.js`.
- Editing `scripts/papers/PROMPT.md` affects only papers fetched afterwards. Existing `.prompt.txt` files keep the
  old text.
- Drive files with "study material" or "ApnaTest" in the name are skipped (`SKIP` in `scripts/importPapers.js`).
- `papers/` is not in git. Back up `papers/json/` and any pictures you replaced by hand.
- To use other sources, set `TESTOPY_DRIVE_FOLDER` (a public Drive folder ID) or `TESTOPY_API_URL` (the site
  that `status` compares with).

## Files

| File | Purpose |
|---|---|
| `scripts/importPapers.js` | `sync`, `status` and `check` |
| `scripts/uploadPapers.js` | The upload, run by the admin panel |
| `scripts/papers/rules.js` | Checks, and how existing tests are recognised |
| `scripts/papers/pdf_tools.py` | Splits PDFs and cuts out pictures |
| `scripts/papers/PROMPT.md` | The prompt given to the AI |

To put code changes on the server, see [deployment.md](deployment.md).
