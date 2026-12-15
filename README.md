# Split Advisor

A Chrome side panel that checks how your Python code splits data into training and test sets, and suggests a split strategy from five questions. It runs entirely in your browser.
Why am I making this tool? 
Well, as a junior ML specialist, I had an opportunity to do an internship as an ML engineer, and I encountered an issue. I had to test different splitting strategies, and I didn't have any intuition on how it would work due to limited prior experience. I hope this tool can help people to get some direction in how the splitting will affect the training and testing process in terms of the measuring metrics (R^2, MSE, MAE etc.)

Prototype `0.1.0`, built alongside **Split Lab** for a nano-capstone on how train-test splitting shapes claims about model performance.

## What it does

**Paste code.** Paste Python / scikit-learn code and get findings with the line numbers they come from, the likely effect on your reported score, and code to copy.

| Level | What it looks for |
| --- | --- |
| Likely problem | Preprocessing fitted before the split. Oversampling (for example SMOTE) before the split. A fit step that uses test data. |
| Worth checking | Rows from the same patient, user or subject split at random. Time-ordered data split at random or with plain k-fold. Settings chosen by looping on the test score. |
| Suggestion | `best_score_` used without nested validation. A single split with no repeats. A classification split that is not stratified. |
| Looks right | Group-aware splitters, `TimeSeriesSplit`, `shuffle=False`, pipelines, resampling on training data only. |

**Five questions.** Answer five yes/no questions about your data and how the model will be used. The advice updates as you go, with code to copy. The "Answer the five questions with this filled in" button carries over what the code scan found.

## Install

No store is needed.

1. Click **Code → Download ZIP** on this page and unzip it.
2. In Chrome, open `chrome://extensions`.
3. Turn on **Developer mode** (top right).
4. Click **Load unpacked** and choose the unzipped folder that contains `manifest.json`.
5. Click the puzzle-piece icon, pin **Split Advisor**, then click its icon to open the side panel.

Requires Chrome 114 or newer. Some school or work accounts block extensions loaded this way. After updating the files, click the reload arrow on the extension card.

## Privacy

- No network requests. The code contains no `fetch`, `XMLHttpRequest`, `WebSocket` or `eval`.
- Two permissions only: `sidePanel` and `storage`. It cannot read your tabs or any web page.
- Your pasted code and answers are saved in this browser's local extension storage and nowhere else. Click **Clear** to remove the code.
- Don't paste passwords, API keys or private data.

## Limits

- These are pattern checks on text. They can miss problems and can flag code that is fine. Findings marked "Worth checking" depend on column names such as `patient_id` or `date`.
- Python with scikit-learn only.
- It gives the direction of an effect (for example "score likely too high"). It does not predict by how much.
- This is an unreviewed prototype and has not been published on the Chrome Web Store.

## Files

| File | Purpose |
| --- | --- |
| `rules.js` | All checking logic and the five-question advice. Start here to see how it works. |
| `app.js` | Draws the panel, handles buttons, examples and saving. |
| `sidepanel.html`, `sidepanel.css` | Layout and styling. |
| `background.js` | Opens the side panel when the toolbar icon is clicked. |
| `manifest.json` | Extension description and permissions. |
| `icon16.png`, `icon48.png`, `icon128.png` | Toolbar and extension icons. |

## Sources

Source tags in the findings (Tougui et al. 2021; Del Pup et al. 2025; Xu and Goodacre 2018) refer to the literature review of the project this tool belongs to. Will be added shortly after I organize them properly :)
