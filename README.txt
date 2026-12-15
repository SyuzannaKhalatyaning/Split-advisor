Split Advisor (prototype 0.1.0)

Checks how Python / scikit-learn code splits data, and suggests a split from five questions.
Everything runs inside the side panel. No page access, no network, nothing is uploaded.
Your pasted code and answers are saved only in this browser (chrome.storage.local).

INSTALL (no store needed)
1. Unzip this folder.
2. In Chrome open  chrome://extensions
3. Turn on "Developer mode" (top right).
4. Click "Load unpacked" and choose the folder that contains manifest.json.
5. Click the puzzle-piece icon, pin "Split Advisor", then click its icon to open the side panel.

Needs Chrome 114 or newer (side panel support).

FILES
manifest.json   extension description and permissions (sidePanel, storage only)
background.js   opens the side panel when the icon is clicked
sidepanel.html / sidepanel.css / app.js   the panel
rules.js        all checking logic. Edit this file to add or change rules.

TO CHANGE THE SPLIT LAB LINK
Open rules.js and edit SPLIT_LAB_URL at the top.

LIMITS
Pattern checks on text. They can miss problems and can flag code that is fine.
Python with scikit-learn only. It does not predict how much your score will change.
