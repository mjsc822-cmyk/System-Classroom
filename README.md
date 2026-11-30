# AI-Based Campus Space Intelligence System (Demo)
Static decision-support prototype: HTML5, CSS3, vanilla JavaScript. All data is fictional and simulated. No backend, sensors, login or database.

## Files
`index.html`; `assets/css/style.css`; `assets/js/`: `data.js` (sample data), `storage.js` (localStorage), `utils.js` (shared formulas), `prediction.js` (k-NN, MAE/RMSE), `scheduling.js` (rules), `environment.js` (simulated temperature, status), `app.js` (pages, events), `chatbot.js` (Gemini chat assistant).

## Run locally
Open `index.html` in a browser.

## Deploy to GitHub Pages
1. Create a repository and upload the whole folder contents (keep `assets/`). 2. Commit. 3. Settings > Pages. 4. Source: "Deploy from a branch", branch `main`, folder `/ (root)`. 5. Save, wait about a minute, open the shown URL.
Troubleshooting: blank page or missing styles means wrong paths (keep `assets/css` and `assets/js` exactly); press F12 > Console for JavaScript errors.

## Test checklist (you still need to run these in a browser)
- Dashboard: the 3 cards and the room table (capacity, occupancy, temperature with status) match.
- Prediction: the student field is disabled until a class is scheduled; students above capacity shows an error; the result is between 0 and capacity; evaluation shows 1050 past and 350 test records. k is fixed at 5 (`KNN.K` in prediction.js).
- Scheduling: on Monday 10:00-11:00, 90 students suggests only NB-302; 500 students shows "No room available"; a 12:00 PM Lecture class for 35 students right after the 10:00 AM-12:00 PM OB-101 class is not a conflict; the Course field is saved with the schedule.
- Environment: every room shows a temperature in °C that changes every few seconds; OB-201 sometimes shows Hot; edit `ENV.limits` and reload to see statuses change.
- Rooms/storage: search and filters work; add a room, refresh, it persists. To restore the samples, clear this site's data in the browser.
- General: navigation, mobile width, no console errors.

## Limitations
Simulated data only; evaluation scores do not show real-world accuracy; the scheduler is a simple rule engine; localStorage is per browser and not shared; no authentication. Future work: authorized campus data, real sensors, a backend.

## Chat assistant
Open `assets/js/chatbot.js` and paste your Gemini API key into `GEMINI_API_KEY` (model: `GEMINI_MODEL`). The key is visible to anyone who opens the site, so use a throwaway key and delete it after the demo. Needs internet. The assistant can list free rooms, assign a room (saved like a normal schedule), and estimate occupancy.
