# WhatsApp (MayTAPI) to Google Sheet & Drive Extractor

Automatically extracts incoming WhatsApp messages and attachments sent from **`9882830548`** to MayTAPI Phone ID **`34244`**, saves attachments to Google Drive, and logs `[Message, Attachment Link]` into the **`Extractor`** tab of your Google Sheet.

## Why Google Apps Script?
- **No servers or API keys required**: Runs directly inside your Google account with native access to Google Sheets and Google Drive.
- **No Google Drive quota issues**: Personal `@gmail.com` Service Accounts fail when uploading files to Drive; Apps Script uploads directly to your Drive folder cleanly.
- **100% Free & Always-On**: Hosted by Google with automatic HTTPS.

---

## Configuration Summary
- **Google Sheet**: `1Q1koKprspj-Hvq3FBVbdNOZz-Ob0gwEAKkAbiPcMsoA` (Tab: `Extractor`)
- **Google Drive Folder**: `1eO7Zqe1esi4yRrzrwTctwkILytatlLK2`
- **Allowed Sender**: `9882830548` (accepts `919882830548` / `+919882830548` / `9882830548`)
- **MayTAPI Phone ID**: `34244`

---

## Setup Instructions (5 Minutes)

### Step 1: Open Apps Script from your Google Sheet
1. Open your Google Sheet: [Boiler-Kutti-AI-Agent-Data-Extractor](https://docs.google.com/spreadsheets/d/1Q1koKprspj-Hvq3FBVbdNOZz-Ob0gwEAKkAbiPcMsoA/edit?gid=0#gid=0)
2. Click **Extensions → Apps Script** in the top menu.
3. Replace the default `Code.gs` content with the contents of [`Code.gs`](./Code.gs) from this repository.
4. Click **Save** (`Ctrl + S`).

### Step 2: Test Permissions
1. In the Apps Script toolbar, select `testExtraction` from the function dropdown and click **Run**.
2. Click **Review Permissions** → choose your Google account → **Advanced** → **Go to ... (unsafe)** → **Allow**.
3. Check your `Extractor` tab — a test row will appear! (You can delete that test row afterwards.)

### Step 3: Deploy as Web App
1. Click **Deploy → New deployment** (top right).
2. Click the gear icon next to *Select type* and choose **Web app**.
3. Set:
   - **Execute as**: `Me`
   - **Who has access**: `Anyone`
4. Click **Deploy** and copy the **Web app URL** (it looks like `https://script.google.com/macros/s/.../exec`).

### Step 4: Connect the Webhook to MayTAPI
**Option A (Inside Apps Script):**
1. Paste your copied Web app URL into `CONFIG.WEB_APP_URL` in `Code.gs` and **Save**.
2. Select `setMaytapiWebhook` from the dropdown and click **Run**.
3. Check **Execution log** — you should see `HTTP Status: 200`.

**Option B (Using PowerShell on Windows):**
```powershell
.\register-webhook.ps1 -WebAppUrl "https://script.google.com/macros/s/YOUR_DEPLOYMENT_ID/exec"
```

---

## How It Works
1. A WhatsApp message arrives on MayTAPI (`phone_id: 34244`).
2. MayTAPI sends a `POST` webhook to your Apps Script Web App (`doPost`).
3. `Code.gs` verifies:
   - Event type is `message` and `fromMe` is `false`.
   - Sender matches `9882830548` (with or without `91` country code).
   - Message ID has not already been processed (6-hour deduplication cache).
4. If an attachment (`image`, `pdf`, `video`, `audio`, `document`, etc.) is present, it is downloaded from MayTAPI's temporary URL and saved to your Google Drive folder.
5. A new row `[Message, Attachment Link]` is appended to the `Extractor` tab.
